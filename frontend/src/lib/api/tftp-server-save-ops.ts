import type {
  BatchOperation,
  TFTPServerCapabilities,
  TFTPServerConfig,
  TFTPServerListenAddress,
} from "./tftp-server";
import { isIPv4Address } from "./bgp-ranges";

export interface TFTPServerPortRange {
  min: number;
  max: number;
}

/** The port bounds from capabilities, or null when they are missing. */
export function tftpPortRange(
  capabilities: Pick<TFTPServerCapabilities, "features"> | null | undefined,
): TFTPServerPortRange | null {
  const port = capabilities?.features?.port;
  return typeof port?.min === "number" && typeof port?.max === "number" ? { min: port.min, max: port.max } : null;
}

/** The settings modal's raw field values. */
export interface TFTPServerGeneralDraft {
  directory: string;
  port: string;
  allowUpload: boolean;
}

/** The listen-address modal's raw field values (`vrf` "" = no VRF). */
export interface TFTPServerListenDraft {
  address: string;
  vrf: string;
}

export interface TFTPServerGeneral {
  directory: string | null;
  port: string | null;
  allowUpload: boolean;
}

export function generalDraftFromConfig(config: TFTPServerConfig): TFTPServerGeneralDraft {
  return {
    directory: config.directory ?? "",
    port: config.port ?? "",
    allowUpload: config.allow_upload,
  };
}

export function listenDraftFrom(listen: TFTPServerListenAddress | null): TFTPServerListenDraft {
  return { address: listen?.address ?? "", vrf: listen?.vrf ?? "" };
}

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** A decimal integer with digits only (no sign, exponent or fraction). */
function integer(value: string): number | null {
  const trimmed = text(value);
  return /^\d{1,9}$/.test(trimmed) ? Number(trimmed) : null;
}

function isIPv6Address(value: string): boolean {
  if (!value.includes(":") || /[[\]/%\s]/.test(value)) return false;
  try {
    new URL(`http://[${value}]/`);
    return true;
  } catch {
    return false;
  }
}

/** The lab `listen-address` validator takes an IPv4 or an IPv6 address. */
export function isListenAddress(value: string): boolean {
  return isIPv4Address(value) || isIPv6Address(value);
}

/** The one normalizer the save check and the emit both read for the settings. */
export function normalizeGeneralDraft(draft: TFTPServerGeneralDraft): TFTPServerGeneral {
  const port = integer(draft.port);
  return {
    directory: text(draft.directory) || null,
    port: port != null ? String(port) : text(draft.port) || null,
    allowUpload: draft.allowUpload,
  };
}

/** The one normalizer the save check and the emit both read for a listen address. */
export function normalizeListenDraft(draft: TFTPServerListenDraft): TFTPServerListenAddress {
  return { address: text(draft.address), vrf: text(draft.vrf) || null };
}

export type TFTPServerGeneralProblem =
  | { key: "directoryRequired"; values: Record<string, never> }
  | { key: "portRange"; values: { min: number; max: number } };

/** Lab verify (both versions) requires `directory`; `port` is 1-65535 by its validator. */
export function generalProblem(
  draft: TFTPServerGeneralDraft,
  range: TFTPServerPortRange,
): TFTPServerGeneralProblem | null {
  const general = normalizeGeneralDraft(draft);
  if (!general.directory) return { key: "directoryRequired", values: {} };
  if (general.port !== null) {
    const port = integer(general.port);
    if (port === null || port < range.min || port > range.max) {
      return { key: "portRange", values: { min: range.min, max: range.max } };
    }
  }
  return null;
}

export type TFTPServerListenProblem =
  | { key: "addressRequired"; values: Record<string, never> }
  | { key: "addressInvalid"; values: Record<string, never> }
  | { key: "addressExists"; values: { address: string } };

/** `existingAddresses` are the configured listen addresses; pass them only on create. */
export function listenProblem(
  draft: TFTPServerListenDraft,
  existingAddresses: readonly string[] = [],
): TFTPServerListenProblem | null {
  const listen = normalizeListenDraft(draft);
  if (!listen.address) return { key: "addressRequired", values: {} };
  if (!isListenAddress(listen.address)) return { key: "addressInvalid", values: {} };
  if (existingAddresses.includes(listen.address)) {
    return { key: "addressExists", values: { address: listen.address } };
  }
  return null;
}

function listenCreateOps(listen: TFTPServerListenAddress): BatchOperation[] {
  const ops: BatchOperation[] = [{ op: "set_listen_address", value: listen.address }];
  if (listen.vrf) ops.push({ op: "set_listen_address_vrf", value: `${listen.address},${listen.vrf}` });
  return ops;
}

/**
 * The first commit of the service. Lab verify (both versions) rejects a
 * `service tftp-server` without `directory` or without a `listen-address`, so
 * both go in the same batch.
 */
export function tftpSetupOps(general: TFTPServerGeneral, listen: TFTPServerListenAddress): BatchOperation[] {
  const ops: BatchOperation[] = [];
  if (general.directory) ops.push({ op: "set_directory", value: general.directory });
  if (general.port) ops.push({ op: "set_port", value: general.port });
  if (general.allowUpload) ops.push({ op: "set_allow_upload" });
  return [...ops, ...listenCreateOps(listen)];
}

/**
 * The settings ops that turn `original` into `updated`. A set replaces a single
 * value; `directory` is required by verify, so it is only ever set (the service
 * delete removes it) and only the optional `port` is ever deleted.
 */
export function tftpGeneralOps(original: TFTPServerConfig, updated: TFTPServerGeneral): BatchOperation[] {
  const ops: BatchOperation[] = [];
  const directory = text(original.directory) || null;
  if (updated.directory && updated.directory !== directory) {
    ops.push({ op: "set_directory", value: updated.directory });
  }
  const port = text(original.port) || null;
  if (updated.port !== port) {
    if (updated.port) ops.push({ op: "set_port", value: updated.port });
    else ops.push({ op: "delete_port" });
  }
  if (updated.allowUpload !== original.allow_upload) {
    ops.push({ op: updated.allowUpload ? "set_allow_upload" : "delete_allow_upload" });
  }
  return ops;
}

/** A new listen address (`original` null) or a VRF change on a stored one. */
export function tftpListenOps(
  original: TFTPServerListenAddress | null,
  updated: TFTPServerListenAddress,
): BatchOperation[] {
  if (original === null) return listenCreateOps(updated);
  const vrf = text(original.vrf) || null;
  if (updated.vrf === vrf) return [];
  if (updated.vrf) return [{ op: "set_listen_address_vrf", value: `${original.address},${updated.vrf}` }];
  return [{ op: "delete_listen_address_vrf", value: original.address }];
}

/**
 * Lab verify (both versions) needs at least one listen address, so the last one
 * cannot be deleted on its own; the service delete removes it.
 */
export function tftpCanDeleteListen(config: Pick<TFTPServerConfig, "listen_addresses">): boolean {
  return config.listen_addresses.length > 1;
}

export function tftpDeleteListenOps(address: string): BatchOperation[] {
  return [{ op: "delete_listen_address", value: address }];
}

/** `delete service tftp-server`. */
export function tftpDeleteOps(): BatchOperation[] {
  return [{ op: "delete_tftp_server" }];
}
