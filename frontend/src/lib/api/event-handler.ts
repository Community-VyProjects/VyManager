import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import {
  eventCreateOps,
  eventDeleteOps,
  eventHandlerDeleteOps,
  eventUpdateOps,
} from "./event-handler-save-ops";

export interface EventFilter {
  pattern?: string | null;
  syslog_identifier?: string | null;
}

export interface EventEnvironmentVar {
  name: string;
  value?: string | null;
}

export interface EventScript {
  path?: string | null;
  arguments?: string | null;
  environment: EventEnvironmentVar[];
}

export interface EventHandlerEntry {
  name: string;
  filter: EventFilter;
  script: EventScript;
}

export interface EventHandlerConfig {
  /** `service event-handler` exists (a bare node left after the last event counts). */
  configured: boolean;
  events: EventHandlerEntry[];
}

export interface BatchOperation {
  op: string;
  value?: string | null;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

class EventHandlerService {
  async getConfig(refresh = false): Promise<EventHandlerConfig> {
    return apiClient.get<EventHandlerConfig>("/vyos/event-handler/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/event-handler/batch", {
      operations,
    });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async createEvent(event: EventHandlerEntry): Promise<VyOSResponse> {
    return this.batchConfigure(eventCreateOps(event));
  }

  async updateEvent(original: EventHandlerEntry, updated: EventHandlerEntry): Promise<VyOSResponse> {
    return this.batchConfigure(eventUpdateOps(original, updated));
  }

  async deleteEvent(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(eventDeleteOps(name));
  }

  /** `delete service event-handler`: every event and the bare service node. */
  async deleteService(): Promise<VyOSResponse> {
    return this.batchConfigure(eventHandlerDeleteOps());
  }
}

export const eventHandlerService = new EventHandlerService();
