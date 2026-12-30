"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import type { QoSCapabilities, QoSLeafTable } from "@/lib/api/qos";
import { qosNameList, qosValueList, type QoSLeafValues, type QoSProblem } from "@/lib/api/qos-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import { qosFieldKind, qosLeafLabelKey, qosTypeLabelKey } from "./qos-form";

/** Translated leaf labels, policy type names and save-check messages. */
export function useQoSText() {
  const t = useTranslations("qos");
  const tc = useTranslations("common");
  const leafLabel = (leaf: string): string => {
    const key = qosLeafLabelKey(leaf);
    if (key === null) return leaf;
    return key === "description" || key === "sourceAddress" ? tc(key) : t(`fields.${key}`);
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
            return t("classEditor.defaultClass");
          case "class":
          case "precedence":
            return t(`where.${w.kind}`, { id: w.id });
          default:
            return t(`where.${w.kind}`, { name: w.name });
        }
      })
      .join(" › ");
    if (isDescriptionProblem(problem.key)) return tc("rowError", { name: where, error: tc(problem.key, problem.values) });
    const field = problem.field ? leafLabel(problem.field) : "";
    if (problem.key === "leafRange") {
      return tc("rowError", { name: where, error: tc("rangeError", { field, ...problem.values }) });
    }
    return t(`problems.${problem.key}`, {
      ...problem.values,
      where,
      field,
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
          return (
            <NumberField
              key={leaf}
              id={id}
              className="space-y-1"
              labelClassName="text-xs font-medium"
              label={leafLabel(leaf)}
              value={value}
              onChange={(next) => onChange(leaf, next)}
              range={range}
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

/** Sets or clears one leaf of a value map (blank clears). */
export function withLeaf(values: QoSLeafValues, leaf: string, value: string): QoSLeafValues {
  const next = { ...values };
  if (value === "") delete next[leaf];
  else next[leaf] = value;
  return next;
}
