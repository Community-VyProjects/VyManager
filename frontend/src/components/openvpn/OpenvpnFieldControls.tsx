"use client";

/** Small controls and helpers the OpenVPN dialog's tabs and the wizard's steps share. */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useProblemLists } from "@/components/network/EthernetSubInterfaceFields";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { caughtMessage } from "@/lib/api-error";
import type { OpenvpnCapabilities } from "@/lib/api/openvpn";
import {
  MODE_CLIENT,
  MODE_SERVER,
  MODE_SITE_TO_SITE,
  openvpnDefault,
  openvpnDraftPatch,
  openvpnListKey,
  openvpnRange,
  type OpenvpnDrafts,
  type OpenvpnForm,
  type OpenvpnPatch,
  type OpenvpnProblem,
} from "@/lib/api/openvpn-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";
import { pkiService } from "@/lib/api/pki";
import { isSecretMaskProblem } from "@/lib/save-ops";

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
  /** A patch read from the form (a row, the drafts) is passed as a function of the latest form. */
  update: (patch: OpenvpnPatch) => void;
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
        if (active) setPkiError(caughtMessage(err, tp("page.failedToLoad")));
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
  const tc = useTranslations("common");
  return (mode) => {
    const key = openvpnModeKey(mode);
    if (key === "server") return tc("server");
    return key ? t(`modes.${key}`) : mode || "—";
  };
}

/** The text of a save problem; a mode it names is shown as the screens name it. */
export function useOpenvpnProblemText(): (problem: OpenvpnProblem) => string {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const te = useTranslations("ethernet");
  const modeLabel = useOpenvpnModeLabel();
  const list = useProblemLists();
  return (problem) => {
    // An empty name reuses the shared common message.
    if (problem.key === "nameRequired") return tc("interfaceNameRequired");
    if (isSecretMaskProblem(problem.key)) return tc(problem.key, { field: tc("password") });
    if (problem.key === "protocolForbidden") {
      return t("errors.protocolForbidden", { ...problem.values, mode: modeLabel(String(problem.values?.mode ?? "")) });
    }
    // adjust-mss is the shared IP section's field, with its message.
    if (problem.key === "ipAdjustMssInvalid" || problem.key === "ipv6AdjustMssInvalid") {
      return te(`errors.${problem.key}`, { ...problem.values, ...list(problem.lists) });
    }
    return t(`errors.${problem.key}`, problem.values);
  };
}

/** Placeholder and unset-item texts read from the device's ranges and defaults. */
export function useOpenvpnTexts(capabilities: OpenvpnCapabilities | null) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  /** The leaf's bounds, or nothing until capabilities load. */
  const range = (leaf: keyof OpenvpnCapabilities["ranges"]): NumberRange | undefined =>
    openvpnRange(capabilities, leaf) ?? undefined;
  /** The device default as a placeholder; nothing while the device names none, so the range shows. */
  const defaultText = (leaf: keyof OpenvpnCapabilities["defaults"]): string | undefined => {
    const value = openvpnDefault(capabilities, leaf);
    return value ? t("fields.defaultPlaceholder", { value }) : undefined;
  };
  /** The unset item of a Select whose leaf the device fills in while it is unset. */
  const defaultItem = (leaf: keyof OpenvpnCapabilities["defaults"]): string => {
    const value = openvpnDefault(capabilities, leaf);
    return value ? t("fields.defaultItem", { value }) : tc("default");
  };
  return { range, defaultText, defaultItem };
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
  update: (patch: OpenvpnPatch) => void;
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
      onDraftChange={(typed) => update(openvpnDraftPatch(list, typed))}
      compareKey={openvpnListKey(list)}
      placeholder={placeholder}
      addLabel={tc("addValue", { label })}
      removeLabel={(value) => tc("removeValue", { value })}
      disabled={disabled}
    />
  );
}
