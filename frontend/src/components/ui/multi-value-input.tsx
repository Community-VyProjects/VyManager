"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Plus, X } from "lucide-react";
import { withDraftValue } from "@/lib/multi-value-drafts";
import { OptionalText } from "@/components/ui/optional-text";

interface Props {
  label: string;
  /** Says on the label that the list may stay empty. */
  optional?: boolean;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  hint?: string;
  /** "password" hides a secret while it is typed and keeps it out of the browser's autofill. */
  type?: "text" | "password";
  /** A list of whole numbers: the numeric keypad. The text stays as typed; the save check refuses a bad value. */
  numeric?: boolean;
  /** Rewrites a typed value before it is added, so the chip shows what is saved. */
  normalize?: (value: string) => string;
  /** Optional fixed options offered as datalist suggestions. */
  suggestions?: string[];
  /** Id of the add box; generated when omitted. */
  id?: string;
  /**
   * The add-box text, held by the caller: text typed but not added is merged on save with
   * `withDraftValue`, so it is never dropped.
   *
   * An add calls `onChange` and then `onDraftChange("")` in one event. A caller whose two handlers
   * write the same state must update it from the previous state (`setX((prev) => ...)`), not from
   * the values of this render, or the second write undoes the first and the new chip is lost.
   */
  draft: string;
  onDraftChange: (draft: string) => void;
  /**
   * The compare key of a list whose values have more than one spelling (an IPv6 address, a
   * padded number): the same key the caller's save merge passes to `withDraftValue`, so the
   * add button refuses what the save would not add.
   */
  compareKey?: (value: string) => string;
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
  optional,
  values,
  onChange,
  placeholder,
  hint,
  type = "text",
  numeric,
  normalize,
  suggestions,
  id,
  draft,
  onDraftChange,
  compareKey,
  addLabel,
  removeLabel,
  chipText,
  disabled = false,
}: Props) {
  const tc = useTranslations("common");
  const autoId = useId();
  const inputId = id ?? autoId;
  // The add-box id is unique per form; the label is not (rows of one list repeat it).
  const listId = suggestions ? `${inputId}-options` : undefined;

  const add = () => {
    const v = normalize ? normalize(draft.trim()) : draft.trim();
    // The save-time merge decides: a blank or already listed value is not added.
    const next = withDraftValue(values, v, compareKey);
    if (next !== values) onChange(next);
    onDraftChange("");
  };

  const remove = (value: string) => onChange(values.filter((v) => v !== value));

  return (
    <div className="space-y-2">
      <Label htmlFor={inputId}>{optional ? <OptionalText label={label} /> : label}</Label>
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
          inputMode={numeric ? "numeric" : undefined}
          list={listId}
          onChange={(e) => onDraftChange(e.target.value)}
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
