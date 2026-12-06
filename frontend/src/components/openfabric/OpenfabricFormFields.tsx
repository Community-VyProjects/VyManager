"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { showService, type InterfaceName } from "@/lib/api/show";
import type { OpenfabricRange } from "@/lib/api/openfabric";
import { PASSWORD_TYPES, type OpenfabricInterfaceDraft } from "@/lib/api/openfabric-save-ops";
import type { ApiError } from "@/lib/types/api";

/**
 * The interfaces an Add form may offer (every interface no domain uses yet),
 * and the keyed load error. Nothing is fetched while `enabled` is false.
 */
export function useFreeInterfaces(enabled: boolean, used: string[]) {
  const t = useTranslations("openfabric");
  const [interfaces, setInterfaces] = useState<InterfaceName[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    showService
      .getAllInterfaces()
      .then((res) => {
        if (!cancelled) setInterfaces([...res.interfaces].sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch((err) => {
        if (!cancelled) setLoadError((err as ApiError).message || t("modal.interfacesLoadFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, t]);

  return { interfaces: interfaces.filter((i) => !used.includes(i.name)), loadError };
}

interface InterfacePickProps {
  idPrefix: string;
  /** Read-only name: the interface is the tag id, so an edit cannot rename it. */
  isEdit: boolean;
  draft: Pick<OpenfabricInterfaceDraft, "name" | "ipv4" | "ipv6">;
  interfaces: InterfaceName[];
  showAddressFamily: boolean;
  onChange: (patch: Partial<OpenfabricInterfaceDraft>) => void;
}

/** The interface picker and its address families, shared by the domain Add and the interface form. */
export function OpenfabricInterfacePick({
  idPrefix,
  isEdit,
  draft,
  interfaces,
  showAddressFamily,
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
            interfaces={interfaces}
            placeholder={tc("selectInterface")}
          />
        )}
      </div>

      {showAddressFamily && (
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
      )}
    </>
  );
}

interface NumberFieldProps {
  id: string;
  label: string;
  value: string;
  range: OpenfabricRange | undefined;
  placeholder?: string;
  onChange: (value: string) => void;
}

/** A numeric leaf as text: the save check, not the browser, rejects bad text with the served range. */
export function OpenfabricNumberField({ id, label, value, range, placeholder, onChange }: NumberFieldProps) {
  const t = useTranslations("openfabric");
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? (range ? t("rangePlaceholder", { min: range.min, max: range.max }) : undefined)}
      />
    </div>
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
          <Label htmlFor={`${idPrefix}-password`}>{t("shared.password")}</Label>
          <Input
            id={`${idPrefix}-password`}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => onChange({ password: e.target.value })}
            placeholder={passwordType === "md5" ? t("modal.md5Password") : t("modal.plaintextPassword")}
          />
        </div>
      )}
    </>
  );
}
