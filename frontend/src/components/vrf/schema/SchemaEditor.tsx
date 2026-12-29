"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { vrfService } from "@/lib/api/vrf";
import {
  buildSchemaOps,
  initialSchemaValue,
  schemaCreateOps,
  schemaFieldKey,
  schemaDescriptionProblem,
  schemaNumberProblem,
  schemaValuesWithDrafts,
  type SchemaRaw,
  type SchemaValue,
} from "@/lib/api/vrf-schema-save-ops";
import type { VrfDhcpValues } from "@/lib/api/vrf";
import { caughtMessage } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import { usePickLists } from "@/hooks/usePickLists";
import { FieldSpec, SectionSpec } from "./types";
import { useSchemaText } from "./useSchemaText";

const PICKS = ["pki"] as const;

interface SchemaEditorProps<K extends string> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  vrfName: string;
  sections: SectionSpec<K>[];
  /** The served bounds the number fields name. */
  ranges: Record<K, NumberRange>;
  /** The served value lists the `valuesKey` fields offer. */
  valueLists?: VrfDhcpValues;
  rawConfig: SchemaRaw;
  /** Extra path args inserted between the VRF name and the value (e.g. a neighbor). */
  contextArgs?: string[];
  /** Set for an entity the device does not have yet: the save creates it first. */
  createOp?: string;
  /** Names a `clientClass` field picks from. */
  clientClasses?: string[];
  canWrite: boolean;
  onSaved: () => void;
  /** Message scope for field labels: the protocol (e.g. "dhcp") or an entity group scope. */
  scope?: string;
}

export function SchemaEditor<K extends string>({
  open,
  onOpenChange,
  title,
  vrfName,
  sections,
  ranges,
  valueLists,
  rawConfig,
  contextArgs = [],
  createOp,
  clientClasses = [],
  canWrite,
  onSaved,
  scope,
}: SchemaEditorProps<K>) {
  const tc = useTranslations("common");
  const st = useSchemaText();
  const loadedValues = () =>
    Object.fromEntries(
      sections.flatMap((s) => s.fields).map((f) => [schemaFieldKey(f), initialSchemaValue(f, rawConfig)]),
    ) as Record<string, SchemaValue>;

  // What the dialog opened with: the save is a diff against it, so a reload that lands while the
  // dialog is open does not turn someone else's change into one of this form's.
  const [initial, setInitial] = useState<Record<string, SchemaValue>>(loadedValues);
  const [values, setValues] = useState<Record<string, SchemaValue>>(initial);
  // The add-box text of each list field, by field key.
  const [pending, setPending] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Re-seed when the dialog opens or closes, or shows another VRF; a new raw config alone does not.
  const seedKey = `${vrfName}:${open}`;
  const [lastSeed, setLastSeed] = useState(seedKey);
  if (seedKey !== lastSeed) {
    const loaded = loadedValues();
    setLastSeed(seedKey);
    setInitial(loaded);
    setValues(loaded);
    setPending({});
    setError(null);
  }

  const prefix = [vrfName, ...contextArgs];
  const allFields = sections.flatMap((s) => s.fields);
  const { lists: { pki }, error: pkiError } = usePickLists(PICKS, open && allFields.some((f) => f.pki));

  const handleSave = async () => {
    const badNumber = schemaNumberProblem(allFields, values, ranges);
    if (badNumber) {
      setError(tc(badNumber.problem, { field: st.field(scope, badNumber.field), ...badNumber.params }));
      return;
    }
    const badDescription = schemaDescriptionProblem(allFields, values);
    if (badDescription) {
      setError(tc(badDescription.problem, badDescription.params));
      return;
    }
    const ops = [
      ...schemaCreateOps(createOp, prefix),
      ...buildSchemaOps(allFields, prefix, initial, schemaValuesWithDrafts(allFields, values, pending)),
    ];
    if (ops.length === 0) {
      onOpenChange(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await vrfService.batchConfigure(ops);
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setSaving(false);
    }
  };

  // A close (Esc, overlay) mid-save would drop a failed save's error.
  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const setField = (op: string, val: SchemaValue) =>
    setValues((prev) => ({ ...prev, [op]: val }));

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto pr-4">
          <div className="space-y-6">
            {sections.map((section) => (
              <div key={section.title} className="space-y-3">
                <h4 className="text-sm font-semibold">{st.section(section)}</h4>
                <div className="grid grid-cols-2 gap-4">
                  {section.fields.map((field) => (
                    <FieldControl
                      key={schemaFieldKey(field)}
                      field={field}
                      range={field.type === "number" ? ranges[field.rangeKey] : null}
                      scope={scope}
                      names={field.valuesKey ? valueLists?.[field.valuesKey] : field.pki ? pki[field.pki] : field.clientClass ? clientClasses : undefined}
                      value={values[schemaFieldKey(field)]}
                      disabled={!canWrite || saving}
                      onChange={(v) => setField(schemaFieldKey(field), v)}
                      pending={pending[schemaFieldKey(field)] ?? ""}
                      onPendingChange={(text) => setPending((prev) => ({ ...prev, [schemaFieldKey(field)]: text }))}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <FormErrorLine message={pkiError} />
        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSave} disabled={!canWrite || saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FieldControl({
  field,
  range,
  scope,
  names,
  value,
  disabled,
  onChange,
  pending,
  onPendingChange,
}: {
  field: FieldSpec<string>;
  /** The bounds of a `number` field. */
  range: NumberRange | null;
  scope?: string;
  /** The configured objects or served values the field picks from. */
  names?: string[];
  value: SchemaValue;
  disabled: boolean;
  onChange: (v: SchemaValue) => void;
  /** The add-box text of a list field. */
  pending: string;
  onPendingChange: (text: string) => void;
}) {
  const t = useTranslations("vrfProtocols");
  const tc = useTranslations("common");
  const locale = useLocale();
  const st = useSchemaText();
  const id = useId();
  const label = st.field(scope, field);

  if (field.type === "list") {
    return (
      <div className="col-span-2">
        <MultiValueInput
          id={id}
          label={label}
          values={(value as string[]) || []}
          onChange={onChange}
          draft={pending}
          onDraftChange={onPendingChange}
          disabled={disabled}
          placeholder={t("schemaEditor.addListItem", {
            // Lower-casing only suits English labels.
            label: locale.startsWith("en") ? label.toLowerCase() : label,
          })}
        />
      </div>
    );
  }

  if ((field.type === "text" || field.type === "select") && names) {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id} className="text-xs">{label}</Label>
        <NamedListSelect
          id={id}
          value={(value as string) || ""}
          names={names}
          disabled={disabled}
          onValueChange={onChange}
        />
      </div>
    );
  }

  if (field.type === "text" && field.interface) {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id} className="text-xs">{label}</Label>
        <InterfaceSelect
          id={id}
          value={(value as string) || ""}
          disabled={disabled}
          onValueChange={onChange}
          noneOption={{ label: tc("none"), value: "" }}
        />
      </div>
    );
  }

  if (field.type === "toggle") {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border p-3 col-span-1">
        <Label htmlFor={id} className="text-sm font-normal">{label}</Label>
        <Checkbox
          id={id}
          checked={Boolean(value)}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(checked === true)}
        />
      </div>
    );
  }

  if (field.type === "select") {
    const options = field.options ?? [];
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id} className="text-xs">{label}</Label>
        <NamedListSelect
          id={id}
          value={(value as string) || ""}
          names={options.map((o) => o.value)}
          labels={Object.fromEntries(options.map((o) => [o.value, st.option(o)]))}
          disabled={disabled}
          onValueChange={onChange}
        />
      </div>
    );
  }

  if (field.type === "number" || field.type === "signed") {
    return (
      <NumberField
        id={id}
        label={label}
        value={(value as string) || ""}
        onChange={onChange}
        range={range}
        signed={field.type === "signed"}
        disabled={disabled}
        className="space-y-1.5"
        labelClassName="text-xs"
      />
    );
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Input
        id={id}
        value={(value as string) || ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
