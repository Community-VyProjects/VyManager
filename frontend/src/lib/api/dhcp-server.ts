import type { Messages } from "next-intl";
import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { VyOSResponse } from "../types/api";
import { rangeIssue, saveIssue, type SaveIssue } from "../save-issue";
import { isIPAddress } from "../validators/ip-address";
import { isIPv4Address } from "../validators/ipv4-address";
import { wholeText, type NumberRange } from "../validators/number-range";
import { isTagName } from "../validators/tag-name";
import {
  firstDuplicate,
  flag,
  hasLoadedKey,
  leaf,
  multi,
  op,
  requiredLeaf,
  requiredSecretLeaf,
  secretMaskProblem,
  type SecretMaskProblem,
  text,
  wholeLeaf,
} from "../save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface DhcpRoute {
  prefix: string;
  next_hop: string;
}

export type DhcpCatalogValue = boolean | string | string[] | DhcpRoute[];

/** A catalog leaf is named by its token in `dhcpServer.catalog.labels`. */
export type DhcpCatalogToken = keyof Messages["dhcpServer"]["catalog"]["labels"];
/** The heading over a run of leaves; the screen holds its text. */
export type DhcpCatalogGroup = "subnet" | "options" | "parameters" | "server" | "dynamic-dns";

export interface DhcpCatalogLeaf {
  token: DhcpCatalogToken;
  kind: "flag" | "text" | "multi" | "route";
  choices: string[];
  group: DhcpCatalogGroup;
  /** The bounds of a numeric leaf; null on every other leaf. */
  range: NumberRange | null;
}

export interface DhcpCatalog {
  global: DhcpCatalogLeaf[];
  shared_network: DhcpCatalogLeaf[];
  subnet: DhcpCatalogLeaf[];
  range: DhcpCatalogLeaf[];
  static_mapping: DhcpCatalogLeaf[];
}

export interface DHCPClientClass {
  name: string;
  disable: boolean;
  circuit_id?: string | null;
  remote_id?: string | null;
}

export interface DHCPRange {
  range_id: string;
  start?: string;
  stop?: string;
  catalog?: Record<string, DhcpCatalogValue>;
}

export interface DHCPStaticMapping {
  name: string;
  ip_address?: string;
  mac_address?: string;
  duid?: string;
  disable: boolean;
  description?: string;
  catalog?: Record<string, DhcpCatalogValue>;
}

export interface DHCPSubnet {
  subnet: string;
  subnet_id?: number;
  disable?: boolean;
  description?: string;
  default_router?: string;
  name_servers: string[];
  domain_name?: string;
  domain_search: string[];
  lease?: string;
  ranges: DHCPRange[];
  excludes: string[];
  static_mappings: DHCPStaticMapping[];
  ping_check: boolean;
  enable_failover: boolean;
  bootfile_name?: string;
  bootfile_server?: string;
  tftp_server_name?: string;
  time_servers: string[];
  ntp_servers: string[];
  wins_servers: string[];
  time_offset?: string;
  client_prefix_length?: string;
  wpad_url?: string;
  catalog?: Record<string, DhcpCatalogValue>;
}

export interface DHCPSharedNetwork {
  name: string;
  authoritative: boolean;
  disable?: boolean;
  description?: string;
  name_servers: string[];
  domain_name?: string;
  domain_search: string[];
  ping_check: boolean;
  subnets: DHCPSubnet[];
  catalog?: Record<string, DhcpCatalogValue>;
}

export interface DHCPFailoverConfig {
  mode?: string;
  name?: string;
  source_address?: string;
  remote?: string;
  status?: string;
  certificate?: string;
  ca_certificate?: string;
}

export interface DHCPDdnsDnsServer {
  id: string;
  address?: string;
  port?: string;
}

export interface DHCPDdnsDomain {
  name: string;
  key_name?: string;
  dns_servers: DHCPDdnsDnsServer[];
}

export interface DHCPDdnsTsigKey {
  name: string;
  algorithm?: string;
  secret?: string;
}

export interface DHCPDdnsConfig {
  present: boolean;
  send_updates?: string;
  conflict_resolution?: string;
  override_client_update?: string;
  override_no_update?: string;
  update_on_renew?: string;
  replace_client_name?: string;
  ttl_percent?: string;
  generated_prefix?: string;
  qualifying_suffix?: string;
  hostname_char_replacement?: string;
  hostname_char_set?: string;
  tsig_keys: DHCPDdnsTsigKey[];
  forward_domains: DHCPDdnsDomain[];
  reverse_domains: DHCPDdnsDomain[];
}

export interface DHCPGlobalConfig {
  disable?: boolean;
  listen_addresses: string[];
  listen_interfaces: string[];
  hostfile_update: boolean;
  host_decl_name: boolean;
  catalog?: Record<string, DhcpCatalogValue>;
}

export interface DHCPConfigResponse {
  shared_networks: DHCPSharedNetwork[];
  failover?: DHCPFailoverConfig;
  ddns: DHCPDdnsConfig;
  global_config: DHCPGlobalConfig;
  client_classes?: DHCPClientClass[];
  total_subnets: number;
  total_static_mappings: number;
}

export interface DHCPLease {
  ip_address: string;
  mac_address: string;
  state: string;
  lease_start: string;
  lease_expiration: string;
  remaining: string;
  pool: string;
  hostname?: string;
  origin: string;
}

export interface DHCPLeasesResponse {
  leases: DHCPLease[];
  total: number;
}

interface DHCPFieldCapability {
  supported: boolean;
  description: string;
}

interface DHCPFailoverCapability extends DHCPFieldCapability {
  modes: string[];
  statuses: string[];
  /** What the peer and source address leaves take. */
  address_families: ("ipv4" | "ipv6")[];
}

interface DHCPDdnsKeaCapability extends DHCPFieldCapability {
  toggle_values: string[];
  replace_client_name_values: string[];
  tsig_algorithms: string[];
}

/** Set the range start and stop that changed. A set replaces the value, so the range and its other children stay. */
export function rangeAddressOps(
  rangeId: string,
  prev: { start: string; stop: string },
  next: { start: string; stop: string },
): DHCPBatchOperation[] {
  const ops: DHCPBatchOperation[] = [];
  requiredLeaf(ops, "set_subnet_range_start", prev.start, next.start, rangeId, "|");
  requiredLeaf(ops, "set_subnet_range_stop", prev.stop, next.stop, rangeId, "|");
  return ops;
}

/** The leaves high availability is refused without, once any of its leaves but the mode is set (both versions). */
const FAILOVER_REQUIRED = ["name", "remote", "source_address", "status"] as const;

export type FailoverRequiredField = (typeof FAILOVER_REQUIRED)[number];

export type FailoverProblem = SaveIssue<"required" | "certificatePair"> & {
  /** The empty field of `required`. */
  field?: FailoverRequiredField;
};

/** Why the commit would refuse the high-availability settings, or null. All of them cleared turns it off. */
export function failoverProblem(updated: Omit<DHCPFailoverConfig, "mode">): FailoverProblem | null {
  const certificate = text(updated.certificate);
  const caCertificate = text(updated.ca_certificate);
  if (!certificate && !caCertificate && FAILOVER_REQUIRED.every((field) => !text(updated[field]))) return null;
  const field = FAILOVER_REQUIRED.find((name) => !text(updated[name]));
  if (field) return { ...saveIssue("required"), field };
  return Boolean(certificate) === Boolean(caCertificate) ? null : saveIssue("certificatePair");
}

/** The first high-availability value the device refuses, or null; `families` are the served address families. */
export function failoverValueProblem(
  updated: Omit<DHCPFailoverConfig, "mode">,
  families: ("ipv4" | "ipv6")[],
): { field: "name" | "remote" | "source_address"; value: string } | null {
  const isAddress = families.includes("ipv6") ? isIPAddress : isIPv4Address;
  const checks = { name: isTagName, remote: isAddress, source_address: isAddress };
  for (const field of ["name", "remote", "source_address"] as const) {
    const value = text(updated[field]);
    if (value && !checks[field](value)) return { field, value };
  }
  return null;
}

/** A TSIG key as the form holds it. */
export interface DdnsTsigKeyForm extends DHCPDdnsTsigKey {
  /** The name of the stored key the row was filled from; null for a new row. */
  loaded_name: string | null;
}

export type DdnsForm = Omit<DHCPDdnsConfig, "tsig_keys"> & { tsig_keys: DdnsTsigKeyForm[] };

/**
 * A numeric field outside its range; the issue holds `min`, `max` and, for a DNS server, its domain's `name` and,
 * when the domain lists several, the `server` id.
 */
export type DdnsRangeProblem = "ttlPercentRange" | "dnsServerIdRange" | "dnsServerPortRange";

export type DdnsProblem = DdnsRangeProblem | "tsigKeyIncomplete" | "dnsServerAddress" | "unknownKey" | "duplicateName" | "missingName" | "nothingSet" | SecretMaskProblem;

/** Why the lab commit would reject a Kea dynamic-dns-update edit, or null. A mask problem names its TSIG key, a range problem its bounds. */
export function ddnsProblem(original: DHCPDdnsConfig, updated: DdnsForm, ranges: DHCPServerRanges): SaveIssue<DdnsProblem> | null {
  if (!updated.present) return null;
  const ttl = rangeIssue("ttlPercentRange", updated.ttl_percent, ranges.ddns_ttl_percent);
  if (ttl) return ttl;
  const configured = new Set(original.tsig_keys.map((k) => k.name));
  const names = new Set<string>();
  for (const key of updated.tsig_keys) {
    const name = key.name.trim();
    if (!name) {
      if (key.algorithm || text(key.secret)) return saveIssue("missingName");
      continue;
    }
    if (names.has(name)) return saveIssue("duplicateName");
    names.add(name);
    // The field loads blank, and a blank secret keeps the stored one.
    const mask = secretMaskProblem(null, key.secret);
    if (mask) return saveIssue(mask, { name });
    if (!key.algorithm) return saveIssue("tsigKeyIncomplete");
    if (!(configured.has(name) && hasLoadedKey(name, key.loaded_name)) && !text(key.secret)) return saveIssue("tsigKeyIncomplete");
  }
  for (const list of [updated.forward_domains, updated.reverse_domains]) {
    if (firstDuplicate(list.map((d) => d.name)) !== null) return saveIssue("duplicateName");
  }
  for (const domain of [...updated.forward_domains, ...updated.reverse_domains]) {
    if (!domain.name.trim()) {
      if (domain.key_name || domain.dns_servers.length) return saveIssue("missingName");
      continue;
    }
    if (domain.key_name && !names.has(domain.key_name)) return saveIssue("unknownKey");
    if (domain.dns_servers.some((s) => !s.id.trim() && (text(s.address) || text(s.port)))) {
      return saveIssue("missingName");
    }
    const name = domain.name.trim();
    for (const server of domain.dns_servers) {
      const row: Record<string, string> = domain.dns_servers.length > 1 ? { name, server: server.id.trim() } : { name };
      const bad = rangeIssue("dnsServerIdRange", server.id, ranges.ddns_dns_server_id, row)
        ?? rangeIssue("dnsServerPortRange", server.port, ranges.ddns_dns_server_port, row);
      if (bad) return bad;
    }
    if (firstDuplicate(domain.dns_servers.map((s) => wholeText(s.id))) !== null) return saveIssue("duplicateName");
    if (domain.dns_servers.some((s) => s.id.trim() && !text(s.address))) {
      return saveIssue("dnsServerAddress");
    }
  }
  return null;
}

/** The numeric leaves whose bounds the capabilities serve; a catalog leaf carries its own `range`. */
export type DHCPServerRangeKey = "lease" | "client_prefix_length";

/** The ones of leaves 1.4 lacks; a device without the leaf serves no bounds for it. */
export type DHCPServerV15RangeKey = "subnet_id" | "ddns_ttl_percent" | "ddns_dns_server_id" | "ddns_dns_server_port";

export type DHCPServerRanges = Record<DHCPServerRangeKey, NumberRange> & Partial<Record<DHCPServerV15RangeKey, NumberRange>>;

export interface DHCPCapabilitiesResponse {
  fields: {
    // Basic fields
    subnet: DHCPFieldCapability;
    subnet_id: DHCPFieldCapability;
    default_router: DHCPFieldCapability;
    domain_name: DHCPFieldCapability;
    lease: DHCPFieldCapability;
    // DNS fields
    name_servers: DHCPFieldCapability;
    domain_search: DHCPFieldCapability;
    // Pool fields
    ranges: DHCPFieldCapability;
    excludes: DHCPFieldCapability;
    // Advanced options - Boot/PXE
    bootfile_name: DHCPFieldCapability;
    bootfile_server: DHCPFieldCapability;
    tftp_server_name: DHCPFieldCapability;
    // Advanced options - Time/NTP
    time_servers: DHCPFieldCapability;
    ntp_servers: DHCPFieldCapability;
    time_offset: DHCPFieldCapability;
    // Advanced options - Windows/WINS
    wins_servers: DHCPFieldCapability;
    // Advanced options - Other
    client_prefix_length: DHCPFieldCapability;
    wpad_url: DHCPFieldCapability;
    // Options
    ping_check: DHCPFieldCapability;
    enable_failover: DHCPFieldCapability;
    // Operational lease clear
    clear_inactive_lease: DHCPFieldCapability;
    // Disable / description
    description: DHCPFieldCapability;
    global_disable: DHCPFieldCapability;
    listen_address: DHCPFieldCapability;
    listen_interface: DHCPFieldCapability;
    hostfile_update: DHCPFieldCapability;
    host_decl_name: DHCPFieldCapability;
    static_mapping_duid: DHCPFieldCapability;
    static_mapping_description: DHCPFieldCapability;
    failover: DHCPFailoverCapability;
    failover_certificate: DHCPFieldCapability;
    dynamic_dns_update_leaf: DHCPFieldCapability;
    dynamic_dns_update_kea: DHCPDdnsKeaCapability;
    network_disable: DHCPFieldCapability;
    subnet_disable: DHCPFieldCapability;
    client_class?: DHCPFieldCapability;
  };
  catalog?: DhcpCatalog;
  ranges: DHCPServerRanges;
  /** The lab's full-match syntax of the names. */
  patterns: { static_mapping_name: string };
  instance_name?: string;
  instance_id?: string;
}

export interface DHCPBatchOperation {
  op: string;
  value?: string;
}

export interface DHCPBatchRequest {
  network_name: string;
  subnet?: string;
  operations: DHCPBatchOperation[];
}

export interface CreateSubnetConfig {
  network_name: string;
  subnet: string;
  subnet_id?: number;
  description?: string;
  default_router: string;
  name_servers: string[];
  domain_name: string;
  lease: string;
  ranges: DHCPRange[];
  excludes?: string[];
  domain_search?: string[];
  ping_check?: boolean;
  enable_failover?: boolean;
  bootfile_name?: string;
  bootfile_server?: string;
  tftp_server_name?: string;
  time_servers?: string[];
  ntp_servers?: string[];
  wins_servers?: string[];
  time_offset?: string;
  client_prefix_length?: string;
  wpad_url?: string;
  catalog_operations?: DHCPBatchOperation[];
}

export interface UpdateSubnetConfig {
  network_name: string;
  subnet: string;
  subnet_id?: number;
  disable?: boolean;
  description?: string;
  delete_description?: boolean;
  default_router?: string;
  name_servers?: string[];
  domain_name?: string;
  lease?: string;
  ranges?: DHCPRange[];
  excludes?: string[];
  domain_search?: string[];
  ping_check?: boolean;
  enable_failover?: boolean;
  bootfile_name?: string;
  bootfile_server?: string;
  tftp_server_name?: string;
  time_servers?: string[];
  ntp_servers?: string[];
  wins_servers?: string[];
  time_offset?: string;
  client_prefix_length?: string;
  wpad_url?: string;
  delete_default_router?: boolean;
  delete_domain_name?: boolean;
  delete_lease?: boolean;
  delete_bootfile_name?: boolean;
  delete_bootfile_server?: boolean;
  delete_tftp_server_name?: boolean;
  delete_time_offset?: boolean;
  delete_client_prefix_length?: boolean;
  delete_wpad_url?: boolean;
  delete_ping_check?: boolean;
  delete_enable_failover?: boolean;
  catalog_operations?: DHCPBatchOperation[];
}

/**
 * The batch of a dynamic DNS save, none for an unchanged form; a save check problem throws its text.
 * `separator` is the one the batch route splits a value on.
 */
export function ddnsSaveOps(
  original: DHCPDdnsConfig,
  updated: DdnsForm,
  hasUpdateLeaf: boolean,
  kea: boolean,
  ranges: DHCPServerRanges,
  problemText: (issue: SaveIssue<DdnsProblem>) => string,
  separator: string,
): DHCPBatchOperation[] {
  const operations: DHCPBatchOperation[] = [];
  if (hasUpdateLeaf) flag(operations, "set_dynamic_dns_update", "delete_dynamic_dns_update", original.present, updated.present);
  if (kea) {
    if (!updated.present && original.present) {
      operations.push({ op: "delete_dynamic_dns_update" });
    } else if (updated.present) {
      const problem = ddnsProblem(original, updated, ranges);
      if (problem) throw new Error(problemText(problem));
      leaf(operations, "set_ddns_send_updates", "delete_ddns_send_updates", original.send_updates, updated.send_updates);
      // Container-level behavior leaves. Key is the TS field, value is the
      // VyOS leaf name: a set packs both, a delete sends the name alone.
      const scalarFields: Array<[keyof DHCPDdnsConfig, string]> = [
        ["conflict_resolution", "conflict-resolution"],
        ["override_client_update", "override-client-update"],
        ["override_no_update", "override-no-update"],
        ["update_on_renew", "update-on-renew"],
        ["replace_client_name", "replace-client-name"],
        ["ttl_percent", "ttl-percent"],
        ["generated_prefix", "generated-prefix"],
        ["qualifying_suffix", "qualifying-suffix"],
        ["hostname_char_replacement", "hostname-char-replacement"],
        ["hostname_char_set", "hostname-char-set"],
      ];
      for (const [tsField, node] of scalarFields) {
        const scalar = tsField === "ttl_percent" ? wholeLeaf : leaf;
        scalar(operations, "set_ddns_scalar", "delete_ddns_scalar",
          original[tsField] as string | undefined, updated[tsField] as string | undefined, node, separator);
      }
      const origKeys = new Map(original.tsig_keys.map((k) => [k.name, k]));
      const nextKeys = new Map(
        updated.tsig_keys.filter((k) => k.name.trim()).map((k) => [k.name.trim(), k])
      );
      for (const name of origKeys.keys()) {
        if (!nextKeys.has(name)) operations.push({ op: "delete_ddns_tsig_key", value: name });
      }
      for (const [name, key] of nextKeys) {
        const prev = origKeys.get(name);
        if (!prev) operations.push({ op: "set_ddns_tsig_key", value: name });
        requiredLeaf(operations, "set_ddns_tsig_key_algorithm", prev?.algorithm, key.algorithm, name, separator);
        // Base64, so a pasted outer space is never part of it.
        requiredSecretLeaf(operations, "set_ddns_tsig_key_secret", text(key.secret), name, separator);
      }
      const diffDomains = (kind: "forward-domain" | "reverse-domain", origList: DHCPDdnsDomain[], nextList: DHCPDdnsDomain[]) => {
        const origMap = new Map(origList.map((d) => [d.name, d]));
        const nextMap = new Map(nextList.filter((d) => d.name.trim()).map((d) => [d.name.trim(), d]));
        for (const name of origMap.keys()) {
          if (!nextMap.has(name)) operations.push(op("delete_ddns_domain", [kind, name], separator));
        }
        for (const [name, domain] of nextMap) {
          const prev = origMap.get(name);
          if (!prev) operations.push(op("set_ddns_domain", [kind, name], separator));
          leaf(operations, "set_ddns_domain_key_name", "delete_ddns_domain_key_name",
            prev?.key_name, domain.key_name, [kind, name], separator);
          // An id is a number (`01` is server `1`); a stored one is named as the router holds it.
          const origServers = new Map((prev?.dns_servers ?? []).map((s) => [wholeText(s.id), s]));
          const nextServers = new Map(
            domain.dns_servers.filter((s) => s.id.trim()).map((s) => [wholeText(s.id), s])
          );
          for (const [id, stored] of origServers) {
            if (!nextServers.has(id)) {
              operations.push(op("delete_ddns_domain_dns_server", [kind, name, stored.id], separator));
            }
          }
          for (const [id, server] of nextServers) {
            const prevS = origServers.get(id);
            const target = [kind, name, prevS?.id ?? id];
            requiredLeaf(operations, "set_ddns_domain_dns_server_address",
              prevS?.address, server.address, target, separator);
            wholeLeaf(operations, "set_ddns_domain_dns_server_port", "delete_ddns_domain_dns_server_port",
              prevS?.port, server.port, target, separator);
          }
        }
      };
      diffDomains("forward-domain", original.forward_domains, updated.forward_domains);
      diffDomains("reverse-domain", original.reverse_domains, updated.reverse_domains);
    }
  }
  // The builder has no op for the bare node, so a save with nothing filled in would turn nothing on.
  if (operations.length === 0 && kea && updated.present && !original.present) {
    throw new Error(problemText(saveIssue("nothingSet")));
  }
  return operations;
}

// ============================================================================
// API Service
// ============================================================================

/** The answer of a save that had nothing to send. */
const NO_CHANGES: VyOSResponse = { success: true };

export class DHCPServerService {
  /**
   * Get DHCP server capabilities based on VyOS version
   */
  async getCapabilities(): Promise<DHCPCapabilitiesResponse> {
    return apiClient.get<DHCPCapabilitiesResponse>("/vyos/dhcp-server/capabilities");
  }

  /**
   * Get all DHCP configurations
   */
  async getConfig(refresh: boolean = false): Promise<DHCPConfigResponse> {
    return apiClient.get<DHCPConfigResponse>("/vyos/dhcp-server/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Get the IPv4 DHCP leases in every state
   */
  async getLeases(): Promise<DHCPLeasesResponse> {
    return apiClient.get<DHCPLeasesResponse>("/vyos/dhcp-server/leases");
  }

  /**
   * Clear (release) a single DHCP lease by IP address.
   * This is an operational command issued via the VyOS GraphQL API.
   */
  async clearLease(ipAddress: string): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/dhcp-server/leases/clear", {
      ip_address: ipAddress,
    });
    return throwIfFailed(result);
  }

  /**
   * Execute batch DHCP operations. A rejected commit throws; the screens reload with getConfig(true).
   */
  async batchConfigure(request: DHCPBatchRequest): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/dhcp-server/batch", request);
    return throwIfFailed(result);
  }

  /**
   * Create a new DHCP subnet with all required settings
   */
  async createSubnet(config: CreateSubnetConfig): Promise<VyOSResponse> {
    const operations: DHCPBatchOperation[] = [];

    // Create shared network if it doesn't exist (idempotent operation)
    operations.push({ op: "set_shared_network" });

    // Create subnet
    operations.push({ op: "set_subnet" });

    // Set subnet-id (if required by version)
    if (config.subnet_id !== undefined) {
      operations.push({
        op: "set_subnet_subnet_id",
        value: config.subnet_id.toString(),
      });
    }

    // Set default router (required)
    operations.push({
      op: "set_subnet_default_router",
      value: config.default_router,
    });

    // Set name servers (required, can be multiple)
    for (const ns of config.name_servers) {
      operations.push({ op: "set_subnet_name_server", value: ns });
    }

    // Set domain name (required)
    operations.push({ op: "set_subnet_domain_name", value: config.domain_name });

    // Set lease time (required)
    operations.push({ op: "set_subnet_lease", value: config.lease });

    // Set ranges (required, at least one)
    for (const range of config.ranges) {
      operations.push({ op: "set_subnet_range", value: range.range_id });
      if (range.start) {
        operations.push({
          op: "set_subnet_range_start",
          value: `${range.range_id}|${range.start}`,
        });
      }
      if (range.stop) {
        operations.push({
          op: "set_subnet_range_stop",
          value: `${range.range_id}|${range.stop}`,
        });
      }
    }

    // Optional: excludes
    if (config.excludes) {
      for (const exclude of config.excludes) {
        operations.push({ op: "set_subnet_exclude", value: exclude });
      }
    }

    // Optional: domain search
    if (config.domain_search) {
      for (const ds of config.domain_search) {
        operations.push({ op: "set_subnet_domain_search", value: ds });
      }
    }

    // Optional: ping check
    if (config.ping_check) {
      operations.push({ op: "set_subnet_ping_check" });
    }

    // Optional: failover
    if (config.enable_failover) {
      operations.push({ op: "set_subnet_enable_failover" });
    }

    // Optional: advanced options
    if (config.bootfile_name) {
      operations.push({ op: "set_subnet_bootfile_name", value: config.bootfile_name });
    }
    if (config.bootfile_server) {
      operations.push({
        op: "set_subnet_bootfile_server",
        value: config.bootfile_server,
      });
    }
    if (config.tftp_server_name) {
      operations.push({
        op: "set_subnet_tftp_server_name",
        value: config.tftp_server_name,
      });
    }
    if (config.time_servers) {
      for (const ts of config.time_servers) {
        operations.push({ op: "set_subnet_time_server", value: ts });
      }
    }
    if (config.ntp_servers) {
      for (const ntp of config.ntp_servers) {
        operations.push({ op: "set_subnet_ntp_server", value: ntp });
      }
    }
    if (config.wins_servers) {
      for (const wins of config.wins_servers) {
        operations.push({ op: "set_subnet_wins_server", value: wins });
      }
    }
    if (config.time_offset) {
      operations.push({ op: "set_subnet_time_offset", value: config.time_offset });
    }
    if (config.client_prefix_length) {
      operations.push({
        op: "set_subnet_client_prefix_length",
        value: config.client_prefix_length,
      });
    }
    if (config.wpad_url) {
      operations.push({ op: "set_subnet_wpad_url", value: config.wpad_url });
    }

    if (config.description?.trim()) {
      operations.push({ op: "set_subnet_description", value: config.description.trim() });
    }

    operations.push(...(config.catalog_operations ?? []));

    return this.batchConfigure({
      network_name: config.network_name,
      subnet: config.subnet,
      operations,
    });
  }

  /**
   * Update an existing DHCP subnet
   */
  async updateSubnet(config: UpdateSubnetConfig): Promise<VyOSResponse> {
    const operations: DHCPBatchOperation[] = [];

    // First, fetch current config to know what needs to be deleted
    const currentConfig = await this.getConfig();
    const currentSubnet = currentConfig.shared_networks
      .find(n => n.name === config.network_name)
      ?.subnets.find(s => s.subnet === config.subnet);

    // Update subnet-id if provided
    if (config.subnet_id !== undefined) {
      operations.push({
        op: "set_subnet_subnet_id",
        value: config.subnet_id.toString(),
      });
    }

    // Update default router
    if (config.delete_default_router) {
      operations.push({ op: "delete_subnet_default_router" });
    } else if (config.default_router) {
      operations.push({
        op: "set_subnet_default_router",
        value: config.default_router,
      });
    }

    // Update name servers (delete old ones, then set new ones)
    if (config.name_servers !== undefined) {
      // Delete existing name servers
      if (currentSubnet?.name_servers) {
        for (const ns of currentSubnet.name_servers) {
          operations.push({ op: "delete_subnet_name_server", value: ns });
        }
      }
      // Set new name servers
      for (const ns of config.name_servers) {
        operations.push({ op: "set_subnet_name_server", value: ns });
      }
    }

    // Update domain name
    if (config.delete_domain_name) {
      operations.push({ op: "delete_subnet_domain_name" });
    } else if (config.domain_name) {
      operations.push({ op: "set_subnet_domain_name", value: config.domain_name });
    }

    // Update lease time
    if (config.delete_lease) {
      operations.push({ op: "delete_subnet_lease" });
    } else if (config.lease) {
      operations.push({ op: "set_subnet_lease", value: config.lease });
    }

    // Update ranges. A kept range id only rewrites start and stop, so its
    // client-class and options stay; a removed id deletes that range.
    if (config.ranges !== undefined) {
      const nextIds = new Set(config.ranges.map((r) => r.range_id));
      const prevRanges = new Map((currentSubnet?.ranges ?? []).map((r) => [r.range_id, r]));
      for (const id of prevRanges.keys()) {
        if (!nextIds.has(id)) operations.push({ op: "delete_subnet_range", value: id });
      }
      for (const range of config.ranges) {
        const prev = prevRanges.get(range.range_id);
        if (!prev) operations.push({ op: "set_subnet_range", value: range.range_id });
        operations.push(
          ...rangeAddressOps(
            range.range_id,
            { start: prev?.start ?? "", stop: prev?.stop ?? "" },
            { start: range.start ?? "", stop: range.stop ?? "" },
          ),
        );
      }
    }

    // Update excludes (delete old ones, then set new ones)
    if (config.excludes !== undefined) {
      // Delete existing excludes
      if (currentSubnet?.excludes) {
        for (const exclude of currentSubnet.excludes) {
          operations.push({ op: "delete_subnet_exclude", value: exclude });
        }
      }
      // Set new excludes
      for (const exclude of config.excludes) {
        operations.push({ op: "set_subnet_exclude", value: exclude });
      }
    }

    // Update domain search (delete old ones, then set new ones)
    if (config.domain_search !== undefined) {
      // Delete existing domain search entries
      if (currentSubnet?.domain_search) {
        for (const ds of currentSubnet.domain_search) {
          operations.push({ op: "delete_subnet_domain_search", value: ds });
        }
      }
      // Set new domain search entries
      for (const ds of config.domain_search) {
        operations.push({ op: "set_subnet_domain_search", value: ds });
      }
    }

    // Update time servers (delete old ones, then set new ones)
    if (config.time_servers !== undefined) {
      // Delete existing time servers
      if (currentSubnet?.time_servers) {
        for (const ts of currentSubnet.time_servers) {
          operations.push({ op: "delete_subnet_time_server", value: ts });
        }
      }
      // Set new time servers
      for (const ts of config.time_servers) {
        operations.push({ op: "set_subnet_time_server", value: ts });
      }
    }

    // Update NTP servers (delete old ones, then set new ones)
    if (config.ntp_servers !== undefined) {
      // Delete existing NTP servers
      if (currentSubnet?.ntp_servers) {
        for (const ntp of currentSubnet.ntp_servers) {
          operations.push({ op: "delete_subnet_ntp_server", value: ntp });
        }
      }
      // Set new NTP servers
      for (const ntp of config.ntp_servers) {
        operations.push({ op: "set_subnet_ntp_server", value: ntp });
      }
    }

    // Update WINS servers (delete old ones, then set new ones)
    if (config.wins_servers !== undefined) {
      // Delete existing WINS servers
      if (currentSubnet?.wins_servers) {
        for (const wins of currentSubnet.wins_servers) {
          operations.push({ op: "delete_subnet_wins_server", value: wins });
        }
      }
      // Set new WINS servers
      for (const wins of config.wins_servers) {
        operations.push({ op: "set_subnet_wins_server", value: wins });
      }
    }

    // Update ping check
    if (config.delete_ping_check) {
      operations.push({ op: "delete_subnet_ping_check" });
    } else if (config.ping_check) {
      operations.push({ op: "set_subnet_ping_check" });
    }

    // Update failover
    if (config.delete_enable_failover) {
      operations.push({ op: "delete_subnet_enable_failover" });
    } else if (config.enable_failover) {
      operations.push({ op: "set_subnet_enable_failover" });
    }

    // Update advanced options
    if (config.delete_bootfile_name) {
      operations.push({ op: "delete_subnet_bootfile_name" });
    } else if (config.bootfile_name) {
      operations.push({ op: "set_subnet_bootfile_name", value: config.bootfile_name });
    }

    if (config.delete_bootfile_server) {
      operations.push({ op: "delete_subnet_bootfile_server" });
    } else if (config.bootfile_server) {
      operations.push({
        op: "set_subnet_bootfile_server",
        value: config.bootfile_server,
      });
    }

    if (config.delete_tftp_server_name) {
      operations.push({ op: "delete_subnet_tftp_server_name" });
    } else if (config.tftp_server_name) {
      operations.push({
        op: "set_subnet_tftp_server_name",
        value: config.tftp_server_name,
      });
    }

    if (config.delete_time_offset) {
      operations.push({ op: "delete_subnet_time_offset" });
    } else if (config.time_offset) {
      operations.push({ op: "set_subnet_time_offset", value: config.time_offset });
    }

    if (config.delete_client_prefix_length) {
      operations.push({ op: "delete_subnet_client_prefix_length" });
    } else if (config.client_prefix_length) {
      operations.push({
        op: "set_subnet_client_prefix_length",
        value: config.client_prefix_length,
      });
    }

    if (config.delete_wpad_url) {
      operations.push({ op: "delete_subnet_wpad_url" });
    } else if (config.wpad_url) {
      operations.push({ op: "set_subnet_wpad_url", value: config.wpad_url });
    }

    // Update disable state
    if (config.disable === true) {
      operations.push({ op: "set_subnet_disable" });
    } else if (config.disable === false) {
      operations.push({ op: "delete_subnet_disable" });
    }

    // Update description
    if (config.delete_description) {
      operations.push({ op: "delete_subnet_description" });
    } else if (config.description !== undefined) {
      operations.push({ op: "set_subnet_description", value: config.description });
    }

    operations.push(...(config.catalog_operations ?? []));

    return this.batchConfigure({
      network_name: config.network_name,
      subnet: config.subnet,
      operations,
    });
  }

  /**
   * Delete a DHCP subnet
   */
  async deleteSubnet(network_name: string, subnet: string): Promise<VyOSResponse> {
    const operations: DHCPBatchOperation[] = [{ op: "delete_subnet" }];

    return this.batchConfigure({
      network_name,
      subnet,
      operations,
    });
  }

  /**
   * Delete a shared network (and all its subnets)
   */
  async deleteSharedNetwork(network_name: string): Promise<VyOSResponse> {
    // First, get current config to know what subnets exist
    const config = await this.getConfig();
    const network = config.shared_networks.find(n => n.name === network_name);

    const operations: DHCPBatchOperation[] = [];

    // Delete all subnets first
    if (network) {
      for (const subnet of network.subnets) {
        operations.push({ op: "delete_subnet", value: subnet.subnet });
      }
    }

    // Then delete the shared network
    operations.push({ op: "delete_shared_network" });

    return this.batchConfigure({
      network_name,
      operations,
    });
  }

  /**
   * Create a DHCP range
   */
  async createRange(
    network_name: string,
    subnet: string,
    range_id: string,
    start: string,
    stop: string,
    extra: DHCPBatchOperation[] = [],
  ): Promise<VyOSResponse> {
    const operations: DHCPBatchOperation[] = [
      { op: "set_subnet_range", value: range_id },
      { op: "set_subnet_range_start", value: `${range_id}|${start}` },
      { op: "set_subnet_range_stop", value: `${range_id}|${stop}` },
      ...extra,
    ];

    return this.batchConfigure({
      network_name,
      subnet,
      operations,
    });
  }

  /**
   * Delete a DHCP range
   */
  async deleteRange(
    network_name: string,
    subnet: string,
    range_id: string
  ): Promise<VyOSResponse> {
    const operations: DHCPBatchOperation[] = [
      { op: "delete_subnet_range", value: range_id },
    ];

    return this.batchConfigure({
      network_name,
      subnet,
      operations,
    });
  }

  /**
   * Create a static mapping node, then its ip-address and the optional leaves.
   */
  async createStaticMapping(
    network_name: string,
    subnet: string,
    mapping_name: string,
    ip_address: string,
    mac_address: string,
    description?: string,
    duid?: string,
    extra: DHCPBatchOperation[] = [],
  ): Promise<VyOSResponse> {
    const operations: DHCPBatchOperation[] = [
      { op: "set_static_mapping", value: mapping_name },
      {
        op: "set_static_mapping_ip_address",
        value: `${mapping_name}|${ip_address}`,
      },
    ];
    if (mac_address.trim()) {
      operations.push({
        op: "set_static_mapping_mac_address",
        value: `${mapping_name}|${mac_address}`,
      });
    }
    if (duid?.trim()) {
      operations.push({
        op: "set_static_mapping_duid",
        value: `${mapping_name}|${duid.trim()}`,
      });
    }
    if (description?.trim()) {
      operations.push({
        op: "set_static_mapping_description",
        value: `${mapping_name}|${description.trim()}`,
      });
    }
    operations.push(...extra);

    return this.batchConfigure({
      network_name,
      subnet,
      operations,
    });
  }

  /**
   * Update a static mapping
   */
  async updateStaticMapping(
    network_name: string,
    subnet: string,
    mapping_name: string,
    config: {
      ip_address?: string;
      mac_address?: string;
      duid?: string;
      disable?: boolean;
      description?: string;
      delete_ip_address?: boolean;
      delete_mac_address?: boolean;
      delete_duid?: boolean;
      delete_description?: boolean;
      extra?: DHCPBatchOperation[];
    }
  ): Promise<VyOSResponse> {
    const operations: DHCPBatchOperation[] = [];

    // Handle IP address
    if (config.delete_ip_address) {
      operations.push({
        op: "delete_static_mapping_ip_address",
        value: mapping_name,
      });
    } else if (config.ip_address) {
      operations.push({
        op: "set_static_mapping_ip_address",
        value: `${mapping_name}|${config.ip_address}`,
      });
    }

    // Handle MAC address
    if (config.delete_mac_address) {
      operations.push({
        op: "delete_static_mapping_mac_address",
        value: mapping_name,
      });
    } else if (config.mac_address) {
      operations.push({
        op: "set_static_mapping_mac_address",
        value: `${mapping_name}|${config.mac_address}`,
      });
    }

    if (config.delete_duid) {
      operations.push({
        op: "delete_static_mapping_duid",
        value: mapping_name,
      });
    } else if (config.duid) {
      operations.push({
        op: "set_static_mapping_duid",
        value: `${mapping_name}|${config.duid}`,
      });
    }

    // Handle disable state
    if (config.disable === true) {
      operations.push({
        op: "set_static_mapping_disable",
        value: mapping_name,
      });
    } else if (config.disable === false) {
      operations.push({
        op: "delete_static_mapping_disable",
        value: mapping_name,
      });
    }

    // Handle description
    if (config.delete_description) {
      operations.push({
        op: "delete_static_mapping_description",
        value: mapping_name,
      });
    } else if (config.description !== undefined) {
      operations.push({
        op: "set_static_mapping_description",
        value: `${mapping_name}|${config.description}`,
      });
    }

    operations.push(...(config.extra ?? []));
    if (operations.length === 0) {
      return NO_CHANGES;
    }

    return this.batchConfigure({
      network_name,
      subnet,
      operations,
    });
  }

  /**
   * Delete a static mapping
   */
  async deleteStaticMapping(
    network_name: string,
    subnet: string,
    mapping_name: string
  ): Promise<VyOSResponse> {
    const operations: DHCPBatchOperation[] = [
      { op: "delete_static_mapping", value: mapping_name },
    ];

    return this.batchConfigure({
      network_name,
      subnet,
      operations,
    });
  }

  // Global DHCP server disable
  async setGlobalDisable(): Promise<VyOSResponse> {
    return this.batchConfigure({
      network_name: "_global",
      operations: [{ op: "set_global_disable" }],
    });
  }

  async deleteGlobalDisable(): Promise<VyOSResponse> {
    return this.batchConfigure({
      network_name: "_global",
      operations: [{ op: "delete_global_disable" }],
    });
  }

  async saveGlobalSettings(
    original: DHCPGlobalConfig,
    updated: DHCPGlobalConfig,
    extra: DHCPBatchOperation[] = [],
  ): Promise<VyOSResponse> {
    const operations: DHCPBatchOperation[] = [];
    multi(operations, "set_listen_address", "delete_listen_address", original.listen_addresses, updated.listen_addresses);
    multi(operations, "set_listen_interface", "delete_listen_interface", original.listen_interfaces, updated.listen_interfaces);
    flag(operations, "set_hostfile_update", "delete_hostfile_update", original.hostfile_update, updated.hostfile_update);
    flag(operations, "set_host_decl_name", "delete_host_decl_name", original.host_decl_name, updated.host_decl_name);
    operations.push(...extra);
    if (operations.length === 0) {
      return NO_CHANGES;
    }
    return this.batchConfigure({
      network_name: "_global",
      operations,
    });
  }

  async saveFailover(
    original: DHCPFailoverConfig | undefined,
    updated: DHCPFailoverConfig,
    canCert: boolean
  ): Promise<VyOSResponse> {
    const operations: DHCPBatchOperation[] = [];
    leaf(operations, "set_failover_mode", "delete_failover_mode", original?.mode, updated.mode);
    leaf(operations, "set_failover_name", "delete_failover_name", original?.name, updated.name);
    leaf(operations, "set_failover_remote", "delete_failover_remote", original?.remote, updated.remote);
    leaf(operations, "set_failover_source_address", "delete_failover_source_address", original?.source_address, updated.source_address);
    leaf(operations, "set_failover_status", "delete_failover_status", original?.status, updated.status);
    if (canCert) {
      leaf(operations, "set_failover_certificate", "delete_failover_certificate", original?.certificate, updated.certificate);
      leaf(operations, "set_failover_ca_certificate", "delete_failover_ca_certificate", original?.ca_certificate, updated.ca_certificate);
    }
    if (operations.length === 0) return NO_CHANGES;
    return this.batchConfigure({ network_name: "_global", operations });
  }

  async saveDdns(
    original: DHCPDdnsConfig,
    updated: DdnsForm,
    hasUpdateLeaf: boolean,
    kea: boolean,
    ranges: DHCPServerRanges,
    /** The translated text for a save check problem, thrown so the modal shows it. */
    problemText: (issue: SaveIssue<DdnsProblem>) => string,
  ): Promise<VyOSResponse> {
    const operations = ddnsSaveOps(original, updated, hasUpdateLeaf, kea, ranges, problemText, "|");
    if (operations.length === 0) return NO_CHANGES;
    return this.batchConfigure({ network_name: "_global", operations });
  }

  // Shared network disable
  async setSharedNetworkDisable(networkName: string): Promise<VyOSResponse> {
    return this.batchConfigure({
      network_name: networkName,
      operations: [{ op: "set_shared_network_disable" }],
    });
  }

  async deleteSharedNetworkDisable(networkName: string): Promise<VyOSResponse> {
    return this.batchConfigure({
      network_name: networkName,
      operations: [{ op: "delete_shared_network_disable" }],
    });
  }
}

/** The dynamic DNS save alone: the dialog also edits a VRF's DHCP server, whose service has only this. */
export interface DdnsWriteService {
  saveDdns(...args: Parameters<DHCPServerService["saveDdns"]>): Promise<unknown>;
}

/** The capabilities the dynamic DNS dialog reads. 1.4 has the bare leaf, 1.5 the settings. */
export interface DdnsCapabilities {
  fields: Partial<Pick<DHCPCapabilitiesResponse["fields"], "dynamic_dns_update_leaf" | "dynamic_dns_update_kea">>;
  ranges: DHCPServerRanges;
}

export const dhcpServerService = new DHCPServerService();
