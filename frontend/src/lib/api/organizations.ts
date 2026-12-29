/**
 * Organization Management API Service
 *
 * System-administrator management of organizations and their members. Distinct
 * from the read-only `/session/organizations` (the caller's own memberships +
 * switcher). These call the backend `/organizations` management endpoints.
 */
import { apiClient } from "./client";

export type OrgRole = "OWNER" | "ADMIN" | "MEMBER";

export interface Organization {
  id: string;
  name: string;
  description?: string | null;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrgMember {
  userId: string;
  email: string;
  name: string | null;
  orgRole: OrgRole;
  createdAt: string;
}

/** Sent with a created organization when ORG_ENFORCEMENT is off and more than one exists. */
export interface OrgCreateWarning {
  code: "org_enforcement_off";
  organizationCount: number;
}

export interface OrgCreateResult {
  organization: Organization;
  warning?: OrgCreateWarning;
}

/** A new organization. A description left empty is null. */
export interface OrgCreateBody {
  name: string;
  description: string | null;
}

/** The changed fields of an organization. A field left out is kept; a null description clears it. */
export interface OrgUpdateBody {
  name?: string;
  description?: string | null;
}

class OrgManagementService {
  async list(): Promise<Organization[]> {
    const data = await apiClient.get<{ organizations: Organization[] }>("/organizations");
    return data.organizations;
  }

  async create(body: OrgCreateBody): Promise<OrgCreateResult> {
    return apiClient.post<OrgCreateResult>("/organizations", body);
  }

  async update(id: string, patch: OrgUpdateBody): Promise<Organization> {
    const data = await apiClient.patch<{ organization: Organization }>(
      `/organizations/${encodeURIComponent(id)}`,
      patch,
    );
    return data.organization;
  }

  async remove(id: string): Promise<void> {
    await apiClient.delete(`/organizations/${encodeURIComponent(id)}`);
  }

  async listMembers(id: string): Promise<OrgMember[]> {
    const data = await apiClient.get<{ members: OrgMember[] }>(
      `/organizations/${encodeURIComponent(id)}/members`,
    );
    return data.members;
  }

  async addMember(id: string, userId: string, orgRole: OrgRole): Promise<void> {
    await apiClient.post(`/organizations/${encodeURIComponent(id)}/members`, {
      userId,
      orgRole,
    });
  }

  async setMemberRole(id: string, userId: string, orgRole: OrgRole): Promise<void> {
    await apiClient.patch(
      `/organizations/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`,
      { orgRole },
    );
  }

  async removeMember(id: string, userId: string): Promise<void> {
    await apiClient.delete(
      `/organizations/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`,
    );
  }
}

export const orgManagementService = new OrgManagementService();
