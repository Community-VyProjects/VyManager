"use client";

import { useTranslations } from "next-intl";
import { AlertCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import type { QoSCapabilities, QoSLeafTable } from "@/lib/api/qos";
import { qosNameList, qosValueList, type QoSLeafValues, type QoSProblem } from "@/lib/api/qos-save-ops";
import { qosFieldKind, qosLeafLabelKey, qosTypeLabelKey } from "./qos-form";

/** Translated leaf labels, policy type names and save-check messages. */
export function useQoSText() {
  const t = useTranslations("qos");
  const leafLabel = (leaf: string): string => {
    const key = qosLeafLabelKey(leaf);
    return key ? t(`fields.${key}`) : leaf;
  };
  const typeLabel = (type: string): string => {
    const key = qosTypeLabelKey(type);
    return key ? t(`types.${key}`) : type;
  };
  const problemText = (problem: QoSProblem): string => {
    const where = problem.where
      .map((w) => {
        switch (w.kind) {
          case "defaultClass":
            return t("where.defaultClass");
          case "class":
          case "precedence":
            return t(`where.${w.kind}`, { id: w.id });
          default:
            return t(`where.${w.kind}`, { name: w.name });
        }
      })
      .join(" › ");
    return t(`problems.${problem.key}`, {
      ...problem.values,
      where,
      field: problem.field ? leafLabel(problem.field) : "",
    });
  };
  return { leafLabel, typeLabel, problemText };
}

/** An element id for a leaf ("/" is not used in ids). */
export function qosFieldId(prefix: string, leaf: string): string {
  return `${prefix}-${leaf.replace(/\//g, "-")}`;
}

interface QoSFieldFormProps {
  /** Leaves to render, in order; each must be in `table`. */
  leaves: string[];
  table: QoSLeafTable;
  values: QoSLeafValues;
  onChange: (leaf: string, value: string) => void;
  capabilities: QoSCapabilities;
  idPrefix: string;
  disabled?: boolean;
}

/** A grid of leaf inputs: ranges, value lists and name lists all come from capabilities. */
export function QoSFieldForm({ leaves, table, values, onChange, capabilities, idPrefix, disabled }: QoSFieldFormProps) {
  const t = useTranslations("qos");
  const tc = useTranslations("common");
  const { leafLabel } = useQoSText();
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
      {leaves.map((leaf) => {
        const id = qosFieldId(idPrefix, leaf);
        const value = values[leaf] ?? "";
        const range = table[leaf] ?? null;
        const kind = qosFieldKind(leaf, range, capabilities);
        let control;
        if (kind === "select") {
          control = (
            <NamedListSelect
              id={id}
              value={value}
              names={qosValueList(leaf, capabilities) ?? []}
              onValueChange={(next) => onChange(leaf, next)}
              noneLabel={tc("default")}
              disabled={disabled}
            />
          );
        } else if (kind === "interface") {
          control = (
            <InterfaceSelect
              id={id}
              value={value}
              onValueChange={(next) => onChange(leaf, next)}
              noneOption={{ label: tc("none"), value: "" }}
              disabled={disabled}
            />
          );
        } else if (kind === "nameOrNumber" && range) {
          control = (
            <>
              <Input
                id={id}
                list={`${id}-names`}
                value={value}
                onChange={(e) => onChange(leaf, e.target.value)}
                placeholder={t("placeholders.nameOrNumber", { min: range.min, max: range.max })}
                className="font-mono"
                disabled={disabled}
              />
              <datalist id={`${id}-names`}>
                {(qosNameList(leaf, capabilities) ?? []).map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </>
          );
        } else if (kind === "number" && range) {
          control = (
            <Input
              id={id}
              type="number"
              inputMode="numeric"
              min={range.min}
              max={range.max}
              value={value}
              onChange={(e) => onChange(leaf, e.target.value)}
              placeholder={t("placeholders.range", { min: range.min, max: range.max })}
              disabled={disabled}
            />
          );
        } else {
          control = (
            <Input
              id={id}
              value={value}
              onChange={(e) => onChange(leaf, e.target.value)}
              className={leaf === "description" ? "" : "font-mono"}
              disabled={disabled}
            />
          );
        }
        return (
          <div key={leaf} className="space-y-1">
            <Label htmlFor={id} className="text-xs font-medium">
              {leafLabel(leaf)}
            </Label>
            {control}
          </div>
        );
      })}
    </div>
  );
}

/** A save check or device error, kept with its line breaks. */
export function QoSErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
      <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
      <span className="whitespace-pre-wrap">{message}</span>
    </div>
  );
}

/** Sets or clears one leaf of a value map (blank clears). */
export function withLeaf(values: QoSLeafValues, leaf: string, value: string): QoSLeafValues {
  const next = { ...values };
  if (value === "") delete next[leaf];
  else next[leaf] = value;
  return next;
}
