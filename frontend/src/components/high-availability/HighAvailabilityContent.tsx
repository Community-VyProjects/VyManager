"use client";

import { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Activity,
  CirclePause,
  CirclePlay,
  GitBranch,
  Info,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings2,
  Shield,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { caughtMessage } from "@/lib/api-error";
import {
  haService,
  HAConfig,
  HACapabilities,
  VrrpGroup,
  VrrpSyncGroup,
  VirtualServer,
} from "@/lib/api/high-availability";
import {
  haGlobalsDraft,
  haGlobalsProblem,
  type HAGlobalsDraft,
  type VirtualServerDraft,
  type VrrpGroupDraft,
  type VrrpSyncGroupDraft,
} from "@/lib/api/high-availability-save-ops";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { haFieldLabel } from "./ha-field-labels";
import { GarpFields } from "./HaSectionFields";
import { VrrpGroupModal } from "./VrrpGroupModal";
import { SyncGroupModal } from "./SyncGroupModal";
import { VirtualServerModal } from "./VirtualServerModal";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";

// ============================================================================
// Page confirm subject
// ============================================================================

const HA_TABS = ["vrrp", "sync", "vs"] as const;
type HaTab = (typeof HA_TABS)[number];

type DeleteKind = "vrrp" | "sync" | "vs";

/** What the page confirm was opened for, so a refresh that changes it closes the confirm. */
type ConfirmSubject =
  | { kind: "ha"; disabled: boolean }
  | { kind: "toggle"; name: string; disabled: boolean }
  | { kind: DeleteKind; name: string };

function confirmSubjectPresent(config: HAConfig | null, subject: ConfirmSubject | null): boolean {
  if (!config || !subject) return false;
  if (subject.kind === "ha") return config.disabled === subject.disabled;
  if (subject.kind === "toggle") {
    return config.vrrp.groups.some((group) => group.name === subject.name && group.disabled === subject.disabled);
  }
  if (subject.kind === "vrrp") return config.vrrp.groups.some((group) => group.name === subject.name);
  if (subject.kind === "sync") return config.vrrp.sync_groups.some((group) => group.name === subject.name);
  return config.virtual_servers.some((server) => server.name === subject.name);
}

// ============================================================================
// Global Settings Panel
// ============================================================================

function GlobalSettingsPanel({
  config,
  capabilities,
  refreshing,
  onSaved,
}: {
  config: HAConfig;
  capabilities: HACapabilities;
  /** A post-change reload is running; the values shown may be stale. */
  refreshing: boolean;
  onSaved: () => void;
}) {
  const t = useTranslations("highAvailability");
  const tc = useTranslations("common");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<HAGlobalsDraft>(() => haGlobalsDraft(config));

  const { canWrite } = usePermissions();
  const canEdit = canWrite(FeatureGroup.HIGH_AVAILABILITY);
  const snmpTrapSupported = capabilities.features.vrrp_snmp_trap.supported;
  const vrrpVersions = capabilities.vrrp_versions;

  const openDialog = () => {
    setDraft(haGlobalsDraft(config));
    setError(null);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    setError(null);
    const problem = haGlobalsProblem(draft, capabilities.ranges);
    if (problem) {
      setError(tc("rangeError", {
        field: haFieldLabel(t, tc, problem.field!),
        min: problem.min!,
        max: problem.max!,
      }));
      return;
    }
    setLoading(true);
    try {
      await haService.saveGlobals(config, draft, { snmpTrap: snmpTrapSupported });
      onSaved();
      setDialogOpen(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  const params = config.vrrp.global_parameters;

  return (
    <>
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            {/* Left: title + current values */}
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <Settings2 className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="text-sm font-medium">{t("globals.title")}</span>
              </div>
              <div className="h-4 w-px bg-border" />
              <div className="flex items-center gap-5 text-sm">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">{t("globals.version")}</span>
                  <span className="font-medium">
                    {params.version ? `v${params.version}` : <span className="text-muted-foreground">{tc("default")}</span>}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">{t("globals.startupDelay")}</span>
                  <span className="font-medium">
                    {params.startup_delay ? `${params.startup_delay}s` : <span className="text-muted-foreground">{tc("none")}</span>}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">SNMP</span>
                  <span className="font-medium">
                    {config.vrrp.snmp
                      ? <Badge variant="secondary" className="text-xs py-0">{tc("enabled")}</Badge>
                      : <span className="text-muted-foreground">{tc("disabled")}</span>
                    }
                  </span>
                </div>
                {snmpTrapSupported && config.vrrp.snmp && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">{t("globals.traps")}</span>
                    <span className="font-medium">
                      {config.vrrp.snmp_trap
                        ? <Badge variant="secondary" className="text-xs py-0">{tc("enabled")}</Badge>
                        : <span className="text-muted-foreground">{tc("disabled")}</span>
                      }
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Right: edit button */}
            {canEdit && (
              <Button variant="outline" size="sm" onClick={openDialog} disabled={refreshing}>
                <Pencil className="h-3.5 w-3.5 mr-1.5" />
                {tc("edit")}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!loading) setDialogOpen(o); }}>
        <DialogContent className="max-w-lg max-h-[88vh] flex flex-col overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle>{t("globals.title")}</DialogTitle>
            <DialogDescription>
              {t("globals.description")}
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 min-h-0 overflow-y-auto -mx-6 px-6">
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="ha-globals-version">{t("globals.vrrpVersion")}</Label>
              <NamedListSelect
                id="ha-globals-version"
                value={draft.version}
                disabled={loading}
                onValueChange={(v) => setDraft((p) => ({ ...p, version: v }))}
                names={vrrpVersions}
                noneLabel={tc("default")}
              />
            </div>

            <NumberField
              id="ha-globals-startup-delay"
              className="space-y-1.5"
              disabled={loading}
              label={t("globals.startupDelayLabel")}
              value={draft.startup_delay}
              onChange={(value) => setDraft((p) => ({ ...p, startup_delay: value }))}
              range={capabilities.ranges.startup_delay}
            />

            <div className="space-y-3" role="group" aria-labelledby="ha-globals-garp">
              <p id="ha-globals-garp" className="text-sm font-medium leading-none">{t("garp")}</p>
              <GarpFields value={draft.garp} onChange={(garp) => setDraft((p) => ({ ...p, garp }))} ranges={capabilities.ranges} disabled={loading} />
            </div>

            <div className="flex items-center gap-3 rounded-lg border p-3">
              <Checkbox
                id="snmp-dialog"
                checked={draft.snmp}
                disabled={loading}
                onCheckedChange={(v) => setDraft((p) => ({ ...p, snmp: v === true }))}
              />
              <label htmlFor="snmp-dialog" className="text-sm font-medium cursor-pointer">
                {t("globals.snmpNotifications")}
              </label>
            </div>

            {snmpTrapSupported && (
              <div className={cn("flex items-center gap-3 rounded-lg border p-3", !draft.snmp && "opacity-50")}>
                <Checkbox
                  id="snmp-trap-dialog"
                  checked={draft.snmp && draft.snmp_trap}
                  disabled={!draft.snmp || loading}
                  onCheckedChange={(v) => setDraft((p) => ({ ...p, snmp_trap: v === true }))}
                />
                <label htmlFor="snmp-trap-dialog" className="text-sm font-medium cursor-pointer">
                  {t("globals.snmpTraps")}
                </label>
              </div>
            )}
          </div>
          </div>

          <FormErrorLine message={error} />
          <DialogFooter className="shrink-0">
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button onClick={handleSave} disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {tc("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ============================================================================
// Main Content
// ============================================================================

export function HighAvailabilityContent() {
  const t = useTranslations("highAvailability");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();
  const [config, setConfig] = useState<HAConfig | null>(null);
  const [capabilities, setCapabilities] = useState<HACapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [pickedTab, setPickedTab] = useState<{ search: string; tab: HaTab } | null>(null);
  // The action stays set after close so the dialog text does not change while it animates out.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const { canWrite } = usePermissions();
  const canEdit = canWrite(FeatureGroup.HIGH_AVAILABILITY);
  const haDisabled = config?.disabled ?? false;

  // ---- Modal state ----
  const [vrrpGroupModal, setVrrpGroupModal] = useState(false);
  const [editingVrrpGroup, setEditingVrrpGroup] = useState<VrrpGroup | null>(null);

  const [syncGroupModal, setSyncGroupModal] = useState(false);
  const [editingSyncGroup, setEditingSyncGroup] = useState<VrrpSyncGroup | null>(null);

  const [vsModal, setVsModal] = useState(false);
  const [editingVS, setEditingVS] = useState<VirtualServer | null>(null);

  const [loads] = useState(() => new Loads());
  // ---- Load data ----
  // State is set only after the requests return, so the mount effect sets none synchronously.
  const load = useCallback(async (refresh: boolean) => {
    const overtaken = loads.begin();
    try {
      const [cfg, caps] = await Promise.all([
        haService.getConfig(refresh),
        haService.getCapabilities(),
      ]);
      if (overtaken()) return;
      setConfig(cfg);
      setCapabilities(caps);
      setError(null);
    } catch (err) {
      if (!overtaken()) setError(caughtMessage(err, t("failedToLoad")));
    } finally {
      if (!overtaken()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [t, loads]);

  useEffect(() => {
    void load(false);
  }, [load]);

  /** Re-read the device config after a change without swapping the page for the spinner. */
  const reload = useCallback(() => {
    setRefreshing(true);
    return load(true);
  }, [load]);

  const retry = () => {
    setLoading(true);
    void load(true);
  };

  // A tab from the URL applies until the user picks one for that URL.
  const searchKey = searchParams.toString();
  const tabParam = searchParams.get("tab");
  const searchTab = HA_TABS.find((tab) => tab === tabParam) ?? null;
  const selectedTab = pickedTab && pickedTab.search === searchKey ? pickedTab.tab : searchTab ?? "vrrp";

  // ---- Stats ----
  const vrrpGroupCount = config?.vrrp.groups.length ?? 0;
  const syncGroupCount = config?.vrrp.sync_groups.length ?? 0;
  const vsCount = config?.virtual_servers.length ?? 0;
  const activeGroups = config?.vrrp.groups.filter((g) => !g.disabled).length ?? 0;

  // ---- Search filtering ----
  const filteredVrrpGroups = config?.vrrp.groups.filter((g) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      g.name.toLowerCase().includes(q) ||
      g.interface?.toLowerCase().includes(q) ||
      g.vrid?.includes(q) ||
      g.addresses.some((a) => a.address.toLowerCase().includes(q))
    );
  }) ?? [];

  const filteredSyncGroups = config?.vrrp.sync_groups.filter((g) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return g.name.toLowerCase().includes(q) || g.members.some((m) => m.toLowerCase().includes(q));
  }) ?? [];

  const filteredVS = config?.virtual_servers.filter((vs) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return vs.name.toLowerCase().includes(q) || vs.address?.toLowerCase().includes(q);
  }) ?? [];

  // ---- Handlers ----
  const handleSaveVrrpGroup = async (draft: VrrpGroupDraft) => {
    await haService.saveVrrpGroup(editingVrrpGroup, draft, {
      healthCheckTimeout: capabilities?.features.health_check_timeout?.supported ?? false,
    });
    await reload();
  };

  const handleSaveSyncGroup = async (draft: VrrpSyncGroupDraft) => {
    await haService.saveSyncGroup(editingSyncGroup, draft, {
      healthCheckTimeout: capabilities?.features.sync_group_health_check_timeout?.supported ?? false,
    });
    await reload();
  };

  const handleSaveVS = async (draft: VirtualServerDraft) => {
    await haService.saveVirtualServer(editingVS, draft);
    await reload();
  };

  // ---- Page confirms ----
  const afterChange = () => void reload();

  const openConfirm = (subject: ConfirmSubject, action: PageConfirmAction) => {
    if (!canEdit) return;
    setConfirmSubject(subject);
    setConfirm(action);
    setConfirmOpen(true);
  };

  const confirmToggleHA = () => {
    const disable = !haDisabled;
    openConfirm(
      { kind: "ha", disabled: haDisabled },
      {
        title: disable ? t("haConfirm.disableTitle") : t("haConfirm.enableTitle"),
        description: disable ? t("haConfirm.disableDescription") : t("haConfirm.enableDescription"),
        confirmLabel: tc("apply"),
        failedMessage: tc("operationFailed"),
        destructive: disable,
        run: () => haService.setHaDisabled(disable),
        onSuccess: afterChange,
      },
    );
  };

  const confirmToggleVrrpGroup = (group: VrrpGroup) => {
    const name = group.name;
    const disable = !group.disabled;
    openConfirm(
      { kind: "toggle", name, disabled: group.disabled },
      {
        title: disable ? t("vrrp.disableTitle") : t("vrrp.enableTitle"),
        description: disable ? t("vrrp.disableDescription", { name }) : t("vrrp.enableDescription", { name }),
        confirmLabel: tc("apply"),
        failedMessage: tc("operationFailed"),
        destructive: disable,
        run: () => haService.setVrrpGroupDisabled(name, disable),
        onSuccess: afterChange,
      },
    );
  };

  const deleteObject = (kind: DeleteKind, name: string) => {
    if (kind === "vrrp") return haService.deleteVrrpGroup(name);
    if (kind === "sync") return haService.deleteSyncGroup(name);
    return haService.deleteVirtualServer(name);
  };

  const confirmDelete = (kind: DeleteKind, name: string) =>
    openConfirm(
      { kind, name },
      {
        title: t(`${kind}.deleteTitle`),
        description: t(`${kind}.deleteDescription`, { name }),
        confirmLabel: tc("delete"),
        failedMessage: tc("operationFailed"),
        destructive: true,
        run: () => deleteObject(kind, name),
        onSuccess: afterChange,
      },
    );

  // ---- Render states ----
  if (loading) {
    return <PageLoading />;
  }

  if (error && !config) {
    return <PageLoadFailed message={error} onRetry={retry} />;
  }

  // A refresh that dropped or changed what the confirm was opened for closes it.
  if (confirmOpen && !confirmSubjectPresent(config, confirmSubject)) setConfirmOpen(false);

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h1 className="text-2xl font-bold text-foreground">{t("title")}</h1>
              <p className="text-sm text-muted-foreground mt-1">
                {t("subtitle")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {canEdit && (
                <div className="flex items-center gap-2 rounded-lg border px-3 py-2">
                  <Checkbox
                    id="ha-enabled"
                    checked={!haDisabled}
                    disabled={refreshing}
                    onCheckedChange={confirmToggleHA}
                  />
                  <label htmlFor="ha-enabled" className="text-sm font-medium cursor-pointer">
                    {t("haEnabled")}
                  </label>
                </div>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={refreshing}>
                <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}

          {haDisabled && (
            <div className="mb-4 p-3 rounded-md bg-yellow-500/10 border border-yellow-500/20 flex items-center gap-2 text-sm text-yellow-700 dark:text-yellow-400">
              <Info className="h-4 w-4 shrink-0" />
              {t("disabledBanner")}
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-primary/10">
                    <Shield className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{vrrpGroupCount}</p>
                    <p className="text-xs text-muted-foreground">{t("vrrpGroups")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-green-500/10">
                    <Activity className="h-4 w-4 text-green-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{activeGroups}</p>
                    <p className="text-xs text-muted-foreground">{t("activeGroups")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-blue-500/10">
                    <GitBranch className="h-4 w-4 text-blue-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{syncGroupCount}</p>
                    <p className="text-xs text-muted-foreground">{t("syncGroups")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-purple-500/10">
                    <Layers className="h-4 w-4 text-purple-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{vsCount}</p>
                    <p className="text-xs text-muted-foreground">{t("virtualServers")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          {/* Global Settings */}
          {config && capabilities && (
            <div className="mb-4">
              <GlobalSettingsPanel config={config} capabilities={capabilities} refreshing={refreshing} onSaved={() => void reload()} />
            </div>
          )}

          {/* Tabs */}
          <Tabs value={selectedTab} onValueChange={(value) => setPickedTab({ search: searchKey, tab: value as HaTab })}>
            <div className="flex items-center justify-between mb-4">
              <TabsList>
                <TabsTrigger value="vrrp" className="flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5" />
                  {t("vrrpGroups")}
                  {vrrpGroupCount > 0 && (
                    <Badge variant="secondary" className="ml-1 h-4 min-w-4 px-1 text-[10px]">
                      {vrrpGroupCount}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="sync" className="flex items-center gap-1.5">
                  <GitBranch className="h-3.5 w-3.5" />
                  {t("syncGroups")}
                  {syncGroupCount > 0 && (
                    <Badge variant="secondary" className="ml-1 h-4 min-w-4 px-1 text-[10px]">
                      {syncGroupCount}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="vs" className="flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5" />
                  {t("virtualServers")}
                  {vsCount > 0 && (
                    <Badge variant="secondary" className="ml-1 h-4 min-w-4 px-1 text-[10px]">
                      {vsCount}
                    </Badge>
                  )}
                </TabsTrigger>
              </TabsList>

              <div className="relative w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-9"
                  placeholder={t("search")}
                  aria-label={t("search")}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            {/* ===== VRRP GROUPS TAB ===== */}
            <TabsContent value="vrrp">
              <div className="flex justify-end mb-3">
                {canEdit && (
                  <Button size="sm" disabled={refreshing} onClick={() => { setEditingVrrpGroup(null); setVrrpGroupModal(true); }}>
                    <Plus className="h-4 w-4 mr-2" /> {t("vrrp.add")}
                  </Button>
                )}
              </div>

              {vrrpGroupCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-16">
                    <Shield className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("vrrp.empty")}</p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {t("vrrp.emptyHint")}
                    </p>
                    {canEdit && (
                      <Button size="sm" disabled={refreshing} onClick={() => { setEditingVrrpGroup(null); setVrrpGroupModal(true); }}>
                        <Plus className="h-4 w-4 mr-2" /> {t("vrrp.add")}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("vrid")}</TableHead>
                          <TableHead>{t("interface")}</TableHead>
                          <TableHead>{t("vrrp.virtualIps")}</TableHead>
                          <TableHead>{t("priority")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="text-right">{tc("actions")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredVrrpGroups.map((group) => (
                          <TableRow key={group.name} className={group.disabled ? "opacity-50" : ""}>
                            <TableCell className="font-medium">
                              <div className="flex items-center gap-2">
                                <Shield className="h-4 w-4 text-muted-foreground shrink-0" />
                                {group.name}
                              </div>
                              {group.description && (
                                <p className="text-xs text-muted-foreground mt-0.5">{group.description}</p>
                              )}
                            </TableCell>
                            <TableCell>
                              {group.vrid ? (
                                <Badge variant="outline" className="font-mono">{group.vrid}</Badge>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {group.interface ?? <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {group.addresses.slice(0, 2).map((a) => (
                                  <Badge key={a.address} variant="secondary" className="font-mono text-xs">
                                    {a.address}
                                  </Badge>
                                ))}
                                {group.addresses.length > 2 && (
                                  <Badge variant="outline" className="text-xs">
                                    +{group.addresses.length - 2}
                                  </Badge>
                                )}
                                {group.addresses.length === 0 && (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              {group.priority ?? (
                                <span className="text-muted-foreground text-xs">100</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {group.disabled ? (
                                <Badge variant="secondary" className="text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="default" className="text-xs bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20">
                                  {t("vrrp.active")}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-1">
                                {canEdit && (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8"
                                      disabled={refreshing}
                                      title={group.disabled ? t("vrrp.enable") : t("vrrp.disable")}
                                      aria-label={group.disabled ? t("vrrp.enable") : t("vrrp.disable")}
                                      onClick={() => confirmToggleVrrpGroup(group)}
                                    >
                                      {group.disabled
                                        ? <CirclePlay className="h-4 w-4 text-green-500" />
                                        : <CirclePause className="h-4 w-4 text-yellow-500" />
                                      }
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8"
                                      disabled={refreshing}
                                      title={tc("edit")}
                                      aria-label={tc("edit")}
                                      onClick={() => { setEditingVrrpGroup(group); setVrrpGroupModal(true); }}
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-destructive hover:text-destructive"
                                      disabled={refreshing}
                                      title={tc("delete")}
                                      aria-label={tc("delete")}
                                      onClick={() => confirmDelete("vrrp", group.name)}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                        {filteredVrrpGroups.length === 0 && search && (
                          <TableRow>
                            <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                              {t("vrrp.noMatch", { search })}
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                </Card>
              )}
            </TabsContent>

            {/* ===== SYNC GROUPS TAB ===== */}
            <TabsContent value="sync">
              <div className="flex justify-end mb-3">
                {canEdit && (
                  <Button size="sm" disabled={refreshing} onClick={() => { setEditingSyncGroup(null); setSyncGroupModal(true); }}>
                    <Plus className="h-4 w-4 mr-2" /> {t("sync.add")}
                  </Button>
                )}
              </div>

              {syncGroupCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-16">
                    <GitBranch className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("sync.empty")}</p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {t("sync.emptyHint")}
                    </p>
                    {canEdit && (
                      <Button size="sm" disabled={refreshing} onClick={() => { setEditingSyncGroup(null); setSyncGroupModal(true); }}>
                        <Plus className="h-4 w-4 mr-2" /> {t("sync.add")}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("sync.members")}</TableHead>
                          <TableHead>{t("healthCheck")}</TableHead>
                          <TableHead className="text-right">{tc("actions")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredSyncGroups.map((sg) => (
                          <TableRow key={sg.name}>
                            <TableCell className="font-medium">
                              <div className="flex items-center gap-2">
                                <GitBranch className="h-4 w-4 text-muted-foreground shrink-0" />
                                {sg.name}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {sg.members.map((m) => (
                                  <Badge key={m} variant="secondary" className="text-xs">{m}</Badge>
                                ))}
                                {sg.members.length === 0 && <span className="text-muted-foreground">—</span>}
                              </div>
                            </TableCell>
                            <TableCell>
                              {sg.health_check.ping ? (
                                <Badge variant="outline" className="text-xs font-mono">
                                  {t("sync.pingBadge", { target: sg.health_check.ping })}
                                </Badge>
                              ) : sg.health_check.script ? (
                                <Badge variant="outline" className="text-xs">{t("sync.scriptBadge")}</Badge>
                              ) : (
                                <span className="text-muted-foreground text-sm">—</span>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-1">
                                {canEdit && (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8"
                                      disabled={refreshing}
                                      title={tc("edit")}
                                      aria-label={tc("edit")}
                                      onClick={() => { setEditingSyncGroup(sg); setSyncGroupModal(true); }}
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-destructive hover:text-destructive"
                                      disabled={refreshing}
                                      title={tc("delete")}
                                      aria-label={tc("delete")}
                                      onClick={() => confirmDelete("sync", sg.name)}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                        {filteredSyncGroups.length === 0 && search && (
                          <TableRow>
                            <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                              {t("sync.noMatch", { search })}
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                </Card>
              )}
            </TabsContent>

            {/* ===== VIRTUAL SERVERS TAB ===== */}
            <TabsContent value="vs">
              <div className="flex justify-end mb-3">
                {canEdit && (
                  <Button size="sm" disabled={refreshing} onClick={() => { setEditingVS(null); setVsModal(true); }}>
                    <Plus className="h-4 w-4 mr-2" /> {t("vs.add")}
                  </Button>
                )}
              </div>

              {vsCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-16">
                    <Layers className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("vs.empty")}</p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {t("vs.emptyHint")}
                    </p>
                    {canEdit && (
                      <Button size="sm" disabled={refreshing} onClick={() => { setEditingVS(null); setVsModal(true); }}>
                        <Plus className="h-4 w-4 mr-2" /> {t("vs.add")}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("address")}</TableHead>
                          <TableHead>{t("protocol")}</TableHead>
                          <TableHead>{t("algorithm")}</TableHead>
                          <TableHead>{t("realServers")}</TableHead>
                          <TableHead className="text-right">{tc("actions")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredVS.map((vs) => (
                          <TableRow key={vs.name}>
                            <TableCell className="font-medium">
                              <div className="flex items-center gap-2">
                                <Server className="h-4 w-4 text-muted-foreground shrink-0" />
                                {vs.name}
                              </div>
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {vs.address ? (
                                <span>{vs.address}{vs.port ? `:${vs.port}` : ""}</span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {vs.protocol ? (
                                <Badge variant="outline" className="text-xs uppercase">
                                  {vs.protocol}
                                </Badge>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {vs.algorithm ? (
                                <span className="text-sm capitalize">{vs.algorithm.replace(/-/g, " ")}</span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <Badge variant="secondary" className="text-xs">
                                {t("vs.serverCount", { count: vs.real_servers.length })}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-1">
                                {canEdit && (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8"
                                      disabled={refreshing}
                                      title={tc("edit")}
                                      aria-label={tc("edit")}
                                      onClick={() => { setEditingVS(vs); setVsModal(true); }}
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-destructive hover:text-destructive"
                                      disabled={refreshing}
                                      title={tc("delete")}
                                      aria-label={tc("delete")}
                                      onClick={() => confirmDelete("vs", vs.name)}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                        {filteredVS.length === 0 && search && (
                          <TableRow>
                            <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                              {t("vs.noMatch", { search })}
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                </Card>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* ===== MODALS ===== */}

      {capabilities && vrrpGroupModal && (
        <VrrpGroupModal
          onOpenChange={(o) => { setVrrpGroupModal(o); if (!o) setEditingVrrpGroup(null); }}
          existingGroup={editingVrrpGroup}
          existingNames={config?.vrrp.groups.map((g) => g.name) ?? []}
          syncGroups={config?.vrrp.sync_groups ?? []}
          capabilities={capabilities}
          onSubmit={handleSaveVrrpGroup}
        />
      )}

      {capabilities && syncGroupModal && (
        <SyncGroupModal
          onOpenChange={(o) => { setSyncGroupModal(o); if (!o) setEditingSyncGroup(null); }}
          existingGroup={editingSyncGroup}
          existingNames={config?.vrrp.sync_groups.map((g) => g.name) ?? []}
          vrrpGroups={config?.vrrp.groups ?? []}
          capabilities={capabilities}
          onSubmit={handleSaveSyncGroup}
        />
      )}

      {capabilities && vsModal && (
        <VirtualServerModal
          onOpenChange={(o) => { setVsModal(o); if (!o) setEditingVS(null); }}
          existingServer={editingVS}
          existingNames={config?.virtual_servers.map((vs) => vs.name) ?? []}
          capabilities={capabilities}
          onSubmit={handleSaveVS}
        />
      )}

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </>
  );
}
