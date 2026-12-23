import type { BatchOperation, SLAServerConfig, SLAServers } from "./sla";
import { inRange, parseWhole, type NumberRange } from "../validators/number-range";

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

export function slaDraft(config: SLAServers): SLADraft {
  return {
    owampEnabled: config.owamp_server.enabled,
    owampPort: config.owamp_server.port !== null ? String(config.owamp_server.port) : "",
    twampEnabled: config.twamp_server.enabled,
    twampPort: config.twamp_server.port !== null ? String(config.twamp_server.port) : "",
  };
}

export type PortProblem = { key: "portRange"; values: NumberRange };

/**
 * Why the typed port of an enabled server cannot be saved, or null. Blank is the default port.
 * A disabled server's port is not sent.
 */
export function portProblem(enabled: boolean, value: string, range: NumberRange): PortProblem | null {
  if (!enabled) return null;
  return inRange(value, range) ? null : { key: "portRange", values: range };
}

/** What the save check and the emit both read. A disabled server has no port. */
export function normalizeSlaDraft(draft: SLADraft): SLAServers {
  const server = (enabled: boolean, port: string): SLAServerConfig => ({
    enabled,
    port: enabled ? parseWhole(port) : null,
  });
  return {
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
export function slaSaveOps(original: SLAServers, updated: SLAServers): BatchOperation[] {
  return [
    ...serverOps("owamp", original.owamp_server, updated.owamp_server),
    ...serverOps("twamp", original.twamp_server, updated.twamp_server),
  ];
}

/** `delete service sla`, bare node included. */
export function slaDeleteOps(): BatchOperation[] {
  return [{ op: "delete_sla" }];
}
