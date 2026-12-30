/**
 * Monitoring API Service
 *
 * Handles SSH key management and real-time monitoring WebSocket connections.
 */

import type { Messages } from "next-intl";
import { apiClient, resolveWsBase } from "./client";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface SSHKeyStatus {
  has_key: boolean;
  public_key: string | null;
  configured: boolean;
  ssh_port: number;
  ssh_username: string | null;
}

export interface SSHKeyGenerateResponse {
  success: boolean;
  public_key: string;
}

export interface GenericResponse {
  success: boolean;
  message: string | null;
}

export interface MonitoringCommandParam {
  required: boolean;
  default?: string | null;
}

/** A command is named by its key in `monitoring.commands`. */
export type MonitoringCommandName = keyof Messages["monitoring"]["commands"];

export interface MonitoringCommand {
  name: MonitoringCommandName;
  params: Record<string, MonitoringCommandParam>;
}

export interface MonitoringCommandsResponse {
  commands: MonitoringCommand[];
}

export interface MonitoringStatus {
  configured: boolean;
}

export interface MonitoringMessage {
  type: "ready" | "output" | "status" | "error" | "stopped";
  data?: string;
}

export interface MonitoringStartMessage {
  command: string;
  params: Record<string, string>;
}

// ============================================================================
// Monitoring Service
// ============================================================================

class MonitoringService {
  /**
   * Generate a new SSH keypair for an instance. Requires System Administrator (ADMIN role).
   */
  async generateSSHKey(instanceId: string): Promise<SSHKeyGenerateResponse> {
    return apiClient.post<SSHKeyGenerateResponse>(
      `/vyos/monitoring/instances/${instanceId}/ssh-key/generate`
    );
  }

  /**
   * Get SSH key status for an instance. Requires System Administrator (ADMIN role).
   */
  async getSSHKeyStatus(instanceId: string): Promise<SSHKeyStatus> {
    return apiClient.get<SSHKeyStatus>(
      `/vyos/monitoring/instances/${instanceId}/ssh-key/status`
    );
  }

  /**
   * Mark SSH key as configured on the VyOS device. Requires System Administrator (ADMIN role).
   */
  async markKeyConfigured(
    instanceId: string,
    configured: boolean = true
  ): Promise<GenericResponse> {
    return apiClient.post<GenericResponse>(
      `/vyos/monitoring/instances/${instanceId}/ssh-key/mark-configured`,
      { configured }
    );
  }

  /**
   * Remove SSH key from an instance. Requires System Administrator (ADMIN role).
   */
  async deleteSSHKey(instanceId: string): Promise<GenericResponse> {
    return apiClient.delete<GenericResponse>(
      `/vyos/monitoring/instances/${instanceId}/ssh-key`
    );
  }

  /**
   * Forget pinned server host keys so the next connection can accept a new key.
   * Requires System Administrator (ADMIN role).
   */
  async resetSSHHostKey(instanceId: string): Promise<GenericResponse> {
    return apiClient.post<GenericResponse>(
      `/vyos/monitoring/instances/${instanceId}/ssh-host-key/reset`
    );
  }

  /**
   * Get SSH monitoring availability for the current user's active instance.
   * Accessible to any user with MONITORING read permission (not admin-only).
   */
  async getMonitoringStatus(): Promise<MonitoringStatus> {
    return apiClient.get<MonitoringStatus>("/vyos/monitoring/status");
  }

  /**
   * List available monitoring commands
   */
  async getCommands(): Promise<MonitoringCommandsResponse> {
    return apiClient.get<MonitoringCommandsResponse>(
      "/vyos/monitoring/commands"
    );
  }

  /**
   * Create a WebSocket connection for monitoring.
   * Connects directly to the backend (Next.js cannot proxy WebSockets).
   */
  createMonitoringSocket(): WebSocket {
    return new WebSocket(`${resolveWsBase()}/vyos/monitoring/ws/monitor`);
  }
}

export const monitoringService = new MonitoringService();
