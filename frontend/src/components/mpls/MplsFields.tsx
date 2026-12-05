"use client";

import { useTranslations } from "next-intl";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { NumericRange } from "@/lib/api/mpls";

/** A numeric leaf: bounds from capabilities, blank is unset. */
export function MplsNumberField({
  id,
  label,
  value,
  onChange,
  range,
  placeholder,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  range: NumericRange;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={range.min}
        max={range.max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
      />
    </div>
  );
}

/** A save check or device error, kept with its line breaks. */
export function MplsErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
      <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
      <p className="text-sm text-destructive whitespace-pre-wrap">{message}</p>
    </div>
  );
}

/** Save/Cancel under an inline Edit section, with its error line. */
export function MplsEditFooter({
  message,
  saving,
  canSave,
  onSave,
  onCancel,
}: {
  message: string | null;
  saving: boolean;
  canSave: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const tc = useTranslations("common");
  return (
    <div className="space-y-3">
      <MplsErrorLine message={message} />
      <div className="flex gap-2">
        <Button size="sm" onClick={onSave} disabled={saving || !canSave}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {saving ? tc("saving") : tc("save")}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel} disabled={saving}>
          {tc("cancel")}
        </Button>
      </div>
    </div>
  );
}
