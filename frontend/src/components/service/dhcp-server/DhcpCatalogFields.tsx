"use client";

import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { DhcpCatalogLeaf, DhcpCatalogValue, DhcpRoute } from "@/lib/api/dhcp-server";
import { editMultiRow, keptListValues } from "./dhcp-catalog";

const NONE = "__none__";

interface DhcpCatalogFieldsProps {
  leaves: DhcpCatalogLeaf[];
  values: Record<string, DhcpCatalogValue>;
  onChange: (token: string, value: DhcpCatalogValue) => void;
  idPrefix?: string;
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
  disabled = false,
}: DhcpCatalogFieldsProps) {
  const tc = useTranslations("common");
  if (leaves.length === 0) return null;
  return (
    <div className="space-y-4">
      {leaves.map((leaf, index) => {
        const showGroup = index === 0 || leaf.group !== leaves[index - 1].group;
        const id = `${idPrefix}-${leaf.token}`;
        return (
          <div key={leaf.token} className="space-y-2">
            {showGroup && (
              <p className="text-sm font-medium text-foreground pt-2">{leaf.group}</p>
            )}
            {leaf.kind === "flag" ? (
              <div className="flex items-start space-x-3">
                <Checkbox
                  id={id}
                  checked={values[leaf.token] === true}
                  onCheckedChange={(checked) => onChange(leaf.token, checked === true)}
                  disabled={disabled}
                />
                <div className="space-y-1">
                  <Label htmlFor={id} className="cursor-pointer">{leaf.label}</Label>
                  <p className="text-xs text-muted-foreground">{leaf.help}</p>
                </div>
              </div>
            ) : leaf.kind === "multi" ? (
              <MultiField
                id={id}
                leaf={leaf}
                values={listValue(values[leaf.token])}
                onChange={(next) => onChange(leaf.token, next)}
                disabled={disabled}
              />
            ) : leaf.kind === "route" ? (
              <RouteField
                id={id}
                leaf={leaf}
                values={routeValue(values[leaf.token])}
                onChange={(next) => onChange(leaf.token, next)}
                disabled={disabled}
              />
            ) : leaf.choices.length > 0 ? (
              <div>
                <Label htmlFor={id}>{leaf.label}</Label>
                <Select
                  value={textValue(values[leaf.token]) || NONE}
                  onValueChange={(value) => onChange(leaf.token, value === NONE ? "" : value)}
                  disabled={disabled}
                >
                  <SelectTrigger id={id}>
                    <SelectValue placeholder={tc("notSet")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{tc("notSet")}</SelectItem>
                    {leaf.choices.map((choice) => (
                      <SelectItem key={choice} value={choice}>{choice}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-1">{leaf.help}</p>
              </div>
            ) : leaf.range ? (
              <div>
                <NumberField
                  id={id}
                  className=""
                  label={leaf.label}
                  value={textValue(values[leaf.token])}
                  onChange={(value) => onChange(leaf.token, value)}
                  range={leaf.range}
                  disabled={disabled}
                />
                <p className="text-xs text-muted-foreground mt-1">{leaf.help}</p>
              </div>
            ) : (
              <div>
                <Label htmlFor={id}>{leaf.label}</Label>
                <Input
                  id={id}
                  value={textValue(values[leaf.token])}
                  onChange={(event) => onChange(leaf.token, event.target.value)}
                  disabled={disabled}
                />
                <p className="text-xs text-muted-foreground mt-1">{leaf.help}</p>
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
  leaf,
  values,
  onChange,
  disabled,
}: {
  id: string;
  leaf: DhcpCatalogLeaf;
  values: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
}) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  const rows = values.length === 0 ? [""] : values;
  return (
    <div>
      <Label htmlFor={id}>{leaf.label}</Label>
      <div className="space-y-2 mt-2">
        {rows.map((value, index) => (
          <div key={index} className="flex gap-2">
            <Input
              id={index === 0 ? id : undefined}
              aria-label={index === 0 ? undefined : leaf.label}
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
              aria-label={tc("removeValue", { value: value || leaf.label })}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, ""])} disabled={disabled}>
          <Plus className="h-4 w-4 mr-2" />
          {t("catalog.addItem", { label: leaf.label })}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground mt-1">{leaf.help}</p>
    </div>
  );
}

function RouteField({
  id,
  leaf,
  values,
  onChange,
  disabled,
}: {
  id: string;
  leaf: DhcpCatalogLeaf;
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
      <Label id={`${id}-label`}>{leaf.label}</Label>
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
              aria-label={tc("removeValue", { value: row.prefix || leaf.label })}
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
      <p className="text-xs text-muted-foreground mt-1">{leaf.help}</p>
    </div>
  );
}
