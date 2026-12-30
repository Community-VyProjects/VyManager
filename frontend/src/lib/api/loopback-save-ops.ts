/**
 * Batch ops and save checks for the loopback interface screen. The configure
 * and edit dialogs share one form; a create diffs it against nothing, an edit
 * against the loaded interface. A changed leaf is set, a cleared leaf is
 * deleted, an untouched leaf emits nothing. Addresses are diffed by value. The
 * save check and the emit read every value through the same normalizer.
 *
 * The router binds the interface from the request; every op takes at most one
 * extra argument, sent as `value`.
 */
import type { LoopbackBatchOperation, LoopbackCapabilities, LoopbackInterface } from "./loopback";
import { ipv6NetworkBelowHostRoute, isInterfaceAddress } from "../validators/interface-address";
import { canonicalPrefix } from "../validators/ip-address";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { withDraftValue } from "../multi-value-drafts";
import { mirrorIssue, mirrorOps, type MirrorProblemKey } from "../mirror-redirect";
import { addedValues, leaf, multi, op, rawList, rawText, text, textList } from "../save-ops";

/** The only loopback interface VyOS has. */
export const LOOPBACK_NAME = "lo";

// ============================================================================
// Form (what the dialog edits)
// ============================================================================

export interface LoopbackForm {
  description: string;
  addresses: string[];
  ip_source_validation: string;
  mirror_ingress: string;
  mirror_egress: string;
  redirect: string;
}

type Caps = LoopbackCapabilities | null | undefined;

/** The dialog's starting form: the loaded interface, or an empty one. */
export function loopbackForm(existing: LoopbackInterface | null): LoopbackForm {
  return {
    description: rawText(existing?.description),
    addresses: rawList(existing?.addresses),
    ip_source_validation: rawText(existing?.ip_source_validation),
    mirror_ingress: rawText(existing?.mirror_ingress),
    mirror_egress: rawText(existing?.mirror_egress),
    redirect: rawText(existing?.redirect),
  };
}

/** Text typed into the address list's add box but never added; merged into the list on save. */
export interface LoopbackDrafts {
  addresses: string;
}

export const NO_DRAFTS: LoopbackDrafts = { addresses: "" };

/** The form with the add-box text merged into its list. */
export function withDrafts(form: LoopbackForm, drafts: LoopbackDrafts): LoopbackForm {
  return { ...form, addresses: withDraftValue(form.addresses, drafts.addresses, canonicalPrefix) };
}

function normalize(f: LoopbackForm): LoopbackForm {
  return {
    description: text(f.description),
    addresses: textList(f.addresses, canonicalPrefix),
    ip_source_validation: text(f.ip_source_validation),
    mirror_ingress: text(f.mirror_ingress),
    mirror_egress: text(f.mirror_egress),
    redirect: text(f.redirect),
  };
}

// ============================================================================
// Emit
// ============================================================================

function diffOps(before: LoopbackForm, after: LoopbackForm, mirrorNode: boolean): LoopbackBatchOperation[] {
  const ops: LoopbackBatchOperation[] = [];
  leaf(ops, "set_interface_description", "delete_interface_description", before.description, after.description);
  multi(ops, "set_interface_address", "delete_interface_address", before.addresses, after.addresses, { key: canonicalPrefix });
  leaf(ops, "set_ip_source_validation", "delete_ip_source_validation",
    before.ip_source_validation, after.ip_source_validation);
  mirrorOps(ops, before, after, mirrorNode);
  leaf(ops, "set_redirect", "delete_redirect", before.redirect, after.redirect);
  return ops;
}

/** Ops that create the interface from the form. Run `loopbackProblem` first. */
export function loopbackCreateOps(form: LoopbackForm): LoopbackBatchOperation[] {
  return [op("set_interface"), ...diffOps(normalize(loopbackForm(null)), normalize(form), false)];
}

/** Ops that turn the loaded interface into the form. Run `loopbackProblem` first. */
export function loopbackUpdateOps(original: LoopbackInterface, form: LoopbackForm): LoopbackBatchOperation[] {
  return diffOps(normalize(loopbackForm(original)), normalize(form), original.mirror_configured);
}

export function loopbackDeleteOps(): LoopbackBatchOperation[] {
  return [op("delete_interface")];
}

// ============================================================================
// Save checks
// ============================================================================

export type LoopbackProblemKey = "capabilitiesMissing" | DescriptionProblemKey | "addressInvalid" | MirrorProblemKey;

export interface LoopbackProblem {
  key: LoopbackProblemKey;
  values?: Record<string, string | number>;
}

function problem(key: LoopbackProblemKey, values?: Record<string, string | number>): LoopbackProblem {
  return values ? { key, values } : { key };
}

/** The first reason the lab would reject this save, or null. */
export function loopbackProblem(original: LoopbackInterface | null, form: LoopbackForm, caps: Caps): LoopbackProblem | null {
  if (!caps) return problem("capabilitiesMissing");
  const n = normalize(form);
  const described = descriptionIssue(n.description);
  if (described) return problem(described.problem, described.params);
  // 1.4 (`ip-host`) refuses an IPv6 network address below /127; 1.5 takes it. A stored address is not checked again.
  const ipv6Networks = caps.features.address_ipv6_network?.supported === true;
  for (const value of addedValues(original?.addresses, n.addresses, canonicalPrefix)) {
    if (!isInterfaceAddress(value) || (!ipv6Networks && ipv6NetworkBelowHostRoute(value))) {
      return problem("addressInvalid", { value });
    }
  }
  const mirror = mirrorIssue(n, LOOPBACK_NAME);
  return mirror ? problem(mirror.problem, mirror.params) : null;
}
