/**
 * Draft, validation, and submit for the unified DHCP server modal.
 *
 * Create sends the fields the operator filled in. Update diffs the draft
 * against the stored subnet so an unchanged save sends nothing, a cleared
 * optional leaf emits its delete, and an unchanged list is left alone.
 * The write target is the stored network and subnet, never the draft.
 */

import {
  dhcpServerService,
  DHCPServerService,
  type DHCPBatchOperation,
  type DHCPCapabilitiesResponse,
  type DHCPConfigResponse,
  type DHCPRange,
  type DHCPServerRanges,
  type DHCPSubnet,
  type CreateSubnetConfig,
  type UpdateSubnetConfig,
} from "@/lib/api/dhcp-server";
import type { VyOSResponse } from "@/lib/types/api";
import { ipv4ToNumber, isIPv4Address } from "@/lib/validators/ipv4-address";
import { isIPv4Prefix } from "@/lib/validators/ipv4-prefix";
import { isAsciiText } from "@/lib/validators/config-value";
import { isFqdn } from "@/lib/validators/ip-address";
import { isTagName } from "@/lib/validators/tag-name";
import { text, texts } from "@/lib/save-ops";
import { firstRangeIssue } from "@/lib/save-issue";
import { descriptionIssue, type DescriptionProblemKey } from "@/lib/validators/description";
import { firstFreeNumber, wholeText, type NumberRange } from "@/lib/validators/number-range";

export interface ServerDraft {
  mode: "new" | "existing";
  networkName: string;
  selectedNetwork: string;
  description: string;
  subnet: string;
  defaultRouter: string;
  domainName: string;
  lease: string;
  nameServers: string[];
  domainSearch: string[];
  ranges: DHCPRange[];
  excludes: string[];
  bootfileName: string;
  bootfileServer: string;
  tftpServerName: string;
  timeServers: string[];
  ntpServers: string[];
  winsServers: string[];
  timeOffset: string;
  clientPrefixLength: string;
  wpadUrl: string;
  pingCheck: boolean;
  enableFailover: boolean;
  disabled: boolean;
}

export interface ServerFieldSupport {
  hasSubnetId: boolean;
  pingCheck: boolean;
  enableFailover: boolean;
  bootfileName: boolean;
  bootfileServer: boolean;
  tftpServerName: boolean;
  timeServers: boolean;
  ntpServers: boolean;
  winsServers: boolean;
  timeOffset: boolean;
  clientPrefixLength: boolean;
  wpadUrl: boolean;
  subnetDisable: boolean;
}

export interface ServerEditTarget {
  network: string;
  subnet: DHCPSubnet;
}

export function serverFieldSupport(
  capabilities: DHCPCapabilitiesResponse | null | undefined,
): ServerFieldSupport {
  const fields = capabilities?.fields;
  return {
    hasSubnetId: fields?.subnet_id.supported ?? false,
    pingCheck: fields?.ping_check.supported ?? false,
    enableFailover: fields?.enable_failover.supported ?? false,
    bootfileName: fields?.bootfile_name.supported ?? false,
    bootfileServer: fields?.bootfile_server.supported ?? false,
    tftpServerName: fields?.tftp_server_name.supported ?? false,
    timeServers: fields?.time_servers.supported ?? false,
    ntpServers: fields?.ntp_servers.supported ?? false,
    winsServers: fields?.wins_servers.supported ?? false,
    timeOffset: fields?.time_offset.supported ?? false,
    clientPrefixLength: fields?.client_prefix_length.supported ?? false,
    wpadUrl: fields?.wpad_url.supported ?? false,
    subnetDisable: fields?.subnet_disable.supported ?? false,
  };
}

export function emptyServerDraft(): ServerDraft {
  return {
    mode: "new",
    networkName: "",
    selectedNetwork: "",
    description: "",
    subnet: "",
    defaultRouter: "",
    domainName: "",
    lease: "86400",
    nameServers: [""],
    domainSearch: [],
    ranges: [{ range_id: "0", start: "", stop: "" }],
    excludes: [],
    bootfileName: "",
    bootfileServer: "",
    tftpServerName: "",
    timeServers: [],
    ntpServers: [],
    winsServers: [],
    timeOffset: "",
    clientPrefixLength: "",
    wpadUrl: "",
    pingCheck: false,
    enableFailover: false,
    disabled: false,
  };
}

export function serverDraftFrom(network: string, subnet: DHCPSubnet): ServerDraft {
  return {
    mode: "existing",
    networkName: network,
    selectedNetwork: network,
    description: subnet.description ?? "",
    subnet: subnet.subnet,
    defaultRouter: subnet.default_router || "",
    domainName: subnet.domain_name || "",
    lease: subnet.lease || "",
    nameServers: subnet.name_servers.length > 0 ? [...subnet.name_servers] : [""],
    domainSearch: [...subnet.domain_search],
    ranges:
      subnet.ranges.length > 0
        ? subnet.ranges.map((range) => ({
            range_id: range.range_id,
            start: range.start,
            stop: range.stop,
          }))
        : [{ range_id: "0", start: "", stop: "" }],
    excludes: [...subnet.excludes],
    bootfileName: subnet.bootfile_name || "",
    bootfileServer: subnet.bootfile_server || "",
    tftpServerName: subnet.tftp_server_name || "",
    timeServers: [...subnet.time_servers],
    ntpServers: [...subnet.ntp_servers],
    winsServers: [...subnet.wins_servers],
    timeOffset: subnet.time_offset || "",
    clientPrefixLength: subnet.client_prefix_length || "",
    wpadUrl: subnet.wpad_url || "",
    pingCheck: subnet.ping_check,
    enableFailover: subnet.enable_failover,
    disabled: subnet.disable ?? false,
  };
}

/** True when a valid IPv4 address falls inside a valid CIDR. */
export function isIPInSubnet(ip: string, subnet: string): boolean {
  if (!isIPv4Address(ip) || !isIPv4Prefix(subnet)) return false;
  const [subnetIP, prefixStr] = subnet.split("/");
  const prefix = parseInt(prefixStr, 10);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipv4ToNumber(ip) & mask) === (ipv4ToNumber(subnetIP) & mask);
}

/** Why the commit would refuse a range of `subnet` beside its `others`, or null. Any overlap is refused. */
export function rangeError(range: DHCPRange, others: DHCPRange[], subnet: string): ServerPoolError | null {
  const start = text(range.start);
  const stop = text(range.stop);
  if (!isValidIPRange(start, stop, subnet)) return { key: "subnetForm.errors.rangeInvalid", values: { start, stop } };
  const overlaps = filledRanges(others).some(
    (other) => ipv4ToNumber(start) <= ipv4ToNumber(other.stop) && ipv4ToNumber(other.start) <= ipv4ToNumber(stop),
  );
  return overlaps ? { key: "subnetForm.errors.rangeOverlap", values: { start, stop } } : null;
}

function isValidIPRange(start: string, stop: string, subnet: string): boolean {
  if (!isIPv4Address(start) || !isIPv4Address(stop)) return false;
  if (!isIPInSubnet(start, subnet) || !isIPInSubnet(stop, subnet)) return false;
  return ipv4ToNumber(start) <= ipv4ToNumber(stop);
}

/** A numeric field outside its range; the modal names it by its label. */
type ServerRangeError = { key: "rangeError"; field: "lease" | "clientPrefixLength"; values: Record<string, string | number> };

/** An address range outside the subnet, reversed, or over another range. */
export type ServerPoolError = {
  key: "subnetForm.errors.rangeInvalid" | "subnetForm.errors.rangeOverlap";
  values: { start: string; stop: string };
};

/** A description the lab refuses; the modal words it from `common`. */
type ServerDescriptionError = { key: DescriptionProblemKey; values: Record<string, string | number> };

/** Message key (in the dhcpServer namespace) for a server-modal validation error, a range error, or a description error. */
export type ServerFormError =
  | ServerRangeError
  | ServerDescriptionError
  | { key: "subnetForm.errors.networkNameRequired" }
  | { key: "subnetForm.errors.networkNameInvalid" }
  | { key: "subnetForm.errors.selectExistingNetwork" }
  | { key: "subnetForm.errors.subnetRequired" }
  | { key: "subnetForm.errors.subnetInvalid" }
  | { key: "subnetForm.errors.defaultRouterRequired" }
  | { key: "subnetForm.errors.defaultRouterInvalid" }
  | { key: "subnetForm.errors.defaultRouterOutside" }
  | { key: "subnetForm.errors.nameServerRequired" }
  | { key: "subnetForm.errors.nameServerInvalid"; values: { value: string } }
  | { key: "subnetForm.errors.domainNameRequired" }
  | { key: "subnetForm.errors.domainNameInvalid" }
  | { key: "subnetForm.errors.domainSearchInvalid"; values: { value: string } }
  | { key: "subnetForm.errors.leaseRequired" }
  | { key: "subnetForm.errors.rangeRequired" }
  | ServerPoolError
  | { key: "subnetForm.errors.excludeInvalid"; values: { value: string } }
  | { key: "subnetForm.errors.excludeOutside"; values: { value: string } }
  | { key: "subnetForm.errors.bootfileNameInvalid" }
  | { key: "subnetForm.errors.bootfileServerInvalid" }
  | { key: "subnetForm.errors.tftpServerNameInvalid" }
  | { key: "subnetForm.errors.timeOffsetInvalid" }
  | { key: "subnetForm.errors.timeServerInvalid"; values: { value: string } }
  | { key: "subnetForm.errors.ntpServerInvalid"; values: { value: string } }
  | { key: "subnetForm.errors.winsServerInvalid"; values: { value: string } };

/** The lab bound of `bootfile-name`. */
const BOOTFILE_NAME_MAX = 253;

/** What the lab `bootfile-server` and `tftp-server-name` leaves take. */
const isIPv4OrFqdn = (value: string) => isIPv4Address(value) || isFqdn(value);

function serverError(
  key: Exclude<ServerFormError, { values: unknown }>["key"],
): ServerFormError {
  return { key };
}

/**
 * The checks of create and edit. `stored` is the subnet the save writes to; the gateway, name servers,
 * domain name and lease are optional on the device, so only create asks for them.
 */
export function validateServerShared(
  draft: ServerDraft,
  stored: Pick<DHCPSubnet, "subnet" | "ranges" | "static_mappings">,
  ranges: DHCPServerRanges,
): ServerFormError | null {
  const subnetCidr = stored.subnet;
  const router = draft.defaultRouter.trim();
  if (router && !isIPv4Address(router)) {
    return serverError("subnetForm.errors.defaultRouterInvalid");
  }
  if (router && !isIPInSubnet(router, subnetCidr)) {
    return serverError("subnetForm.errors.defaultRouterOutside");
  }

  for (const ns of texts(draft.nameServers)) {
    if (!isIPv4Address(ns)) {
      return { key: "subnetForm.errors.nameServerInvalid", values: { value: ns } };
    }
  }

  if (draft.domainName.trim() && !isFqdn(draft.domainName.trim())) {
    return serverError("subnetForm.errors.domainNameInvalid");
  }

  for (const ds of texts(draft.domainSearch)) {
    if (!isFqdn(ds)) {
      return { key: "subnetForm.errors.domainSearchInvalid", values: { value: ds } };
    }
  }

  const badNumber = firstRangeIssue(
    { lease: wholeText(draft.lease), clientPrefixLength: wholeText(draft.clientPrefixLength) },
    { lease: ranges.lease, clientPrefixLength: ranges.client_prefix_length },
  );
  if (badNumber) return { key: badNumber.problem, field: badNumber.field, values: badNumber.params };

  // A blank row is one the user added and never filled; a stored range is removed with its row's button.
  const storedIds = new Set(stored.ranges.map((range) => range.range_id));
  const pools = draft.ranges.filter((range) => text(range.start) || text(range.stop) || storedIds.has(range.range_id));
  // The commit wants a range or a static mapping.
  if (pools.length === 0 && stored.static_mappings.length === 0) {
    return serverError("subnetForm.errors.rangeRequired");
  }
  for (const [index, range] of pools.entries()) {
    const badRange = rangeError(range, pools.slice(0, index), subnetCidr);
    if (badRange) return badRange;
  }

  for (const exclude of texts(draft.excludes)) {
    if (!isIPv4Address(exclude)) {
      return { key: "subnetForm.errors.excludeInvalid", values: { value: exclude } };
    }
    if (!isIPInSubnet(exclude, subnetCidr)) {
      return { key: "subnetForm.errors.excludeOutside", values: { value: exclude } };
    }
  }

  const bootfileName = draft.bootfileName.trim();
  if (bootfileName && !isAsciiText(bootfileName, BOOTFILE_NAME_MAX)) {
    return serverError("subnetForm.errors.bootfileNameInvalid");
  }
  const bootfileServer = draft.bootfileServer.trim();
  if (bootfileServer && !isIPv4OrFqdn(bootfileServer)) {
    return serverError("subnetForm.errors.bootfileServerInvalid");
  }
  const tftpServerName = draft.tftpServerName.trim();
  if (tftpServerName && !isIPv4OrFqdn(tftpServerName)) {
    return serverError("subnetForm.errors.tftpServerNameInvalid");
  }
  const timeOffset = draft.timeOffset.trim();
  if (timeOffset && !/^-?[0-9]+$/.test(timeOffset)) {
    return serverError("subnetForm.errors.timeOffsetInvalid");
  }

  for (const ts of texts(draft.timeServers)) {
    if (!isIPv4Address(ts)) {
      return { key: "subnetForm.errors.timeServerInvalid", values: { value: ts } };
    }
  }
  for (const ntp of texts(draft.ntpServers)) {
    if (!isIPv4Address(ntp)) {
      return { key: "subnetForm.errors.ntpServerInvalid", values: { value: ntp } };
    }
  }
  for (const wins of texts(draft.winsServers)) {
    if (!isIPv4Address(wins)) {
      return { key: "subnetForm.errors.winsServerInvalid", values: { value: wins } };
    }
  }

  const described = descriptionIssue(draft.description.trim());
  return described ? { key: described.problem, values: described.params } : null;
}

export function validateServerCreate(draft: ServerDraft, ranges: DHCPServerRanges): ServerFormError | null {
  if (draft.mode === "new") {
    if (!draft.networkName.trim()) {
      return serverError("subnetForm.errors.networkNameRequired");
    }
    if (!isTagName(draft.networkName.trim())) {
      return serverError("subnetForm.errors.networkNameInvalid");
    }
  } else if (!draft.selectedNetwork) {
    return serverError("subnetForm.errors.selectExistingNetwork");
  }

  if (!draft.subnet.trim()) {
    return serverError("subnetForm.errors.subnetRequired");
  }
  if (!isIPv4Prefix(draft.subnet.trim())) {
    return serverError("subnetForm.errors.subnetInvalid");
  }
  if (!draft.defaultRouter.trim()) {
    return serverError("subnetForm.errors.defaultRouterRequired");
  }
  if (texts(draft.nameServers).length === 0) {
    return serverError("subnetForm.errors.nameServerRequired");
  }
  if (!draft.domainName.trim()) {
    return serverError("subnetForm.errors.domainNameRequired");
  }
  if (!draft.lease.trim()) {
    return serverError("subnetForm.errors.leaseRequired");
  }
  return validateServerShared(draft, { subnet: draft.subnet.trim(), ranges: [], static_mappings: [] }, ranges);
}

/**
 * Why a new subnet clashes with what is configured, or null. The commit refuses a subnet that overlaps
 * any other, in a disabled network too; a new network of a stored name would write onto that one.
 */
export function serverClash(
  draft: ServerDraft,
  config: DHCPConfigResponse,
):
  | { key: "subnetForm.errors.networkNameTaken"; values: { network: string } }
  | { key: "subnetForm.errors.subnetOverlap"; values: { subnet: string; network: string } }
  | null {
  const name = draft.networkName.trim();
  if (draft.mode === "new" && config.shared_networks.some((network) => network.name === name)) {
    return { key: "subnetForm.errors.networkNameTaken", values: { network: name } };
  }
  const added = draft.subnet.trim();
  const base = (cidr: string) => cidr.split("/")[0];
  for (const network of config.shared_networks) {
    // Two prefixes overlap when one holds the other's network address.
    const other = network.subnets.find(
      ({ subnet }) => isIPInSubnet(base(added), subnet) || isIPInSubnet(base(subnet), added),
    );
    if (other) return { key: "subnetForm.errors.subnetOverlap", values: { subnet: other.subnet, network: network.name } };
  }
  return null;
}

function filledRanges(ranges: DHCPRange[]): Required<Pick<DHCPRange, "range_id" | "start" | "stop">>[] {
  return ranges
    .filter((range) => text(range.start) && text(range.stop))
    .map((range) => ({
      range_id: range.range_id,
      start: text(range.start),
      stop: text(range.stop),
    }));
}

function sameList(draft: string[], stored: string[] | undefined): boolean {
  const next = texts(draft);
  const prev = stored ?? [];
  return next.length === prev.length && next.every((value, index) => value === prev[index]);
}

function sameRanges(draft: DHCPRange[], stored: DHCPRange[]): boolean {
  const next = filledRanges(draft);
  const prev = filledRanges(stored);
  return (
    next.length === prev.length &&
    next.every(
      (range, index) =>
        range.range_id === prev[index].range_id &&
        range.start === prev[index].start &&
        range.stop === prev[index].stop,
    )
  );
}

function changedText(
  draft: string,
  stored: string | null | undefined,
): { set?: string; delete: boolean } | null {
  const next = draft.trim();
  const prev = text(stored);
  if (next === prev) return null;
  if (next) return { set: next, delete: false };
  return { delete: true };
}

function assignText(
  payload: UpdateSubnetConfig,
  supported: boolean,
  draft: string,
  stored: string | null | undefined,
  setKey: "default_router" | "domain_name" | "lease" | "bootfile_name" | "bootfile_server" | "tftp_server_name" | "time_offset" | "client_prefix_length" | "wpad_url",
  deleteKey:
    | "delete_default_router"
    | "delete_domain_name"
    | "delete_lease"
    | "delete_bootfile_name"
    | "delete_bootfile_server"
    | "delete_tftp_server_name"
    | "delete_time_offset"
    | "delete_client_prefix_length"
    | "delete_wpad_url",
) {
  if (!supported) return;
  const change = changedText(draft, stored);
  if (!change) return;
  if (change.set) payload[setKey] = change.set;
  if (change.delete) payload[deleteKey] = true;
}

function assignList(
  payload: UpdateSubnetConfig,
  supported: boolean,
  draft: string[],
  stored: string[] | undefined,
  key: "time_servers" | "ntp_servers" | "wins_servers",
) {
  if (!supported || sameList(draft, stored)) return;
  payload[key] = texts(draft);
}

export function buildServerCreate(
  draft: ServerDraft,
  support: ServerFieldSupport,
  subnetId: number | undefined,
  catalogOperations: DHCPBatchOperation[],
): CreateSubnetConfig {
  const config: CreateSubnetConfig = {
    network_name: draft.mode === "new" ? draft.networkName.trim() : draft.selectedNetwork,
    subnet: draft.subnet.trim(),
    default_router: draft.defaultRouter.trim(),
    name_servers: texts(draft.nameServers),
    domain_name: draft.domainName.trim(),
    lease: wholeText(draft.lease),
    ranges: filledRanges(draft.ranges),
  };
  if (support.hasSubnetId && subnetId !== undefined) {
    config.subnet_id = subnetId;
  }
  const description = draft.description.trim();
  if (description) config.description = description;
  const excludes = texts(draft.excludes);
  if (excludes.length > 0) config.excludes = excludes;
  const domainSearch = texts(draft.domainSearch);
  if (domainSearch.length > 0) config.domain_search = domainSearch;
  if (support.pingCheck && draft.pingCheck) config.ping_check = true;
  if (support.enableFailover && draft.enableFailover) config.enable_failover = true;
  if (support.bootfileName && draft.bootfileName.trim()) config.bootfile_name = draft.bootfileName.trim();
  if (support.bootfileServer && draft.bootfileServer.trim()) config.bootfile_server = draft.bootfileServer.trim();
  if (support.tftpServerName && draft.tftpServerName.trim()) config.tftp_server_name = draft.tftpServerName.trim();
  const timeServers = support.timeServers ? texts(draft.timeServers) : [];
  if (timeServers.length > 0) config.time_servers = timeServers;
  const ntpServers = support.ntpServers ? texts(draft.ntpServers) : [];
  if (ntpServers.length > 0) config.ntp_servers = ntpServers;
  const winsServers = support.winsServers ? texts(draft.winsServers) : [];
  if (winsServers.length > 0) config.wins_servers = winsServers;
  if (support.timeOffset && draft.timeOffset.trim()) config.time_offset = draft.timeOffset.trim();
  if (support.clientPrefixLength && draft.clientPrefixLength.trim()) {
    config.client_prefix_length = wholeText(draft.clientPrefixLength);
  }
  if (support.wpadUrl && draft.wpadUrl.trim()) config.wpad_url = draft.wpadUrl.trim();
  if (catalogOperations.length > 0) config.catalog_operations = catalogOperations;
  return config;
}

export function buildServerUpdate(
  existing: ServerEditTarget,
  draft: ServerDraft,
  support: ServerFieldSupport,
  catalogOperations: DHCPBatchOperation[],
): UpdateSubnetConfig | null {
  const stored = existing.subnet;
  const payload: UpdateSubnetConfig = {
    network_name: existing.network,
    subnet: stored.subnet,
  };

  assignText(payload, true, draft.defaultRouter, stored.default_router, "default_router", "delete_default_router");
  assignText(payload, true, draft.domainName, stored.domain_name, "domain_name", "delete_domain_name");
  assignText(payload, true, wholeText(draft.lease), wholeText(stored.lease), "lease", "delete_lease");
  if (!sameList(draft.nameServers, stored.name_servers)) {
    payload.name_servers = texts(draft.nameServers);
  }
  if (!sameRanges(draft.ranges, stored.ranges)) {
    payload.ranges = filledRanges(draft.ranges);
  }
  if (!sameList(draft.excludes, stored.excludes)) {
    payload.excludes = texts(draft.excludes);
  }
  if (!sameList(draft.domainSearch, stored.domain_search)) {
    payload.domain_search = texts(draft.domainSearch);
  }

  const description = changedText(draft.description, stored.description);
  if (description?.set) payload.description = description.set;
  if (description?.delete) payload.delete_description = true;

  assignText(payload, support.bootfileName, draft.bootfileName, stored.bootfile_name, "bootfile_name", "delete_bootfile_name");
  assignText(payload, support.bootfileServer, draft.bootfileServer, stored.bootfile_server, "bootfile_server", "delete_bootfile_server");
  assignText(payload, support.tftpServerName, draft.tftpServerName, stored.tftp_server_name, "tftp_server_name", "delete_tftp_server_name");
  assignText(payload, support.timeOffset, draft.timeOffset, stored.time_offset, "time_offset", "delete_time_offset");
  assignText(
    payload,
    support.clientPrefixLength,
    wholeText(draft.clientPrefixLength),
    wholeText(stored.client_prefix_length),
    "client_prefix_length",
    "delete_client_prefix_length",
  );
  assignText(payload, support.wpadUrl, draft.wpadUrl, stored.wpad_url, "wpad_url", "delete_wpad_url");

  assignList(payload, support.timeServers, draft.timeServers, stored.time_servers, "time_servers");
  assignList(payload, support.ntpServers, draft.ntpServers, stored.ntp_servers, "ntp_servers");
  assignList(payload, support.winsServers, draft.winsServers, stored.wins_servers, "wins_servers");

  if (support.pingCheck && draft.pingCheck !== stored.ping_check) {
    if (draft.pingCheck) payload.ping_check = true;
    else payload.delete_ping_check = true;
  }
  if (support.enableFailover && draft.enableFailover !== stored.enable_failover) {
    if (draft.enableFailover) payload.enable_failover = true;
    else payload.delete_enable_failover = true;
  }
  if (support.subnetDisable && draft.disabled !== (stored.disable ?? false)) {
    payload.disable = draft.disabled;
  }
  if (catalogOperations.length > 0) {
    payload.catalog_operations = catalogOperations;
  }

  const changed = Object.keys(payload).some((key) => key !== "network_name" && key !== "subnet");
  return changed ? payload : null;
}

export async function submitServerCreate(
  draft: ServerDraft,
  support: ServerFieldSupport,
  subnetId: number | undefined,
  catalogOperations: DHCPBatchOperation[],
  service: DHCPServerService = dhcpServerService,
): Promise<VyOSResponse> {
  return service.createSubnet(buildServerCreate(draft, support, subnetId, catalogOperations));
}

export async function submitServerUpdate(
  existing: ServerEditTarget,
  draft: ServerDraft,
  support: ServerFieldSupport,
  catalogOperations: DHCPBatchOperation[],
  service: DHCPServerService = dhcpServerService,
): Promise<VyOSResponse | null> {
  const payload = buildServerUpdate(existing, draft, support, catalogOperations);
  if (!payload) return null;
  return service.updateSubnet(payload);
}

/** Lowest subnet-id not used by any subnet in the config. */
export function nextSubnetId(config: DHCPConfigResponse, range: NumberRange): number | undefined {
  const used = config.shared_networks.flatMap((network) => network.subnets.map((subnet) => subnet.subnet_id ?? 0));
  return firstFreeNumber(used, range.min, range) ?? undefined;
}
