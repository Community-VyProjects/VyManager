"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Building2, ChevronRight, Pencil, Plus, RefreshCw, Trash2, Users, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Label } from "@/components/ui/label";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  orgManagementService,
  type Organization,
  type OrgCreateResult,
  type OrgMember,
  type OrgRole,
} from "@/lib/api/organizations";
import { userManagementService, type UserListItem } from "@/lib/api/user-management";
import { answeredMessage, answeredRun } from "@/lib/api-error";
import { listRead, listReadFailed, type ListLoad } from "@/lib/list-load";
import { cn } from "@/lib/utils";
import { useOrgStore } from "@/store/org-store";
import { OrgModal } from "./OrgModal";
import {
  DEFAULT_ORG_ID,
  addableUsers,
  orgConfirmSubjectPresent,
  type OrgConfirmSubject,
} from "./org-form";

const ORG_ROLES: OrgRole[] = ["OWNER", "ADMIN", "MEMBER"];

const NO_ORGS: Organization[] = [];
const NO_USERS: UserListItem[] = [];
const NO_MEMBERS: OrgMember[] = [];

/** The answer of one read of an organization's members, with the request it answers. */
interface MembersLoad {
  key: string;
  orgId: string;
  members: OrgMember[];
  error: string | null;
}

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

export function OrgManagement() {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  // The member picker lists the users of the user management screen.
  const tu = useTranslations("userManagement");
  const loadOrganizations = useOrgStore((state) => state.loadOrganizations);

  // The organizations and the users the member picker offers are read together, and again whenever
  // `reload` is bumped. Each answer is kept with the request it answers. A failed read keeps the
  // rows of the last good one, so a failure does not count as "the organization is gone".
  const [reload, setReload] = useState(0);
  const [orgsLoad, setOrgsLoad] = useState<ListLoad<Organization> | null>(null);
  const [usersLoad, setUsersLoad] = useState<ListLoad<UserListItem> | null>(null);

  useEffect(() => {
    let stale = false;
    orgManagementService
      .list()
      .then((orgs) => {
        if (!stale) setOrgsLoad(listRead(reload, orgs));
      })
      .catch((err: unknown) => {
        if (!stale) setOrgsLoad(listReadFailed(reload, answeredMessage(err, t("orgs.loadFailed"))));
      });
    userManagementService
      .listUsers()
      .then((users) => {
        if (!stale) setUsersLoad(listRead(reload, users));
      })
      .catch((err: unknown) => {
        if (!stale) setUsersLoad(listReadFailed(reload, answeredMessage(err, tu("users.loadFailed"))));
      });
    return () => {
      stale = true;
    };
  }, [reload, t, tu]);

  const orgs = orgsLoad?.rows ?? NO_ORGS;
  const orgsError = orgsLoad?.error ?? null;
  const orgsLoading = orgsLoad?.reload !== reload;
  const users = usersLoad?.rows ?? NO_USERS;
  const usersError = usersLoad?.error ?? null;
  const usersLoading = usersLoad?.reload !== reload;

  // The organization the user expanded stays expanded until a read that succeeded no longer lists it.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const expanded = orgs.find((org) => org.id === expandedId) ?? null;
  const expandedOrgId = expanded?.id ?? null;

  // Its members are read per expanded organization, and again whenever `membersReload` is bumped.
  const [membersReload, setMembersReload] = useState(0);
  const [membersLoad, setMembersLoad] = useState<MembersLoad | null>(null);
  const membersKey = `${expandedOrgId ?? ""}:${membersReload}`;

  useEffect(() => {
    if (!expandedOrgId) return;
    let stale = false;
    orgManagementService
      .listMembers(expandedOrgId)
      .then((members) => {
        if (!stale) setMembersLoad({ key: membersKey, orgId: expandedOrgId, members, error: null });
      })
      .catch((err: unknown) => {
        if (stale) return;
        const error = answeredMessage(err, t("orgs.loadMembersFailed"));
        // The members of the last good read of this organization stay beside the error.
        setMembersLoad((previous) => ({
          key: membersKey,
          orgId: expandedOrgId,
          members: previous?.orgId === expandedOrgId ? previous.members : NO_MEMBERS,
          error,
        }));
      });
    return () => {
      stale = true;
    };
  }, [expandedOrgId, membersKey, t]);

  const membersCurrent = membersLoad !== null && membersLoad.orgId === expandedOrgId;
  const members = membersCurrent ? membersLoad.members : NO_MEMBERS;
  const membersError = membersCurrent ? membersLoad.error : null;
  const membersLoading = expandedOrgId !== null && membersLoad?.key !== membersKey;

  // A member change also changes the member counts, and a retry reads every list again. The
  // caller's own memberships (the organization switcher) can change with any of them.
  const reloadAll = () => {
    setReload((count) => count + 1);
    setMembersReload((count) => count + 1);
    void loadOrganizations();
  };

  // The last create was flagged by the backend: its organizations are not isolated. The notice
  // holds while more than one organization is listed.
  const [enforcementFlagged, setEnforcementFlagged] = useState(false);

  // The create and edit dialog is mounted anew per open (`key`), seeded from the row it opened for.
  const [editor, setEditor] = useState<{ key: number; existing: Organization | null }>({ key: 0, existing: null });
  const [editorOpen, setEditorOpen] = useState(false);

  // Delete organization and remove member share one confirm.
  const [confirmSubject, setConfirmSubject] = useState<OrgConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Adding a member and changing a member's role take effect at once; their failure is shown under the members.
  const [addUserId, setAddUserId] = useState("");
  const [addRole, setAddRole] = useState<OrgRole>("MEMBER");
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberError, setMemberError] = useState<{ orgId: string; message: string } | null>(null);

  // While a reload or a member change runs, nothing that starts a change or opens a dialog is offered:
  // a dialog opened then would be seeded from the rows the reload is about to replace.
  const refreshing = orgsLoading || usersLoading || membersLoading;
  const busy = refreshing || memberBusy;

  const addable = addableUsers(users, members);
  // The pick is kept only while that user can still be added.
  const pickedUserId = addable.some((user) => user.id === addUserId) ? addUserId : "";

  const toggleExpand = (id: string) => {
    setExpandedId(expandedOrgId === id ? null : id);
    // Each expand is a new read, also of the organization that was open last: the rows of the
    // earlier read are not offered as current while it runs.
    setMembersReload((count) => count + 1);
    setAddUserId("");
    setAddRole("MEMBER");
    setMemberError(null);
  };

  const openEditor = (existing: Organization | null) => {
    setEditor((previous) => ({ key: previous.key + 1, existing }));
    setEditorOpen(true);
  };

  const openConfirm = (subject: OrgConfirmSubject) => {
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const handleSaved = (created: OrgCreateResult | null) => {
    if (created) setEnforcementFlagged(created.warning?.code === "org_enforcement_off");
    reloadAll();
  };

  const handleAddMember = async (orgId: string) => {
    if (!pickedUserId || busy) return;
    setMemberBusy(true);
    setMemberError(null);
    try {
      await orgManagementService.addMember(orgId, pickedUserId, addRole);
      setAddUserId("");
      setAddRole("MEMBER");
      reloadAll();
    } catch (err) {
      setMemberError({ orgId, message: answeredMessage(err, t("orgs.addMemberFailed")) });
    } finally {
      setMemberBusy(false);
    }
  };

  // A role change is an edit, not a removal: it is sent at once. The backend refuses the one that
  // would leave the organization without an owner, and its text is shown.
  const handleRoleChange = async (orgId: string, userId: string, role: OrgRole) => {
    if (busy) return;
    setMemberBusy(true);
    setMemberError(null);
    try {
      await orgManagementService.setMemberRole(orgId, userId, role);
      setMembersReload((count) => count + 1);
      void loadOrganizations();
    } catch (err) {
      setMemberError({ orgId, message: answeredMessage(err, t("orgs.changeRoleFailed")) });
    } finally {
      setMemberBusy(false);
    }
  };

  const pageConfirm = (subject: OrgConfirmSubject): PageConfirmAction => {
    if (subject.kind === "organization") {
      return {
        title: t("orgs.delete"),
        description: t.rich("orgs.deleteConfirm", { name: subject.name, strong }),
        confirmLabel: tc("delete"),
        failedMessage: t("orgs.deleteFailed"),
        destructive: true,
        run: answeredRun(() => orgManagementService.remove(subject.id), t("orgs.deleteFailed")),
        onSuccess: reloadAll,
      };
    }
    return {
      title: t("orgs.removeMember"),
      description: t.rich("orgs.removeMemberConfirm", { email: subject.email, name: subject.orgName, strong }),
      confirmLabel: tc("remove"),
      failedMessage: t("orgs.removeMemberFailed"),
      destructive: true,
      run: answeredRun(
        () => orgManagementService.removeMember(subject.orgId, subject.userId),
        t("orgs.removeMemberFailed"),
      ),
      onSuccess: reloadAll,
    };
  };

  // The panel stays mounted across its reloads: a subject they dropped closes the confirm.
  const subjectPresent =
    !!confirmSubject &&
    orgConfirmSubjectPresent(confirmSubject, {
      orgIds: orgs.map((org) => org.id),
      expandedOrgId,
      memberIds: members.map((member) => member.userId),
    });
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const shownMemberError = memberError && memberError.orgId === expandedOrgId ? memberError.message : null;

  const retry = (
    <Button variant="ghost" size="sm" onClick={reloadAll} disabled={refreshing}>
      <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
      {tc("retry")}
    </Button>
  );

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-foreground">{t("orgs.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("orgs.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="icon"
            onClick={reloadAll}
            disabled={busy}
            className="h-9 w-9"
            aria-label={tc("refresh")}
          >
            <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
          </Button>
          <Button onClick={() => openEditor(null)} disabled={busy}>
            <Plus className="h-4 w-4 mr-1" /> {t("orgs.new")}
          </Button>
        </div>
      </div>

      {enforcementFlagged && orgs.length > 1 && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
          {t("orgs.enforcementOffWarning")}
        </div>
      )}

      {orgsError ? (
        // Kept while the retry runs, so the panel does not flash back to the loading line.
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <FormErrorLine message={orgsError} />
          </div>
          {retry}
        </div>
      ) : orgsLoad === null ? (
        <p className="text-sm text-muted-foreground">{tc("loading")}</p>
      ) : (
        <div className="space-y-3">
          {orgs.map((org) => {
            const open = expandedOrgId === org.id;
            return (
              <div key={org.id} className="rounded-lg border border-border bg-card">
                <div className="flex items-center gap-3 p-4">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    onClick={() => toggleExpand(org.id)}
                    aria-expanded={open}
                  >
                    <ChevronRight
                      className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")}
                    />
                    <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="block min-w-0">
                      <span className="block font-medium text-foreground truncate">
                        {org.name}
                        <span className="ml-2 text-xs text-muted-foreground">{org.id}</span>
                      </span>
                      {org.description && (
                        <span className="block text-xs text-muted-foreground truncate">{org.description}</span>
                      )}
                    </span>
                  </button>
                  <Badge variant="secondary" className="gap-1">
                    <Users className="h-3 w-3" aria-hidden="true" />
                    <span aria-hidden="true">{org.memberCount}</span>
                    <span className="sr-only">{t("orgs.memberCount", { count: org.memberCount })}</span>
                  </Badge>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("orgs.editNamed", { name: org.name })}
                    onClick={() => openEditor(org)}
                    disabled={busy}
                  >
                    <Pencil className="h-4 w-4 text-muted-foreground" />
                  </Button>
                  {org.id !== DEFAULT_ORG_ID && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("orgs.deleteNamed", { name: org.name })}
                      onClick={() => openConfirm({ kind: "organization", id: org.id, name: org.name })}
                      disabled={busy}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  )}
                </div>

                {open && (
                  <div className="border-t border-border p-4 space-y-3">
                    {membersError ? (
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <FormErrorLine message={membersError} />
                        </div>
                        {retry}
                      </div>
                    ) : !membersCurrent ? (
                      <p className="text-sm text-muted-foreground">{t("orgs.loadingMembers")}</p>
                    ) : (
                      <>
                        {members.length === 0 ? (
                          <p className="text-sm text-muted-foreground">{t("orgs.noMembers")}</p>
                        ) : (
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>{t("orgs.user")}</TableHead>
                                <TableHead className="w-36">{tc("role")}</TableHead>
                                <TableHead className="w-12">
                                  <span className="sr-only">{tc("actions")}</span>
                                </TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {members.map((member) => (
                                <TableRow key={member.userId}>
                                  <TableCell>
                                    <span className="block text-sm text-foreground truncate">{member.email}</span>
                                    {member.name && (
                                      <span className="block text-xs text-muted-foreground truncate">{member.name}</span>
                                    )}
                                  </TableCell>
                                  <TableCell>
                                    <Select
                                      value={member.orgRole}
                                      onValueChange={(value) => void handleRoleChange(org.id, member.userId, value as OrgRole)}
                                      disabled={busy}
                                    >
                                      <SelectTrigger className="w-32" aria-label={t("orgs.roleOf", { name: member.email })}>
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {ORG_ROLES.map((role) => (
                                          <SelectItem key={role} value={role}>
                                            {t(`orgRoles.${role}` as const)}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </TableCell>
                                  <TableCell>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      aria-label={t("orgs.removeMemberNamed", { name: member.email })}
                                      onClick={() =>
                                        openConfirm({
                                          kind: "member",
                                          orgId: org.id,
                                          userId: member.userId,
                                          email: member.email,
                                          orgName: org.name,
                                        })
                                      }
                                      disabled={busy}
                                    >
                                      <X className="h-4 w-4 text-muted-foreground" />
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}

                        <FormErrorLine message={shownMemberError} />

                        <div className="pt-3 border-t border-border">
                          {usersError ? (
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <FormErrorLine message={usersError} />
                              </div>
                              {retry}
                            </div>
                          ) : usersLoad === null ? (
                            <p className="text-sm text-muted-foreground">{tc("loading")}</p>
                          ) : addable.length === 0 ? (
                            <p className="text-sm text-muted-foreground">{t("orgs.allMembers")}</p>
                          ) : (
                            <div className="flex flex-wrap items-end gap-2">
                              <div className="min-w-48 flex-1 space-y-1.5">
                                <Label htmlFor={`org-add-user-${org.id}`}>{t("orgs.user")}</Label>
                                <Select value={pickedUserId} onValueChange={setAddUserId} disabled={busy}>
                                  <SelectTrigger id={`org-add-user-${org.id}`}>
                                    <SelectValue placeholder={t("orgs.selectUser")} />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {addable.map((user) => (
                                      <SelectItem key={user.id} value={user.id}>
                                        {user.email}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="space-y-1.5">
                                <Label htmlFor={`org-add-role-${org.id}`}>{tc("role")}</Label>
                                <Select value={addRole} onValueChange={(value) => setAddRole(value as OrgRole)} disabled={busy}>
                                  <SelectTrigger id={`org-add-role-${org.id}`} className="w-32">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {ORG_ROLES.map((role) => (
                                      <SelectItem key={role} value={role}>
                                        {t(`orgRoles.${role}` as const)}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                              <Button onClick={() => void handleAddMember(org.id)} disabled={!pickedUserId || busy}>
                                {tc("add")}
                              </Button>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <OrgModal
        key={`org-${editor.key}`}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        existing={editor.existing}
        onSaved={handleSaved}
      />

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </div>
  );
}
