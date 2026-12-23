/**
 * The decisions of the first-run router setup (`/vyos/router-setup`): what the wizard starts from,
 * what it refuses before the router is asked, and what it sends. The wizard only renders them.
 */

import type {
  RouterSetupFailure,
  RouterSetupOffer,
  RouterSetupPort,
  RouterSetupRequest,
  WanMode,
} from "@/lib/api/router-setup";
import { FeatureGroup } from "@/lib/api/user-management";
import { reasonKey, type RouterAccessReasonKey } from "@/components/sites/router-access";
import { withPendingValue } from "@/lib/multi-value-pending";
import { quoteIn } from "@/lib/validators/config-value";
import { canonicalAddress, isIPAddress } from "@/lib/validators/ip-address";
import { ipv4ToNumber, isIPv4Address } from "@/lib/validators/ipv4-address";
import { ANY_WHOLE, inRange, wholeText, type NumberRange } from "@/lib/validators/number-range";

/** Every group whose settings the setup writes (`FEATURES` in the backend's `router_setup`). */
export const ROUTER_SETUP_FEATURES: readonly FeatureGroup[] = [
  FeatureGroup.ETHERNET,
  FeatureGroup.PPPOE,
  FeatureGroup.STATIC_ROUTES,
  FeatureGroup.DHCP,
  FeatureGroup.DNS_FORWARDING,
  FeatureGroup.ROUTER_ADVERT,
  FeatureGroup.NAT,
  FeatureGroup.SYSTEM,
  FeatureGroup.NTP,
  FeatureGroup.FIREWALL_GROUPS,
  FeatureGroup.FIREWALL_POLICIES,
  FeatureGroup.FIREWALL_ZONES,
  FeatureGroup.FIREWALL_GLOBAL_OPTIONS,
  FeatureGroup.FIREWALL_FLOWTABLES,
];

export type SetupStep = "wan" | "lan" | "router" | "review";
export const SETUP_STEPS: readonly SetupStep[] = ["wan", "lan", "router", "review"];

/** The setup as it is being filled in, every number and address as typed. */
export interface SetupDraft {
  wanPort: string;
  mode: WanMode;
  vlan: string;
  wanAddress: string;
  gateway: string;
  nameServers: string[];
  nameServerTyped: string;
  username: string;
  password: string;
  ipv6: boolean;
  prefixLength: string;
  lanPort: string;
  /** Null while the suggested one is used (`suggestedLan`). */
  lanAddress: string | null;
  hostName: string;
  timeZone: string;
  zones: boolean;
  hardwareOffload: boolean;
}

// ============================================================================
// Networks
// ============================================================================

interface Network {
  first: number;
  last: number;
  length: number;
  host: number;
}

/** The network of an address with a length (`192.0.2.1/24`), or null for text that is none. */
function networkOf(value: string): Network | null {
  const [address, length, ...rest] = value.trim().split("/");
  if (rest.length > 0 || !isIPv4Address(address) || !/^(\d|[12]\d|3[0-2])$/.test(length ?? "")) return null;
  const size = 2 ** (32 - Number(length));
  const host = ipv4ToNumber(address);
  const first = Math.floor(host / size) * size;
  return { first, last: first + size - 1, length: Number(length), host };
}

/** Whether it is an address a host can have in its network. */
function isHost({ first, last, length, host }: Network): boolean {
  return length > 30 || (host !== first && host !== last);
}

const overlaps = (a: Network, b: Network) => a.first <= b.last && b.first <= a.last;

const isIPv4WithLength = (value: string) => networkOf(value) !== null;

// ============================================================================
// What the wizard starts from
// ============================================================================

const portOf = (offer: RouterSetupOffer, name: string): RouterSetupPort | undefined =>
  offer.ports.find((port) => port.name === name);

/** The WAN's fields for a port: it goes on as it is configured now, else with DHCP. */
export function wanDefaults(
  offer: RouterSetupOffer,
  name: string,
): Pick<SetupDraft, "wanPort" | "mode" | "wanAddress" | "gateway" | "nameServers" | "nameServerTyped"> {
  const address = portOf(offer, name)?.configured.find(isIPv4WithLength) ?? "";
  const network = networkOf(address);
  const gateway = offer.default_gateway ?? "";
  const uplink = network !== null && isIPv4Address(gateway) && overlaps(network, networkOf(`${gateway}/32`)!);
  return {
    wanPort: name,
    mode: uplink ? "static" : "dhcp",
    wanAddress: uplink ? address : "",
    gateway: uplink ? gateway : "",
    nameServers: offer.name_servers,
    nameServerTyped: "",
  };
}

/** The port that looks like the uplink: with the default gateway's network or DHCP on it, else the first one. */
function likelyWan(offer: RouterSetupOffer): string {
  const free = offer.ports.filter((port) => port.name !== offer.published_on);
  const uplink =
    free.find((port) => wanDefaults(offer, port.name).mode === "static") ??
    free.find((port) => port.configured.includes("dhcp"));
  return (uplink ?? free[0])?.name ?? "";
}

/** The LAN port for a WAN port: the one an appliance publishes VyManager on, else the first other one. */
export function lanPortFor(offer: RouterSetupOffer, wanPort: string, present = ""): string {
  if (offer.published_on !== null) return offer.published_on;
  if (present !== "" && present !== wanPort) return present;
  return offer.ports.find((port) => port.name !== wanPort)?.name ?? "";
}

/** `browserZone` is used for a router with no time zone set, when the router knows it. */
export function initialDraft(offer: RouterSetupOffer, browserZone: string): SetupDraft {
  const wanPort = likelyWan(offer);
  return {
    ...wanDefaults(offer, wanPort),
    vlan: "",
    username: "",
    password: "",
    ipv6: true,
    prefixLength: "56",
    lanPort: lanPortFor(offer, wanPort),
    lanAddress: null,
    hostName: offer.host_name ?? "",
    timeZone: offer.time_zone ?? (offer.time_zones.includes(browserZone) ? browserZone : "UTC"),
    zones: false,
    hardwareOffload: false,
  };
}

/** The networks the router is on beside the LAN's own, the WAN's typed one among them. */
function otherNetworks(offer: RouterSetupOffer, draft: SetupDraft): { name: string; network: Network }[] {
  // The WAN port's present addresses go, unless it goes on with DHCP.
  const gone = draft.mode === "dhcp" && draft.vlan.trim() === "" ? [draft.lanPort] : [draft.lanPort, draft.wanPort];
  const found = offer.addresses.filter((entry) => !gone.includes(entry.interface));
  if (draft.mode === "static") found.push({ interface: draft.wanPort, address: draft.wanAddress });
  return found.flatMap(({ interface: name, address }) => {
    const network = networkOf(address);
    return network ? [{ name, network }] : [];
  });
}

/** What the LAN starts with where the port has no address of its own. */
const LAN_ADDRESSES = ["192.168.1.1/24", "192.168.2.1/24", "192.168.100.1/24", "10.0.0.1/24", "172.16.0.1/24"];

/**
 * The LAN address the wizard suggests: the port's own, else the first of `LAN_ADDRESSES` the router
 * is not on already. `instead` is the usual one when another had to be taken.
 */
export function suggestedLan(offer: RouterSetupOffer, draft: SetupDraft): { address: string; instead: string | null } {
  const others = otherNetworks(offer, draft);
  const free = (address: string) => {
    const network = networkOf(address);
    return network !== null && !others.some((other) => overlaps(other.network, network));
  };
  const range = offer.ranges.lan_prefix ?? ANY_WHOLE;
  const own = portOf(offer, draft.lanPort)?.configured.find((address) => {
    const network = networkOf(address);
    return network !== null && inRange(String(network.length), range);
  });
  const usual = own ?? LAN_ADDRESSES[0];
  const address = [usual, ...LAN_ADDRESSES].find(free) ?? usual;
  return { address, instead: address === usual ? null : usual };
}

export const lanAddressOf = (offer: RouterSetupOffer, draft: SetupDraft): string =>
  (draft.lanAddress ?? suggestedLan(offer, draft).address).trim();

// ============================================================================
// What is refused before the router is asked
// ============================================================================

export type SetupProblem =
  | {
      key:
        | "wanPort"
        | "wanAddress"
        | "gateway"
        | "nameServerRequired"
        | "username"
        | "password"
        | "lanPort"
        | "lanAddress"
        | "hostName"
        | "timeZone";
    }
  | { key: "vlan" | "prefixLength" | "lanPrefix"; values: NumberRange }
  | { key: "nameServer"; values: { value: string } }
  | { key: "tooLong"; values: { max: number } }
  | { key: "lanOverlap"; values: { name: string } };

const nameServersOf = (draft: SetupDraft) => withPendingValue(draft.nameServers, draft.nameServerTyped, canonicalAddress);

/** A PPPoE account value the router takes: ASCII with no quote. */
const isCredential = (value: string) => /^[\x20-\x7e]+$/.test(value) && quoteIn(value) === null;

function wanProblem(offer: RouterSetupOffer, draft: SetupDraft): SetupProblem | null {
  const { ranges, limits } = offer;
  if (draft.wanPort === "") return { key: "wanPort" };
  if (draft.vlan.trim() !== "" && ranges.vlan && !inRange(wholeText(draft.vlan), ranges.vlan)) {
    return { key: "vlan", values: ranges.vlan };
  }
  if (draft.mode === "static") {
    const network = networkOf(draft.wanAddress);
    if (!network || !isHost(network)) return { key: "wanAddress" };
    const gateway = networkOf(`${draft.gateway.trim()}/32`);
    if (!gateway || !overlaps(gateway, network) || gateway.host === network.host) return { key: "gateway" };
    const servers = nameServersOf(draft);
    const invalid = servers.find((server) => !isIPAddress(server));
    if (invalid !== undefined) return { key: "nameServer", values: { value: invalid } };
    if (servers.length === 0) return { key: "nameServerRequired" };
  }
  if (draft.mode === "pppoe") {
    if (!isCredential(draft.username)) return { key: "username" };
    if (!isCredential(draft.password)) return { key: "password" };
    const long = [
      [draft.username, limits.authentication_username],
      [draft.password, limits.authentication_password],
    ].find(([value, max]) => max !== undefined && String(value).length > Number(max));
    if (long) return { key: "tooLong", values: { max: Number(long[1]) } };
  }
  // `inRange` takes a blank, which is an unset leaf elsewhere; here it is a length left out.
  const length = wholeText(draft.prefixLength);
  if (draft.ipv6 && ranges.prefix_length && (length === "" || !inRange(length, ranges.prefix_length))) {
    return { key: "prefixLength", values: ranges.prefix_length };
  }
  return null;
}

function lanProblem(offer: RouterSetupOffer, draft: SetupDraft): SetupProblem | null {
  if (draft.lanPort === "" || draft.lanPort === draft.wanPort) return { key: "lanPort" };
  const network = networkOf(lanAddressOf(offer, draft));
  if (!network || !isHost(network)) return { key: "lanAddress" };
  const range = offer.ranges.lan_prefix;
  if (range && !inRange(String(network.length), range)) return { key: "lanPrefix", values: range };
  const other = otherNetworks(offer, draft).find((candidate) => overlaps(candidate.network, network));
  return other ? { key: "lanOverlap", values: { name: other.name } } : null;
}

function routerProblem(draft: SetupDraft): SetupProblem | null {
  if (!/^[A-Za-z0-9][-.A-Za-z0-9]{0,61}[A-Za-z0-9]$/.test(draft.hostName.trim())) return { key: "hostName" };
  return draft.timeZone === "" ? { key: "timeZone" } : null;
}

/** The first thing to correct before the wizard leaves this step. */
export function stepProblem(step: SetupStep, offer: RouterSetupOffer, draft: SetupDraft): SetupProblem | null {
  switch (step) {
    case "wan":
      return wanProblem(offer, draft);
    case "lan":
      return lanProblem(offer, draft);
    case "router":
      return routerProblem(draft);
    case "review":
      return null;
  }
}

// ============================================================================
// What is sent
// ============================================================================

/** The request of a draft every step of which passed. A field of another WAN type than the picked one is left out. */
export function setupRequest(offer: RouterSetupOffer, draft: SetupDraft, hardwareAvailable: boolean): RouterSetupRequest {
  const isStatic = draft.mode === "static";
  const isPppoe = draft.mode === "pppoe";
  return {
    wan: {
      port: draft.wanPort,
      mode: draft.mode,
      vlan: draft.vlan.trim() === "" ? null : Number(draft.vlan),
      address: isStatic ? draft.wanAddress.trim() : null,
      gateway: isStatic ? draft.gateway.trim() : null,
      name_servers: isStatic ? nameServersOf(draft) : [],
      username: isPppoe ? draft.username : null,
      password: isPppoe ? draft.password : null,
      prefix_length: draft.ipv6 ? Number(draft.prefixLength) : null,
    },
    lan_port: draft.lanPort,
    lan_address: lanAddressOf(offer, draft),
    host_name: draft.hostName.trim(),
    time_zone: draft.timeZone,
    zones: draft.zones,
    hardware_offload: draft.hardwareOffload && hardwareAvailable,
  };
}

// ============================================================================
// The review
// ============================================================================

/** The message key (`routerSetup.sections.*`) of each part. */
const SECTION_IDS = [
  "wan", "route", "lan", "dhcp", "dns", "nat", "offload", "firewall", "ipv6", "system", "ntp",
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** A part this version has a name for. */
export const isSectionId = (id: string): id is SectionId => (SECTION_IDS as readonly string[]).includes(id);

/** The pages a part can be edited on later, as keys of the `navigation` messages. */
export type SetupPage =
  | "interfaces" | "staticFailover" | "dhcpServer" | "dnsForwarding" | "nat" | "flowtables" | "globalOptions"
  | "policies" | "zones" | "groups" | "routerAdvert" | "system" | "ntp";

const SECTION_PAGES: Record<SectionId, SetupPage[]> = {
  wan: ["interfaces"],
  route: ["staticFailover"],
  lan: ["interfaces"],
  dhcp: ["dhcpServer"],
  dns: ["dnsForwarding"],
  nat: ["nat"],
  offload: ["flowtables"],
  firewall: ["policies"],
  ipv6: ["routerAdvert"],
  system: ["system"],
  ntp: ["ntp"],
};

/** The pages whose settings these commands of a part are. */
export function sectionPages(id: SectionId, commands: string[]): SetupPage[] {
  const has = (path: string) => commands.some((command) => command.startsWith(`set ${path} `));
  const pages = [...SECTION_PAGES[id]];
  if (id === "offload" && has("firewall global-options")) pages.push("globalOptions");
  if (id === "offload" && has("interfaces ethernet")) pages.push("interfaces");
  if (id === "firewall" && has("firewall zone")) pages.push("zones");
  if (id === "firewall" && has("firewall group")) pages.push("groups");
  return pages;
}

// ============================================================================
// Reasons
// ============================================================================

/** The message key (`routerSetup.reasons.*`) of each reason only this setup gives, or tells in its own words. */
const REASON_KEYS = {
  not_offered: "notOffered",
  wan_port: "wanPort",
  lan_port: "lanPort",
  lan_overlap: "lanOverlap",
  cut_off: "cutOff",
  route_unsafe: "routeUnsafe",
  source_unknown: "sourceUnknown",
  unzoned: "unzoned",
  ui_elsewhere: "uiElsewhere",
  no_hardware_offload: "noHardwareOffload",
  outcome_unknown: "outcomeUnknown",
} as const;

type OwnReason = keyof typeof REASON_KEYS;

/** The translated reasons: this setup's own, and those of every commit VyManager makes for a setup. */
export interface ReasonTexts {
  own: (key: (typeof REASON_KEYS)[OwnReason]) => string;
  shared: (key: RouterAccessReasonKey) => string;
}

/** A failure as text: the translated reason, and what it is about or the router's own lines under it. */
export function setupFailureText({ reason, detail }: RouterSetupFailure, text: ReasonTexts): string {
  const own = reason !== null && Object.hasOwn(REASON_KEYS, reason);
  const told = own ? text.own(REASON_KEYS[reason as OwnReason]) : text.shared(reasonKey(reason));
  return detail ? `${told}\n${detail}` : told;
}

// ============================================================================
// Skipping
// ============================================================================

const skippedKey = (instanceId: string) => `router-setup-skipped:${instanceId}`;

/** Whether this browser was told to leave the setup of this router: it then opens from its button only. */
export function setupSkipped(instanceId: string, storage: Pick<Storage, "getItem"> = localStorage): boolean {
  try {
    return storage.getItem(skippedKey(instanceId)) !== null;
  } catch {
    return false;
  }
}

export function rememberSkipped(instanceId: string, storage: Pick<Storage, "setItem"> = localStorage): void {
  try {
    storage.setItem(skippedKey(instanceId), "1");
  } catch {
    // Without storage the setup opens again on the next visit.
  }
}
