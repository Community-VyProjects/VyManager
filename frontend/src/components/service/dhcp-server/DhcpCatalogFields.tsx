"use client";

import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { NamedListSelect } from "@/components/ui/named-list-select";
import type { DhcpCatalogGroup, DhcpCatalogLeaf, DhcpCatalogToken, DhcpCatalogValue, DhcpRoute } from "@/lib/api/dhcp-server";
import { editMultiRow, keptListValues } from "./dhcp-catalog";

const NO_PICKS: Partial<Record<DhcpCatalogToken, string[]>> = {};

interface DhcpCatalogFieldsProps {
  leaves: DhcpCatalogLeaf[];
  values: Record<string, DhcpCatalogValue>;
  onChange: (token: string, value: DhcpCatalogValue) => void;
  idPrefix?: string;
  /** Configured objects a leaf picks from, by token (a client class by its name). */
  picks?: Partial<Record<DhcpCatalogToken, string[]>>;
  /** Locks every field while the dialog saves. */
  disabled?: boolean;
}

function textValue(value: DhcpCatalogValue | undefined): string {
  return typeof value === "string" ? value : "";
}

function listValue(value: DhcpCatalogValue | undefined): string[] {
  return keptListValues(value);
}

function routeValue(value: DhcpCatalogValue | undefined): DhcpRoute[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is DhcpRoute => typeof item === "object" && item !== null && "prefix" in item);
}

export function DhcpCatalogFields({
  leaves,
  values,
  onChange,
  idPrefix = "dhcp-opt",
  picks = NO_PICKS,
  disabled = false,
}: DhcpCatalogFieldsProps) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  if (leaves.length === 0) return null;
  const groupLabels: Record<DhcpCatalogGroup, string> = {
    subnet: t("subnet"),
    options: t("subnetForm.tabs.options"),
    parameters: t("catalog.parameters"),
    server: tc("server"),
    "dynamic-dns": t("page.dynamicDns"),
  };
  return (
    <div className="space-y-4">
      {leaves.map((leaf, index) => {
        const showGroup = index === 0 || leaf.group !== leaves[index - 1].group;
        const id = `${idPrefix}-${leaf.token}`;
        const label = t(`catalog.labels.${leaf.token}`);
        // A whole number with no bounds, which may be negative.
        const signed = leaf.token === "time-offset";
        const names = picks[leaf.token] ?? (leaf.choices.length > 0 ? leaf.choices : null);
        return (
          <div key={leaf.token} className="space-y-2">
            {showGroup && (
              <p className="text-sm font-medium text-foreground pt-2">{groupLabels[leaf.group]}</p>
            )}
            {leaf.kind === "flag" ? (
              <div className="flex items-center space-x-3">
                <Checkbox
                  id={id}
                  checked={values[leaf.token] === true}
                  onCheckedChange={(checked) => onChange(leaf.token, checked === true)}
                  disabled={disabled}
                />
                <Label htmlFor={id} className="cursor-pointer">{label}</Label>
              </div>
            ) : leaf.kind === "multi" ? (
              <MultiField
                id={id}
                label={label}
                values={listValue(values[leaf.token])}
                onChange={(next) => onChange(leaf.token, next)}
                disabled={disabled}
              />
            ) : leaf.kind === "route" ? (
              <RouteField
                id={id}
                label={label}
                values={routeValue(values[leaf.token])}
                onChange={(next) => onChange(leaf.token, next)}
                disabled={disabled}
              />
            ) : names ? (
              <div>
                <Label htmlFor={id}>{label}</Label>
                <NamedListSelect
                  id={id}
                  value={textValue(values[leaf.token])}
                  names={names}
                  onValueChange={(value) => onChange(leaf.token, value)}
                  disabled={disabled}
                  noneLabel={tc("notSet")}
                />
              </div>
            ) : leaf.range || signed ? (
              <NumberField
                id={id}
                className=""
                label={label}
                value={textValue(values[leaf.token])}
                onChange={(value) => onChange(leaf.token, value)}
                range={leaf.range}
                disabled={disabled}
                signed={signed}
              />
            ) : (
              <div>
                <Label htmlFor={id}>{label}</Label>
                <Input
                  id={id}
                  value={textValue(values[leaf.token])}
                  onChange={(event) => onChange(leaf.token, event.target.value)}
                  disabled={disabled}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function MultiField({
  id,
  label,
  values,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
}) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  const rows = values.length === 0 ? [""] : values;
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="space-y-2 mt-2">
        {rows.map((value, index) => (
          <div key={index} className="flex gap-2">
            <Input
              id={index === 0 ? id : undefined}
              aria-label={index === 0 ? undefined : label}
              value={value}
              onChange={(event) => {
                onChange(editMultiRow(values, index, event.target.value));
              }}
              disabled={disabled}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => onChange(rows.filter((_, item) => item !== index))}
              disabled={disabled}
              aria-label={tc("removeValue", { value: value || label })}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, ""])} disabled={disabled}>
          <Plus className="h-4 w-4 mr-2" />
          {t("catalog.addItem", { label })}
        </Button>
      </div>
    </div>
  );
}

function RouteField({
  id,
  label,
  values,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  values: DhcpRoute[];
  onChange: (next: DhcpRoute[]) => void;
  disabled: boolean;
}) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  const rows = values.length === 0 ? [{ prefix: "", next_hop: "" }] : values;
  const update = (index: number, patch: Partial<DhcpRoute>) => {
    const next = rows.map((row, item) => (item === index ? { ...row, ...patch } : row));
    onChange(next);
  };
  return (
    <div>
      <Label id={`${id}-label`}>{label}</Label>
      <div role="group" aria-labelledby={`${id}-label`} className="space-y-2 mt-2">
        {rows.map((row, index) => (
          <div key={index} className="flex gap-2">
            <Input
              value={row.prefix}
              aria-label={t("catalog.routePrefix")}
              placeholder={t("examplePlaceholder", { example: "10.0.0.0/24" })}
              onChange={(event) => update(index, { prefix: event.target.value })}
              disabled={disabled}
            />
            <Input
              value={row.next_hop}
              aria-label={t("catalog.routeNextHop")}
              placeholder={t("examplePlaceholder", { example: "192.0.2.1" })}
              onChange={(event) => update(index, { next_hop: event.target.value })}
              disabled={disabled}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => onChange(rows.filter((_, item) => item !== index))}
              disabled={disabled}
              aria-label={tc("removeValue", { value: row.prefix || label })}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...rows, { prefix: "", next_hop: "" }])}
          disabled={disabled}
        >
          <Plus className="h-4 w-4 mr-2" />
          {t("catalog.addRoute")}
        </Button>
      </div>
    </div>
  );
}
