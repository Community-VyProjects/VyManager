"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Plus, X } from "lucide-react";

interface Props {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  hint?: string;
  /** "password" hides a secret while it is typed and keeps it out of the browser's autofill. */
  type?: "text" | "number" | "password";
  /** Bounds of a numeric add box (the lab val_help range). */
  min?: number;
  max?: number;
  /** Rewrites a typed value before it is added, so the chip shows what is saved. */
  normalize?: (value: string) => string;
  /** Optional fixed options offered as datalist suggestions. */
  suggestions?: string[];
  /** Id of the add box; generated when omitted. */
  id?: string;
  /** Controlled add-box text, so a caller can merge text typed but not added on save. */
  draft?: string;
  onDraftChange?: (draft: string) => void;
  /** Accessible names of the icon-only add and remove buttons; default to the common add/remove names. */
  addLabel?: string;
  removeLabel?: (value: string) => string;
  /** The text a chip shows in place of its value (a secret is shown by its position). */
  chipText?: (value: string, index: number) => string;
  disabled?: boolean;
}

/** Reusable editor for a VyOS multi-value list rendered as removable chips. */
export function MultiValueInput({
  label,
  values,
  onChange,
  placeholder,
  hint,
  type = "text",
  min,
  max,
  normalize,
  suggestions,
  id,
  draft: controlledDraft,
  onDraftChange,
  addLabel,
  removeLabel,
  chipText,
  disabled = false,
}: Props) {
  const tc = useTranslations("common");
  const autoId = useId();
  const inputId = id ?? autoId;
  const [localDraft, setLocalDraft] = useState("");
  const draft = controlledDraft ?? localDraft;
  const setDraft = (next: string) => {
    if (onDraftChange) onDraftChange(next);
    else setLocalDraft(next);
  };
  // The add-box id is unique per form; the label is not (rows of one list repeat it).
  const listId = suggestions ? `${inputId}-options` : undefined;

  const add = () => {
    const v = normalize ? normalize(draft.trim()) : draft.trim();
    if (!v || values.includes(v)) {
      setDraft("");
      return;
    }
    onChange([...values, v]);
    setDraft("");
  };

  const remove = (value: string) => onChange(values.filter((v) => v !== value));

  return (
    <div className="space-y-2">
      <Label htmlFor={inputId}>{label}</Label>
      {values.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {values.map((v, index) => (
            <Badge key={v} variant="secondary" className="font-mono gap-1 pr-1">
              {chipText ? chipText(v, index) : v}
              <button
                type="button"
                onClick={() => remove(v)}
                className="ml-1 hover:text-destructive"
                aria-label={removeLabel ? removeLabel(v) : tc("removeValue", { value: v })}
                disabled={disabled}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Input
          id={inputId}
          value={draft}
          type={type}
          autoComplete={type === "password" ? "new-password" : undefined}
          min={min}
          max={max}
          list={listId}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder}
          className="flex-1 font-mono"
          disabled={disabled}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        {listId && suggestions && (
          <datalist id={listId}>
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        )}
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={add}
          disabled={disabled || !draft.trim()}
          aria-label={addLabel ?? tc("addValue", { label })}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
