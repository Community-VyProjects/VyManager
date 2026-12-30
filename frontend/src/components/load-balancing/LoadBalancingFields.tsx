"use client";

/** What the HAProxy and WAN dialogs share: a flag, a folded section and a list of rows. */

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** A valueless leaf. */
export function FlagField({ id, label, checked, onChange, disabled }: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(next) => onChange(next === true)} />
      <Label htmlFor={id} className="cursor-pointer font-normal">{label}</Label>
    </div>
  );
}

/** The leaves few setups need, folded away unless `open`. */
export function FoldedSection({ title, open, onOpenChange, children }: {
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger className="flex w-full items-center justify-between py-1 text-sm font-semibold hover:text-foreground text-muted-foreground transition-colors">
        {title}
        <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-5 pt-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** The heading and add button over a list of rows, and the remove button of each. */
export function RowList({ id, title, addLabel, count, renderRow, removeLabel, onAdd, onRemove, disabled }: {
  id: string;
  title: string;
  addLabel: string;
  count: number;
  renderRow: (index: number) => ReactNode;
  removeLabel: (index: number) => string;
  onAdd: () => void;
  onRemove: (index: number) => void;
  disabled: boolean;
}) {
  return (
    <div role="group" aria-labelledby={`${id}-label`} className="space-y-3">
      <div className="flex items-center justify-between">
        <p id={`${id}-label`} className="text-sm font-medium leading-none">{title}</p>
        <Button type="button" variant="outline" size="sm" onClick={onAdd} disabled={disabled}>
          <Plus className="h-3.5 w-3.5 mr-1" /> {addLabel}
        </Button>
      </div>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          {renderRow(index)}
          <Button
            type="button" variant="ghost" size="icon"
            className="text-destructive hover:text-destructive"
            onClick={() => onRemove(index)}
            disabled={disabled}
            aria-label={removeLabel(index)}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
    </div>
  );
}

export function replaceAt<T>(rows: T[], index: number, change: Partial<T>): T[] {
  return rows.map((row, i) => (i === index ? { ...row, ...change } : row));
}
