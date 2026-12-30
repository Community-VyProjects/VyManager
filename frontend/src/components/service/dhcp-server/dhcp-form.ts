/**
 * Draft-to-request logic for the unified DHCP range and static mapping modals.
 *
 * Create sends the fields the operator filled in. Update diffs the draft
 * against the stored record so an unchanged record sends nothing and a
 * cleared optional leaf emits its delete. The write target is the stored
 * range id or mapping name, never a draft identity field.
 */

import {
  dhcpServerService,
  DHCPServerService,
  rangeAddressOps,
  type DHCPBatchOperation,
  type DHCPCapabilitiesResponse,
  type DHCPRange,
  type DHCPSharedNetwork,
  type DHCPStaticMapping,
  type DHCPSubnet,
} from "@/lib/api/dhcp-server";
import type { SaveIssue } from "@/lib/save-issue";
import type { VyOSResponse } from "@/lib/types/api";
import { descriptionIssue, type DescriptionProblemKey } from "@/lib/validators/description";
import { isIPv4Address } from "@/lib/validators/ipv4-address";
import { isDuid } from "@/lib/validators/dhcp-option";
import { isMacAddress } from "@/lib/validators/mac-address";
import { ANY_WHOLE, firstFreeId } from "@/lib/validators/number-range";
import { isIPInSubnet, rangeError, type ServerPoolError } from "./dhcp-server-form";

const DOTTED_QUAD = /^(\d{1,3}\.){3}\d{1,3}$/;

/** A dotted quad with an octet above 255 (the "octets" message); any other bad text is "invalid". */
function octetAbove255(value: string): boolean {
  return DOTTED_QUAD.test(value) && value.split(".").some((octet) => Number(octet) > 255);
}

/** Message key (in the dhcpServer namespace) for a validation error. */
export type DhcpFormError =
  | "validation.startIpRequired"
  | "validation.startIpOctets"
  | "validation.startIpInvalid"
  | "validation.stopIpRequired"
  | "validation.stopIpOctets"
  | "validation.stopIpInvalid"
  | "validation.selectSubnet"
  | "validation.ipOctets"
  | "validation.ipInvalid"
  | "validation.macInvalid"
  | "validation.mappingNameRequired"
  | "validation.mappingNameInvalid"
  | "validation.ipRequired"
  | "validation.macOrDuidRequired"
  | "validation.macRequired"
  | "validation.macAndDuid"
  | "validation.duidInvalid"
  | "validation.ipOutside"
  | "validation.mappingNameTaken"
  | "validation.ipTaken"
  | "validation.macTaken"
  | "validation.duidTaken";

export interface RangeDraft {
  subnet: string;
  startIp: string;
  stopIp: string;
}

export const emptyRangeDraft = (): RangeDraft => ({
  subnet: "",
  startIp: "",
  stopIp: "",
});

export function rangeDraftFrom(subnet: string, range: DHCPRange): RangeDraft {
  return {
    subnet,
    startIp: range.start || "",
    stopIp: range.stop || "",
  };
}

function subnetOf(network: DHCPSharedNetwork, subnetCidr: string): DHCPSubnet | undefined {
  return network.subnets.find((entry) => entry.subnet === subnetCidr);
}

export function nextRangeId(network: DHCPSharedNetwork, subnetCidr: string): string {
  const subnet = subnetOf(network, subnetCidr);
  return firstFreeId((subnet?.ranges ?? []).map((range) => range.range_id), 0, ANY_WHOLE);
}

/** The checks of create and edit; `rangeId` is the stored range an edit writes to. */
export function validateRangeShared(
  draft: RangeDraft,
  network: DHCPSharedNetwork,
  rangeId?: string,
): DhcpFormError | ServerPoolError | null {
  const start = draft.startIp.trim();
  if (!start) {
    return "validation.startIpRequired";
  }
  if (!isIPv4Address(start)) {
    return octetAbove255(start) ? "validation.startIpOctets" : "validation.startIpInvalid";
  }

  const stop = draft.stopIp.trim();
  if (!stop) {
    return "validation.stopIpRequired";
  }
  if (!isIPv4Address(stop)) {
    return octetAbove255(stop) ? "validation.stopIpOctets" : "validation.stopIpInvalid";
  }

  const others = subnetOf(network, draft.subnet)?.ranges.filter((range) => range.range_id !== rangeId) ?? [];
  return rangeError({ range_id: rangeId ?? "", start, stop }, others, draft.subnet);
}

export function validateRangeCreate(
  draft: RangeDraft,
  network: DHCPSharedNetwork,
): DhcpFormError | ServerPoolError | null {
  if (!draft.subnet) {
    return "validation.selectSubnet";
  }
  return validateRangeShared(draft, network);
}

export async function submitRangeCreate(
  networkName: string,
  draft: RangeDraft,
  rangeId: string,
  service: DHCPServerService = dhcpServerService,
  extra: DHCPBatchOperation[] = [],
): Promise<VyOSResponse> {
  return service.createRange(
    networkName,
    draft.subnet,
    rangeId,
    draft.startIp.trim(),
    draft.stopIp.trim(),
    extra,
  );
}

export async function submitRangeUpdate(
  networkName: string,
  stored: { subnet: string; range: DHCPRange },
  draft: RangeDraft,
  service: DHCPServerService = dhcpServerService,
  extra: DHCPBatchOperation[] = [],
): Promise<VyOSResponse | null> {
  const start = draft.startIp.trim();
  const stop = draft.stopIp.trim();
  const previousStart = stored.range.start || "";
  const previousStop = stored.range.stop || "";
  const unchanged = start === previousStart && stop === previousStop;
  if (unchanged && extra.length === 0) {
    return null;
  }
  return service.batchConfigure({
    network_name: networkName,
    subnet: stored.subnet,
    operations: [
      ...rangeAddressOps(stored.range.range_id, { start: previousStart, stop: previousStop }, { start, stop }),
      ...extra,
    ],
  });
}

export interface MappingDraft {
  subnet: string;
  name: string;
  ipAddress: string;
  macAddress: string;
  duid: string;
  description: string;
  disabled: boolean;
}

export const emptyMappingDraft = (): MappingDraft => ({
  subnet: "",
  name: "",
  ipAddress: "",
  macAddress: "",
  duid: "",
  description: "",
  disabled: false,
});

export function mappingDraftFrom(
  subnet: string,
  mapping: DHCPStaticMapping,
): MappingDraft {
  return {
    subnet,
    name: mapping.name,
    ipAddress: mapping.ip_address || "",
    macAddress: mapping.mac_address || "",
    duid: mapping.duid || "",
    description: mapping.description ?? "",
    disabled: mapping.disable,
  };
}

/** A mapping description the lab refuses; the modals word it from `common`. */
export type MappingDescriptionIssue = SaveIssue<DescriptionProblemKey>;

/** What a version takes on a static mapping. */
export interface MappingRules {
  duid: boolean;
  /** The lab's full-match syntax of the name; null while the capabilities are not loaded. */
  namePattern: string | null;
}

export function mappingRules(capabilities: DHCPCapabilitiesResponse | null | undefined): MappingRules {
  return {
    duid: capabilities?.fields.static_mapping_duid.supported ?? false,
    namePattern: capabilities?.patterns.static_mapping_name ?? null,
  };
}

/** The checks of create and edit; `mappingName` is the stored mapping an edit writes to. */
export function validateMappingShared(
  draft: MappingDraft,
  network: DHCPSharedNetwork,
  rules: MappingRules,
  mappingName?: string,
): DhcpFormError | MappingDescriptionIssue | null {
  const ip = draft.ipAddress.trim();
  if (ip && !isIPv4Address(ip)) {
    return octetAbove255(ip) ? "validation.ipOctets" : "validation.ipInvalid";
  }
  if (ip && !isIPInSubnet(ip, draft.subnet)) return "validation.ipOutside";

  const mac = draft.macAddress.trim();
  if (mac && !isMacAddress(mac)) {
    return "validation.macInvalid";
  }

  // The commit refuses an address with no identifier, and Kea takes one identifier at most.
  const duid = draft.duid.trim();
  if (duid && !isDuid(duid)) return "validation.duidInvalid";
  if (mac && duid) return "validation.macAndDuid";
  if (ip && !mac && !duid) return rules.duid ? "validation.macOrDuidRequired" : "validation.macRequired";

  // Only enabled mappings of one subnet may not share a value; Kea reads an identifier in any case.
  if (!draft.disabled) {
    const others = (subnetOf(network, draft.subnet)?.static_mappings ?? []).filter(
      (mapping) => mapping.name !== mappingName && !mapping.disable,
    );
    const taken = (value: string, stored: (mapping: DHCPStaticMapping) => string | undefined) =>
      value !== "" && others.some((mapping) => stored(mapping)?.toLowerCase() === value.toLowerCase());
    if (taken(ip, (mapping) => mapping.ip_address)) return "validation.ipTaken";
    if (taken(mac, (mapping) => mapping.mac_address)) return "validation.macTaken";
    if (taken(duid, (mapping) => mapping.duid)) return "validation.duidTaken";
  }

  return descriptionIssue(draft.description.trim());
}

export function validateMappingCreate(
  draft: MappingDraft,
  network: DHCPSharedNetwork,
  rules: MappingRules,
): DhcpFormError | MappingDescriptionIssue | null {
  if (!draft.subnet) {
    return "validation.selectSubnet";
  }
  if (!draft.name.trim()) {
    return "validation.mappingNameRequired";
  }
  if (rules.namePattern !== null && !new RegExp(`^(?:${rules.namePattern})$`).test(draft.name.trim())) {
    return "validation.mappingNameInvalid";
  }
  if (subnetOf(network, draft.subnet)?.static_mappings.some((mapping) => mapping.name === draft.name.trim())) {
    return "validation.mappingNameTaken";
  }
  if (!draft.ipAddress.trim()) {
    return "validation.ipRequired";
  }

  return validateMappingShared(draft, network, rules);
}

export interface MappingUpdateConfig {
  ip_address?: string;
  mac_address?: string;
  duid?: string;
  disable?: boolean;
  description?: string;
  delete_ip_address?: boolean;
  delete_mac_address?: boolean;
  delete_duid?: boolean;
  delete_description?: boolean;
}

export function buildMappingUpdateConfig(
  stored: DHCPStaticMapping,
  draft: MappingDraft,
): MappingUpdateConfig | null {
  const config: MappingUpdateConfig = {};

  const nextIp = draft.ipAddress.trim();
  const previousIp = stored.ip_address || "";
  if (nextIp !== previousIp) {
    if (nextIp) {
      config.ip_address = nextIp;
    } else if (previousIp) {
      config.delete_ip_address = true;
    }
  }

  const nextMac = draft.macAddress.trim().toLowerCase();
  const previousMac = (stored.mac_address || "").toLowerCase();
  if (nextMac !== previousMac) {
    if (nextMac) {
      config.mac_address = nextMac;
    } else if (previousMac) {
      config.delete_mac_address = true;
    }
  }

  const nextDuid = draft.duid.trim();
  const previousDuid = stored.duid || "";
  if (nextDuid !== previousDuid) {
    if (nextDuid) {
      config.duid = nextDuid;
    } else if (previousDuid) {
      config.delete_duid = true;
    }
  }

  if (draft.disabled !== stored.disable) {
    config.disable = draft.disabled;
  }

  const nextDescription = draft.description.trim();
  const previousDescription = stored.description ?? "";
  if (nextDescription !== previousDescription) {
    if (nextDescription) {
      config.description = nextDescription;
    } else if (previousDescription) {
      config.delete_description = true;
    }
  }

  return Object.keys(config).length === 0 ? null : config;
}

export async function submitMappingCreate(
  networkName: string,
  draft: MappingDraft,
  service: DHCPServerService = dhcpServerService,
  extra: DHCPBatchOperation[] = [],
): Promise<VyOSResponse> {
  return service.createStaticMapping(
    networkName,
    draft.subnet,
    draft.name.trim(),
    draft.ipAddress.trim(),
    draft.macAddress.trim(),
    draft.description.trim() || undefined,
    draft.duid.trim() || undefined,
    extra,
  );
}

export async function submitMappingUpdate(
  stored: { network: string; subnet: string; mapping: DHCPStaticMapping },
  draft: MappingDraft,
  service: DHCPServerService = dhcpServerService,
  extra: DHCPBatchOperation[] = [],
): Promise<VyOSResponse | null> {
  const config = buildMappingUpdateConfig(stored.mapping, draft);
  if (!config && extra.length === 0) return null;
  return service.updateStaticMapping(
    stored.network,
    stored.subnet,
    stored.mapping.name,
    extra.length === 0 ? config! : { ...(config ?? {}), extra },
  );
}
