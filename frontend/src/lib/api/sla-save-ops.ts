import type { BatchOperation, PortRange, SLAConfig, SLAServerConfig } from "./sla";

export type SLAServer = "owamp" | "twamp";

const OPS: Record<SLAServer, { set: string; del: string; setPort: string; delPort: string }> = {
  owamp: {
    set: "set_owamp_server",
    del: "delete_owamp_server",
    setPort: "set_owamp_server_port",
    delPort: "delete_owamp_server_port",
  },
  twamp: {
    set: "set_twamp_server",
    del: "delete_twamp_server",
    setPort: "set_twamp_server_port",
    delPort: "delete_twamp_server_port",
  },
};

/** The settings modal's raw field values. */
export interface SLADraft {
  owampEnabled: boolean;
  owampPort: string;
  twampEnabled: boolean;
  twampPort: string;
}

export function slaDraft(config: SLAConfig): SLADraft {
  return {
    owampEnabled: config.owamp_server.enabled,
    owampPort: config.owamp_server.port !== null ? String(config.owamp_server.port) : "",
    twampEnabled: config.twamp_server.enabled,
    twampPort: config.twamp_server.port !== null ? String(config.twamp_server.port) : "",
  };
}

/** A typed port: blank is null (the default port), anything that is not digits is NaN. */
export function parsePort(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
}

export type PortProblem = { key: "portRange"; values: PortRange };

/** Why the typed port of an enabled server cannot be saved, or null. A disabled server's port is not sent. */
export function portProblem(enabled: boolean, value: string, range: PortRange): PortProblem | null {
  if (!enabled) return null;
  const port = parsePort(value);
  if (port !== null && (Number.isNaN(port) || port < range.min || port > range.max)) {
    return { key: "portRange", values: range };
  }
  return null;
}

/** What the save check and the emit both read. A disabled server has no port. */
export function normalizeSlaDraft(draft: SLADraft, configured: boolean): SLAConfig {
  const server = (enabled: boolean, port: string): SLAServerConfig => ({
    enabled,
    port: enabled ? parsePort(port) : null,
  });
  return {
    configured,
    owamp_server: server(draft.owampEnabled, draft.owampPort),
    twamp_server: server(draft.twampEnabled, draft.twampPort),
  };
}

function serverOps(server: SLAServer, before: SLAServerConfig, after: SLAServerConfig): BatchOperation[] {
  const ops = OPS[server];
  if (!after.enabled) return before.enabled ? [{ op: ops.del }] : [];
  const out: BatchOperation[] = [];
  if (!before.enabled) out.push({ op: ops.set });
  const beforePort = before.enabled ? before.port : null;
  if (after.port !== beforePort) {
    if (after.port !== null) out.push({ op: ops.setPort, value: String(after.port) });
    else out.push({ op: ops.delPort });
  }
  return out;
}

/**
 * Every op for the settings save: a server turned on is set (with its port),
 * turned off is deleted with its port, and a changed port is set or cleared.
 */
export function slaSaveOps(original: SLAConfig, updated: SLAConfig): BatchOperation[] {
  return [
    ...serverOps("owamp", original.owamp_server, updated.owamp_server),
    ...serverOps("twamp", original.twamp_server, updated.twamp_server),
  ];
}

/** `delete service sla`, bare node included. */
export function slaDeleteOps(): BatchOperation[] {
  return [{ op: "delete_sla" }];
}
