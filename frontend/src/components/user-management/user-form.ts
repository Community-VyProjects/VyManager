/**
 * Draft, validation and submit logic for the unified user modal.
 *
 * Create sends the fields the operator filled in. Update diffs the draft
 * against the stored record so an unchanged record sends nothing, a cleared
 * optional name is sent as null, and an already-empty one is omitted. The
 * write target is the stored id, never a draft identity field. Name is a
 * mutable label, not identity. A blank password on edit is omitted so the
 * stored secret is never resent.
 */

import {
  userManagementService,
  UserManagementService,
  SiteRole,
  type CreateUserRequest,
  type UpdateUserRequest,
  type UserDetail,
  type UserInstanceAssignment,
  type UserListItem,
} from "@/lib/api/user-management";

const emptyToNull = (value: string): string | null => value.trim() || null;

const storedText = (value: string | null | undefined): string => value ?? "";

export interface UserDraft {
  name: string;
  email: string;
  siteRole: SiteRole;
  password: string;
  confirmPassword: string;
}

export const emptyUserDraft = (): UserDraft => ({
  name: "",
  email: "",
  siteRole: SiteRole.VIEWER,
  password: "",
  confirmPassword: "",
});

export function userDraftFrom(user: UserListItem): UserDraft {
  return {
    name: storedText(user.name),
    email: user.email,
    siteRole: user.site_role,
    password: "",
    confirmPassword: "",
  };
}

/** The shortest password the backend's `CreateUserRequest` and `UpdateUserRequest` accept. */
export const PASSWORD_MIN = 8;

/** Message keys (namespace `userManagement`) returned by the validators. */
export type UserFormError =
  | "form.emailRequired"
  | "form.passwordTooShort"
  | "form.passwordMismatch";

export function validateUserShared(draft: UserDraft): UserFormError | null {
  if (!draft.email.trim()) return "form.emailRequired";
  if (draft.password) {
    if (draft.password.length < PASSWORD_MIN) return "form.passwordTooShort";
    if (draft.password !== draft.confirmPassword) return "form.passwordMismatch";
  }
  return null;
}

export function validateUserCreate(draft: UserDraft): UserFormError | null {
  const shared = validateUserShared(draft);
  if (shared) return shared;
  if (!draft.password || draft.password.length < PASSWORD_MIN) {
    return "form.passwordTooShort";
  }
  if (draft.password !== draft.confirmPassword) return "form.passwordMismatch";
  return null;
}

/**
 * Display-label message key for a site/instance role value (the value itself is never translated).
 * The keys are in the `authentication` catalog, which the role mapping view reads too.
 */
export type RoleValueKey = "roleValues.ADMIN" | "roleValues.OPERATOR" | "roleValues.VIEWER";

const ROLE_VALUE_KEYS: Record<string, RoleValueKey> = {
  ADMIN: "roleValues.ADMIN",
  OPERATOR: "roleValues.OPERATOR",
  VIEWER: "roleValues.VIEWER",
};

export function roleValueKey(role: string): RoleValueKey | null {
  return ROLE_VALUE_KEYS[role] ?? null;
}

export function buildUserCreate(draft: UserDraft): CreateUserRequest {
  return {
    name: emptyToNull(draft.name),
    email: draft.email.trim(),
    password: draft.password,
    site_role: draft.siteRole,
  };
}

export function buildUserUpdate(
  existing: UserListItem,
  draft: UserDraft,
): UpdateUserRequest | null {
  const data: UpdateUserRequest = {};

  const nextName = emptyToNull(draft.name);
  const previousName = emptyToNull(storedText(existing.name));
  if (nextName !== previousName) data.name = nextName;

  const email = draft.email.trim();
  if (email !== existing.email) data.email = email;

  if (draft.siteRole !== existing.site_role) data.site_role = draft.siteRole;

  if (draft.password) data.password = draft.password;

  return Object.keys(data).length === 0 ? null : data;
}

export async function submitUserCreate(
  draft: UserDraft,
  service: UserManagementService = userManagementService,
): Promise<UserDetail> {
  return service.createUser(buildUserCreate(draft));
}

export async function submitUserUpdate(
  existing: UserListItem,
  draft: UserDraft,
  service: UserManagementService = userManagementService,
): Promise<UserDetail | null> {
  const data = buildUserUpdate(existing, draft);
  if (!data) return null;
  return service.updateUser(existing.id, data);
}
/** The site role a hint line explains, as a message key (namespace `userManagement`). */
export function siteRoleHintKey(role: SiteRole): "form.adminHint" | "form.viewerHint" {
  return role === SiteRole.ADMIN ? "form.adminHint" : "form.viewerHint";
}

/**
 * What a user delete asks (message keys, namespace `userManagement`): a user who still has access
 * to instances is asked about with their number, taken when the confirm opens.
 */
export type UserDeleteQuestion =
  | { key: "users.deleteConfirm" }
  | { key: "users.deleteWithAccessConfirm"; count: number };

export function userDeleteQuestion(instanceCount: number): UserDeleteQuestion {
  return instanceCount > 0 ? { key: "users.deleteWithAccessConfirm", count: instanceCount } : { key: "users.deleteConfirm" };
}

/**
 * The site role the access view shows. A change the user just made is shown until the reloaded
 * user list carries another stored role than the one it replaced.
 */
export function shownSiteRole(stored: SiteRole, change: { from: SiteRole; to: SiteRole } | null): SiteRole {
  return change && change.from === stored ? change.to : stored;
}

/** A user's grants as the targets they name, for the picker that leaves granted targets out. */
export function assignmentTargets(
  assignments: Pick<UserInstanceAssignment, "is_site_grant" | "site_id" | "instance_id">[],
): { instanceId: string | null; siteId: string | null }[] {
  return assignments.map((assignment) =>
    assignment.is_site_grant
      ? { instanceId: null, siteId: assignment.site_id }
      : { instanceId: assignment.instance_id, siteId: null },
  );
}

/** Grants made by the SSO group mapping are managed in Role Mapping, not here. */
export function isSsoGrant(assignment: Pick<UserInstanceAssignment, "assigned_by">): boolean {
  return assignment.assigned_by === "sso";
}

/** What the access view's confirm was opened for: grant ids, and the target name its question shows. */
export type AccessConfirmSubject =
  | { kind: "grant"; id: string; target: string }
  | { kind: "grants"; ids: string[] };

/** Whether the subject is still listed: the grant, or at least one of the selected grants. */
export function accessConfirmSubjectPresent(subject: AccessConfirmSubject, grantIds: string[]): boolean {
  if (subject.kind === "grant") return grantIds.includes(subject.id);
  return subject.ids.some((id) => grantIds.includes(id));
}
