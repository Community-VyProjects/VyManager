import type { BatchOperation, LLDPCapabilities, LLDPConfig, LLDPInterface } from "./lldp";
import { canonicalAddress, isIPAddress } from "./bgp-ranges";

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** A single-value leaf: set when changed to a value, delete when cleared. */
function leaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  name: string,
  before: string | null | undefined,
  after: string,
): void {
  if (after === text(before)) return;
  if (after) ops.push({ op: setOp, value: `${name},${after}` });
  else ops.push({ op: deleteOp, value: name });
}

/** A valueless leaf: set when turned on, delete when turned off. */
function flag(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: boolean,
  after: boolean,
  value?: string,
): void {
  if (before === after) return;
  const op = after ? setOp : deleteOp;
  ops.push(value === undefined ? { op } : { op, value });
}

// ============================================================================
// Global settings
// ============================================================================

/** The settings modal's raw field values. */
export interface LLDPSettingsDraft {
  managementAddresses: string[];
  snmpEnabled: boolean;
  /** Keyed by the capability's legacy protocol names. */
  legacyProtocols: Record<string, boolean>;
}

export function settingsDraftFromConfig(config: LLDPConfig): LLDPSettingsDraft {
  return {
    managementAddresses: [...config.management_addresses],
    snmpEnabled: config.snmp_enabled,
    legacyProtocols: { ...config.legacy_protocols },
  };
}

/** The one normalizer the save check and the emit both read. */
export function normalizeSettings(draft: LLDPSettingsDraft): LLDPSettingsDraft {
  return {
    managementAddresses: draft.managementAddresses.map(text).filter(Boolean),
    snmpEnabled: draft.snmpEnabled,
    legacyProtocols: { ...draft.legacyProtocols },
  };
}

/** A `management-address` the lab `ip-address` validator takes. */
export function isManagementAddress(value: string): boolean {
  const address = text(value);
  // ipaddrcheck rejects a zone index and an IPv6 address with a dotted IPv4 tail.
  const dottedIPv6 = address.includes(":") && address.includes(".");
  return isIPAddress(address) && !address.includes("%") && !dottedIPv6;
}

export type LLDPSettingsProblem =
  | { key: "addressInvalid"; values: { address: string } }
  | { key: "addressDuplicate"; values: { address: string } };

/** Blocks a settings save the lab validators would reject. */
export function lldpSettingsProblem(draft: LLDPSettingsDraft): LLDPSettingsProblem | null {
  const seen = new Set<string>();
  for (const address of normalizeSettings(draft).managementAddresses) {
    if (!isManagementAddress(address)) return { key: "addressInvalid", values: { address } };
    const key = canonicalAddress(address);
    if (seen.has(key)) return { key: "addressDuplicate", values: { address } };
    seen.add(key);
  }
  return null;
}

/**
 * The ops that turn the stored global settings into `draft`. `management-address`
 * is multi: removed values are deleted one by one and new ones appended;
 * emptying the list deletes the node. Turning every legacy protocol off deletes
 * `legacy-protocols` itself, so no bare node is left behind.
 */
export function lldpSettingsOps(original: LLDPConfig, draft: LLDPSettingsDraft): BatchOperation[] {
  const updated = normalizeSettings(draft);
  const ops: BatchOperation[] = [];

  const stored = original.management_addresses.map(text);
  const wanted = [...new Set(updated.managementAddresses)];
  if (wanted.length === 0 && stored.length > 0) {
    ops.push({ op: "delete_all_management_addresses" });
  } else {
    for (const address of stored) {
      if (!wanted.includes(address)) ops.push({ op: "delete_management_address", value: address });
    }
    for (const address of wanted) {
      if (!stored.includes(address)) ops.push({ op: "set_management_address", value: address });
    }
  }

  flag(ops, "set_snmp", "delete_snmp", original.snmp_enabled, updated.snmpEnabled);

  const protocols = Object.keys(original.legacy_protocols) as (keyof LLDPConfig["legacy_protocols"])[];
  const anyBefore = protocols.some((protocol) => original.legacy_protocols[protocol]);
  const anyAfter = protocols.some((protocol) => updated.legacyProtocols[protocol]);
  if (anyBefore && !anyAfter) {
    ops.push({ op: "delete_all_legacy_protocols" });
  } else {
    for (const protocol of protocols) {
      flag(
        ops,
        "set_legacy_protocol",
        "delete_legacy_protocol",
        original.legacy_protocols[protocol],
        Boolean(updated.legacyProtocols[protocol]),
        protocol,
      );
    }
  }
  return ops;
}

// ============================================================================
// Interface
// ============================================================================

/** The interface modal's raw field values. `mode` and `datum` "" = unset. */
export interface LLDPInterfaceDraft {
  name: string;
  mode: string;
  disable: boolean;
  latitude: string;
  longitude: string;
  altitude: string;
  datum: string;
  elin: string;
}

export function interfaceDraftFromConfig(iface: LLDPInterface | null): LLDPInterfaceDraft {
  const coordinate = iface?.location?.coordinate_based;
  return {
    name: iface?.name ?? "",
    mode: iface?.mode ?? "",
    disable: iface?.disable ?? false,
    latitude: coordinate?.latitude ?? "",
    longitude: coordinate?.longitude ?? "",
    altitude: coordinate?.altitude ?? "",
    datum: coordinate?.datum ?? "",
    elin: iface?.location?.elin ?? "",
  };
}

/** The one normalizer the save check and the emit both read. */
export function normalizeInterface(draft: LLDPInterfaceDraft): LLDPInterfaceDraft {
  return {
    name: text(draft.name),
    mode: text(draft.mode),
    disable: draft.disable,
    latitude: text(draft.latitude),
    longitude: text(draft.longitude),
    altitude: text(draft.altitude),
    datum: text(draft.datum),
    elin: text(draft.elin),
  };
}

// Lab validators (validate-value --regex, numeric). altitude takes a plain
// non-negative integer: `-5`, `+5` and `2.5` fail on both labs.
const LATITUDE = /^[0-9]+(\.[0-9]+)?[nNsS]$/;
const LONGITUDE = /^[0-9]+(\.[0-9]+)?[eEwW]$/;
const ALTITUDE = /^[0-9]+$/;
const ELIN = /^[0-9]{10,25}$/;

export type LLDPInterfaceProblem =
  | { key: "nameRequired" }
  | { key: "nameExists"; values: { name: string } }
  | { key: "latitudeInvalid" }
  | { key: "longitudeInvalid" }
  | { key: "altitudeInvalid" }
  | { key: "latitudeRequired" }
  | { key: "elinInvalid" };

/**
 * Blocks an interface save the lab would reject. `coordinate-based` commits
 * only with `latitude` (verify), so any other coordinate leaf needs it.
 * `existingNames` are the configured interfaces a create must not reuse.
 */
export function lldpInterfaceProblem(
  draft: LLDPInterfaceDraft,
  existingNames: string[] | null,
): LLDPInterfaceProblem | null {
  const d = normalizeInterface(draft);
  if (!d.name) return { key: "nameRequired" };
  if (existingNames && existingNames.includes(d.name)) {
    return { key: "nameExists", values: { name: d.name } };
  }
  if (d.latitude && !LATITUDE.test(d.latitude)) return { key: "latitudeInvalid" };
  if (d.longitude && !LONGITUDE.test(d.longitude)) return { key: "longitudeInvalid" };
  if (d.altitude && !ALTITUDE.test(d.altitude)) return { key: "altitudeInvalid" };
  if (!d.latitude && (d.longitude || d.altitude || d.datum)) return { key: "latitudeRequired" };
  if (d.elin && !ELIN.test(d.elin)) return { key: "elinInvalid" };
  return null;
}

type InterfaceFeatures = Pick<LLDPCapabilities["features"], "interface_mode" | "interface_disable">;

/**
 * The ops that turn `original` (null for a create) into `draft`. A set
 * replaces a single value, so a leaf is only deleted when it is cleared.
 * Clearing every coordinate deletes `coordinate-based` (it cannot stay
 * without latitude); clearing every location leaf deletes `location`.
 */
export function lldpInterfaceOps(
  original: LLDPInterface | null,
  draft: LLDPInterfaceDraft,
  features: InterfaceFeatures,
): BatchOperation[] {
  const d = normalizeInterface(draft);
  const name = original?.name ?? d.name;
  const before = interfaceDraftFromConfig(original);
  const ops: BatchOperation[] = [];

  if (!original) ops.push({ op: "set_interface", value: name });

  if (features.interface_mode) {
    leaf(ops, "set_interface_mode", "delete_interface_mode", name, before.mode, d.mode);
  }
  if (features.interface_disable) {
    flag(ops, "set_interface_disable", "delete_interface_disable", before.disable, d.disable, name);
  }

  const coordinateBefore = original?.location?.coordinate_based != null;
  const locationLeavesBefore = coordinateBefore || Boolean(text(before.elin));
  const coordinateAfter = Boolean(d.latitude || d.longitude || d.altitude || d.datum);

  if (!coordinateAfter && !d.elin && locationLeavesBefore) {
    ops.push({ op: "delete_interface_location", value: name });
    return ops;
  }

  if (!coordinateAfter && coordinateBefore) {
    ops.push({ op: "delete_interface_location_coordinate_based", value: name });
  } else if (coordinateAfter) {
    leaf(
      ops,
      "set_interface_location_coordinate_latitude",
      "delete_interface_location_coordinate_latitude",
      name,
      before.latitude,
      d.latitude,
    );
    leaf(
      ops,
      "set_interface_location_coordinate_longitude",
      "delete_interface_location_coordinate_longitude",
      name,
      before.longitude,
      d.longitude,
    );
    leaf(
      ops,
      "set_interface_location_coordinate_altitude",
      "delete_interface_location_coordinate_altitude",
      name,
      before.altitude,
      d.altitude,
    );
    leaf(
      ops,
      "set_interface_location_coordinate_datum",
      "delete_interface_location_coordinate_datum",
      name,
      before.datum,
      d.datum,
    );
  }
  leaf(ops, "set_interface_location_elin", "delete_interface_location_elin", name, before.elin, d.elin);
  return ops;
}

/** `delete service lldp interface <name>`. */
export function lldpDeleteInterfaceOps(name: string): BatchOperation[] {
  return [{ op: "delete_interface", value: name }];
}

/** The bare `service lldp` node (runs lldpd with its defaults), or its delete. */
export function lldpServiceOps(enable: boolean): BatchOperation[] {
  return [{ op: enable ? "set_lldp" : "delete_lldp" }];
}
