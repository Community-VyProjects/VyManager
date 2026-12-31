"use client";

import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { StoredValue } from "@/lib/api/pki-save-ops";
import { CheckField } from "@/components/network/EthernetSubInterfaceFields";

interface PKIStoredValueFieldProps {
  id: string;
  label: string;
  value: StoredValue;
  onChange: (value: StoredValue) => void;
  /** The item already holds this value on the router. */
  stored: boolean;
  /** The form of the value to paste, shown while none is stored. */
  placeholder: string;
  rows?: number;
}

/**
 * A certificate, key, DH parameters or shared secret. The dialog never shows a stored one: empty
 * keeps it, typed text replaces it, and the remove box deletes it.
 */
export function PKIStoredValueField({
  id,
  label,
  value,
  onChange,
  stored,
  placeholder,
  rows = 4,
}: PKIStoredValueFieldProps) {
  const t = useTranslations("pki");
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={value.text}
        onChange={(e) => onChange({ ...value, text: e.target.value })}
        placeholder={stored ? t("shared.leaveEmpty") : placeholder}
        className="font-mono text-xs"
        rows={rows}
        disabled={value.remove}
        autoComplete="off"
      />
      {stored && (
        <CheckField
          id={`${id}-remove`}
          label={t("shared.removeStoredValue", { label })}
          checked={value.remove}
          onChange={(remove) => onChange({ text: "", remove })}
        />
      )}
    </div>
  );
}
