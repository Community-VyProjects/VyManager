"use client";

import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Plus, X } from "lucide-react";
import { replaceAt } from "@/lib/replace-at";

interface Props<R> {
  title: string;
  rows: R[];
  onChange: (rows: R[]) => void;
  newRow: () => R;
  addLabel: string;
  /** Names the remove button of a row: one text for all, or one that tells them apart. */
  removeLabel: string | ((row: R, index: number) => string);
  disabled?: boolean;
  /**
   * Renders one row's fields; `update` patches that row. `added` is true for a row the
   * user added with the Add button in this session, false for a loaded row.
   */
  children: (row: R, index: number, update: (patch: Partial<R>) => void, added: boolean) => ReactNode;
}

let lastRowId = 0;
const nextRowId = () => ++lastRowId;

/**
 * Editor for a list of named entries (devices, headers, volumes, ...). Each row
 * gets an id when it is loaded or added, never from the editable name, so a
 * stateful child stays with its row when an earlier row is removed and typing
 * a name keeps focus. The save check rejects blank and duplicate names.
 */
export function RowList<R>({ title, rows, onChange, newRow, addLabel, removeLabel, disabled, children }: Props<R>) {
  const titleId = useId();
  const [ids, setIds] = useState<number[]>(() => rows.map(() => nextRowId()));
  const [addedIds, setAddedIds] = useState<ReadonlySet<number>>(() => new Set());
  // Rows replaced from outside: give any new ones an id.
  if (ids.length !== rows.length) {
    setIds(rows.map((_, i) => ids[i] ?? nextRowId()));
  }

  const update = (index: number) => (patch: Partial<R>) =>
    onChange(replaceAt(rows, index, patch));
  const remove = (index: number) => {
    setIds(ids.filter((_, i) => i !== index));
    onChange(rows.filter((_, i) => i !== index));
  };
  const add = () => {
    const id = nextRowId();
    setIds([...ids, id]);
    setAddedIds(new Set(addedIds).add(id));
    onChange([...rows, newRow()]);
  };

  const nameOf = (row: R, index: number) => (typeof removeLabel === "string" ? removeLabel : removeLabel(row, index));

  return (
    <div role="group" aria-labelledby={titleId} className="space-y-3">
      <p id={titleId} className="text-sm font-semibold">{title}</p>
      {rows.map((row, index) => (
        <div key={ids[index] ?? `new-${index}`} className="flex items-start gap-2 rounded-md border p-2">
          <div className="flex-1 grid grid-cols-2 gap-2">
            {children(row, index, update(index), ids[index] !== undefined && addedIds.has(ids[index]))}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            aria-label={nameOf(row, index)}
            title={nameOf(row, index)}
            disabled={disabled}
            onClick={() => remove(index)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={add}>
        <Plus className="h-4 w-4 mr-1" />
        {addLabel}
      </Button>
    </div>
  );
}
