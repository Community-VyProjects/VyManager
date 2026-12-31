/**
 * Session Management API Service
 *
 * Handles user sessions with VyOS instances:
 * - Connect/disconnect from instances
 * - List accessible sites and instances
 * - Get current active session
 */

import { apiClient } from "./client";
import { orgQuery } from "./org-context";
import { ApiError } from "@/lib/types/api";
import type { InterfaceName } from "./show";
import { downloadBlob } from "@/lib/download";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface Site {
  id: string;
  name: string;
  description?: string | null;
  role: "ADMIN" | "OPERATOR" | "EDITOR" | "VIEWER"; // EDITOR: the stored old name of OPERATOR
  org_id?: string | null;
  org_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizationMembership {
  id: string;
  name: string;
  org_role: "OWNER" | "ADMIN" | "MEMBER";
}

export interface OrganizationsResponse {
  organizations: OrganizationMembership[];
  org_ui_visible: boolean;
}

export interface TwoFactorPolicy {
  require_two_factor: boolean;
  org_require_two_factor: boolean;
  can_edit: boolean;
}

export interface Instance {
  id: string;
  site_id: string;
  name: string;
  description?: string | null;
  host: string;
  port: number;
  protocol: string;
  verify_ssl: boolean;
  vyos_version?: string | null;
  is_active: boolean;
  ssh_port: number;
  ssh_username?: string | null;
  ssh_key_configured: boolean;
  commit_confirm_enabled: boolean;
  commit_confirm_minutes: number;
  timeout: number;
  created_at: string;
  updated_at: string;
}

/** The certificate pinned for an instance's API; no fingerprint before its first connection. */
export interface ApiCertificate {
  fingerprint: string | null;
}

/** A change the router's setup can make. */
export type RouterAccessChangeId = "graphql" | "own_certificate" | "ssh" | "wan";

/** Why a step of the router's setup failed. */
export type RouterAccessReason =
  | "unreachable"
  | "refused"
  | "certificate"
  | "rejected"
  | "outcome_unknown"
  | "conflict"
  | "commit_confirm_pending"
  | "not_staged"
  | "already_pending"
  | "confirm_failed"
  | "ssh_unreachable"
  | "ssh_login"
  | "ssh_host_key"
  | "key_storage"
  | "wan_interface"
  | "wan_no_room"
  | "wan_cut_off"
  | "wan_source_unknown"
  | "certificate_not_presented"
  | "not_saved"
  | "save_failed"
  | "unsaved_changes"
  | "saved_unknown"
  | "certificate_unfinished"
  | "instance_changed"
  | "busy";

/** A failure of the router's setup: `detail` is the router's own text, when it sent one. */
export interface RouterAccessFailure {
  reason: RouterAccessReason | null;
  detail: string | null;
}

export interface RouterAccessChange {
  id: RouterAccessChangeId;
  /** False: the router already holds it. */
  needed: boolean;
  /**
   * The set commands as text; none for a change that is not needed, nor for `wan`, whose commands follow the
   * choice, nor for an `own_certificate` the router has already but that is not saved yet.
   */
  commands: string[];
}

/** What the WAN limit is picked from. */
export interface RouterAccessWan {
  interfaces: InterfaceName[];
  /** Who keeps access, to start from: those the router lets in, and VyManager's own address when the router shows it. */
  addresses: string[];
}

/** The WAN limit the user picked: the API and SSH ports of `interface` accept these addresses only. */
export interface RouterAccessWanLimit {
  interface: string;
  addresses: string[];
}

/** What one choice of the WAN limit would send, or why it cannot be set (`reason`). */
export interface RouterAccessWanPreview extends RouterAccessFailure {
  /** None when the router already holds all of it. */
  commands: string[];
}

/** What setting up an instance's router would change, read from the router. */
export interface RouterAccessPlan {
  /** The login user the setup creates on the router. */
  managed_user: string;
  ssh_username: string | null;
  /** The instance names an SSH user of its own: no SSH change is offered for it. */
  custom_user: boolean;
  has_key: boolean;
  key_configured: boolean;
  /** The API test. When it failed there are no changes. */
  api: RouterAccessFailure & { ok: boolean };
  changes: RouterAccessChange[];
  /** With a change `wan` that is needed. */
  wan: RouterAccessWan | null;
  /** The interfaces the WAN limit is in place on. */
  wan_limited_on: string[];
}

/**
 * What the apply call asks for: each change the user saw as needed and accepted, the WAN limit as
 * it was picked, and whether the SSH login is tried when the instance's key is on the router
 * afterwards.
 */
export type RouterAccessRequest = Record<Exclude<RouterAccessChangeId, "wan">, boolean> & {
  test_ssh: boolean;
  wan: RouterAccessWanLimit | null;
};

/**
 * `own_certificate` waits for the new certificate, saves the config and moves the pin. `save` saves the
 * config when what the setup changed is all that is unsaved on the router, and fails when it is not.
 */
export type RouterAccessStepId = "api" | "commit" | "confirm" | "own_certificate" | "save" | "ssh";

export interface RouterAccessStep extends RouterAccessFailure {
  id: RouterAccessStepId;
  status: "ok" | "failed" | "skipped";
}

export interface RouterAccessResult {
  /** The steps in the order they ran; `own_certificate` only when it was asked for. */
  steps: RouterAccessStep[];
  key_configured: boolean;
  /**
   * The row's SSH username as the run left it: the managed user once the run stored a keypair or
   * a login worked, also when a later step failed.
   */
  ssh_username: string | null;
}

export interface RouterAccessRemoval extends RouterAccessFailure {
  success: boolean;
  /** A delete was committed on the router: false when it held nothing of this instance, and on failure. */
  removed: boolean;
  /** Why the router's saved config still holds the key, which a restart brings back; null when it does not. */
  unsaved: RouterAccessFailure | null;
}

/** The answer to saving everything a router is running. */
export interface RouterAccessSave extends RouterAccessFailure {
  success: boolean;
}

export interface ActiveSession {
  instance_id: string;
  instance_name: string;
  site_id: string;
  site_name: string;
  host: string;
  port: number;
  connected_at: string;
}

export interface ApiResponse {
  success: boolean;
  message: string;
  data?: {
    instance_id?: string;
    instance_name?: string;
    site_id?: string;
    site_name?: string;
    host?: string;
    port?: number;
  };
}

export interface SiteCreateRequest {
  name: string;
  description?: string | null;
}

export interface SiteUpdateRequest {
  name?: string;
  description?: string | null;
}

export interface InstanceCreateRequest {
  site_id: string;
  name: string;
  description?: string | null;
  host: string;
  port: number;
  api_key: string;
  vyos_version: string;
  protocol?: string;
  verify_ssl?: boolean;
  is_active?: boolean;
  ssh_port?: number;
  ssh_username?: string;
  commit_confirm_enabled?: boolean;
  commit_confirm_minutes?: number;
  timeout?: number;
}

export interface InstanceUpdateRequest {
  name?: string;
  description?: string | null;
  host?: string;
  port?: number;
  api_key?: string;
  vyos_version?: string;
  protocol?: string;
  verify_ssl?: boolean;
  is_active?: boolean;
  site_id?: string; // For moving instance to different site
  ssh_port?: number;
  ssh_username?: string | null;
  commit_confirm_enabled?: boolean;
  commit_confirm_minutes?: number;
  timeout?: number;
}

export interface OnboardingStatus {
  needs_onboarding: boolean;
  appliance?: boolean;
}

export interface AuthSessionInfo {
  token: string;
  created_at: string;
  expires_at: string;
  ip_address?: string | null;
  user_agent?: string | null;
  is_current: boolean;
}

export interface ActiveSessionsResponse {
  has_other_sessions: boolean;
  current_session_token: string;
  current_user_agent?: string | null;
  other_sessions: AuthSessionInfo[];
}

/** Result of decrypting a backup without applying it. */
export interface BackupPreview {
  created_at: string | null;
  counts: Record<string, number>;
  ssh_keys_decryptable: boolean;
}

/** Summary returned after a restore completes. */
export interface RestoreSummary {
  mode: "replace" | "merge";
  inserted: Record<string, number>;
  updated: Record<string, number>;
  skipped: Record<string, number>;
  warnings: string[];
}

// ============================================================================
// Session Service
// ============================================================================

/**
 * A refused backup or restore answer in the shape `apiClient` throws, so the caller's
 * `answeredMessage` reads the backend's `detail` from it. A 2xx answer with no JSON body
 * gets the same shape.
 */
function refusedAnswer(status: number, data: unknown): ApiError {
  return { message: `HTTP error! status: ${status}`, status, details: data };
}

export class SessionService {
  async getOnboardingStatus(): Promise<OnboardingStatus> {
    return apiClient.get<OnboardingStatus>("/session/onboarding-status");
  }

  /**
   * Get the user's current active session
   * Returns null if no active session
   */
  async getCurrentSession(): Promise<ActiveSession | null> {
    try {
      return await apiClient.get<ActiveSession>("/session/current");
    } catch (error) {
      // Return null if no session (expected when user hasn't connected)
      if ((error as ApiError).status === 404 || (error as ApiError).status === 400) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Connect to a VyOS instance
   */
  async connect(instanceId: string): Promise<ApiResponse> {
    return apiClient.post<ApiResponse>("/session/connect", {
      instance_id: instanceId,
    });
  }

  async connectLocal(): Promise<ApiResponse> {
    return apiClient.post<ApiResponse>("/session/connect-local");
  }

  /**
   * Disconnect from the current instance
   */
  async disconnect(): Promise<ApiResponse> {
    return apiClient.post<ApiResponse>("/session/disconnect");
  }

  /**
   * The caller's organization memberships + whether the org UI should show.
   */
  async listOrganizations(): Promise<OrganizationsResponse> {
    return apiClient.get<OrganizationsResponse>("/session/organizations");
  }

  async getTwoFactorPolicy(): Promise<TwoFactorPolicy> {
    return apiClient.get<TwoFactorPolicy>(`/session/two-factor-policy${orgQuery()}`);
  }

  async setTwoFactorPolicy(requireTwoFactor: boolean): Promise<TwoFactorPolicy> {
    return apiClient.patch<TwoFactorPolicy>(`/session/two-factor-policy${orgQuery()}`, {
      require_two_factor: requireTwoFactor,
    });
  }

  /**
   * List all sites the user has access to (scoped to the active org when set).
   */
  async listSites(): Promise<Site[]> {
    return apiClient.get<Site[]>(`/session/sites${orgQuery()}`);
  }

  /**
   * List all instances for a specific site
   */
  async listInstances(siteId: string): Promise<Instance[]> {
    return apiClient.get<Instance[]>(`/session/sites/${siteId}/instances`);
  }

  /**
   * Create a new site (in the active org when set).
   */
  async createSite(data: SiteCreateRequest): Promise<Site> {
    return apiClient.post<Site>(`/session/sites${orgQuery()}`, data);
  }

  /**
   * Update a site
   */
  async updateSite(siteId: string, data: SiteUpdateRequest): Promise<Site> {
    return apiClient.put<Site>(`/session/sites/${siteId}`, data);
  }

  /**
   * Delete a site
   */
  async deleteSite(siteId: string): Promise<ApiResponse> {
    return apiClient.delete<ApiResponse>(`/session/sites/${siteId}`);
  }

  /**
   * Create a new instance
   */
  async createInstance(data: InstanceCreateRequest): Promise<Instance> {
    return apiClient.post<Instance>("/session/instances", data);
  }

  /**
   * Update an instance (including moving to different site)
   */
  async updateInstance(instanceId: string, data: InstanceUpdateRequest): Promise<Instance> {
    return apiClient.put<Instance>(`/session/instances/${instanceId}`, data);
  }

  /**
   * Delete an instance
   */
  async deleteInstance(instanceId: string): Promise<ApiResponse> {
    return apiClient.delete<ApiResponse>(`/session/instances/${instanceId}`);
  }

  /**
   * The certificate pinned for an instance's API. Requires System Administrator (ADMIN role).
   */
  async getApiCertificate(instanceId: string): Promise<ApiCertificate> {
    return apiClient.get<ApiCertificate>(`/session/instances/${instanceId}/api-certificate`);
  }

  /**
   * Forget the certificate pinned for an instance's API: the next connection pins the one the
   * router presents. Requires System Administrator (ADMIN role).
   */
  async resetApiCertificate(instanceId: string): Promise<ApiResponse> {
    return apiClient.post<ApiResponse>(`/session/instances/${instanceId}/api-certificate/reset`);
  }

  /**
   * What setting up an instance's router would change, read from the router; nothing is written.
   * Requires System Administrator (ADMIN role), as the four calls below.
   */
  async getRouterAccess(instanceId: string): Promise<RouterAccessPlan> {
    return apiClient.get<RouterAccessPlan>(`/session/instances/${instanceId}/router-access`);
  }

  /** The commands that would set a WAN limit on an instance's router; nothing is written. */
  async previewWanLimit(instanceId: string, limit: RouterAccessWanLimit): Promise<RouterAccessWanPreview> {
    const query = new URLSearchParams({ interface: limit.interface });
    for (const address of limit.addresses) query.append("addresses", address);
    return apiClient.get<RouterAccessWanPreview>(`/session/instances/${instanceId}/router-access/wan?${query}`);
  }

  /**
   * Set an instance's router up: commit the accepted changes it still lacks, save them, then try
   * the SSH login. A failed step is in the answer, not thrown.
   */
  async applyRouterAccess(instanceId: string, accepted: RouterAccessRequest): Promise<RouterAccessResult> {
    return apiClient.post<RouterAccessResult>(`/session/instances/${instanceId}/router-access`, accepted);
  }

  /**
   * Save everything an instance's router is running, other unsaved changes with it: for a setup or
   * a removal that did not save by itself. A failure is in the answer, not thrown.
   */
  async saveRouterConfig(instanceId: string): Promise<RouterAccessSave> {
    return apiClient.post<RouterAccessSave>(`/session/instances/${instanceId}/router-access/save`);
  }

  /**
   * Take an instance's key off its router, and the managed user when no other key is left under
   * it. A refusal is in the answer, not thrown.
   */
  async removeRouterAccess(instanceId: string): Promise<RouterAccessRemoval> {
    return apiClient.delete<RouterAccessRemoval>(`/session/instances/${instanceId}/router-access`);
  }

  /**
   * Download a full, passphrase-encrypted backup of all VyManager configuration
   * (users, sites, instances + secrets, RBAC grants, OIDC providers/mappings).
   */
  async backup(passphrase: string): Promise<void> {
    const response = await fetch("/api/session/backup", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passphrase }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw refusedAnswer(response.status, data);
    }

    const contentDisposition = response.headers.get("Content-Disposition");
    let filename = "vymanager_backup.vymgr";
    if (contentDisposition) {
      const match = contentDisposition.match(/filename="?([^";]+)"?/);
      if (match) filename = match[1];
    }

    downloadBlob(filename, await response.blob());
  }

  /**
   * Decrypt a backup file and return its contents (record counts, created date)
   * without applying anything. Used to validate the passphrase before restoring.
   */
  async previewBackup(file: File, passphrase: string): Promise<BackupPreview> {
    const data = await this.postBackupFile("/api/session/restore/preview", file, passphrase);
    return data.data as BackupPreview;
  }

  /**
   * Restore a backup. "replace" wipes existing VyManager data and restores the
   * file exactly; "merge" upserts records, keeping anything not in the backup.
   */
  async restore(
    file: File,
    passphrase: string,
    mode: "replace" | "merge",
  ): Promise<RestoreSummary> {
    const data = await this.postBackupFile(
      "/api/session/restore",
      file,
      passphrase,
      mode,
      mode,
    );
    return data.data as RestoreSummary;
  }

  private async postBackupFile(
    path: string,
    file: File,
    passphrase: string,
    mode?: "replace" | "merge",
    confirm?: "replace" | "merge",
  ): Promise<{ success: boolean; message: string; data?: unknown }> {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("passphrase", passphrase);
    if (mode) formData.append("mode", mode);
    if (confirm) formData.append("confirm", confirm);

    const response = await fetch(path, {
      method: "POST",
      credentials: "include",
      body: formData,
    });

    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      throw refusedAnswer(response.status, data);
    }
    return data;
  }

  /**
   * Get all active authentication sessions for the current user
   * Used to detect if user is logged in from multiple devices
   */
  async getActiveSessions(): Promise<ActiveSessionsResponse> {
    return apiClient.get<ActiveSessionsResponse>("/session/auth-sessions");
  }

  /**
   * Revoke a specific authentication session
   * This allows a user to force logout from another device
   */
  async revokeSession(sessionToken: string): Promise<ApiResponse> {
    return apiClient.post<ApiResponse>("/session/revoke-session", {
      session_token: sessionToken,
    });
  }

  async logoutAuth(): Promise<ApiResponse> {
    return apiClient.post<ApiResponse>("/session/logout-auth", {});
  }
}

export const sessionService = new SessionService();
