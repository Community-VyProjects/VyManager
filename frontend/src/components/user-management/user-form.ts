/**
 * Draft, validation and submit logic for the unified user modal, and the decisions of the user
 * management tabs.
 *
 * Create sends the fields the operator filled in. Update diffs the draft
 * against the stored record so an unchanged record sends nothing, a cleared
 * optional name is sent as an empty text (the backend keeps the stored name
 * for a null), and an already-empty one is omitted. The write target is the
 * stored id, never a draft identity field. Name is a mutable label, not
 * identity. An update never carries a password: the backend refuses every
 * update that has one and points to the password reset flow.
 */

import { accountEmailValid, PASSWORD_MAX, PASSWORD_MIN } from "@/lib/account-rules";
import { answeredMessage } from "@/lib/api-error";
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
import { editorRole, type GrantSeed } from "@/components/authentication/authentication-form";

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

/** Message keys (namespace `userManagement`) returned by the validators. */
export type UserFormError =
  | "form.emailRequired"
  | "form.emailInvalid"
  | "form.passwordTooShort"
  | "form.passwordTooLong"
  | "form.passwordMismatch";

/**
 * What create and edit both check. An edit has no password fields, so this is all it checks.
 * The email check is the one Better Auth runs when an account is created and on every sign-in, so
 * an edit cannot save an address its user could not sign in with. It is asked of an email the save
 * would send: one the user already has (`storedEmail`, such as an SSO account's `root@localhost`)
 * is not sent again and never blocks an edit.
 */
export function validateUserShared(draft: UserDraft, storedEmail?: string): UserFormError | null {
  const email = draft.email.trim();
  if (!email) return "form.emailRequired";
  if (email !== storedEmail && !accountEmailValid(email)) return "form.emailInvalid";
  return null;
}

export function validateUserCreate(draft: UserDraft): UserFormError | null {
  const shared = validateUserShared(draft);
  if (shared) return shared;
  if (draft.password.length < PASSWORD_MIN) return "form.passwordTooShort";
  if (draft.password.length > PASSWORD_MAX) return "form.passwordTooLong";
  if (draft.password !== draft.confirmPassword) return "form.passwordMismatch";
  return null;
}

/**
 * The form's own message for a refused save, or null when it has none. Another user has the email,
 * or the backend's `EmailStr` refused it: that check also refuses domains the form lets through,
 * such as `.local`, and answers with a 422 list naming the field.
 */
export function saveRefusalKey(err: unknown): "form.emailTaken" | "form.emailInvalid" | null {
  if (answeredMessage(err, "") === "Email already exists") return "form.emailTaken";
  const { status, details } = (err ?? {}) as { status?: unknown; details?: { detail?: unknown } | null };
  const items = status === 422 && Array.isArray(details?.detail) ? details.detail : [];
  const onEmail = items.some((item: { loc?: unknown } | null) => Array.isArray(item?.loc) && item.loc.at(-1) === "email");
  return onEmail ? "form.emailInvalid" : null;
}

/**
 * Whether the site role is set by the SSO group mapping on every login. The edit dialog and the
 * access view both lock the field then, and nothing sends a site role for such a user.
 */
export function siteRoleLocked(user: Pick<UserListItem, "sso_role_managed"> | null | undefined): boolean {
  return !!user?.sso_role_managed;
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

/** The label of a stored role. EDITOR, the old name of OPERATOR, is labelled as OPERATOR. */
export function roleValueKey(role: string): RoleValueKey | null {
  return ROLE_VALUE_KEYS[editorRole(role)] ?? null;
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

  const nextName = draft.name.trim();
  if (nextName !== storedText(existing.name).trim()) data.name = nextName;

  const email = draft.email.trim();
  if (email !== existing.email) data.email = email;

  if (!siteRoleLocked(existing) && draft.siteRole !== existing.site_role) data.site_role = draft.siteRole;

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
 * Whether a saved change to a user changes what the caller's own session holds: their site role
 * (which gates the administration screens) or the name and email the pages show. The session is
 * read again after such a change.
 */
export function changeTouchesCaller(
  userId: string,
  callerId: string | null | undefined,
  sent: UpdateUserRequest | null,
): boolean {
  if (!callerId || userId !== callerId || !sent) return false;
  return sent.site_role !== undefined || sent.name !== undefined || sent.email !== undefined;
}

/** Whether a row offers Delete: the backend refuses the caller's own account, so that row has none. */
export function userDeletable(userId: string, callerId: string | null | undefined): boolean {
  return !callerId || userId !== callerId;
}

/** The instance the access sheet shows, with its site's name, while the rows still list it. */
export function viewedInstance(
  sites: { site: { name: string }; instances: { id: string; name: string }[] }[],
  instanceId: string | null,
): { id: string; name: string; siteName: string } | null {
  for (const { site, instances } of sites) {
    const instance = instances.find((row) => row.id === instanceId);
    if (instance) return { id: instance.id, name: instance.name, siteName: site.name };
  }
  return null;
}

/** Whether one of the shown texts of a row contains what was typed in a search box. */
export function searchMatches(query: string, texts: (string | null | undefined)[]): boolean {
  const wanted = query.trim().toLowerCase();
  return !wanted || texts.some((text) => !!text && text.toLowerCase().includes(wanted));
}

export type UserManagementTab = "users" | "two-factor" | "instances";

/**
 * The tabs of the user management panel. Users and instances call routes only a System
 * Administrator may use; two-factor is each user's own. An appliance has no instance inventory.
 */
export function userManagementTabs(viewer: { administrator: boolean; showInstances: boolean }): UserManagementTab[] {
  return [
    ...(viewer.administrator ? (["users"] as const) : []),
    "two-factor",
    ...(viewer.administrator && viewer.showInstances ? (["instances"] as const) : []),
  ];
}

/** The tab shown: the picked one while it is offered, else the first offered one. */
export function shownUserManagementTab(picked: UserManagementTab | null, offered: UserManagementTab[]): UserManagementTab {
  return picked !== null && offered.includes(picked) ? picked : offered[0];
}

/**
 * Whether a site role change is asked first. Taking ADMIN away removes a System Administrator
 * from every administration screen, so it is asked; giving it is an edit and is sent at once.
 */
export function siteRoleChangeAsks(from: SiteRole, to: SiteRole): boolean {
  return from === SiteRole.ADMIN && to !== SiteRole.ADMIN;
}

/** What that confirm asks (namespace `userManagement`): the caller's own account has its own question. */
export function demotionQuestionKey(self: boolean): "access.demoteSelfConfirm" | "access.demoteConfirm" {
  return self ? "access.demoteSelfConfirm" : "access.demoteConfirm";
}

/** A site role the access view saved, and the number of the user list read asked for last at that time. */
export interface SavedSiteRole {
  to: SiteRole;
  request: number;
}

/**
 * The site role the access view shows. The role it just saved is shown while the user list still
 * comes from a read asked for before the save. Once a later read succeeded (`read` is the number
 * of the last read that did), the list carries the truth, whatever it says.
 */
export function shownSiteRole(stored: SiteRole, saved: SavedSiteRole | null, read: number): SiteRole {
  return saved && read <= saved.request ? saved.to : stored;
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

/** A user's grant as the grant editor's seed. */
export function assignmentGrantSeed(
  grant: Pick<UserInstanceAssignment, "is_site_grant" | "site_id" | "instance_id" | "role" | "feature_permissions">,
): GrantSeed {
  return {
    targetType: grant.is_site_grant ? "site" : "instance",
    targetId: grant.is_site_grant ? grant.site_id : grant.instance_id ?? "",
    role: editorRole(`${grant.role}`),
    features: (grant.feature_permissions ?? []).map((item) => ({
      feature: item.feature,
      canEdit: item.can_edit,
      canView: item.can_view,
    })),
  };
}

/** What an edit of a user's grants has already done: the old rows removed, and the grants created again. */
export interface GrantEditProgress {
  removedIds: string[];
  recreatedIds: string[];
}

/**
 * What a save of edited grants still has to send. The backend has no update for a grant, so each
 * is removed and created again, in two calls. A grant created again is done. One that was removed
 * but not created again (its create failed) must still be created, and is not removed a second
 * time. Every other grant is removed and created.
 */
export function grantsLeftToSave<Grant extends { id: string }>(
  grants: Grant[],
  done: GrantEditProgress,
): { grant: Grant; remove: boolean }[] {
  return grants
    .filter((grant) => !done.recreatedIds.includes(grant.id))
    .map((grant) => ({ grant, remove: !done.removedIds.includes(grant.id) }));
}

/** Grants made by the SSO group mapping are managed in Role Mapping, not here. */
export function isSsoGrant(assignment: Pick<UserInstanceAssignment, "assigned_by">): boolean {
  return assignment.assigned_by === "sso";
}

/** What the access view's confirm was opened for: grant ids and the target name its question shows, or a demotion. */
export type AccessConfirmSubject =
  | { kind: "grant"; id: string; target: string }
  | { kind: "grants"; ids: string[] }
  | { kind: "demote"; self: boolean };

/**
 * Whether the subject is still there: the grant listed, at least one of the selected grants
 * listed, the user still a System Administrator.
 */
export function accessConfirmSubjectPresent(
  subject: AccessConfirmSubject,
  shown: { grantIds: string[]; siteRole: SiteRole },
): boolean {
  if (subject.kind === "demote") return shown.siteRole === SiteRole.ADMIN;
  if (subject.kind === "grant") return shown.grantIds.includes(subject.id);
  return subject.ids.some((id) => shown.grantIds.includes(id));
}
