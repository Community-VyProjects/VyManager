"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CheckField, TextField } from "@/components/network/EthernetSubInterfaceFields";
import { CountrySelect } from "@/components/firewall/CountrySelect";
import {
  DAYS_RANGE,
  KEY_SIZES,
  type GenerateKeyForm,
  type GenerateSubjectForm,
  type KeyType,
  type X509DefaultsForm,
} from "@/lib/api/pki-save-ops";

interface KeySizeSelectProps {
  id: string;
  label: string;
  keyType: KeyType;
  value: string;
  onChange: (value: string) => void;
  saving: boolean;
}

export function KeySizeSelect({ id, label, keyType, value, onChange, saving }: KeySizeSelectProps) {
  const t = useTranslations("pki");
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={saving}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {KEY_SIZES[keyType].map((size) => (
            <SelectItem key={size} value={size}>
              {keyType === "rsa" ? t("shared.bits", { size }) : `${size} (P-${size})`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

interface GenerateKeyFieldsProps {
  idPrefix: string;
  form: GenerateKeyForm;
  onChange: (form: GenerateKeyForm) => void;
  saving: boolean;
}

/** Type, size and encryption of a key the backend generates. */
export function GenerateKeyFields({ idPrefix, form, onChange, saving }: GenerateKeyFieldsProps) {
  const t = useTranslations("pki");
  const changeType = (keyType: KeyType) => onChange({ ...form, keyType, keySize: KEY_SIZES[keyType][0] });
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-keytype`}>{t("shared.keyType")}</Label>
          <Select value={form.keyType} onValueChange={(v) => changeType(v as KeyType)} disabled={saving}>
            <SelectTrigger id={`${idPrefix}-keytype`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="rsa">RSA</SelectItem>
              <SelectItem value="ec">{t("shared.ecLabel")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <KeySizeSelect
          id={`${idPrefix}-keysize`}
          label={t("shared.keySize")}
          keyType={form.keyType}
          value={form.keySize}
          onChange={(keySize) => onChange({ ...form, keySize })}
          saving={saving}
        />
      </div>

      <CheckField
        id={`${idPrefix}-encrypt`}
        label={t("shared.encryptPrivateKey")}
        checked={form.encryptKey}
        onChange={(encryptKey) => onChange({ ...form, encryptKey })}
      />
      {form.encryptKey && (
        <>
          <p className="rounded-lg bg-amber-500/10 border border-amber-500/20 p-3 text-xs text-amber-600">
            {t("shared.encryptKeyWarning")}
          </p>
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-passphrase`}>{t("shared.passphrase")}</Label>
            <Input
              id={`${idPrefix}-passphrase`}
              type="password"
              autoComplete="new-password"
              value={form.passphrase}
              onChange={(e) => onChange({ ...form, passphrase: e.target.value })}
            />
          </div>
        </>
      )}
    </>
  );
}

interface NameFieldsProps {
  idPrefix: string;
  form: X509DefaultsForm;
  onChange: (patch: Partial<X509DefaultsForm>) => void;
  saving: boolean;
}

/** Country, state, locality and organization: of the x509 defaults and of a generated subject. */
export function DistinguishedNameFields({ idPrefix, form, onChange, saving }: NameFieldsProps) {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  return (
    <div className="grid grid-cols-2 gap-3">
      <CountrySelect
        id={`${idPrefix}-country`}
        label={t("shared.country")}
        value={form.country}
        onChange={(country) => onChange({ country })}
        noneLabel={tc("none")}
        disabled={saving}
      />
      <TextField
        id={`${idPrefix}-state`}
        label={t("shared.state")}
        value={form.state}
        onChange={(state) => onChange({ state })}
        placeholder={t("shared.eg", { value: "California" })}
      />
      <TextField
        id={`${idPrefix}-locality`}
        label={t("shared.locality")}
        value={form.locality}
        onChange={(locality) => onChange({ locality })}
        placeholder={t("shared.eg", { value: "San Francisco" })}
      />
      <TextField
        id={`${idPrefix}-org`}
        label={t("shared.organization")}
        value={form.organization}
        onChange={(organization) => onChange({ organization })}
        placeholder={t("shared.eg", { value: t("shared.organizationExample") })}
      />
    </div>
  );
}

interface SubjectFieldsProps {
  idPrefix: string;
  form: GenerateSubjectForm;
  onChange: (form: GenerateSubjectForm) => void;
  commonNameExample: string;
  saving: boolean;
}

/** The subject and lifetime of a certificate the backend generates. */
export function SubjectFields({ idPrefix, form, onChange, commonNameExample, saving }: SubjectFieldsProps) {
  const t = useTranslations("pki");
  return (
    <>
      <TextField
        id={`${idPrefix}-cn`}
        label={t("shared.commonName")}
        value={form.commonName}
        onChange={(commonName) => onChange({ ...form, commonName })}
        placeholder={t("shared.eg", { value: commonNameExample })}
      />
      <DistinguishedNameFields
        idPrefix={idPrefix}
        form={form}
        onChange={(patch) => onChange({ ...form, ...patch })}
        saving={saving}
      />
      <NumberField
        id={`${idPrefix}-days`}
        label={t("shared.validityDays")}
        value={form.days}
        onChange={(days) => onChange({ ...form, days })}
        range={DAYS_RANGE}
      />
    </>
  );
}
