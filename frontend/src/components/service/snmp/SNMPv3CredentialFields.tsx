"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { NamedListSelect } from "@/components/ui/named-list-select";
import {
  SECRET_MODES,
  type CredentialDraft,
  type SecretDraft,
  type SecretMode,
} from "@/lib/api/snmp-save-ops";

interface SecretFieldProps {
  id: string;
  label: string;
  value: SecretDraft;
  onChange: (value: SecretDraft) => void;
  /** A password is stored: blank keeps it. */
  stored: boolean;
  /** `v3.password_min_length` from capabilities. */
  minLength: number;
  /** While a save runs: the Radix radio group is not stopped by a disabled fieldset. */
  disabled?: boolean;
}

/** One SNMPv3 password: plaintext or encrypted (hex key), never shown back. */
export function SNMPSecretField({ id, label, value, onChange, stored, minLength, disabled = false }: SecretFieldProps) {
  const t = useTranslations("snmp");
  const modeLabels: Record<SecretMode, string> = {
    plaintext: t("credential.plaintext"),
    encrypted: t("credential.encrypted"),
  };
  const placeholder = stored
    ? t("credential.keepCurrent")
    : value.mode === "plaintext"
      ? t("credential.passwordPlaceholder", { min: minLength })
      : t("credential.hexKeyPlaceholder");
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor={id}>{label}</Label>
        <RadioGroup
          value={value.mode}
          onValueChange={(mode) => onChange({ ...value, mode: mode as SecretMode })}
          className="flex gap-4"
          aria-label={t("credential.passwordFormat")}
          disabled={disabled}
        >
          {SECRET_MODES.map((mode) => (
            <div key={mode} className="flex items-center gap-1.5">
              <RadioGroupItem value={mode} id={`${id}-${mode}`} />
              <Label htmlFor={`${id}-${mode}`} className="font-normal cursor-pointer text-xs">
                {modeLabels[mode]}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </div>
      <Input
        id={id}
        type="password"
        autoComplete="new-password"
        value={value.value}
        onChange={(e) => onChange({ ...value, value: e.target.value })}
        placeholder={placeholder}
        className={value.mode === "encrypted" ? "font-mono" : ""}
        disabled={disabled}
      />
    </div>
  );
}

interface CredentialFieldsProps {
  idPrefix: string;
  title: string;
  /** The capability value list for `type`. */
  types: string[];
  /** The lab default shown for an unset `type`. */
  defaultType: string;
  value: CredentialDraft;
  onChange: (value: CredentialDraft) => void;
  /** A password is stored: blank keeps it. */
  stored: boolean;
  minLength: number;
  /** While a save runs: the Radix pickers are not stopped by a disabled fieldset. */
  disabled?: boolean;
}

/** `auth` or `privacy` of an SNMPv3 user or trap target: the type and one password. */
export function SNMPv3CredentialFields({
  idPrefix,
  title,
  types,
  defaultType,
  value,
  onChange,
  stored,
  minLength,
  disabled = false,
}: CredentialFieldsProps) {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const labels = Object.fromEntries(types.map((type) => [type, type.toUpperCase()]));
  return (
    <fieldset className="space-y-3 rounded-md border border-border p-3">
      <legend className="px-1 text-sm font-medium">{title}</legend>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-type`}>{t("content.type")}</Label>
        <NamedListSelect
          id={`${idPrefix}-type`}
          value={value.type}
          names={types}
          labels={labels}
          onValueChange={(type) => onChange({ ...value, type })}
          noneLabel={t("general.defaultValue", { value: defaultType.toUpperCase() })}
          disabled={disabled}
        />
      </div>
      <SNMPSecretField
        id={`${idPrefix}-password`}
        label={value.secret.mode === "plaintext" ? tc("password") : t("credential.encryptedKey")}
        value={value.secret}
        onChange={(secret) => onChange({ ...value, secret })}
        stored={stored}
        minLength={minLength}
        disabled={disabled}
      />
    </fieldset>
  );
}
