import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import { deviceOps, type ConsoleDeviceValues } from "./console-server-save-ops";

export interface ConsoleDeviceSsh {
  port?: number | null;
}

export interface ConsoleDevice {
  name: string;
  alias?: string | null;
  data_bits?: string | null;
  description?: string | null;
  parity?: string | null;
  speed?: string | null;
  ssh?: ConsoleDeviceSsh | null;
  stop_bits?: string | null;
}

export interface ConsoleServerConfig {
  /** `service console-server` exists, also with no device left under it. */
  configured: boolean;
  devices: ConsoleDevice[];
}

/** A device leaf: its lab `allowed:` values and the value the device uses while it is unset. */
export interface ConsoleServerValueFeature {
  supported: boolean;
  options?: string[];
  default?: string;
}

export type ConsoleServerRangeKey = "ssh_port";

export type ConsoleServerRanges = Record<ConsoleServerRangeKey, NumberRange>;

export interface ConsoleServerCapabilities {
  version: string;
  ranges: ConsoleServerRanges;
  features: {
    speed?: ConsoleServerValueFeature;
    data_bits?: ConsoleServerValueFeature;
    parity?: ConsoleServerValueFeature;
    stop_bits?: ConsoleServerValueFeature;
    ssh_port?: { supported: boolean };
  };
}

/** One batch op. A device op names its device in its own field, so the value is never split. */
export interface BatchOperation {
  op: string;
  device?: string;
  value?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

class ConsoleServerService {
  async getCapabilities(): Promise<ConsoleServerCapabilities> {
    return apiClient.get<ConsoleServerCapabilities>("/vyos/console-server/capabilities");
  }

  async getConfig(refresh = false): Promise<ConsoleServerConfig> {
    return apiClient.get<ConsoleServerConfig>("/vyos/console-server/config", {
      refresh: refresh.toString(),
    });
  }

  /** Commits the ops in one batch (none: no request); a refused commit throws `rejectedCommit`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/console-server/batch", {
      operations,
    });
    return throwIfFailed(result);
  }

  /** Adds a device (`original` null) or commits the leaves an edit changed. */
  async saveDevice(original: ConsoleDeviceValues | null, updated: ConsoleDeviceValues): Promise<VyOSResponse> {
    return this.batchConfigure(deviceOps(original, updated));
  }

  async deleteDevice(deviceName: string): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: "delete_device", device: deviceName }]);
  }

  async deleteConsoleServer(): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: "delete_console_server" }]);
  }
}

export const consoleServerService = new ConsoleServerService();
