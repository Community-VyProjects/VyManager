"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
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
  Users,
  Server,
  Building2,
  ShieldAlert,
} from "lucide-react";
import {
  oauthConfigService,
  OAuthProviderConfig,
  RoleMapping,
} from "@/lib/api/oauth";
import { answeredMessage, answeredRun } from "@/lib/api-error";
import { listRead, listReadFailed, type ListLoad } from "@/lib/list-load";
import { DEFAULT_GROUPS_CLAIM } from "@/lib/sso-role-mapping";
import { roleValueKey } from "@/components/user-management/user-form";
import { GrantEditorDialog } from "./GrantEditorDialog";
import {
  SITE_ROLE_NONE,
  grantTargetListed,
  groupNames,
  readGrantTargets,
  roleMappingConfirmSubjectPresent,
  siteRoleChange,
  siteRoleRule,
  stillListed,
  type GrantTargets,
  type RoleMappingConfirmSubject,
} from "./authentication-form";

interface RoleMappingManagerProps {
  /** Read by the panel from its current list each render; the panel keys this view on the provider's id. */
  provider: OAuthProviderConfig;
  onBack: () => void;
  /** Called after provider settings change so the parent can refresh. */
  onProviderChanged: () => void;
}

/** The sites and instances a grant can name, with the request the answer is for. */
interface TargetsLoad extends GrantTargets {
  reload: number;
  error: string | null;
}

const NO_MAPPINGS: RoleMapping[] = [];
const NO_TARGETS: GrantTargets = { sites: [], instances: [] };

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;
const dash = <span className="text-muted-foreground">—</span>;

export function RoleMappingManager({
  provider,
  onBack,
  onProviderChanged,
}: RoleMappingManagerProps) {
  const t = useTranslations("authentication");
  // Site roles are the user management screen's.
  const tu = useTranslations("userManagement");
  const tc = useTranslations("common");
  const roleLabel = (role: string) => {
    const key = roleValueKey(role);
    return key ? t(key) : role;
  };
  const [enabled, setEnabled] = useState(provider.roleMappingEnabled ?? false);
  const [groupsClaim, setGroupsClaim] = useState(provider.groupsClaim ?? DEFAULT_GROUPS_CLAIM);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // The rules, and the targets a grant can name, are read together and again whenever `reload` is
  // bumped. The targets are a second read with its own error line. A failed read keeps the rules
  // of the last good one, so a failure does not count as "the group or the grant is gone".
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<ListLoad<RoleMapping> | null>(null);
  const [targetsLoad, setTargetsLoad] = useState<TargetsLoad | null>(null);

  useEffect(() => {
    let stale = false;
    oauthConfigService
      .listMappings(provider.providerId)
      .then((mappings) => {
        if (!stale) setLoad(listRead(reload, mappings));
      })
      .catch((err: unknown) => {
        if (!stale) setLoad(listReadFailed(reload, answeredMessage(err, t("roleMapping.loadFailed"))));
      });
    readGrantTargets()
      .then((targets) => {
        if (!stale) setTargetsLoad({ reload, ...targets, error: null });
      })
      .catch((err: unknown) => {
        if (stale) return;
        setTargetsLoad({ reload, ...NO_TARGETS, error: answeredMessage(err, t("target.loadFailed")) });
      });
    return () => {
      stale = true;
    };
  }, [provider.providerId, reload, t]);

  const mappings = load?.rows ?? NO_MAPPINGS;
  const error = load?.error ?? null;
  const sites = targetsLoad?.sites ?? NO_TARGETS.sites;
  const instances = targetsLoad?.instances ?? NO_TARGETS.instances;
  const targetsError = targetsLoad?.error ?? null;
  const targetsReady = targetsLoad !== null && targetsLoad.error === null;
  // While a reload runs, nothing that starts a change or opens a dialog is offered.
  const refreshing = load?.reload !== reload || targetsLoad?.reload !== reload;
  const reloadMappings = () => setReload((count) => count + 1);

  // The groups that exist only in this panel: one typed here has no rule until a site role or a
  // grant is saved for it, and one whose site role or grants were removed may be left without a rule.
  const [panelGroups, setPanelGroups] = useState<string[]>([]);
  const [pickedGroup, setPickedGroup] = useState<string | null>(null);
  const [addingGroup, setAddingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const groups = groupNames(mappings, panelGroups);
  const keepGroup = (group: string) => setPanelGroups((names) => (names.includes(group) ? names : [...names, group]));
  const dropGroup = (group: string) => setPanelGroups((names) => names.filter((name) => name !== group));
  // The picked group stays shown only while it is still listed.
  const selectedGroup = pickedGroup !== null && groups.includes(pickedGroup) ? pickedGroup : null;

  // Choosing a site role is saved at once, except the choice that deletes the rule.
  const [savingSiteRole, setSavingSiteRole] = useState(false);
  const [siteRoleError, setSiteRoleError] = useState<{ group: string; message: string } | null>(null);

  // The grant dialog is mounted anew per open (`key`), seeded from the grants it opened for.
  const [grantEditor, setGrantEditor] = useState<{
    key: number;
    group: string;
    existing: RoleMapping | null;
    bulk: RoleMapping[] | null;
  }>({ key: 0, group: "", existing: null, bulk: null });
  const [grantEditorOpen, setGrantEditorOpen] = useState(false);
  const [selectedGrantIds, setSelectedGrantIds] = useState<string[]>([]);

  // Deleting a group, a grant, the selected grants, and removing a site role share one confirm.
  const [confirmSubject, setConfirmSubject] = useState<RoleMappingConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const busy = refreshing || savingSiteRole;

  // A target whose name is not known (the targets are not read, or the target is gone) has no
  // label: its cell shows a dash, never its raw id.
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? null;
  const instanceName = (id: string) => instances.find((i) => i.id === id)?.name ?? null;
  const targetLabel = (mapping: RoleMapping): string | null => {
    const name = mapping.siteId ? siteName(mapping.siteId) : instanceName(mapping.instanceId ?? "");
    if (name === null) return null;
    return mapping.siteId ? t("roleMapping.wholeSite", { site: name }) : name;
  };
  // A row's controls and its questions name the target. Until the targets are read every one of
  // them is disabled; a target that the read targets do not list (it was deleted) is named as
  // unknown, so its stale grant can still be removed.
  const targetName = (mapping: RoleMapping) => targetLabel(mapping) ?? t("target.unknown");

  const groupRows = selectedGroup ? mappings.filter((m) => m.claimValue === selectedGroup) : NO_MAPPINGS;
  const siteRoleRow = selectedGroup ? siteRoleRule(mappings, selectedGroup) : null;
  const currentSiteRole = siteRoleRow?.siteRole ?? null;

  // Stable, meaningful order: whole-site grants first, then instances, each by
  // display name (id as final tiebreaker so rows never jump after an edit).
  const sortKey = (m: RoleMapping) =>
    m.siteId ? `0:${siteName(m.siteId) ?? ""}` : `1:${instanceName(m.instanceId ?? "") ?? ""}`;
  const grantRows = groupRows
    .filter((m) => m.instanceId || m.siteId)
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || a.id.localeCompare(b.id));
  const grantIds = grantRows.map((grant) => grant.id);
  // A reload keeps a selection only while that grant is still listed.
  const selected = stillListed(selectedGrantIds, grantIds);

  const selectedRows = grantRows.filter((grant) => selected.includes(grant.id));
  // A rule whose target is gone can only be deleted: the editor has no target to show for it.
  const editable = (mapping: RoleMapping) => grantTargetListed(mapping, { sites, instances });

  const adminGroupExists = mappings.some(
    (m) => m.siteRole === "ADMIN" && !m.instanceId && !m.siteId && m.claimValue !== selectedGroup
  );

  const selectGroup = (group: string) => {
    setPickedGroup(group);
    setSelectedGrantIds([]);
    setSiteRoleError(null);
  };

  const saveSettings = async () => {
    setSavingSettings(true);
    setSettingsError(null);
    try {
      await oauthConfigService.updateProvider(provider.providerId, {
        roleMappingEnabled: enabled,
        groupsClaim: groupsClaim.trim() || DEFAULT_GROUPS_CLAIM,
      });
      onProviderChanged();
    } catch (err) {
      setSettingsError(answeredMessage(err, t("roleMapping.saveSettingsFailed")));
    } finally {
      setSavingSettings(false);
    }
  };

  const openConfirm = (subject: RoleMappingConfirmSubject) => {
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  // A change between two roles, or the first role of a group, is an edit and is sent at once.
  // "None" deletes the rule that holds the site role, so it is asked first.
  const changeSiteRole = async (value: string) => {
    if (!selectedGroup || busy) return;
    const change = siteRoleChange(siteRoleRow, value);
    if (change.kind === "none") return;
    if (change.kind === "remove") {
      openConfirm({ kind: "siteRole", group: selectedGroup, mappingId: change.mappingId });
      return;
    }
    setSavingSiteRole(true);
    setSiteRoleError(null);
    try {
      if (change.kind === "update") {
        await oauthConfigService.updateMapping(provider.providerId, change.mappingId, {
          claimValue: selectedGroup,
          siteRole: change.siteRole,
        });
      } else {
        await oauthConfigService.createMapping(provider.providerId, {
          claimValue: selectedGroup,
          siteRole: change.siteRole,
        });
      }
      reloadMappings();
    } catch (err) {
      setSiteRoleError({ group: selectedGroup, message: answeredMessage(err, tu("access.siteRoleFailed")) });
    } finally {
      setSavingSiteRole(false);
    }
  };

  const toggleGrantSel = (id: string) =>
    setSelectedGrantIds(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const openGrantEditor = (existing: RoleMapping | null, bulk: RoleMapping[] | null = null) => {
    if (!selectedGroup) return;
    setGrantEditor((previous) => ({ key: previous.key + 1, group: selectedGroup, existing, bulk }));
    setGrantEditorOpen(true);
  };

  // A group that has no rule yet exists only on this screen: it goes without a question.
  const openDeleteGroup = (group: string) => {
    if (!mappings.some((mapping) => mapping.claimValue === group)) {
      dropGroup(group);
      return;
    }
    openConfirm({ kind: "group", group });
  };

  // The rules are deleted one by one. When one fails, the list is read again and the confirm stays
  // open with the failure; `onPartFailure` gets the ids that are left, so a question that shows a
  // count asks about those. A retry deletes the ones that are left.
  const deleteRules = async (ids: string[], failed: string, onPartFailure?: (left: string[]) => void) => {
    const left = stillListed(ids, mappings.map((mapping) => mapping.id));
    const asked = left.length;
    try {
      while (left.length > 0) {
        await oauthConfigService.deleteMapping(provider.providerId, left[0]);
        left.shift();
      }
    } catch (err) {
      const message = answeredMessage(err, failed);
      if (left.length < asked) {
        onPartFailure?.([...left]);
        reloadMappings();
      }
      throw new Error(message);
    }
  };

  // A group whose last grant was deleted, and that has no site role, has no rule left: it stays
  // listed and selected as a panel-only group. Only "Delete group" takes a group off the list.
  const grantsDeleted = (group: string) => {
    keepGroup(group);
    reloadMappings();
  };

  const pageConfirm = (subject: RoleMappingConfirmSubject): PageConfirmAction => {
    switch (subject.kind) {
      case "group":
        return {
          title: t("roleMapping.deleteGroup"),
          description: t.rich("roleMapping.deleteGroupConfirm", { name: subject.group, strong }),
          confirmLabel: tc("delete"),
          failedMessage: t("roleMapping.deleteGroupFailed"),
          destructive: true,
          run: () =>
            deleteRules(
              mappings.filter((mapping) => mapping.claimValue === subject.group).map((mapping) => mapping.id),
              t("roleMapping.deleteGroupFailed"),
            ),
          onSuccess: () => {
            dropGroup(subject.group);
            reloadMappings();
          },
        };
      case "siteRole":
        return {
          title: t("roleMapping.removeSiteRole"),
          description: t.rich("roleMapping.removeSiteRoleConfirm", { name: subject.group, strong }),
          confirmLabel: tc("remove"),
          failedMessage: tu("access.siteRoleFailed"),
          destructive: true,
          run: answeredRun(
            () => oauthConfigService.deleteMapping(provider.providerId, subject.mappingId),
            tu("access.siteRoleFailed"),
          ),
          // A group without grants has no rule left: it stays listed and selected as a panel-only group.
          onSuccess: () => {
            keepGroup(subject.group);
            reloadMappings();
          },
        };
      case "grant":
        return {
          title: t("grant.deleteTitle"),
          description: t.rich("grant.deleteConfirm", { name: subject.group, target: subject.target, strong }),
          confirmLabel: tc("delete"),
          failedMessage: t("roleMapping.deleteGrantFailed"),
          destructive: true,
          run: () => deleteRules([subject.id], t("roleMapping.deleteGrantFailed")),
          onSuccess: () => grantsDeleted(subject.group),
        };
      case "grants":
        return {
          title: t("roleMapping.deleteSelected"),
          description: t.rich("grant.deleteSelectedConfirm", { name: subject.group, count: subject.ids.length, strong }),
          confirmLabel: tc("delete"),
          failedMessage: t("roleMapping.deleteGrantsFailed"),
          destructive: true,
          run: () =>
            deleteRules(subject.ids, t("roleMapping.deleteGrantsFailed"), (left) => {
              // The grants that are gone may have been the group's last stored rules.
              keepGroup(subject.group);
              openConfirm({ kind: "grants", group: subject.group, ids: left });
            }),
          onSuccess: () => grantsDeleted(subject.group),
        };
    }
  };

  // The view stays mounted across its reloads: a subject that a read no longer lists closes the confirm.
  const subjectPresent = !!confirmSubject && roleMappingConfirmSubjectPresent(confirmSubject, mappings);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const confirmAddGroup = () => {
    const name = newGroupName.trim();
    if (!name) return;
    // A name that is already listed selects that group.
    if (!groups.includes(name)) keepGroup(name);
    selectGroup(name);
    setNewGroupName("");
    setAddingGroup(false);
  };

  const shownSiteRoleError = siteRoleError && siteRoleError.group === selectedGroup ? siteRoleError.message : null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" onClick={onBack} className="h-9 w-9" aria-label={t("backToProviders")}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0">
          <h2 className="text-2xl font-bold text-foreground wrap-anywhere">
            {t("roleMapping.title", { name: provider.displayName })}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("roleMapping.subtitle")}
          </p>
        </div>
      </div>

      {/* Provider settings */}
      <div className="rounded-lg border border-border p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex items-start gap-3">
            <Checkbox
              id="role-mapping-enabled"
              checked={enabled}
              onCheckedChange={(v) => setEnabled(v === true)}
              disabled={savingSettings}
              className="mt-0.5"
            />
            <div>
              <Label htmlFor="role-mapping-enabled">{t("roleMapping.enable")}</Label>
              <p className="text-xs text-muted-foreground mt-0.5">{t("roleMapping.enableHint")}</p>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="groupsClaim">{t("roleMapping.claimName")}</Label>
            <Input
              id="groupsClaim"
              value={groupsClaim}
              onChange={(e) => setGroupsClaim(e.target.value)}
              placeholder={DEFAULT_GROUPS_CLAIM}
              disabled={savingSettings}
              className="w-40"
            />
          </div>
          <Button size="sm" onClick={saveSettings} disabled={savingSettings} className="ml-auto">
            {savingSettings && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("roleMapping.saveSettings")}
          </Button>
        </div>
        <FormErrorLine message={settingsError} />
      </div>

      {enabled && load !== null && !error && groups.length === 0 && (
        <div className="flex items-center gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {t("roleMapping.noGroupsWarning")}
        </div>
      )}

      {error ? (
        // Kept while the retry runs, so the view does not flash back to the spinner.
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <FormErrorLine message={error} />
          </div>
          <Button variant="ghost" size="sm" onClick={reloadMappings} disabled={refreshing}>
            <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            {tc("retry")}
          </Button>
        </div>
      ) : load === null ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="flex flex-wrap gap-5">
          {/* Left: groups. The detail goes below it when the section has no room for both. */}
          <div className="w-64 max-w-full flex-none rounded-lg border border-border">
            <div className="flex items-center justify-between px-3 py-2 border-b border-border">
              <span className="text-sm font-semibold">{t("roleMapping.groups")}</span>
              <Button
                size="sm"
                variant="ghost"
                className="px-2"
                aria-label={t("roleMapping.addGroup")}
                aria-expanded={addingGroup}
                onClick={() => setAddingGroup((v) => !v)}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            {addingGroup && (
              <div className="space-y-1.5 p-2 border-b border-border">
                <Label htmlFor="role-mapping-new-group">{t("roleMapping.groupName")}</Label>
                <div className="flex gap-1.5">
                  <Input
                    id="role-mapping-new-group"
                    autoFocus
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && confirmAddGroup()}
                    placeholder={t("roleMapping.groupPlaceholder")}
                    className="h-8 text-sm"
                  />
                  <Button size="sm" className="h-8" onClick={confirmAddGroup}>
                    {tc("add")}
                  </Button>
                </div>
              </div>
            )}
            <div className="max-h-[28rem] overflow-y-auto">
              {groups.length === 0 ? (
                <p className="px-3 py-3 text-sm text-muted-foreground">{t("roleMapping.noGroups")}</p>
              ) : (
                groups.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => selectGroup(g)}
                    aria-current={selectedGroup === g ? "true" : undefined}
                    className={`flex items-center gap-2 w-full text-left px-3 py-2 text-sm border-b border-border/50 hover:bg-muted/50 ${
                      selectedGroup === g ? "bg-muted font-medium" : ""
                    }`}
                  >
                    <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{g}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right: group detail */}
          <div className="min-w-0 flex-1 basis-80 rounded-lg border border-border p-4 min-h-[20rem]">
            {!selectedGroup ? (
              <div className="flex flex-col items-center justify-center h-full text-center py-16 text-muted-foreground">
                <Users className="h-10 w-10 mb-3" />
                <p className="text-sm">{t("roleMapping.selectGroup")}</p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="min-w-0 flex-1 basis-48 wrap-anywhere text-lg font-semibold flex items-center gap-2">
                    <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
                    {selectedGroup}
                  </h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-muted-foreground hover:text-destructive gap-1.5"
                    onClick={() => openDeleteGroup(selectedGroup)}
                    disabled={busy}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("roleMapping.deleteGroup")}
                  </Button>
                </div>

                {/* Site role */}
                <div className="space-y-1.5 max-w-xs">
                  <Label htmlFor="role-mapping-site-role">{tu("form.siteRole")}</Label>
                  <Select value={currentSiteRole ?? SITE_ROLE_NONE} onValueChange={changeSiteRole} disabled={busy}>
                    <SelectTrigger id="role-mapping-site-role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SITE_ROLE_NONE}>{tc("none")}</SelectItem>
                      <SelectItem value="VIEWER">{tu("roles.viewer")}</SelectItem>
                      <SelectItem value="ADMIN" disabled={adminGroupExists}>
                        {tu("roles.admin")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  {adminGroupExists && currentSiteRole !== "ADMIN" && (
                    <p className="text-xs text-muted-foreground">{t("roleMapping.adminExists")}</p>
                  )}
                  <FormErrorLine message={shownSiteRoleError} />
                </div>

                {/* Grants */}
                {currentSiteRole === "ADMIN" ? (
                  <p className="text-sm text-muted-foreground rounded-lg bg-muted/50 px-3 py-2">
                    {t("roleMapping.adminNotice")}
                  </p>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium leading-none">{t("roleMapping.grantsTitle")}</p>
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        onClick={() => openGrantEditor(null)}
                        disabled={busy || !targetsReady}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {t("grant.addTitle")}
                      </Button>
                    </div>
                    {targetsError && (
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <FormErrorLine message={targetsError} />
                        </div>
                        <Button variant="ghost" size="sm" onClick={reloadMappings} disabled={refreshing}>
                          <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                          {tc("retry")}
                        </Button>
                      </div>
                    )}
                    {selected.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
                        <span className="font-medium">{t("roleMapping.selectedCount", { count: selected.length })}</span>
                        <div className="ml-auto flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openGrantEditor(null, selectedRows)}
                            disabled={busy || !targetsReady || !selectedRows.every(editable)}
                          >
                            {t("roleMapping.editSelected")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-destructive hover:text-destructive"
                            onClick={() => openConfirm({ kind: "grants", group: selectedGroup, ids: selected })}
                            disabled={busy || !targetsReady}
                          >
                            {t("roleMapping.deleteSelected")}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setSelectedGrantIds([])}>
                            {tc("clear")}
                          </Button>
                        </div>
                      </div>
                    )}
                    {grantRows.length === 0 ? (
                      <p className="text-sm text-muted-foreground py-1">{t("roleMapping.noGrants")}</p>
                    ) : (
                      <div className="rounded-lg border border-border divide-y divide-border">
                        <label className="flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground cursor-pointer">
                          <Checkbox
                            checked={selected.length === grantRows.length}
                            onCheckedChange={(v) => setSelectedGrantIds(v === true ? grantIds : [])}
                            disabled={!targetsReady}
                          />
                          {t("roleMapping.selectAll")}
                        </label>
                        {grantRows.map((m) => {
                          const label = targetLabel(m);
                          const target = targetName(m);
                          return (
                            <div key={m.id} className="flex items-center justify-between gap-3 px-3 py-2">
                              <div className="flex min-w-0 items-center gap-2 text-sm flex-wrap wrap-anywhere">
                                <Checkbox
                                  checked={selected.includes(m.id)}
                                  onCheckedChange={() => toggleGrantSel(m.id)}
                                  disabled={!targetsReady}
                                  aria-label={t("grant.selectNamed", { target })}
                                />
                                {m.siteId ? (
                                  <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 px-2 py-0.5 font-medium">
                                    <Building2 className="h-3.5 w-3.5 shrink-0" />
                                    {label ?? dash}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 font-medium">
                                    <Server className="h-3.5 w-3.5 shrink-0" />
                                    {label ?? dash}
                                  </span>
                                )}
                                <span className="text-muted-foreground">→</span>
                                <span className="text-xs font-medium">{m.instanceRole ? roleLabel(m.instanceRole) : dash}</span>
                                {m.featurePermissions?.length ? (
                                  <span className="text-xs text-muted-foreground">
                                    · {t("roleMapping.featureCount", { count: m.featurePermissions.length })}
                                  </span>
                                ) : null}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="px-2"
                                  aria-label={t("grant.editNamed", { target })}
                                  onClick={() => openGrantEditor(m)}
                                  disabled={busy || !targetsReady || !editable(m)}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="px-2 text-muted-foreground hover:text-destructive"
                                  aria-label={t("grant.deleteNamed", { target })}
                                  onClick={() => openConfirm({ kind: "grant", group: selectedGroup, id: m.id, target })}
                                  disabled={busy || !targetsReady}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <GrantEditorDialog
        key={`grant-${grantEditor.key}`}
        open={grantEditorOpen}
        onOpenChange={setGrantEditorOpen}
        providerId={provider.providerId}
        claimValue={grantEditor.group}
        existing={grantEditor.existing}
        bulkEdit={grantEditor.bulk}
        sites={sites}
        instances={instances}
        granted={mappings.filter((mapping) => mapping.claimValue === grantEditor.group)}
        onSaved={() => {
          setSelectedGrantIds([]);
          reloadMappings();
        }}
      />

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </div>
  );
}
