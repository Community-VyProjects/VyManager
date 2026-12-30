"use client";

/** Small controls and helpers the OpenVPN dialog's tabs and the wizard's steps share. */

import { useTranslations } from "next-intl";
import { useProblemLists } from "@/components/network/EthernetSubInterfaceFields";
import { MultiValueInput } from "@/components/ui/multi-value-input";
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
import { isDescriptionProblem } from "@/lib/validators/description";
import { isMirrorProblem } from "@/lib/mirror-redirect";
import type { NumberRange } from "@/lib/validators/number-range";
import type { PkiNames } from "@/lib/pick-lists";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** What every tab and step receives. */
export interface OpenvpnFieldsProps {
  form: OpenvpnForm;
  /** A patch read from the form (a row, the drafts) is passed as a function of the latest form. */
  update: (patch: OpenvpnPatch) => void;
  capabilities: OpenvpnCapabilities | null;
  pki: PkiNames;
  disabled: boolean;
  /** The wizard shows only the leaves a first setup needs. */
  quick?: boolean;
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
  const rangeLabels = {
    localPortRange: t("fields.localPort"),
    remotePortRange: t("fields.remotePort"),
    keepAliveIntervalRange: t("fields.keepAliveInterval"),
    keepAliveFailureCountRange: t("fields.keepAliveFailureCount"),
    maxConnectionsRange: t("server.maxConnections"),
    arpCacheTimeoutRange: te("fields.arpCacheTimeout"),
    baseReachableTimeRange: te("fields.baseReachableTime"),
    dupAddrDetectTransmitsRange: te("fields.dadTransmits"),
  };
  /** Fields of the TOTP section, whose own labels do not name it. */
  const totpLabels = {
    mfaDigitsRange: t("server.mfaDigits"),
    mfaDriftRange: t("server.mfaDrift"),
    mfaSlopRange: t("server.mfaSlop"),
    mfaStepRange: t("server.mfaStep"),
  };
  const modeLabel = useOpenvpnModeLabel();
  const list = useProblemLists();
  return (issue) => {
    // An empty name reuses the shared common message.
    if (issue.problem === "nameRequired") return tc("interfaceNameRequired");
    if (issue.problem === "capabilitiesMissing") return tc("capabilitiesMissing");
    if (isSecretMaskProblem(issue.problem)) return tc(issue.problem, { field: tc("password") });
    if (isDescriptionProblem(issue.problem) || isMirrorProblem(issue.problem)) return tc(issue.problem, issue.params);
    if (issue.problem === "protocolForbidden") {
      return t("errors.protocolForbidden", { ...issue.params, mode: modeLabel(String(issue.params.mode ?? "")) });
    }
    // adjust-mss is the shared IP section's field, with its message.
    if (issue.problem === "ipAdjustMssInvalid" || issue.problem === "ipv6AdjustMssInvalid") {
      return te(`errors.${issue.problem}`, { ...issue.params, ...list(issue.lists) });
    }
    if (isFieldRange(totpLabels, issue.problem)) {
      const error = tc("rangeError", { field: totpLabels[issue.problem], ...issue.params });
      return tc("rowError", { name: t("server.mfaTotp"), error });
    }
    if (isFieldRange(rangeLabels, issue.problem)) return tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params });
    return t(`errors.${issue.problem}`, issue.params);
  };
}

/** Placeholder and unset-item texts read from the device's ranges and defaults. */
export function useOpenvpnTexts(capabilities: OpenvpnCapabilities | null) {
  const tc = useTranslations("common");
  /** The leaf's bounds, or nothing until capabilities load. */
  const range = (leaf: keyof OpenvpnCapabilities["ranges"]): NumberRange | undefined =>
    openvpnRange(capabilities, leaf) ?? undefined;
  /** The device default as a placeholder; nothing while the device names none, so the range shows. */
  const defaultText = (leaf: keyof OpenvpnCapabilities["defaults"]): string | undefined => {
    const value = openvpnDefault(capabilities, leaf);
    return value ? tc("defaultPlaceholder", { value }) : undefined;
  };
  /** The unset item of a Select whose leaf the device fills in while it is unset. */
  const defaultItem = (leaf: keyof OpenvpnCapabilities["defaults"]): string => {
    const value = openvpnDefault(capabilities, leaf);
    return value ? tc("defaultPlaceholder", { value }) : tc("default");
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
      onDraftChange={(draft) => update(openvpnDraftPatch(list, draft))}
      compareKey={openvpnListKey(list)}
      placeholder={placeholder}
      addLabel={tc("addValue", { label })}
      removeLabel={(value) => tc("removeValue", { value })}
      disabled={disabled}
    />
  );
}
