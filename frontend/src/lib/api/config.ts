import { throwIfFailed } from "../api-error";
import { apiClient } from "./client";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

/** A node that is only in one of the two configs, with all that is in it. */
export interface ConfigNode {
  /** The names down to it, each one whole (an address or a host name holds dots). Secrets come masked. */
  path: string[];
  value: unknown;
}

/** A leaf that is in both configs with another value. */
export interface ConfigModification {
  path: string[];
  old: unknown;
  new: unknown;
}

export interface ConfigDiff {
  has_changes: boolean;
  added: ConfigNode[];
  removed: ConfigNode[];
  modified: ConfigModification[];
  summary: {
    added: number;
    removed: number;
    modified: number;
  };
  /** Of the unsaved changes: some are left alone by a discard, those VyManager reaches the router through. */
  discard_keeps?: boolean;
}

export interface SaveConfigResponse {
  success: boolean;
  message: string;
  error?: string | null;
}

export interface CommitConfirmStatus {
  active: boolean;
  /** This instance arms a commit-confirm on every save (and the router supports it). */
  enabled?: boolean;
  confirm_time_minutes?: number | null;
  /** The router's commit-confirm action; null when not known yet. */
  action?: string | null;
  started_at?: string | null;
  seconds_remaining?: number | null;
  expires_at?: string | null;
  /** Left out when another organization's instance row shares the router. */
  started_by_name?: string | null;
  /** A starter was recorded (the name may still be withheld). */
  started_by_known?: boolean;
  /** Unsaved changes were already live when the timer was armed. */
  unsaved_before?: boolean;
  /**
   * Whether this user may confirm the pending one (its starter, or an administrator). Only
   * the status route says: the banner stream sends one status to everyone and leaves it out.
   */
  can_confirm?: boolean | null;
}

// ============================================================================
// API Service
// ============================================================================

class ConfigService {
  /**
   * Get configuration differences between current and saved state
   */
  async getDiff(): Promise<ConfigDiff> {
    return apiClient.get<ConfigDiff>("/vyos/config/diff");
  }

  /**
   * Save the current configuration to disk. A refused save throws its error as an ApiError.
   */
  async saveConfig(): Promise<SaveConfigResponse> {
    return throwIfFailed(await apiClient.post<SaveConfigResponse>("/vyos/config/save"));
  }

  /**
   * Discard all unsaved configuration changes by reverting to the last saved state.
   * A refused discard throws its error as an ApiError.
   */
  async discardConfig(): Promise<SaveConfigResponse> {
    return throwIfFailed(await apiClient.post<SaveConfigResponse>("/vyos/config/discard"));
  }

  /**
   * Force refresh the configuration cache
   */
  async refreshConfig(): Promise<{ success: boolean; message: string }> {
    return apiClient.post("/vyos/config/refresh");
  }

  /**
   * Get the current commit-confirm status for the active instance
   */
  async getCommitConfirmStatus(): Promise<CommitConfirmStatus> {
    return apiClient.get<CommitConfirmStatus>("/vyos/config/commit-confirm/status");
  }

  /**
   * Confirm an active commit-confirm, stopping the rollback timer. Does not save to disk.
   * A refused confirm throws its error as an ApiError.
   */
  async confirmCommit(): Promise<SaveConfigResponse> {
    return throwIfFailed(await apiClient.post<SaveConfigResponse>("/vyos/config/commit-confirm/confirm"));
  }
}

export const configService = new ConfigService();
