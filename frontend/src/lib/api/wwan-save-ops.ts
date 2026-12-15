/**
 * Batch ops and save checks for the WWAN (cellular modem) interface.
 *
 * The interface has ethernet's shared interface-level leaves without `mac`, so
 * the form, the normalizer, the emit and the checks of those leaves are the
 * ethernet ones (`ethernet-save-ops.ts`). The `authentication` pair is the one
 * PPPoE has (`authentication-save-ops.ts`). Only the leaves of its own (`apn`,
 * `connect-on-demand`) and its own rules live here. It has no VLAN levels.
 *
 * `apn` is required: a create sets it first and no edit deletes it, so
 * `delete_apn` is never emitted. The device needs both `authentication` leaves
 * or neither and rejects the bare node, so clearing both removes the node and
 * `delete_authentication_username` / `delete_authentication_password` are
 * never emitted.
 */
import {
  Emitter,
  MIRROR_ONLY_SUB_RULES,
  normalizeSub,
  problem as sharedProblem,
  subForm,
  subOps,
  subProblem,
  withoutSubLeaves,
  type EthernetProblem,
  type SubForm,
  type SubLeafCapabilities,
  type SubLeafGroup,
  type SubRules,
} from "./ethernet-save-ops";
import {
  authenticationOps,
  authenticationProblem,
  type AuthenticationForm,
  type AuthenticationProblemKey,
} from "./authentication-save-ops";
import { IPV6_MIN_MTU, mtuBelowIpv6Minimum, type Ipv6MtuState } from "../validators/ipv6-min-mtu";
import type { EthernetOp } from "./types/ethernet";
import type { WwanCapabilities, WwanFeature, WwanInterface } from "./wwan";

/** The lab tag regex of `interfaces wwan`. */
const NAME_RE = /^wwan[0-9]+$/;

/** The `address` keyword that, like a static IPv6 address, keeps IPv6 on. */
const DHCPV6_ADDRESS = "dhcpv6";

/** The shared leaf the interface lacks. */
const INTERFACE_LACKS: readonly SubLeafGroup[] = ["mac"];

/**
 * DHCPv6 `temporary` commits beside `parameters-only`, a prefix delegation
 * commits without an interface, and two of its interfaces commit with one SLA
 * id; the mirror rules hold.
 */
const INTERFACE_RULES: SubRules = { ...MIRROR_ONLY_SUB_RULES, pdSlaIdUnique: false };

type Caps = WwanCapabilities | null | undefined;

/** True only when the device reports the version-only leaf or value. */
export function wwanSupports(caps: Caps, feature: WwanFeature): boolean {
  return caps?.features?.[feature]?.supported === true;
}

/** The value the device uses while the leaf is unset (empty until capabilities load). */
export function wwanDefault(caps: Caps, leaf: keyof WwanCapabilities["defaults"]): string {
  return caps?.defaults?.[leaf] || "";
}

/** What the shared address, IP, DHCP and mirror fields read for a WWAN interface. */
export function wwanSubCapabilities(caps: Caps): SubLeafCapabilities | null {
  if (!caps) return null;
  return {
    supports: {
      dhcpv6_no_request_dns: wwanSupports(caps, "dhcpv6_no_request_dns"),
      dhcpv6_no_request_domain_name: wwanSupports(caps, "dhcpv6_no_request_domain_name"),
      ipv6_interface_identifier: wwanSupports(caps, "ipv6_interface_identifier"),
      ipv6_address_node: true,
      prefix_delegation: true,
    },
    values: caps.values,
    ranges: caps.ranges,
    separator: ":",
    addressIpv6Network: wwanSupports(caps, "address_ipv6_network"),
  };
}

// ============================================================================
// Form
// ============================================================================

export interface WwanForm extends SubForm, AuthenticationForm {
  name: string;
  apn: string;
  connect_on_demand: boolean;
}

/** The dialog's starting form: the loaded interface, or a new one. */
export function wwanForm(existing: WwanInterface | null): WwanForm {
  return {
    ...subForm(existing),
    name: existing?.name ?? "",
    apn: existing?.apn ?? "",
    username: existing?.authentication?.username ?? "",
    password: existing?.authentication?.password ?? "",
    connect_on_demand: existing?.connect_on_demand ?? false,
  };
}

/**
 * Read by both the save check and the emit: the shared normalizer (it trims
 * the own text leaves too), with every leaf the interface or the device lacks
 * left unset, so it is neither checked nor sent. The password is kept as
 * typed: the mask means the stored password stays.
 */
function normalize(form: WwanForm, caps: Caps): WwanForm {
  const n = withoutSubLeaves(normalizeSub(form), INTERFACE_LACKS);
  const has = (feature: WwanFeature) => wwanSupports(caps, feature);
  return {
    ...n,
    password: form.password,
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
 * starts with `set_apn`; an edit never deletes and re-creates the interface.
 * Run `wwanProblem` first.
 */
export function wwanSaveOps(original: WwanInterface | null, form: WwanForm, caps: Caps): EthernetOp[] {
  const b = normalize(wwanForm(original), caps);
  const a = normalize(form, caps);
  const e = new Emitter("", []);
  // Required on the device: set or changed, never deleted.
  if (a.apn && a.apn !== b.apn) e.set("apn", a.apn);
  subOps(e, b, a, original?.mirror.configured ?? false, true, INTERFACE_RULES);
  for (const o of authenticationOps(b, a)) e.ops.push({ op: o.op, args: o.value === undefined ? [] : [o.value] });
  e.flag("connect_on_demand", b.connect_on_demand, a.connect_on_demand);
  return e.ops;
}

export function wwanDeleteOps(): EthernetOp[] {
  return [{ op: "delete_interface", args: [] }];
}

// ============================================================================
// Save checks
// ============================================================================

export type WwanOwnProblemKey = "nameRequired" | "namePattern" | "alreadyConfigured" | "apnRequired" | "apnInvalid";

/**
 * A problem that is not a shared leaf's own: one of the interface (`wwan`) or
 * of the `authentication` pair it shares with PPPoE, both on the dialog's
 * connection tab, or the MTU rule it shares with GENEVE, on the basic tab.
 */
export type WwanOwnProblem =
  | { area: "connection"; source: "wwan"; key: WwanOwnProblemKey; values?: Record<string, string | number> }
  | { area: "basic"; source: "mtu"; key: "mtuNeedsIpv6Off"; values: { min: number } }
  | {
      area: "connection";
      source: "authentication";
      key: AuthenticationProblemKey;
      values?: Record<string, string | number>;
    };

/** A problem of a shared leaf (texts in the `ethernet` catalog) or of an own leaf. */
export type WwanProblem = EthernetProblem | WwanOwnProblem;

/** True for a problem whose text is not in the `ethernet` catalog. */
export function isOwnProblem(p: WwanProblem): p is WwanOwnProblem {
  return "source" in p;
}

function own(key: WwanOwnProblemKey, values?: Record<string, string | number>): WwanOwnProblem {
  return values ? { area: "connection", source: "wwan", key, values } : { area: "connection", source: "wwan", key };
}

/** The leaves the MTU rule reads. */
function ipv6MtuState(n: WwanForm): Ipv6MtuState {
  return {
    mtu: n.mtu,
    addresses: n.addresses,
    eui64: n.ipv6.address_eui64,
    autoconf: n.ipv6.address_autoconf,
    noDefaultLinkLocal: n.ipv6.address_no_default_link_local,
  };
}

/**
 * An MTU below the IPv6 minimum commits only with IPv6 off: no default
 * link-local, and no IPv6 address, `dhcpv6`, EUI-64 prefix or SLAAC. Checked
 * only when this save changes a leaf the rule reads, so a stored state does
 * not hold an unrelated edit up.
 */
function mtuIpv6Problem(stored: WwanForm | null, n: WwanForm): WwanOwnProblem | null {
  const state = ipv6MtuState(n);
  if (stored && JSON.stringify(ipv6MtuState(stored)) === JSON.stringify(state)) return null;
  return mtuBelowIpv6Minimum(state, [DHCPV6_ADDRESS])
    ? { area: "basic", source: "mtu", key: "mtuNeedsIpv6Off", values: { min: IPV6_MIN_MTU } }
    : null;
}

/**
 * The first reason the lab would reject this save, or null. `others` are the
 * names of the other configured WWAN interfaces.
 */
export function wwanProblem(
  original: WwanInterface | null,
  form: WwanForm,
  caps: Caps,
  others: string[],
): WwanProblem | null {
  const sub = wwanSubCapabilities(caps);
  if (!caps || !sub) return sharedProblem("capabilitiesMissing", "basic");
  const n = normalize(form, caps);
  const stored = original ? normalize(wwanForm(original), caps) : null;
  if (!original) {
    if (!n.name) return own("nameRequired");
    if (!NAME_RE.test(n.name)) return own("namePattern");
    if (others.includes(n.name)) return own("alreadyConfigured", { name: n.name });
  }

  // The device commits no interface without an APN; the value is one free-text word.
  if (!n.apn) return own("apnRequired");
  if (n.apn !== stored?.apn && /\s/.test(n.apn)) return own("apnInvalid");

  const authentication = authenticationProblem(n, stored ?? wwanForm(null), {
    username: caps.limits.authentication_username,
    password: caps.limits.authentication_password,
  });
  if (authentication) return { area: "connection", source: "authentication", ...authentication };

  return subProblem(stored, n, sub, INTERFACE_RULES) ?? mtuIpv6Problem(stored, n);
}
