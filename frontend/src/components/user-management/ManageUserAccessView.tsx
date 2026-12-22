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
import { answeredMessage } from "@/lib/api-error";
import { readGrantTargets, stillListed, type GrantTargets } from "@/components/authentication/authentication-form";
import { UserGrantDialog } from "./UserGrantDialog";
import {
  accessConfirmSubjectPresent,
  isSsoGrant,
  roleValueKey,
  shownSiteRole,
  type AccessConfirmSubject,
} from "./user-form";

interface ManageUserAccessViewProps {
  /** Read by the tab from its current list each render; the tab keys this view on the user's id. */
  user: UserListItem;
  onBack: () => void;
  /** Called after any change so the parent user list can refresh. */
  onChanged: () => void;
}

/** The answer of one read of the user's record and grants, with the request it answers. */
interface AccessLoad {
  reload: number;
  detail: UserDetail | null;
  assignments: UserInstanceAssignment[];
  error: string | null;
}

/** The sites and instances a grant can name, with the request the answer is for. */
interface TargetsLoad extends GrantTargets {
  reload: number;
  error: string | null;
}

const NO_ASSIGNMENTS: UserInstanceAssignment[] = [];
const NO_TARGETS: GrantTargets = { sites: [], instances: [] };

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

export function ManageUserAccessView({ user, onBack, onChanged }: ManageUserAccessViewProps) {
  const t = useTranslations("userManagement");
  // The grant list's words are the role mapping view's.
  const ta = useTranslations("authentication");
  const tc = useTranslations("common");
  const format = useFormatter();
  const roleLabel = (role: string) => {
    const key = roleValueKey(role);
    return key ? ta(key) : role;
  };

  // The user's record and grants, and the targets a grant can name, are read together and again
  // whenever `reload` is bumped. The targets are a second read with its own error line.
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<AccessLoad | null>(null);
  const [targetsLoad, setTargetsLoad] = useState<TargetsLoad | null>(null);

  useEffect(() => {
    let stale = false;
    Promise.all([userManagementService.getUser(user.id), userManagementService.getUserAssignments(user.id)])
      .then(([detail, assignments]) => {
        if (!stale) setLoad({ reload, detail, assignments, error: null });
      })
      .catch((err: unknown) => {
        if (stale) return;
        setLoad({ reload, detail: null, assignments: NO_ASSIGNMENTS, error: answeredMessage(err, t("access.loadFailed")) });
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

  const assignments = load?.assignments ?? NO_ASSIGNMENTS;
  const detail = load?.detail ?? null;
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

  // The site role is saved as soon as it is chosen: an edit, not a removal.
  const [roleChange, setRoleChange] = useState<{ from: SiteRole; to: SiteRole } | null>(null);
  const [savingSiteRole, setSavingSiteRole] = useState(false);
  const [siteRoleError, setSiteRoleError] = useState<string | null>(null);
  const siteRole = shownSiteRole(user.site_role, roleChange);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // The grant dialog is mounted anew per open (`key`), seeded from the grants it opened for.
  const [grantEditor, setGrantEditor] = useState<{
    key: number;
    existing: UserInstanceAssignment | null;
    bulk: UserInstanceAssignment[] | null;
  }>({ key: 0, existing: null, bulk: null });
  const [grantEditorOpen, setGrantEditorOpen] = useState(false);

  // Removing one grant and removing the selected grants share one confirm.
  const [confirmSubject, setConfirmSubject] = useState<AccessConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const busy = refreshing || savingSiteRole;

  const changeSiteRole = async (value: string) => {
    const next = value as SiteRole;
    if (next === siteRole || busy) return;
    setSavingSiteRole(true);
    setSiteRoleError(null);
    try {
      await userManagementService.updateUser(user.id, { site_role: next });
      setRoleChange({ from: user.site_role, to: next });
      onChanged();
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

  const openConfirm = (subject: AccessConfirmSubject) => {
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const targetLabel = (grant: UserInstanceAssignment) =>
    grant.is_site_grant ? ta("roleMapping.wholeSite", { site: grant.site_name }) : grant.instance_name ?? grant.site_name;

  // The grants are removed one by one. When one fails, the list is read again and the confirm
  // stays open with the failure: a retry removes the ones that are left.
  const removeGrants = async (ids: string[], failed: string) => {
    let removed = 0;
    try {
      for (const id of stillListed(ids, manualIds)) {
        await userManagementService.removeAssignment(id);
        removed += 1;
      }
    } catch (err) {
      if (removed > 0) reloadAfterChange();
      throw new Error(answeredMessage(err, failed));
    }
  };

  const pageConfirm = (subject: AccessConfirmSubject): PageConfirmAction => {
    const name = user.name || user.email;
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

  // The view stays mounted across its reloads: a subject they dropped closes the confirm.
  if (confirmOpen && !(confirmSubject && accessConfirmSubjectPresent(confirmSubject, manualIds))) setConfirmOpen(false);

  const isAdmin = siteRole === SiteRole.ADMIN;
  const date = (value: string) => format.dateTime(new Date(value), { year: "numeric", month: "short", day: "numeric" });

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
            <Select value={siteRole} onValueChange={changeSiteRole} disabled={!!user.sso_role_managed || busy}>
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
          {user.sso_role_managed && (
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
                  onClick={() => openGrantEditor(null, rows.filter((r) => selected.includes(r.id)))}
                  disabled={busy}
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
                          disabled={busy}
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
