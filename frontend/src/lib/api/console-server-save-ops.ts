import type { BatchOperation, ConsoleDevice, ConsoleServerCapabilities } from "./console-server";
import { inRange, type NumberRange } from "../validators/number-range";

/** The `device` tag regex of service console-server (both labs). */
const DEVICE_NAME = /^(ttyS\d+|usb\d+b.*p.*)$/;
/** The `alias` validator (both labs). */
const ALIAS = /^[-_a-zA-Z0-9.]+$/;
const ALIAS_MAX = 128;
/** The `description` validator `.{0,255}` counts characters, not UTF-16 units. */
const DESCRIPTION_MAX = 255;

/** The device modal's raw field values ("" = unset). */
export interface ConsoleDeviceDraft {
  name: string;
  alias: string;
  description: string;
  speed: string;
  dataBits: string;
  parity: string;
  stopBits: string;
  sshPort: string;
}

/** A device as the save check and the emit read it: trimmed text, null for an unset leaf. */
export interface ConsoleDeviceValues {
  name: string;
  alias: string | null;
  description: string | null;
  speed: string | null;
  dataBits: string | null;
  parity: string | null;
  stopBits: string | null;
  sshPort: string | null;
}

/** The SSH port bounds from capabilities, or null when they are missing. */
export function consoleSshPortRange(
  capabilities: Pick<ConsoleServerCapabilities, "features"> | null | undefined,
): NumberRange | null {
  const port = capabilities?.features?.ssh_port;
  return typeof port?.min === "number" && typeof port?.max === "number" ? { min: port.min, max: port.max } : null;
}

export function deviceDraftFrom(device: ConsoleDevice | null): ConsoleDeviceDraft {
  return {
    name: device?.name ?? "",
    alias: device?.alias ?? "",
    description: device?.description ?? "",
    speed: device?.speed ?? "",
    dataBits: device?.data_bits ?? "",
    parity: device?.parity ?? "",
    stopBits: device?.stop_bits ?? "",
    sshPort: device?.ssh?.port != null ? String(device.ssh.port) : "",
  };
}

function text(value: string): string | null {
  return value.trim() || null;
}

/** The one normalizer the save check and the emit both read. A port in digits loses its leading zeros. */
export function normalizeDeviceDraft(draft: ConsoleDeviceDraft): ConsoleDeviceValues {
  const port = text(draft.sshPort);
  return {
    name: draft.name.trim(),
    alias: text(draft.alias),
    description: text(draft.description),
    speed: text(draft.speed),
    dataBits: text(draft.dataBits),
    parity: text(draft.parity),
    stopBits: text(draft.stopBits),
    sshPort: port !== null && /^\d{1,10}$/.test(port) ? String(Number(port)) : port,
  };
}

/** A configured device in the form the emit diffs against. */
export function deviceValuesFrom(device: ConsoleDevice): ConsoleDeviceValues {
  return normalizeDeviceDraft(deviceDraftFrom(device));
}

export type ConsoleDeviceProblem =
  | {
      key:
        | "nameRequired"
        | "deviceNameInvalid"
        | "deviceExists"
        | "aliasInvalid"
        | "aliasInUse"
        | "speedRequired"
        | "sshPortInUse";
      values: Record<string, never>;
    }
  | { key: "aliasTooLong" | "descriptionTooLong"; values: { max: number } }
  | { key: "sshPortRange"; values: NumberRange };

/**
 * Checks a device before its save. `others` are the configured devices other than the one edited;
 * `creating` adds the name checks, since an edit keeps the stored name. Verify on both labs
 * rejects a device without `speed` and two devices with one alias.
 */
export function deviceProblem(
  draft: ConsoleDeviceDraft,
  others: readonly ConsoleDevice[],
  creating: boolean,
  portRange: NumberRange,
): ConsoleDeviceProblem | null {
  const device = normalizeDeviceDraft(draft);
  if (creating) {
    if (!device.name) return { key: "nameRequired", values: {} };
    if (!DEVICE_NAME.test(device.name)) return { key: "deviceNameInvalid", values: {} };
    if (others.some((item) => item.name === device.name)) return { key: "deviceExists", values: {} };
  }
  if (device.alias !== null) {
    if (device.alias.length > ALIAS_MAX) return { key: "aliasTooLong", values: { max: ALIAS_MAX } };
    if (!ALIAS.test(device.alias)) return { key: "aliasInvalid", values: {} };
    if (others.some((item) => deviceValuesFrom(item).alias === device.alias)) {
      return { key: "aliasInUse", values: {} };
    }
  }
  if (device.description !== null && [...device.description].length > DESCRIPTION_MAX) {
    return { key: "descriptionTooLong", values: { max: DESCRIPTION_MAX } };
  }
  if (device.speed === null) return { key: "speedRequired", values: {} };
  if (device.sshPort !== null) {
    if (!inRange(device.sshPort, portRange)) return { key: "sshPortRange", values: portRange };
    if (others.some((item) => deviceValuesFrom(item).sshPort === device.sshPort)) {
      return { key: "sshPortInUse", values: {} };
    }
  }
  return null;
}

/**
 * The ops that add a device (`original` null) or move a stored one to `updated`. A set replaces a
 * single-value leaf, so a changed leaf is only set; a cleared one is deleted. Clearing the SSH port
 * deletes the `ssh` node, which verify rejects without its port.
 */
export function deviceOps(original: ConsoleDeviceValues | null, updated: ConsoleDeviceValues): BatchOperation[] {
  const device = updated.name;
  const ops: BatchOperation[] = [];
  if (!original) ops.push({ op: "set_device", device });

  const leaf = (setOp: string, deleteOp: string, before: string | null, after: string | null) => {
    if (before === after) return;
    if (after === null) ops.push({ op: deleteOp, device });
    else ops.push({ op: setOp, device, value: after });
  };

  leaf("set_device_alias", "delete_device_alias", original?.alias ?? null, updated.alias);
  leaf("set_device_description", "delete_device_description", original?.description ?? null, updated.description);
  leaf("set_device_speed", "delete_device_speed", original?.speed ?? null, updated.speed);
  leaf("set_device_data_bits", "delete_device_data_bits", original?.dataBits ?? null, updated.dataBits);
  leaf("set_device_parity", "delete_device_parity", original?.parity ?? null, updated.parity);
  leaf("set_device_stop_bits", "delete_device_stop_bits", original?.stopBits ?? null, updated.stopBits);
  leaf("set_device_ssh_port", "delete_device_ssh", original?.sshPort ?? null, updated.sshPort);
  return ops;
}
