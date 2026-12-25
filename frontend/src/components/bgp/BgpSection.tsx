"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Pencil, Save, X } from "lucide-react";
import type { NumberRange } from "@/lib/validators/number-range";
import { caughtMessage } from "@/lib/api-error";

/** Edit / Cancel / Save state of a card whose changes wait for its Save. */
export function useBgpSection<F>(failedText: string) {
  const [form, setForm] = useState<F | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** `problem` is the save check's text; `run` throws on a refused commit. */
  const save = async (problem: string | null, run: () => Promise<unknown>, onSaved: () => Promise<void>) => {
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await run();
      await onSaved();
      setForm(null);
    } catch (err) {
      setError(caughtMessage(err, failedText));
    } finally {
      setSaving(false);
    }
  };
  return {
    form,
    editing: form !== null,
    saving,
    error,
    start: (initial: F) => {
      setError(null);
      setForm(initial);
    },
    cancel: () => {
      setError(null);
      setForm(null);
    },
    update: (patch: Partial<F>) => setForm((prev) => (prev ? { ...prev, ...patch } : prev)),
    save,
  };
}

export function SectionHeader({
  title,
  help,
  canEdit,
  editing,
  saving,
  onEdit,
  onCancel,
  onSave,
}: {
  title: string;
  help?: string;
  canEdit: boolean;
  editing: boolean;
  saving: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const tc = useTranslations("common");
  return (
    <div className="flex items-start justify-between gap-4 mb-4">
      <div>
        <h3 className="text-sm font-medium">{title}</h3>
        {help && <p className="text-xs text-muted-foreground mt-1">{help}</p>}
      </div>
      {canEdit && (
        !editing ? (
          <Button size="sm" variant="outline" onClick={onEdit}>
            <Pencil className="h-4 w-4 mr-2" />
            {tc("edit")}
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={onCancel} disabled={saving}>
              <X className="h-4 w-4 mr-2" />
              {tc("cancel")}
            </Button>
            <Button size="sm" onClick={onSave} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
              {tc("save")}
            </Button>
          </div>
        )
      )}
    </div>
  );
}

/**
 * A text leaf: an input while editing, else the loaded value or "not set".
 * A `range` leaf is typed as text (a number input reports "" for text it
 * cannot parse, which a save would read as a cleared leaf); its placeholder
 * shows the served bounds unless one is given.
 */
export function TextLeaf({
  id,
  label,
  value,
  editing,
  range,
  placeholder,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  editing: boolean;
  range?: NumberRange;
  placeholder?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const tc = useTranslations("common");
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      {editing ? (
        <Input
          id={id}
          inputMode={range ? "numeric" : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder ?? (range ? tc("rangePlaceholder", { ...range }) : undefined)}
          disabled={disabled}
          className="h-9 font-mono"
        />
      ) : (
        <p className="text-sm font-mono p-2 bg-muted rounded-md">
          {value || <span className="text-muted-foreground">{tc("notSet")}</span>}
        </p>
      )}
    </div>
  );
}
