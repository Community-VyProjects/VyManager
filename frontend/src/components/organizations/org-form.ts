/**
 * Decisions of the organizations panel, kept out of React so they can be tested.
 */

import type { Organization, OrgCreateBody, OrgMember, OrgUpdateBody } from "@/lib/api/organizations";
import { rawText, textOrNull } from "@/lib/save-ops";

/** The organization every deployment has; the backend refuses to delete it, so the panel offers no delete for it. */
export const DEFAULT_ORG_ID = "default";

export interface OrgDraft {
  name: string;
  description: string;
}

export const orgDraftFrom = (existing: Pick<Organization, "name" | "description"> | null): OrgDraft => ({
  name: rawText(existing?.name),
  description: rawText(existing?.description),
});

/** What a create sends: the trimmed name, and null for a description left empty. */
export const orgCreateBody = (draft: OrgDraft): OrgCreateBody => ({
  name: draft.name.trim(),
  description: textOrNull(draft.description),
});

/**
 * What an edit sends: only the fields that changed, or null when nothing did. A cleared description
 * is sent as null, which the backend stores; a field that is not sent is left alone.
 */
export function orgUpdatePatch(
  existing: Pick<Organization, "name" | "description">,
  draft: OrgDraft,
): OrgUpdateBody | null {
  const patch: OrgUpdateBody = {};
  const name = draft.name.trim();
  if (name !== existing.name) patch.name = name;
  const description = textOrNull(draft.description);
  if (description !== textOrNull(existing.description)) patch.description = description;
  return Object.keys(patch).length === 0 ? null : patch;
}

/** The users the add-member picker offers: those not yet a member, by email. */
export function addableUsers<User extends { id: string; email: string }>(
  users: User[],
  members: Pick<OrgMember, "userId">[],
): User[] {
  const memberIds = new Set(members.map((member) => member.userId));
  return users.filter((user) => !memberIds.has(user.id)).sort((a, b) => a.email.localeCompare(b.email));
}

/** What the panel's confirm was opened for: the row ids, and the names shown in its question. */
export type OrgConfirmSubject =
  | { kind: "organization"; id: string; name: string }
  | { kind: "member"; orgId: string; userId: string; email: string; orgName: string };

/** Whether the subject is still on screen: the organization listed, the member in the expanded organization. */
export function orgConfirmSubjectPresent(
  subject: OrgConfirmSubject,
  shown: { orgIds: string[]; expandedOrgId: string | null; memberIds: string[] },
): boolean {
  if (subject.kind === "organization") return shown.orgIds.includes(subject.id);
  return shown.expandedOrgId === subject.orgId && shown.memberIds.includes(subject.userId);
}
