"use client";

/** Small controls and helpers the OpenVPN dialog's tabs and the wizard's steps share. */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { thrownMessage } from "@/lib/api-error";
import type { OpenvpnCapabilities } from "@/lib/api/openvpn";
import {
  MODE_CLIENT,
  MODE_SERVER,
  MODE_SITE_TO_SITE,
  openvpnDefault,
  openvpnRange,
  type OpenvpnDrafts,
  type OpenvpnForm,
} from "@/lib/api/openvpn-save-ops";
import { pkiService } from "@/lib/api/pki";

/** The names of the PKI objects an interface can reference. */
export interface OpenvpnPkiNames {
  cas: string[];
  certificates: string[];
  dh: string[];
  sharedSecrets: string[];
}

const NO_PKI: OpenvpnPkiNames = { cas: [], certificates: [], dh: [], sharedSecrets: [] };

/** What every tab and step receives. */
export interface OpenvpnFieldsProps {
  form: OpenvpnForm;
  update: (patch: Partial<OpenvpnForm>) => void;
  capabilities: OpenvpnCapabilities | null;
  pki: OpenvpnPkiNames;
  disabled: boolean;
  /** The wizard shows only the leaves a first setup needs. */
  quick?: boolean;
}

/**
 * The PKI names for the pickers, read while the dialog is open. A failed read
 * is reported, never shown as an empty PKI.
 */
export function useOpenvpnPki(open: boolean): { pki: OpenvpnPkiNames; pkiError: string | null } {
  const tp = useTranslations("pki");
  const [pki, setPki] = useState<OpenvpnPkiNames>(NO_PKI);
  const [pkiError, setPkiError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    pkiService
      .getConfig()
      .then((config) => {
        if (!active) return;
        setPki({
          cas: config.ca.map((item) => item.name),
          certificates: config.certificates.map((item) => item.name),
          dh: config.dh.map((item) => item.name),
          sharedSecrets: config.openvpn_shared_secrets.map((item) => item.name),
        });
        setPkiError(null);
      })
      .catch((err) => {
        if (active) setPkiError(thrownMessage(err, tp("page.failedToLoad")));
      });
    return () => {
      active = false;
    };
  }, [open, tp]);

  return { pki, pkiError };
}

/** The message key of each mode the catalog names. */
const MODE_KEYS: Record<string, "server" | "client" | "siteToSite"> = {
  [MODE_SERVER]: "server",
  [MODE_CLIENT]: "client",
  [MODE_SITE_TO_SITE]: "siteToSite",
};

/** The catalog key of a mode, or null for a mode the catalog does not name. */
export function openvpnModeKey(mode: string | null): "server" | "client" | "siteToSite" | null {
  return mode && Object.hasOwn(MODE_KEYS, mode) ? MODE_KEYS[mode] : null;
}

/** The name the screens show for a mode: translated, or the CLI value for one the catalog does not name. */
export function useOpenvpnModeLabel(): (mode: string | null) => string {
  const t = useTranslations("openvpn");
  return (mode) => {
    const key = openvpnModeKey(mode);
    return key ? t(`modes.${key}`) : mode || "—";
  };
}

/** Placeholder and unset-item texts read from the device's ranges and defaults. */
export function useOpenvpnTexts(capabilities: OpenvpnCapabilities | null) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  /** The leaf's range, or nothing until capabilities load. */
  const rangeText = (leaf: keyof OpenvpnCapabilities["ranges"]): string => {
    const range = openvpnRange(capabilities, leaf);
    return range ? tc("rangePlaceholder", { min: range.min, max: range.max }) : "";
  };
  /** The device default as the placeholder, or the given range while the device has none. */
  const defaultText = (
    leaf: keyof OpenvpnCapabilities["defaults"],
    range?: keyof OpenvpnCapabilities["ranges"],
  ): string => {
    const value = openvpnDefault(capabilities, leaf);
    return value ? t("fields.defaultPlaceholder", { value }) : range ? rangeText(range) : "";
  };
  /** The unset item of a Select whose leaf the device fills in while it is unset. */
  const defaultItem = (leaf: keyof OpenvpnCapabilities["defaults"]): string => {
    const value = openvpnDefault(capabilities, leaf);
    return value ? t("fields.defaultItem", { value }) : tc("default");
  };
  return { rangeText, defaultText, defaultItem };
}

export function TextField({
  id,
  label,
  value,
  onChange,
  placeholder,
  disabled,
  mono,
  required,
  numeric,
  maxLength,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  mono?: boolean;
  required?: boolean;
  /** A numeric leaf stays a text input, so text the range check refuses is never read as empty. */
  numeric?: boolean;
  maxLength?: number;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {label} {required ? <span className="text-destructive">*</span> : null}
      </Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        inputMode={numeric ? "numeric" : undefined}
        maxLength={maxLength}
        className={mono ? "font-mono" : undefined}
      />
    </div>
  );
}

export function CheckField({
  id,
  label,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  );
}

/** A free `multi:` leaf as chips; text typed and never added rides in `form.drafts` and is saved with the list. */
export function ChipField({
  id,
  label,
  list,
  form,
  update,
  placeholder,
  disabled,
}: {
  id: string;
  label: string;
  list: keyof OpenvpnDrafts;
  form: OpenvpnForm;
  update: (patch: Partial<OpenvpnForm>) => void;
  placeholder?: string;
  disabled: boolean;
}) {
  const tc = useTranslations("common");
  return (
    <MultiValueInput
      id={id}
      label={label}
      values={form[list]}
      onChange={(values) => update({ [list]: values } as Partial<OpenvpnForm>)}
      draft={form.drafts[list]}
      onDraftChange={(typed) => update({ drafts: { ...form.drafts, [list]: typed } })}
      placeholder={placeholder}
      addLabel={tc("addValue", { label })}
      removeLabel={(value) => tc("removeValue", { value })}
      disabled={disabled}
    />
  );
}
