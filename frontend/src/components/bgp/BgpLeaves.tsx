"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NumberField } from "@/components/ui/number-field";
import { Plus, Trash2 } from "lucide-react";
import type { NumberRange } from "@/lib/validators/number-range";
import type { BgpDistancePrefixRow } from "@/lib/api/bgp-save-ops";

/** The loaded value of a leaf while its section is not edited, or "not set" (`unset`: the device default). */
export function LeafValue({ label, value, unset }: { label: string; value: string; unset?: string }) {
  const tc = useTranslations("common");
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium">{label}</p>
      <p className="text-sm font-mono p-2 bg-muted rounded-md">
        {value || <span className="text-muted-foreground">{unset ?? tc("notSet")}</span>}
      </p>
    </div>
  );
}

interface TextLeafProps {
  id: string;
  label: string;
  value: string;
  editing: boolean;
  /** The served bounds of a numeric leaf: it renders the shared number field. */
  range?: NumberRange;
  placeholder?: string;
  /** What the read-only view shows for an unset leaf (default: "not set"). */
  unset?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

/** A text or numeric leaf of a section: an input while editing, else the loaded value. */
export function TextLeaf({ id, label, value, editing, range, placeholder, unset, disabled, onChange }: TextLeafProps) {
  if (!editing) return <LeafValue label={label} value={value} unset={unset} />;
  if (range) {
    return (
      <NumberField
        id={id}
        label={label}
        value={value}
        onChange={onChange}
        range={range}
        placeholder={placeholder}
        disabled={disabled}
        className="space-y-1"
        labelClassName="text-xs"
        inputClassName="h-9"
        mono
      />
    );
  }
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className="h-9 font-mono"
      />
    </div>
  );
}

interface ListLeafProps {
  id: string;
  label: string;
  values: string[];
  editing: boolean;
  disabled: boolean;
  /** Text typed in the add box and not added yet; the save merges it. */
  draft: string;
  onDraftChange: (draft: string) => void;
  onChange: (values: string[]) => void;
}

/** A list of route targets: the chip editor while editing, else its values. */
export function ListLeaf({ id, label, values, editing, disabled, draft, onDraftChange, onChange }: ListLeafProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  if (!editing) return <LeafValue label={label} value={values.join(t("listSeparator"))} />;
  return (
    <MultiValueInput
      id={id}
      label={label}
      values={values}
      onChange={onChange}
      draft={draft}
      onDraftChange={onDraftChange}
      placeholder={t("eg", { value: "65001:100" })}
      addLabel={tc("addValue", { label })}
      removeLabel={(value) => tc("removeValue", { value })}
      disabled={disabled}
    />
  );
}

interface DistancePrefixRowsProps {
  /** Element id prefix, unique per card. */
  idPrefix: string;
  rows: BgpDistancePrefixRow[];
  editing: boolean;
  disabled: boolean;
  /** The served distance bounds. */
  range: NumberRange;
  /** An example prefix of the rows' address family. */
  example: string;
  onChange: (rows: BgpDistancePrefixRow[]) => void;
}

/** The `distance prefix <p> distance <n>` rows of an address family or of `parameters`. */
export function BgpDistancePrefixRows({ idPrefix, rows, editing, disabled, range, example, onChange }: DistancePrefixRowsProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const setRow = (index: number, patch: Partial<BgpDistancePrefixRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{t("content.af.distancePrefixes")}</p>
      {rows.length === 0 && !editing && <p className="text-sm text-muted-foreground">{tc("notSet")}</p>}
      {rows.map((row, index) => (
        // Index keys: the prefix is editable, a name key would remount the row while typing.
        <div key={index} className="flex items-end gap-3">
          <div className="flex-1">
            <TextLeaf
              id={`${idPrefix}-${index}`}
              label={t("content.prefix")}
              value={row.prefix}
              editing={editing}
              disabled={disabled}
              placeholder={t("eg", { value: example })}
              onChange={(prefix) => setRow(index, { prefix })}
            />
          </div>
          <div className="w-[140px]">
            <TextLeaf
              id={`${idPrefix}-${index}-value`}
              label={t("content.af.distanceValue")}
              value={row.distance}
              editing={editing}
              disabled={disabled}
              range={range}
              onChange={(distance) => setRow(index, { distance })}
            />
          </div>
          {editing && (
            <Button
              type="button"
              aria-label={tc("removeValue", { value: row.prefix || t("content.prefix") })}
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-destructive hover:text-destructive"
              disabled={disabled}
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      ))}
      {editing && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => onChange([...rows, { prefix: "", distance: "" }])}
        >
          <Plus className="h-4 w-4 mr-1" />
          {t("content.af.addDistancePrefix")}
        </Button>
      )}
    </div>
  );
}
