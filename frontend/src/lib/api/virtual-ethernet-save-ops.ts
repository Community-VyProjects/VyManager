/**
 * Batch ops and save checks for the virtual-ethernet (veth pair) interface.
 *
 * The interface level holds a subset of the leaves every ethernet level has
 * (address, description, disable, mtu, vrf, dhcp-options, dhcpv6-options), so
 * the form, the normalizer, the emit and the checks of those leaves are the
 * ethernet ones (`ethernet-save-ops.ts`), with the groups this level lacks
 * (mac, link detect, mirror, redirect, ip, ipv6) left out. Only its own leaves
 * (`peer-name`, `netns`) and its own rules live here. Its vif, vif-s and vif-c
 * sub-interfaces are saved by the shared VLAN save-ops under
 * `VIRTUAL_ETHERNET_RULES`.
 *
 * A pair commits only with both ends in one commit, each naming the other, and
 * one end cannot be deleted alone. A create and a peer change therefore write
 * the peer end too (`set_peer_interface`), and a delete or a peer change
 * removes the configured peer end (`delete_peer_interface`).
 *
 * Never emitted: `delete_peer_name` (the leaf is required) and `delete_netns`
 * (the device cannot change or remove a stored namespace).
 */
import {
  Emitter,
  mtuBelowVlanProblem,
  normalizeSub,
  problem as sharedProblem,
  subForm,
  subOps,
  subProblem,
  withoutSubLeaves,
  type EthernetProblem,
  type ProblemArea,
  type SubForm,
  type SubInterfaceCapabilities,
  type SubLeafGroup,
  type SubRules,
} from "./ethernet-save-ops";
import type { EthernetOp } from "./types/ethernet";
import type {
  VirtualEthernetCapabilities,
  VirtualEthernetFeature,
  VirtualEthernetInterface,
} from "./virtual-ethernet";

/** The lab tag regex of `interfaces virtual-ethernet`, which `peer-name` shares. */
const NAME_RE = /^veth[0-9]+$/;

/**
 * The interface always gets an IPv6 link-local address (it has no
 * `ipv6 address no-default-link-local` leaf), which needs this MTU.
 */
export const IPV6_MIN_MTU = 1280;

/** The shared leaf groups the interface level lacks; its VLAN levels have them all. */
const INTERFACE_LACKS: readonly SubLeafGroup[] = ["link", "mirror", "ip", "ipv6"];

/**
 * The virtual-ethernet conf script runs none of the verify the ethernet VLAN
 * levels get: at the interface and at every VLAN level DHCPv6 `temporary`
 * commits beside `parameters-only`, a prefix delegation commits without an
 * interface, and a mirror commits beside a redirect and to the VLAN itself.
 */
export const VIRTUAL_ETHERNET_RULES: SubRules = {
  temporaryExcludesParametersOnly: false,
  pdNeedsInterface: false,
  mirrorVerified: false,
};

type Caps = VirtualEthernetCapabilities | null | undefined;

/** True only when the device reports the version-only leaf or value. */
export function virtualEthernetSupports(caps: Caps, feature: VirtualEthernetFeature): boolean {
  return caps?.features?.[feature]?.supported === true;
}

/** The sub-interface capabilities of a virtual-ethernet interface and its VLANs. */
export function virtualEthernetSubCapabilities(caps: Caps): SubInterfaceCapabilities | null {
  if (!caps) return null;
  return {
    supports: {
      dhcpv6_no_request_dns: virtualEthernetSupports(caps, "dhcpv6_no_request_dns"),
      dhcpv6_no_request_domain_name: virtualEthernetSupports(caps, "dhcpv6_no_request_domain_name"),
      ipv6_interface_identifier: virtualEthernetSupports(caps, "ipv6_interface_identifier"),
      ipv6_address_node: true,
      prefix_delegation: true,
    },
    values: caps.values,
    ranges: caps.ranges,
    separator: ":",
    rules: VIRTUAL_ETHERNET_RULES,
    addressIpv6Network: virtualEthernetSupports(caps, "address_ipv6_network"),
  };
}

// ============================================================================
// Pair
// ============================================================================

/** A virtual-ethernet interface as the pair and namespace rules read it. */
export interface VirtualEthernetOther {
  name: string;
  peer_name: string | null;
  netns: string | null;
}

/**
 * The configured other end of `iface`: the virtual-ethernet its `peer-name`
 * names, when that one names `iface` back. Only such a peer is deleted with
 * the interface (a delete of a missing node rejects the whole batch).
 */
export function configuredPeer(
  iface: Pick<VirtualEthernetOther, "name" | "peer_name"> | null,
  others: VirtualEthernetOther[],
): VirtualEthernetOther | null {
  if (!iface?.peer_name) return null;
  return others.find((o) => o.name === iface.peer_name && o.peer_name === iface.name) ?? null;
}

/**
 * True when the pair cannot be re-paired: the device fails a peer change (and
 * a pair delete) while either end is stored in a network namespace.
 */
export function peerLocked(original: VirtualEthernetOther | null, others: VirtualEthernetOther[]): boolean {
  if (!original) return false;
  return Boolean(original.netns || configuredPeer(original, others)?.netns);
}

// ============================================================================
// Form
// ============================================================================

export interface VirtualEthernetForm extends SubForm {
  name: string;
  peer_name: string;
  netns: string;
}

/** The dialog's starting form: the loaded interface, or a new one. */
export function virtualEthernetForm(existing: VirtualEthernetInterface | null): VirtualEthernetForm {
  return {
    ...subForm(existing),
    name: existing?.name ?? "",
    peer_name: existing?.peer_name ?? "",
    netns: existing?.netns ?? "",
  };
}

/**
 * Read by both the save check and the emit: the shared normalizer (it trims
 * the own text leaves too), with every leaf the level or the device lacks left
 * unset, so it is neither checked nor sent.
 */
function normalize(form: VirtualEthernetForm, caps: Caps): VirtualEthernetForm {
  const n = withoutSubLeaves(normalizeSub(form), INTERFACE_LACKS);
  const has = (feature: VirtualEthernetFeature) => virtualEthernetSupports(caps, feature);
  return {
    ...n,
    netns: has("netns") ? n.netns : "",
    dhcpv6_options: {
      ...n.dhcpv6_options,
      no_request_dns: has("dhcpv6_no_request_dns") && n.dhcpv6_options.no_request_dns,
      no_request_domain_name: has("dhcpv6_no_request_domain_name") && n.dhcpv6_options.no_request_domain_name,
    },
  };
}

/**
 * The peer end this save removes: the configured peer of the loaded interface,
 * once the form names another peer. Null when the peer is unchanged, the form
 * has none, or the old peer is not a configured end of this pair.
 */
export function removedPeer(
  original: VirtualEthernetInterface | null,
  form: Pick<VirtualEthernetForm, "peer_name">,
  others: VirtualEthernetOther[],
): string | null {
  const next = form.peer_name.trim();
  if (!original || !next || next === (original.peer_name ?? "")) return null;
  return configuredPeer(original, others)?.name ?? null;
}

// ============================================================================
// Emit
// ============================================================================

/**
 * Ops that turn the loaded interface (null: none) into the form. A create
 * starts with both ends of the pair (`set_peer_name`, `set_peer_interface`);
 * an edit never deletes and re-creates the interface. A changed peer sets both
 * ends of the new pair and removes the old configured peer end in the same
 * batch. `netns` is set once and never changed or deleted. `others` are the
 * other configured virtual-ethernet interfaces. Run `virtualEthernetProblem`
 * first.
 */
export function virtualEthernetSaveOps(
  original: VirtualEthernetInterface | null,
  form: VirtualEthernetForm,
  caps: Caps,
  others: VirtualEthernetOther[],
): EthernetOp[] {
  const b = normalize(virtualEthernetForm(original), caps);
  const a = normalize(form, caps);
  const e = new Emitter("", []);
  // Required on the device: set or changed, never deleted.
  if (a.peer_name && a.peer_name !== b.peer_name) {
    e.set("peer_name", a.peer_name);
    e.set("peer_interface", a.peer_name);
    const old = removedPeer(original, a, others);
    if (old) e.del("peer_interface", old);
  }
  // The level has neither a mirror node nor an `ipv6 address` node.
  subOps(e, b, a, false, false, VIRTUAL_ETHERNET_RULES);
  if (a.netns && !b.netns) e.set("netns", a.netns);
  return e.ops;
}

/**
 * Ops that delete the interface, with its configured peer end in the same
 * batch (one end cannot be deleted alone). Run `virtualEthernetDeleteProblem`
 * first.
 */
export function virtualEthernetDeleteOps(iface: VirtualEthernetOther, others: VirtualEthernetOther[]): EthernetOp[] {
  const peer = configuredPeer(iface, others);
  return [
    ...(peer ? [{ op: "delete_peer_interface", args: [peer.name] }] : []),
    { op: "delete_interface", args: [] },
  ];
}

// ============================================================================
// Save checks
// ============================================================================

export type VirtualEthernetOwnProblemKey =
  | "namePattern"
  | "alreadyConfigured"
  | "peerRequired"
  | "peerPattern"
  | "peerSelf"
  | "mtuBelowIpv6Minimum"
  | "netnsWithVrf"
  | "netnsWithVlans"
  | "netnsWithMtu";

export interface VirtualEthernetOwnProblem {
  key: VirtualEthernetOwnProblemKey;
  area: ProblemArea;
  values?: Record<string, string | number>;
}

/** A problem of a shared leaf (texts in the `ethernet` catalog) or of an own leaf or rule. */
export type VirtualEthernetProblem = EthernetProblem | VirtualEthernetOwnProblem;

const OWN_KEYS: readonly string[] = [
  "namePattern",
  "alreadyConfigured",
  "peerRequired",
  "peerPattern",
  "peerSelf",
  "mtuBelowIpv6Minimum",
  "netnsWithVrf",
  "netnsWithVlans",
  "netnsWithMtu",
] satisfies VirtualEthernetOwnProblemKey[];

/** True for a problem whose text is not in the `ethernet` catalog. */
export function isOwnProblem(p: VirtualEthernetProblem): p is VirtualEthernetOwnProblem {
  return OWN_KEYS.includes(p.key);
}

function own(key: VirtualEthernetOwnProblemKey, values?: Record<string, string | number>): VirtualEthernetOwnProblem {
  return values ? { key, area: "basic", values } : { key, area: "basic" };
}

/**
 * The first reason the lab would reject this save, or null. `others` are the
 * other configured virtual-ethernet interfaces. A rule across leaves or
 * interfaces is applied only when this save changes a leaf it reads, so a
 * stored state does not hold an unrelated edit up.
 */
export function virtualEthernetProblem(
  original: VirtualEthernetInterface | null,
  form: VirtualEthernetForm,
  caps: Caps,
  others: VirtualEthernetOther[],
): VirtualEthernetProblem | null {
  const sub = virtualEthernetSubCapabilities(caps);
  if (!caps || !sub) return sharedProblem("capabilitiesMissing", "basic");
  const n = normalize(form, caps);
  const stored = original ? normalize(virtualEthernetForm(original), caps) : null;
  const name = original ? original.name : n.name;
  if (!original) {
    if (!n.name) return sharedProblem("nameRequired", "basic");
    if (!NAME_RE.test(n.name)) return own("namePattern");
    if (others.some((o) => o.name === n.name)) return own("alreadyConfigured", { name: n.name });
  }

  // The pair: the peer is required, and a new peer end is created with this save.
  if (!n.peer_name) return own("peerRequired");
  if (!stored || n.peer_name !== stored.peer_name) {
    if (!NAME_RE.test(n.peer_name)) return own("peerPattern");
    if (n.peer_name === name) return own("peerSelf");
    // Re-pairing onto an end of another pair commits, but leaves ends that no longer point back.
    if (others.some((o) => o.name === n.peer_name)) return own("alreadyConfigured", { name: n.peer_name });
  }

  const shared = subProblem(stored, n, sub, VIRTUAL_ETHERNET_RULES);
  if (shared) return shared;

  if (n.mtu !== (stored?.mtu ?? "")) {
    if (n.mtu && Number(n.mtu) < IPV6_MIN_MTU) return own("mtuBelowIpv6Minimum", { min: IPV6_MIN_MTU });
    // A lower MTU must still hold every stored VLAN.
    const below = original ? mtuBelowVlanProblem(original, n.mtu) : null;
    if (below) return below;
  }

  // An end in a network namespace takes no VRF, no VLAN and no MTU set or changed with it.
  if (n.netns) {
    const placed = !stored?.netns;
    if (n.vrf && (placed || n.vrf !== stored?.vrf)) return own("netnsWithVrf");
    if (placed && original && original.vif.length + original.vif_s.length > 0) return own("netnsWithVlans");
    if (n.mtu !== (stored?.mtu ?? "")) return own("netnsWithMtu");
  }
  return null;
}

export interface VirtualEthernetDeleteProblem {
  key: "inNamespace";
  values: { name: string };
}

/**
 * The reason the lab would fail the delete, or null: deleting a pair with an
 * end in a network namespace fails at apply and leaves the other end behind.
 */
export function virtualEthernetDeleteProblem(
  iface: VirtualEthernetOther,
  others: VirtualEthernetOther[],
): VirtualEthernetDeleteProblem | null {
  const peer = configuredPeer(iface, others);
  // Proven on pairs only: an end left without its pair is still offered for delete.
  const inNamespace = peer ? [iface, peer].find((end) => end.netns) : undefined;
  return inNamespace ? { key: "inNamespace", values: { name: inNamespace.name } } : null;
}
