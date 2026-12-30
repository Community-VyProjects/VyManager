"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { PaneLoadFailed, PaneLoading } from "@/components/layout/PageStates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Shield,
  Server,
  Key,
  Clock,
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
} from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import {
  rpkiService,
  RpkiConfig,
  RpkiCapabilities,
  RpkiCacheServer,
  type RpkiWriteService,
} from "@/lib/api/rpki";
import {
  rpkiDeleteSubjectPresent,
  rpkiRange,
  rpkiTimerFields,
  rpkiTimerProblem,
  RPKI_TIMER_KEYS,
  type RpkiCacheFields,
  type RpkiDeleteKind,
  type RpkiDeleteSubject,
  type RpkiTimerFields,
  type RpkiTimerKey,
} from "@/lib/api/rpki-save-ops";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import { readPickLists } from "@/lib/pick-lists";
import { usePickListText } from "@/hooks/usePickLists";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { RpkiCacheServerModal } from "./RpkiCacheServerModal";
import { RPKI_TIMER_LABELS, useRpkiProblemText } from "./useRpkiProblemText";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { useLinkedSection } from "@/hooks/useLinkedSection";
import { RPKI_TABS } from "@/lib/query-tabs";

/** Labels of the shown timers, whose values carry the unit; the inputs use RPKI_TIMER_LABELS. */
const TIMER_LABELS: Record<RpkiTimerKey, "settings.expireInterval" | "settings.pollingPeriod" | "settings.retryInterval"> = {
  expire_interval: "settings.expireInterval",
  polling_period: "settings.pollingPeriod",
  retry_interval: "settings.retryInterval",
};

// ============================================================================
// Main Component
// ============================================================================

/**
 * A host that shows this screen for its own copy of the RPKI tree (a VRF).
 * The host owns the data, the write permission and the page header.
 */
interface RpkiScope {
  /** Sends the saves below the host's node. */
  service: RpkiWriteService;
  config: RpkiConfig;
  capabilities: RpkiCapabilities;
  canWrite: boolean;
  /** The host's words where the page's own text means the global tree. */
  text: { timersTitle: string; deleteDescription: string };
  /** Re-reads the device; ``config`` then arrives as a new prop. */
  reload: () => Promise<void>;
}

export function RpkiContent({ scope }: { scope?: RpkiScope }) {
  const t = useTranslations("rpki");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = scope ? scope.canWrite : canWrite(FeatureGroup.RPKI);
  const service: RpkiWriteService = scope?.service ?? rpkiService;
  const scopeConfig = scope?.config;
  const scoped = scope !== undefined;

  const [loadedConfig, setConfig] = useState<RpkiConfig | null>(null);
  const [loadedCapabilities, setCapabilities] = useState<RpkiCapabilities | null>(null);
  const config = scope ? scope.config : loadedConfig;
  const capabilities = scope ? scope.capabilities : loadedCapabilities;
  const pickListText = usePickListText();
  const [sshKeyNames, setSshKeyNames] = useState<string[]>([]);
  // Picker lists that failed to load (a 403 stays silent: the user may not read PKI).
  const [listErrors, setListErrors] = useState<string[]>([]);
  // A host passes its own config and capabilities; only the SSH key names load here.
  const [loading, setLoading] = useState(!scoped);
  // A re-read after a save; the page stays mounted and every write control waits.
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useLinkedSection(RPKI_TABS, { of: { section: "rpki" } });

  // Modal state. The subject stays set after close so the dialog keeps its
  // text while it animates out; modalKey remounts the modal on every open.
  const [modalKey, setModalKey] = useState(0);
  const [cacheModalOpen, setCacheModalOpen] = useState(false);
  const [editingServer, setEditingServer] = useState<RpkiCacheServer | null>(null);
  // Page confirm. The subject stays set after close so the text does not change while it animates out.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmSubject, setConfirmSubject] = useState<RpkiDeleteSubject | null>(null);

  // Settings inline-edit
  // The config the timers edit started from: the save is a diff against it, so a re-read during the
  // edit does not turn someone else's change into one of this form's.
  const [settingsOriginal, setSettingsOriginal] = useState<RpkiConfig | null>(null);
  const settingsEditing = settingsOriginal !== null;
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [timers, setTimers] = useState<RpkiTimerFields>(() => rpkiTimerFields(null));

  // ============================================================================
  // Data Loading
  // ============================================================================

  const [configLoads] = useState(() => new Loads());
  const fetchData = useCallback(async (refresh: boolean) => {
    const overtaken = configLoads.begin();
    try {
      const [configData, capData] = await Promise.all([
        rpkiService.getConfig(refresh),
        rpkiService.getCapabilities(),
      ]);
      if (overtaken()) return;
      setConfig(configData);
      setCapabilities(capData);
      setError(null);
    } catch (err) {
      if (!overtaken()) setError(caughtMessage(err, t("errors.loadConfig")));
    } finally {
      if (!overtaken()) setLoading(false);
    }
  }, [t, configLoads]);

  const [keyLoads] = useState(() => new Loads());
  // Only the cache dialog reads the key names, and only a writer opens it.
  // Permissions load after mount, so this read has its own effect.
  const loadSshKeys = useCallback(async () => {
    if (!hasWritePermission) return;
    const overtaken = keyLoads.begin();
    const { lists, errors } = await readPickLists(["pki"], pickListText);
    if (overtaken()) return;
    setSshKeyNames(lists.pki.openssh);
    setListErrors(errors);
  }, [hasWritePermission, pickListText, keyLoads]);

  useEffect(() => {
    if (!scoped) void fetchData(false);
  }, [fetchData, scoped]);

  // A host's new config is a save or its own Refresh: the key names load again with it.
  useEffect(() => {
    void loadSshKeys();
  }, [loadSshKeys, scopeConfig]);

  const retry = () => {
    setLoading(true);
    void fetchData(true);
    void loadSshKeys();
  };

  const [reloads] = useState(() => new Loads());
  const reload = async () => {
    const overtaken = reloads.begin();
    setRefreshing(true);
    await (scope ? scope.reload() : Promise.all([fetchData(true), loadSshKeys()]));
    if (!overtaken()) setRefreshing(false);
  };

  // ============================================================================
  // Derived data
  // ============================================================================

  const sourceAddressSupported = capabilities?.features.cache_source_address.supported ?? false;
  const cacheServers = config?.cache_servers ?? [];
  const cacheServerCount = cacheServers.length;
  const sshEnabledCount = cacheServers.filter((s) => s.ssh != null).length;
  const writeBusy = refreshing || settingsSaving;
  const problemText = useRpkiProblemText();

  const timerValue = (key: RpkiTimerKey) => {
    const value = config?.[key];
    if (value != null) return `${value}s`;
    const fallback = capabilities?.defaults?.[key];
    return fallback != null ? tc("defaultPlaceholder", { value: `${fallback}s` }) : "—";
  };

  // ============================================================================
  // CRUD Handlers
  // ============================================================================

  const openCache = (server: RpkiCacheServer | null) => {
    setEditingServer(server);
    setModalKey((k) => k + 1);
    setCacheModalOpen(true);
  };

  const submitCache = async (fields: RpkiCacheFields) => {
    if (editingServer) await service.updateCacheServer(editingServer, fields, capabilities);
    else await service.createCacheServer(fields, capabilities);
    await reload();
  };

  const openDelete = (kind: RpkiDeleteKind, name: string) => {
    if (!hasWritePermission) return;
    setConfirmSubject({ kind, name });
    setConfirmOpen(true);
  };

  const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;

  /** The confirm for a page delete; a refused commit keeps it open with the device error. */
  const pageConfirm = (subject: RpkiDeleteSubject): PageConfirmAction =>
    subject.kind === "all"
      ? {
          title: t("deleteAll.title"),
          description: scope ? scope.text.deleteDescription : t("deleteAll.description"),
          confirmLabel: t("deleteAll.title"),
          failedMessage: t("errors.deleteRpki"),
          destructive: true,
          run: answeredRun(() => service.deleteRpki(), t("errors.deleteRpki")),
          onSuccess: () => void reload(),
        }
      : {
          title: t("delete.title"),
          description: t.rich("delete.description", { address: subject.name, mono }),
          confirmLabel: t("delete.confirm"),
          failedMessage: t("errors.deleteCache"),
          destructive: true,
          run: answeredRun(() => service.deleteCacheServer(subject.name), t("errors.deleteCache")),
          onSuccess: () => void reload(),
        };

  // A refresh that drops the subject closes its confirm instead of offering a delete the device would refuse.
  const subjectPresent = !!config && !!confirmSubject && rpkiDeleteSubjectPresent(config, confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // ============================================================================
  // Settings Handler
  // ============================================================================

  const startSettingsEdit = () => {
    if (!config) return;
    setTimers(rpkiTimerFields(config));
    setSettingsError(null);
    setSettingsOriginal(config);
  };

  const handleSettingsSave = async () => {
    if (!settingsOriginal) return;
    const problem = rpkiTimerProblem(timers, capabilities);
    if (problem) {
      setSettingsError(problemText(problem));
      return;
    }

    setSettingsSaving(true);
    setSettingsError(null);
    try {
      await service.updateGlobalSettings(settingsOriginal, timers);
      await reload();
      setSettingsOriginal(null);
    } catch (err) {
      setSettingsError(caughtMessage(err, t("errors.saveSettings")));
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleSettingsCancel = () => {
    setSettingsOriginal(null);
    setSettingsError(null);
  };

  // ============================================================================
  // Render
  // ============================================================================

  if (loading && !config) {
    return <PaneLoading />;
  }

  if (error && !config) {
    return <PaneLoadFailed message={error} onRetry={retry} />;
  }

  const timerInput = (key: RpkiTimerKey) => {
    const fallback = capabilities?.defaults?.[key];
    return (
      <NumberField
        key={key}
        id={`rpki-${key}`}
        className="space-y-1.5"
        label={t(RPKI_TIMER_LABELS[key])}
        value={timers[key]}
        onChange={(value) => setTimers((prev) => ({ ...prev, [key]: value }))}
        range={rpkiRange(capabilities, key)}
        placeholder={fallback != null ? tc("defaultPlaceholder", { value: String(fallback) }) : undefined}
        disabled={settingsSaving}
      />
    );
  };

  return (
    <>
      <div className={scoped ? "flex flex-col" : "flex flex-col h-full"}>
        {/* Header */}
        <div className={scoped ? "pb-4 border-b border-border" : "p-6 pb-4 border-b border-border"}>
          <div className={scoped ? "flex items-center justify-end" : "flex items-center justify-between mb-4"}>
            {!scoped && (
              <div>
                <div className="flex items-center gap-2">
                  <Shield className="h-6 w-6 text-primary" />
                  <h1 className="text-2xl font-bold text-foreground">RPKI</h1>
                  {!hasWritePermission && (
                    <Badge variant="secondary" className="text-xs">{tc("readOnly")}</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground mt-1">
                  {t("header.subtitle")}
                </p>
              </div>
            )}
            <div className={scoped ? "flex items-center gap-2 mb-4 empty:hidden" : "flex items-center gap-2"}>
              {hasWritePermission && config?.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openDelete("all", "")}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("deleteAll.title")}
                </Button>
              )}
              {!scoped && (
                <Button variant="outline" size="sm" onClick={() => void reload()} disabled={refreshing}>
                  <RefreshCw className={`h-4 w-4 mr-2${refreshing ? " animate-spin" : ""}`} />
                  {tc("refresh")}
                </Button>
              )}
            </div>
          </div>

          {error && (
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}

          {listErrors.length > 0 && (
            <div className="mb-4">
              <FormErrorLine message={listErrors.join("\n")} />
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-primary/10">
                    <Server className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{cacheServerCount}</p>
                    <p className="text-xs text-muted-foreground">{t("cacheServers")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-blue-500/10">
                    <Key className="h-4 w-4 text-blue-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{sshEnabledCount}</p>
                    <p className="text-xs text-muted-foreground">{t("stats.sshEnabled")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-green-500/10">
                    <Clock className="h-4 w-4 text-green-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-sm font-mono">{timerValue("polling_period")}</p>
                    <p className="text-xs text-muted-foreground">{t("settings.pollingPeriod")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-orange-500/10">
                    <Clock className="h-4 w-4 text-orange-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-sm font-mono">{timerValue("expire_interval")}</p>
                    <p className="text-xs text-muted-foreground">{t("settings.expireInterval")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Tabs */}
        <div className={scoped ? "flex border-b border-border" : "flex border-b border-border px-6"}>
          <button
            className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors disabled:pointer-events-none disabled:opacity-50 ${
              activeTab === "cache-servers"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveTab("cache-servers")}
          >
            {t("cacheServers")}
          </button>
          <button
            className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors disabled:pointer-events-none disabled:opacity-50 ${
              activeTab === "settings"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveTab("settings")}
          >
            {t("tabs.settings")}
          </button>
        </div>

        {/* Tab Content */}
        <div className={scoped ? "pt-4" : "flex-1 overflow-auto p-6"}>
          {activeTab === "cache-servers" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  {t("servers.description")}
                </p>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => openCache(null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("servers.add")}
                  </Button>
                )}
              </div>

              {cacheServerCount === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                  <Server className="h-12 w-12 mb-4 opacity-50" />
                  <p className="text-lg font-medium">{t("servers.empty")}</p>
                  <p className="text-sm mt-1">{t("servers.emptyHint")}</p>
                  {hasWritePermission && (
                    <Button className="mt-4" onClick={() => openCache(null)} disabled={writeBusy}>
                      <Plus className="h-4 w-4 mr-2" />
                      {t("servers.add")}
                    </Button>
                  )}
                </div>
              ) : (
                <Card>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("servers.address")}</TableHead>
                        <TableHead>{tc("port")}</TableHead>
                        <TableHead>{t("servers.preference")}</TableHead>
                        {sourceAddressSupported && (
                          <TableHead>{tc("sourceAddress")}</TableHead>
                        )}
                        <TableHead>SSH</TableHead>
                        {hasWritePermission && <TableHead className="w-20" />}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {cacheServers.map((server) => (
                        <TableRow key={server.address}>
                          <TableCell className="font-mono">{server.address}</TableCell>
                          <TableCell>{server.port ?? "—"}</TableCell>
                          <TableCell>{server.preference ?? "—"}</TableCell>
                          {sourceAddressSupported && (
                            <TableCell className="font-mono">
                              {server.source_address ?? "—"}
                            </TableCell>
                          )}
                          <TableCell>
                            {server.ssh ? (
                              <Badge variant="secondary" className="font-mono text-xs">
                                {server.ssh.username ? server.ssh.username : t("servers.configured")}
                              </Badge>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                          {hasWritePermission && (
                            <TableCell>
                              <div className="flex gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() => openCache(server)}
                                  disabled={writeBusy}
                                  aria-label={tc("edit")}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive hover:text-destructive"
                                  onClick={() => openDelete("cache", server.address)}
                                  disabled={writeBusy}
                                  aria-label={tc("delete")}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Card>
              )}
            </div>
          )}

          {activeTab === "settings" && (
            <Card className="max-w-lg">
              <CardHeader className="pb-3 flex flex-row items-center justify-between">
                <CardTitle className="text-base">{scope ? scope.text.timersTitle : t("settings.globalTimers")}</CardTitle>
                {hasWritePermission && !settingsEditing && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={startSettingsEdit}
                    disabled={writeBusy}
                  >
                    <Pencil className="h-4 w-4 mr-2" />
                    {tc("edit")}
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                {settingsEditing ? (
                  <>
                    {RPKI_TIMER_KEYS.map((key) => timerInput(key))}

                    <FormErrorLine message={settingsError} />

                    <div className="flex gap-2 pt-1">
                      <Button
                        size="sm"
                        onClick={handleSettingsSave}
                        disabled={settingsSaving || refreshing}
                      >
                        {settingsSaving ? tc("saving") : tc("save")}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleSettingsCancel}
                        disabled={settingsSaving}
                      >
                        {tc("cancel")}
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3 text-sm">
                    {RPKI_TIMER_KEYS.map((key, index, all) => (
                      <div
                        key={key}
                        className={`flex justify-between items-center py-1${index < all.length - 1 ? " border-b border-border" : ""}`}
                      >
                        <span className="text-muted-foreground">{t(TIMER_LABELS[key])}</span>
                        <span className={config?.[key] != null ? "font-mono" : "font-mono text-muted-foreground"}>
                          {timerValue(key)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Modals */}
      <RpkiCacheServerModal
        key={`cache-${modalKey}`}
        open={cacheModalOpen}
        onOpenChange={setCacheModalOpen}
        onSubmit={submitCache}
        existingServer={editingServer}
        servers={cacheServers}
        capabilities={capabilities}
        sshKeyNames={sshKeyNames}
      />

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </>
  );
}
