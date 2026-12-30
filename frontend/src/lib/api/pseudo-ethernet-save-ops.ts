/**
 * Batch ops and save checks for the pseudo-ethernet (MACVLAN) interface.
 *
 * The interface shares its leaves with every ethernet level, so the form, the
 * normalizer, the emit and the checks of those leaves are the ethernet ones
 * (`ethernet-save-ops.ts`). Only the leaves of its own (`source-interface`,
 * `mode`, `anycast-gateway`) and its own rules live here. Its vif, vif-s and
 * vif-c sub-interfaces are saved by the shared VLAN save-ops.
 *
 * `source-interface` is required: a create sets it first and no edit deletes
 * it, so `delete_source_interface` and the bare `set_interface` are never
 * emitted.
 */
import {
  Emitter,
  MIRROR_ONLY_SUB_RULES,
  mtuBelowVlanProblem,
  mtuNeedsIpv6OffProblem,
  normalizeSub,
  problem as sharedProblem,
  subForm,
  subOps,
  subProblem,
  type EthernetProblem,
  type ProblemArea,
  type SubForm,
  type SubInterfaceCapabilities,
} from "./ethernet-save-ops";
import type { EthernetOp } from "./types/ethernet";
import { saveIssue, type SaveIssue } from "@/lib/save-issue";
import type {
  PseudoEthernetCapabilities,
  PseudoEthernetFeature,
  PseudoEthernetInterface,
} from "./pseudo-ethernet";

/** The lab tag regex of `interfaces pseudo-ethernet`. */
const NAME_RE = /^peth[0-9]+$/;

/** The mode in which an interface must be the only pseudo-ethernet on its source interface. */
const EXCLUSIVE_MODE = "passthru";

/** The source interface an anycast gateway needs: a bridge or a bridge VLAN. */
const BRIDGE_PREFIX = "br";

/**
 * On the pseudo-ethernet interface itself DHCPv6 `temporary` commits beside
 * `parameters-only`, a prefix delegation commits without an interface, and two
 * of its interfaces commit with one SLA id; the mirror rules hold. Its VLAN levels keep the ethernet rules.
 */
const INTERFACE_RULES = MIRROR_ONLY_SUB_RULES;

type Caps = PseudoEthernetCapabilities | null | undefined;

/** True only when the device reports the version-only leaf. */
export function pseudoEthernetSupports(caps: Caps, feature: PseudoEthernetFeature): boolean {
  return caps?.features?.[feature]?.supported === true;
}

/** The sub-interface capabilities of a pseudo-ethernet interface and its VLANs. */
export function pseudoEthernetSubCapabilities(caps: Caps): SubInterfaceCapabilities | null {
  if (!caps) return null;
  return {
    supports: {
      dhcpv6_no_request_dns: pseudoEthernetSupports(caps, "dhcpv6_no_request_dns"),
      dhcpv6_no_request_domain_name: pseudoEthernetSupports(caps, "dhcpv6_no_request_domain_name"),
      ipv6_interface_identifier: pseudoEthernetSupports(caps, "ipv6_interface_identifier"),
    },
    values: caps.values,
    ranges: caps.ranges,
    addressIpv6Network: pseudoEthernetSupports(caps, "address_ipv6_network"),
  };
}

// ============================================================================
// Form
// ============================================================================

export interface PseudoEthernetForm extends SubForm {
  name: string;
  source_interface: string;
  mode: string;
  anycast_gateway: boolean;
}

/** The dialog's starting form: the loaded interface, or a new one. */
export function pseudoEthernetForm(existing: PseudoEthernetInterface | null): PseudoEthernetForm {
  return {
    ...subForm(existing),
    name: existing?.name ?? "",
    source_interface: existing?.source_interface ?? "",
    mode: existing?.mode ?? "",
    anycast_gateway: existing?.anycast_gateway ?? false,
  };
}

/**
 * Read by both the save check and the emit: the shared normalizer (it trims
 * the own text leaves too), with every leaf the device lacks left unset, so
 * it is neither checked nor sent.
 */
function normalize(form: PseudoEthernetForm, caps: Caps): PseudoEthernetForm {
  const n = normalizeSub(form);
  const has = (feature: PseudoEthernetFeature) => pseudoEthernetSupports(caps, feature);
  return {
    ...n,
    anycast_gateway: has("anycast_gateway") && n.anycast_gateway,
    dhcpv6_options: {
      ...n.dhcpv6_options,
      no_request_dns: has("dhcpv6_no_request_dns") && n.dhcpv6_options.no_request_dns,
      no_request_domain_name: has("dhcpv6_no_request_domain_name") && n.dhcpv6_options.no_request_domain_name,
    },
    ipv6: {
      ...n.ipv6,
      address_interface_identifier: has("ipv6_interface_identifier") ? n.ipv6.address_interface_identifier : "",
    },
  };
}

// ============================================================================
// Emit
// ============================================================================

/**
 * Ops that turn the loaded interface (null: none) into the form. A create
 * starts with `set_source_interface`; an edit never deletes and re-creates the
 * interface. Run `pseudoEthernetProblem` first.
 */
export function pseudoEthernetSaveOps(
  original: PseudoEthernetInterface | null,
  form: PseudoEthernetForm,
  caps: Caps,
): EthernetOp[] {
  const b = normalize(pseudoEthernetForm(original), caps);
  const a = normalize(form, caps);
  const e = new Emitter("", []);
  // Required on the device: set or changed, never deleted.
  if (a.source_interface && a.source_interface !== b.source_interface) {
    e.set("source_interface", a.source_interface);
  }
  e.leaf("mode", b.mode, a.mode);
  subOps(e, b, a, original?.mirror.configured ?? false, INTERFACE_RULES);
  e.flag("anycast_gateway", b.anycast_gateway, a.anycast_gateway);
  return e.ops;
}

export function pseudoEthernetDeleteOps(): EthernetOp[] {
  return [{ op: "delete_interface", args: [] }];
}

// ============================================================================
// Save checks
// ============================================================================

export type PseudoEthernetOwnProblemKey =
  | "namePattern"
  | "nameExists"
  | "sourceInterfaceRequired"
  | "passthruShared"
  | "anycastNeedsMac"
  | "anycastNeedsBridge";

export interface PseudoEthernetOwnProblem extends SaveIssue<PseudoEthernetOwnProblemKey> {
  area: ProblemArea;
}

/** A problem of a shared leaf (texts in the `ethernet` catalog) or of an own leaf. */
export type PseudoEthernetProblem = EthernetProblem | PseudoEthernetOwnProblem;

const OWN_KEYS: readonly string[] = [
  "namePattern",
  "nameExists",
  "sourceInterfaceRequired",
  "passthruShared",
  "anycastNeedsMac",
  "anycastNeedsBridge",
] satisfies PseudoEthernetOwnProblemKey[];

/** True for a problem whose text is in the `pseudoEthernet` catalog. */
export function isOwnProblem(p: PseudoEthernetProblem): p is PseudoEthernetOwnProblem {
  return OWN_KEYS.includes(p.problem);
}

function own(key: PseudoEthernetOwnProblemKey, values?: Record<string, string | number>): PseudoEthernetOwnProblem {
  return { ...saveIssue(key, values), area: "basic" };
}

/** Another pseudo-ethernet interface, as the passthru check reads it. */
export interface PseudoEthernetPeer {
  name: string;
  source_interface: string | null;
  mode: string | null;
}

/**
 * The first reason the lab would reject this save, or null. `others` are the
 * other configured pseudo-ethernet interfaces.
 */
export function pseudoEthernetProblem(
  original: PseudoEthernetInterface | null,
  form: PseudoEthernetForm,
  caps: Caps,
  others: PseudoEthernetPeer[],
): PseudoEthernetProblem | null {
  const sub = pseudoEthernetSubCapabilities(caps);
  if (!caps || !sub) return sharedProblem("capabilitiesMissing", "basic");
  const n = normalize(form, caps);
  const stored = original ? normalize(pseudoEthernetForm(original), caps) : null;
  if (!original) {
    if (!n.name) return sharedProblem("nameRequired", "basic");
    if (!NAME_RE.test(n.name)) return own("namePattern");
    if (others.some((o) => o.name === n.name)) return own("nameExists", { name: n.name });
  }
  if (!n.source_interface) return own("sourceInterfaceRequired");

  const shared = subProblem(stored, n, original?.name ?? n.name, sub, INTERFACE_RULES);
  if (shared) return shared;

  // A lower MTU must still hold every stored VLAN; an unrelated edit is not held up by a stored state.
  if (original && stored && n.mtu !== stored.mtu) {
    const below = mtuBelowVlanProblem(original, n.mtu);
    if (below) return below;
  }
  const ipv6Off = mtuNeedsIpv6OffProblem(stored, n);
  if (ipv6Off) return ipv6Off;

  // An interface in passthru mode is the only pseudo-ethernet on its source interface.
  // Checked when this save places the interface or changes its mode; a stored collision stays editable.
  if (!stored || n.mode !== stored.mode || n.source_interface !== stored.source_interface) {
    const effective = (mode: string | null) => mode || caps.defaults.mode;
    const exclusive = effective(n.mode) === EXCLUSIVE_MODE;
    const clash = others.find(
      (o) =>
        o.name !== n.name &&
        o.source_interface === n.source_interface &&
        (exclusive || effective(o.mode) === EXCLUSIVE_MODE),
    );
    if (clash) return own("passthruShared", { name: clash.name });
  }

  if (n.anycast_gateway) {
    if (!n.mac) return own("anycastNeedsMac");
    if (!n.source_interface.startsWith(BRIDGE_PREFIX)) return own("anycastNeedsBridge");
  }
  return null;
}
