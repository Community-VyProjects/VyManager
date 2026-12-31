"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { Pencil, Save, X } from "lucide-react";
import type { NumberRange } from "@/lib/validators/number-range";

interface BgpRowLeafProps {
  /** Element id of the input, unique per row and leaf. */
  id: string;
  /** Names the input: the leaf and its row. */
  label: string;
  /** Names the edit button: the leaf and its row. */
  editLabel: string;
  /** The loaded value; empty shows a dash. */
  stored: string;
  /** The value being edited; null while the cell is not edited. */
  value: string | null;
  /** A number leaf with these bounds; without it the leaf picks one of `names`. */
  range?: NumberRange;
  names?: string[];
  canEdit: boolean;
  /** A commit or reload runs on the screen: every control waits. */
  busy: boolean;
  onEdit: () => void;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

/**
 * One value leaf of a configured table row (a network, a redistribute source,
 * an aggregate), edited in its cell: the loaded value with an edit button,
 * or the input with Save and Cancel. A cleared value deletes the leaf.
 */
export function BgpRowLeaf({ id, label, editLabel, stored, value, range, names, canEdit, busy, onEdit, onChange, onSave, onCancel }: BgpRowLeafProps) {
  const tc = useTranslations("common");
  if (value === null) {
    return (
      <div className={`flex items-center gap-1${range ? " font-mono" : ""}`}>
        {stored || <span className="text-muted-foreground">—</span>}
        {canEdit && (
          <Button aria-label={editLabel} variant="ghost" size="icon" className="h-8 w-8" disabled={busy} onClick={onEdit}>
            <Pencil className="h-4 w-4" />
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1">
      {range ? (
        <NumberField
          id={id}
          label={label}
          value={value}
          onChange={onChange}
          range={range}
          disabled={busy}
          labelClassName="sr-only"
          inputClassName="h-8 w-[110px]"
        />
      ) : (
        <div className="w-[180px]">
          <Label htmlFor={id} className="sr-only">{label}</Label>
          <NamedListSelect id={id} value={value} names={names ?? []} disabled={busy} onValueChange={onChange} />
        </div>
      )}
      <Button aria-label={tc("save")} variant="ghost" size="icon" className="h-8 w-8" disabled={busy} onClick={onSave}>
        <Save className="h-4 w-4" />
      </Button>
      <Button aria-label={tc("cancel")} variant="ghost" size="icon" className="h-8 w-8" disabled={busy} onClick={onCancel}>
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
