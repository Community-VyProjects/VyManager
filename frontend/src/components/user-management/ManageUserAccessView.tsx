"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  Loader2,
  ArrowLeft,
  Plus,
  Trash2,
  Pencil,
  RefreshCw,
  Server,
  Building2,
  UserCircle,
  Lock,
} from "lucide-react";
import {
  userManagementService,
  UserDetail,
  UserListItem,
  UserInstanceAssignment,
  SiteRole,
} from "@/lib/api/user-management";
import { answeredMessage, answeredRun } from "@/lib/api-error";
import { listRead, listReadFailed, type ListLoad } from "@/lib/list-load";
import { utcDate } from "@/lib/utc-timestamp";
import { grantTargetListed, readGrantTargets, stillListed, type GrantTargets } from "@/components/authentication/authentication-form";
import { UserGrantDialog } from "./UserGrantDialog";
import {
  accessConfirmSubjectPresent,
  assignmentTargets,
  changeTouchesCaller,
  demotionQuestionKey,
  isSsoGrant,
  roleValueKey,
  shownSiteRole,
  siteRoleChangeAsks,
  siteRoleLocked,
  type AccessConfirmSubject,
  type SavedSiteRole,
} from "./user-form";

interface ManageUserAccessViewProps {
  /** Read by the tab from its current list each render; the tab keys this view on the user's id. */
  user: UserListItem;
  /** Who is signed in: taking their own administrator role away has its own question. */
  callerId: string | null;
  /** Called after a change to what the caller's own session holds. */
  onCallerChanged: () => void;
  onBack: () => void;
  /** Called after any change so the parent user list can refresh. */
  onChanged: () => void;
  /** The number of the user list read that was asked for last, and of the last one that succeeded. */
  usersRequest: number;
  usersRead: number;
}

/** The sites and instances a grant can name, with the request the answer is for. */
interface TargetsLoad extends GrantTargets {
  reload: number;
  error: string | null;
}

const NO_ASSIGNMENTS: UserInstanceAssignment[] = [];
const NO_TARGETS: GrantTargets = { sites: [], instances: [] };

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

export function ManageUserAccessView({
  user,
  callerId,
  onCallerChanged,
  onBack,
  onChanged,
  usersRequest,
  usersRead,
}: ManageUserAccessViewProps) {
  const t = useTranslations("userManagement");
  // The grant list's words are the role mapping view's.
  const ta = useTranslations("authentication");
  const tc = useTranslations("common");
  const format = useFormatter();
  const roleLabel = (role: string) => {
    const key = roleValueKey(role);
    return key ? ta(key) : role;
  };

  // The user's grants, and the targets a grant can name, are read together and again whenever
  // `reload` is bumped. The targets are a second read with its own error line. A failed read keeps
  // the grants of the last good one, so a failure does not count as "the grant is gone".
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<ListLoad<UserInstanceAssignment> | null>(null);
  const [targetsLoad, setTargetsLoad] = useState<TargetsLoad | null>(null);

  useEffect(() => {
    let stale = false;
    userManagementService
      .getUserAssignments(user.id)
      .then((assignments) => {
        if (!stale) setLoad(listRead(reload, assignments));
      })
      .catch((err: unknown) => {
        if (!stale) setLoad(listReadFailed(reload, answeredMessage(err, t("access.loadFailed"))));
      });
    readGrantTargets()
      .then((targets) => {
        if (!stale) setTargetsLoad({ reload, ...targets, error: null });
      })
      .catch((err: unknown) => {
        if (!stale) setTargetsLoad({ reload, ...NO_TARGETS, error: answeredMessage(err, ta("target.loadFailed")) });
      });
    return () => {
      stale = true;
    };
  }, [user.id, reload, t, ta]);

  // The user's record is read on its own, with the grants: only the created/updated line under the
  // name shows it. That line is decoration, so when this read fails the line is left out and
  // nothing else changes.
  const [detail, setDetail] = useState<UserDetail | null>(null);

  useEffect(() => {
    let stale = false;
    userManagementService
      .getUser(user.id)
      .then((record) => {
        if (!stale) setDetail(record);
      })
      .catch(() => {
        if (!stale) setDetail(null);
      });
    return () => {
      stale = true;
    };
  }, [user.id, reload]);

  const assignments = load?.rows ?? NO_ASSIGNMENTS;
  const error = load?.error ?? null;
  const targetsError = targetsLoad?.error ?? null;
  const targetsReady = targetsLoad !== null && targetsLoad.error === null;
  // While a reload runs, nothing that starts a change or opens a dialog is offered.
  const refreshing = load?.reload !== reload || targetsLoad?.reload !== reload;
  const reloadAccess = () => setReload((count) => count + 1);
  // A change to the grants also changes the user list's access count.
  const reloadAfterChange = () => {
    reloadAccess();
    onChanged();
  };

  // Giving the administrator role is saved as soon as it is chosen; taking it away is asked first.
  // The saved role is shown until a read of the user list that was asked for after the save answers.
  const [roleChange, setRoleChange] = useState<SavedSiteRole | null>(null);
  const [savingSiteRole, setSavingSiteRole] = useState(false);
  const [siteRoleError, setSiteRoleError] = useState<string | null>(null);
  const siteRole = shownSiteRole(user.site_role, roleChange, usersRead);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // The grant dialog is mounted anew per open (`key`), seeded from the grants it opened for.
  const [grantEditor, setGrantEditor] = useState<{
    key: number;
    existing: UserInstanceAssignment | null;
    bulk: UserInstanceAssignment[] | null;
  }>({ key: 0, existing: null, bulk: null });
  const [grantEditorOpen, setGrantEditorOpen] = useState(false);

  // Removing one grant, removing the selected grants and a demotion share one confirm.
  const [confirmSubject, setConfirmSubject] = useState<AccessConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const busy = refreshing || savingSiteRole;
  // The SSO group mapping sets this user's site role on every login: it is not edited here.
  const roleLocked = siteRoleLocked(user);

  const openConfirm = (subject: AccessConfirmSubject) => {
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  // The stored role changed: the Select shows it, and the user's record and the user list are read again.
  // When it is the caller's own role, their session is read again, so the screens gated on it follow.
  const siteRoleChanged = (next: SiteRole) => {
    setRoleChange({ to: next, request: usersRequest });
    reloadAfterChange();
    if (changeTouchesCaller(user.id, callerId, { site_role: next })) onCallerChanged();
  };

  const changeSiteRole = async (value: string) => {
    const next = value as SiteRole;
    if (next === siteRole || busy || roleLocked) return;
    setSiteRoleError(null);
    // The Select keeps showing the stored role until the demotion is confirmed and saved.
    if (siteRoleChangeAsks(siteRole, next)) {
      openConfirm({ kind: "demote", self: user.id === callerId });
      return;
    }
    setSavingSiteRole(true);
    try {
      await userManagementService.updateUser(user.id, { site_role: next });
      siteRoleChanged(next);
    } catch (err) {
      setSiteRoleError(answeredMessage(err, t("access.siteRoleFailed")));
    } finally {
      setSavingSiteRole(false);
    }
  };

  // Stable order: whole-site grants first, then by name, id as tiebreaker.
  const rows = [...assignments].sort((a, b) => {
    const la = a.is_site_grant ? `0:${a.site_name}` : `1:${a.instance_name ?? ""}`;
    const lb = b.is_site_grant ? `0:${b.site_name}` : `1:${b.instance_name ?? ""}`;
    return la.localeCompare(lb) || a.id.localeCompare(b.id);
  });

  // Grants created by SSO group mapping are read-only here; admins manage them
  // in Role Mapping. Only manual grants can be selected/edited/deleted.
  const manualRows = rows.filter((row) => !isSsoGrant(row));
  const manualIds = manualRows.map((row) => row.id);
  // A reload keeps a selection only while that grant is still listed.
  const selected = stillListed(selectedIds, manualIds);

  const toggleSel = (id: string) =>
    setSelectedIds(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const openGrantEditor = (existing: UserInstanceAssignment | null, bulk: UserInstanceAssignment[] | null = null) => {
    setGrantEditor((previous) => ({ key: previous.key + 1, existing, bulk }));
    setGrantEditorOpen(true);
  };

  const selectedRows = rows.filter((row) => selected.includes(row.id));
  // A grant whose target the read targets do not list can only be removed: the editor has no target to show for it.
  const editable = (grant: UserInstanceAssignment) =>
    grantTargetListed(assignmentTargets([grant])[0], {
      sites: targetsLoad?.sites ?? NO_TARGETS.sites,
      instances: targetsLoad?.instances ?? NO_TARGETS.instances,
    });

  const targetLabel = (grant: UserInstanceAssignment) =>
    grant.is_site_grant ? ta("roleMapping.wholeSite", { site: grant.site_name }) : grant.instance_name ?? grant.site_name;

  // The grants are removed one by one. When one fails, the list is read again and the confirm
  // stays open with the failure, now asking about the ones that are left: a retry removes those.
  const removeGrants = async (ids: string[], failed: string) => {
    const left = stillListed(ids, manualIds);
    const asked = left.length;
    try {
      while (left.length > 0) {
        await userManagementService.removeAssignment(left[0]);
        left.shift();
      }
    } catch (err) {
      const message = answeredMessage(err, failed);
      if (left.length < asked) {
        if (ids.length > 1) openConfirm({ kind: "grants", ids: [...left] });
        reloadAfterChange();
      }
      throw new Error(message);
    }
  };

  const pageConfirm = (subject: AccessConfirmSubject): PageConfirmAction => {
    const name = user.name || user.email;
    if (subject.kind === "demote") {
      return {
        title: t("access.demoteTitle"),
        description: t.rich(demotionQuestionKey(subject.self), { name, strong }),
        confirmLabel: tc("apply"),
        failedMessage: t("access.siteRoleFailed"),
        destructive: true,
        run: answeredRun(
          () => userManagementService.updateUser(user.id, { site_role: SiteRole.VIEWER }),
          t("access.siteRoleFailed"),
        ),
        onSuccess: () => siteRoleChanged(SiteRole.VIEWER),
      };
    }
    if (subject.kind === "grant") {
      return {
        title: ta("grant.deleteTitle"),
        description: ta.rich("grant.deleteConfirm", { name, target: subject.target, strong }),
        confirmLabel: tc("delete"),
        failedMessage: ta("roleMapping.deleteGrantFailed"),
        destructive: true,
        run: () => removeGrants([subject.id], ta("roleMapping.deleteGrantFailed")),
        onSuccess: reloadAfterChange,
      };
    }
    return {
      title: ta("roleMapping.deleteSelected"),
      description: ta.rich("grant.deleteSelectedConfirm", { name, count: subject.ids.length, strong }),
      confirmLabel: tc("delete"),
      failedMessage: ta("roleMapping.deleteGrantsFailed"),
      destructive: true,
      run: () => removeGrants(subject.ids, ta("roleMapping.deleteGrantsFailed")),
      onSuccess: reloadAfterChange,
    };
  };

  // The view stays mounted across its reloads: a subject that a read no longer lists closes the confirm.
  const subjectPresent = !!confirmSubject && accessConfirmSubjectPresent(confirmSubject, { grantIds: manualIds, siteRole });
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const isAdmin = siteRole === SiteRole.ADMIN;
  // The backend's timestamps are UTC without a zone.
  const date = (value: string) => format.dateTime(utcDate(value), { year: "numeric", month: "short", day: "numeric" });

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" onClick={onBack} className="h-9 w-9" aria-label={t("access.back")}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted">
            <UserCircle className="h-6 w-6 text-muted-foreground" />
          </div>
          <div>
            <h2 className="text-2xl font-bold text-foreground">{user.name || user.email}</h2>
            <p className="text-sm text-muted-foreground">{user.email}</p>
            {detail && (
              <p className="text-xs text-muted-foreground">
                {t("access.createdUpdated", { created: date(detail.created_at), updated: date(detail.updated_at) })}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Site role */}
      <div className="rounded-lg border border-border p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="access-site-role">{t("form.siteRole")}</Label>
            <Select value={siteRole} onValueChange={changeSiteRole} disabled={roleLocked || busy}>
              <SelectTrigger id="access-site-role" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SiteRole.VIEWER}>{t("roles.viewer")}</SelectItem>
                <SelectItem value={SiteRole.ADMIN}>{t("roles.admin")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {savingSiteRole && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground mb-2" />}
          {roleLocked && (
            <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground mb-2">
              <Lock className="h-3 w-3" />
              {t("access.siteRoleSso")}
            </p>
          )}
        </div>
        <FormErrorLine message={siteRoleError} />
      </div>

      {error ? (
        // Kept while the retry runs, so the view does not flash back to the spinner.
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <FormErrorLine message={error} />
          </div>
          <Button variant="ghost" size="sm" onClick={reloadAccess} disabled={refreshing}>
            <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            {tc("retry")}
          </Button>
        </div>
      ) : load === null ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : isAdmin ? (
        <p className="text-sm text-muted-foreground rounded-lg bg-muted/50 px-4 py-3">
          {t("access.adminNotice")}
        </p>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">{t("access.grantsTitle")}</h3>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => openGrantEditor(null)}
              disabled={busy || !targetsReady}
            >
              <Plus className="h-3.5 w-3.5" />
              {ta("grant.addTitle")}
            </Button>
          </div>

          {targetsError && (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <FormErrorLine message={targetsError} />
              </div>
              <Button variant="ghost" size="sm" onClick={reloadAccess} disabled={refreshing}>
                <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                {tc("retry")}
              </Button>
            </div>
          )}

          {selected.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
              <span className="font-medium">{ta("roleMapping.selectedCount", { count: selected.length })}</span>
              <div className="ml-auto flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openGrantEditor(null, selectedRows)}
                  disabled={busy || !targetsReady || !selectedRows.every(editable)}
                >
                  {ta("roleMapping.editSelected")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openConfirm({ kind: "grants", ids: selected })}
                  disabled={busy}
                >
                  {ta("roleMapping.deleteSelected")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelectedIds([])}>
                  {tc("clear")}
                </Button>
              </div>
            </div>
          )}

          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground py-1">{t("access.empty")}</p>
          ) : (
            <div className="rounded-lg border border-border divide-y divide-border">
              {manualRows.length > 0 && (
                <label className="flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground cursor-pointer">
                  <Checkbox
                    checked={selected.length === manualRows.length}
                    onCheckedChange={(v) => setSelectedIds(v === true ? manualIds : [])}
                  />
                  {ta("roleMapping.selectAll")}
                </label>
              )}
              {rows.map((a) => {
                const sso = isSsoGrant(a);
                const target = targetLabel(a);
                return (
                  <div
                    key={a.id}
                    className={`flex items-center justify-between gap-3 px-3 py-2 ${sso ? "bg-muted/30" : ""}`}
                  >
                    <div className="flex items-center gap-2 text-sm flex-wrap">
                      {sso ? (
                        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                      ) : (
                        <Checkbox
                          checked={selected.includes(a.id)}
                          onCheckedChange={() => toggleSel(a.id)}
                          aria-label={ta("grant.selectNamed", { target })}
                        />
                      )}
                      {a.is_site_grant ? (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 px-2 py-0.5 font-medium">
                          <Building2 className="h-3.5 w-3.5" />
                          {target}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 font-medium">
                          <Server className="h-3.5 w-3.5" />
                          {target}
                        </span>
                      )}
                      <span className="text-muted-foreground">→</span>
                      <span className="text-xs font-medium">{roleLabel(a.role)}</span>
                      {a.feature_permissions?.length ? (
                        <span className="text-xs text-muted-foreground">
                          · {ta("roleMapping.featureCount", { count: a.feature_permissions.length })}
                        </span>
                      ) : null}
                      {sso && (
                        <span className="rounded-md bg-purple-500/10 text-purple-600 dark:text-purple-400 px-2 py-0.5 text-xs font-medium">
                          {t("access.viaSso")}
                        </span>
                      )}
                    </div>
                    {sso ? (
                      <span className="text-xs text-muted-foreground shrink-0">
                        {t("access.managedInRoleMapping")}
                      </span>
                    ) : (
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="px-2"
                          aria-label={ta("grant.editNamed", { target })}
                          onClick={() => openGrantEditor(a)}
                          disabled={busy || !targetsReady || !editable(a)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="px-2 text-muted-foreground hover:text-destructive"
                          aria-label={ta("grant.deleteNamed", { target })}
                          onClick={() => openConfirm({ kind: "grant", id: a.id, target })}
                          disabled={busy}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <UserGrantDialog
        key={`grant-${grantEditor.key}`}
        open={grantEditorOpen}
        onOpenChange={setGrantEditorOpen}
        userId={user.id}
        existing={grantEditor.existing}
        bulkEdit={grantEditor.bulk}
        sites={targetsLoad?.sites ?? NO_TARGETS.sites}
        instances={targetsLoad?.instances ?? NO_TARGETS.instances}
        granted={assignments}
        onSaved={reloadAfterChange}
      />

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </div>
  );
}
