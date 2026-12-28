"use client";

import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { PASSWORD_TYPES, type OpenfabricInterfaceDraft } from "@/lib/api/openfabric-save-ops";

interface InterfacePickProps {
  idPrefix: string;
  /** Read-only name: the interface is the tag id, so an edit cannot rename it. */
  isEdit: boolean;
  draft: Pick<OpenfabricInterfaceDraft, "name" | "ipv4" | "ipv6">;
  /** The interfaces a domain already uses, left out of the Add picker: one can be in one domain only. */
  usedInterfaces: string[];
  onChange: (patch: Partial<OpenfabricInterfaceDraft>) => void;
}

/** The interface picker and its address families, shared by the domain Add and the interface form. */
export function OpenfabricInterfacePick({
  idPrefix,
  isEdit,
  draft,
  usedInterfaces,
  onChange,
}: InterfacePickProps) {
  const t = useTranslations("openfabric");
  const tc = useTranslations("common");

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-name`}>{t("shared.interface")}</Label>
        {isEdit ? (
          <Input id={`${idPrefix}-name`} value={draft.name} disabled className="font-mono" />
        ) : (
          <InterfaceSelect
            id={`${idPrefix}-name`}
            value={draft.name}
            onValueChange={(name) => onChange({ name })}
            filter={(iface) => !usedInterfaces.includes(iface.name)}
            placeholder={tc("selectInterface")}
          />
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">{t("shared.addressFamily")}</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${idPrefix}-ipv4`}
              checked={draft.ipv4}
              onCheckedChange={(checked) => onChange({ ipv4: checked === true })}
            />
            <Label htmlFor={`${idPrefix}-ipv4`}>{t("shared.ipv4")}</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${idPrefix}-ipv6`}
              checked={draft.ipv6}
              onCheckedChange={(checked) => onChange({ ipv6: checked === true })}
            />
            <Label htmlFor={`${idPrefix}-ipv6`}>{t("shared.ipv6")}</Label>
          </div>
        </div>
      </div>
    </>
  );
}

interface PasswordFieldsProps {
  idPrefix: string;
  passwordType: string;
  password: string;
  onChange: (patch: { passwordType?: string; password?: string }) => void;
}

/** Password mode (none / md5 / plaintext) and its value; a stored password loads as the mask. */
export function OpenfabricPasswordFields({ idPrefix, passwordType, password, onChange }: PasswordFieldsProps) {
  const t = useTranslations("openfabric");
  const tc = useTranslations("common");
  const labels: Record<string, string> = { md5: t("shared.md5"), plaintext: t("shared.plaintext") };

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-password-type`}>{t("modal.passwordType")}</Label>
        <NamedListSelect
          id={`${idPrefix}-password-type`}
          value={passwordType}
          names={[...PASSWORD_TYPES]}
          labels={labels}
          onValueChange={(value) => onChange({ passwordType: value })}
        />
      </div>
      {passwordType && (
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-password`}>{tc("password")}</Label>
          <SecretInput
            id={`${idPrefix}-password`}
            value={password}
            onChange={(e) => onChange({ password: e.target.value })}
          />
        </div>
      )}
    </>
  );
}
