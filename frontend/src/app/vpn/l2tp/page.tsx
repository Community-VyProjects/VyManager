"use client";

export const dynamic = 'force-dynamic';

import { useCallback, useEffect, useState, Suspense, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Lock, Plus, RefreshCw, Loader2, Pencil, Trash2, Users, Server, Network, Key } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { cn } from "@/lib/utils";
import {
  l2tpService,
  type L2TPConfigResponse,
  type L2TPCapabilities,
  type L2TPLocalUser,
  type L2TPRadiusServer,
  type L2TPClientIPPool,
  type L2TPClientIPv6Pool,
} from "@/lib/api/l2tp";
import {
  deleteProblem,
  IPSEC_X509,
  MASKED_SECRET,
  type L2TPDeleteSubject,
} from "@/lib/api/l2tp-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import {
  GeneralSettingsModal,
  LocalUserModal,
  IPPoolModal,
  IPv6PoolModal,
  IPSecSettingsModal,
  RadiusServerModal,
  RadiusSettingsModal,
  PPPOptionsModal,
  AdvancedSettingsModal,
  AuthSettingsModal,
  authModeLabels,
  ipsecModeLabels,
  logLevelLabels,
  mppeModeLabels,
} from "@/components/vpn/l2tp";

/** What a page confirm was opened for. */
type ConfirmSubject =
  | { kind: "l2tp" }
  | { kind: "ipsec" }
  | { kind: "localUser"; username: string }
  | { kind: "radiusServer"; address: string }
  | { kind: "ipPool"; name: string }
  | { kind: "ipv6Pool"; name: string };

type ModalName =
  | "general"
  | "ipsec"
  | "pppOptions"
  | "advanced"
  | "auth"
  | "radiusSettings"
  | "localUser"
  | "radiusServer"
  | "ipPool"
  | "ipv6Pool";

const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;

function L2TPPageInner() {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();
  const { canRead, canWrite, isLoading: permissionsLoading } = usePermissions();
  const hasRead = canRead(FeatureGroup.L2TP);
  const hasWrite = canWrite(FeatureGroup.L2TP);

  // `loading` covers the first load and Retry; `refreshing` covers the reload
  // after a save, so open dialogs stay mounted while it runs.
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<L2TPConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<L2TPCapabilities | null>(null);

  const tabParam = searchParams.get("tab") ?? "overview";
  const [tabChoice, setTabChoice] = useState<{ param: string; tab: string } | null>(null);
  const activeTab = tabChoice && tabChoice.param === tabParam ? tabChoice.tab : tabParam;

  // Modal state. Each open bumps the modal's key, so it mounts with the values on screen; the
  // edited row stays set after close so an Edit dialog does not turn into Add while it animates out.
  const [modalKeys, setModalKeys] = useState<Record<ModalName, number>>({
    general: 0,
    ipsec: 0,
    pppOptions: 0,
    advanced: 0,
    auth: 0,
    radiusSettings: 0,
    localUser: 0,
    radiusServer: 0,
    ipPool: 0,
    ipv6Pool: 0,
  });
  const [showGeneralModal, setShowGeneralModal] = useState(false);
  const [showIPSecModal, setShowIPSecModal] = useState(false);
  const [showPPPModal, setShowPPPModal] = useState(false);
  const [showAdvancedModal, setShowAdvancedModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showRadiusSettingsModal, setShowRadiusSettingsModal] = useState(false);

  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<L2TPLocalUser | null>(null);

  const [showRadiusServerModal, setShowRadiusServerModal] = useState(false);
  const [editingRadiusServer, setEditingRadiusServer] = useState<L2TPRadiusServer | null>(null);

  const [showIPPoolModal, setShowIPPoolModal] = useState(false);
  const [editingIPPool, setEditingIPPool] = useState<L2TPClientIPPool | null>(null);

  const [showIPv6PoolModal, setShowIPv6PoolModal] = useState(false);
  const [editingIPv6Pool, setEditingIPv6Pool] = useState<L2TPClientIPv6Pool | null>(null);

  // The subject stays set after close, so the dialog text does not change while it animates out.
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const openModal = (name: ModalName, setOpen: (open: boolean) => void) => {
    setModalKeys((keys) => ({ ...keys, [name]: keys[name] + 1 }));
    setOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  /** Read config and capabilities; state is set only after the await. */
  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [configData, capsData] = await Promise.all([
          l2tpService.getConfig(refresh),
          l2tpService.getCapabilities(),
        ]);
        setConfig(configData);
        setCapabilities(capsData);
        setError(null);
      } catch (err) {
        setError(caughtMessage(err, t("page.loadConfigFailed")));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t],
  );

  /** Re-reads the device after a save or on Refresh; the page stays on screen meanwhile. */
  const reload = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(true);
  };

  useEffect(() => {
    if (!hasRead) return;
    void loadData(false);
  }, [hasRead, loadData]);

  const onSuccess = () => void reload();

  // While permissions load, `!config` below shows the loading spinner.
  if (!hasRead && !permissionsLoading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-[calc(100vh-200px)]">
          <div className="text-center space-y-4">
            <Lock className="h-12 w-12 text-muted-foreground mx-auto" />
            <p className="text-lg font-medium">{t("page.accessDenied")}</p>
            <p className="text-sm text-muted-foreground">{t("page.noPermission")}</p>
          </div>
        </div>
      </AppLayout>
    );
  }

  if (!config) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-[calc(100vh-200px)]">
          {loading ? (
            <div className="text-center space-y-4">
              <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto" />
              <p className="text-muted-foreground">{t("page.loadingConfig")}</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              <FormErrorLine message={error} />
              <Button onClick={retry}>
                <RefreshCw className="h-4 w-4 mr-2" /> {tc("retry")}
              </Button>
            </div>
          )}
        </div>
      </AppLayout>
    );
  }

  /**
   * Sends a delete unless the lab verify would refuse it (the last user of local mode, a pool
   * another leaf names, ...); then the dialog stays open with the keyed reason.
   */
  const checkedDelete = (subject: L2TPDeleteSubject, send: () => Promise<unknown>) => () => {
    const issue = deleteProblem(config, subject);
    if (!issue) return send();
    const message = issue.problem === "poolIsDefault" || issue.problem === "poolIsNextPool"
      ? t(`ipPool.${issue.problem}`, issue.params)
      : t(`auth.${issue.problem}`);
    return Promise.reject(new Error(message));
  };

  /** The change the confirm runs, built each render from the config on screen. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const shared = { confirmLabel: tc("delete"), destructive: true, onSuccess: () => void reload() };
    switch (subject.kind) {
      case "l2tp":
        return {
          ...shared,
          title: t("page.deleteL2tp"),
          description: t("confirm.l2tp"),
          failedMessage: t("confirmFailed.l2tp"),
          run: () => l2tpService.deleteL2TP(),
        };
      case "ipsec":
        return {
          ...shared,
          title: t("page.removeIpsec"),
          description: t("confirm.ipsec"),
          confirmLabel: t("page.removeIpsec"),
          failedMessage: t("confirmFailed.ipsec"),
          run: () => l2tpService.deleteIPSecSettings(),
        };
      case "localUser":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.localUser", { name: subject.username, mono }),
          failedMessage: t("confirmFailed.localUser"),
          run: checkedDelete(subject, () => l2tpService.deleteLocalUser(subject.username)),
        };
      case "radiusServer":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.radiusServer", { address: subject.address, mono }),
          failedMessage: t("confirmFailed.radiusServer"),
          run: checkedDelete(subject, () => l2tpService.deleteRadiusServer(subject.address)),
        };
      case "ipPool":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.ipPool", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.ipPool"),
          run: checkedDelete(subject, () => l2tpService.deleteIPPool(subject.name)),
        };
      case "ipv6Pool":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.ipv6Pool", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.ipv6Pool"),
          run: checkedDelete(subject, () => l2tpService.deleteIPv6Pool(subject.name)),
        };
    }
  };

  /** The confirm's subject is still there (a reload may have dropped it). */
  const present = (subject: ConfirmSubject): boolean => {
    switch (subject.kind) {
      case "l2tp": return config.configured;
      case "ipsec": return config.ipsec_settings.configured;
      case "localUser": return config.authentication.local_users.some((user) => user.username === subject.username);
      case "radiusServer": return config.authentication.radius.servers.some((srv) => srv.address === subject.address);
      case "ipPool": return config.client_ip_pools.some((pool) => pool.name === subject.name);
      case "ipv6Pool": return config.client_ipv6_pools.some((pool) => pool.name === subject.name);
    }
  };
  const subjectPresent = confirmSubject !== null && present(confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const writeBusy = refreshing;
  const totals = config.totals;
  const ipsec = config.ipsec_settings;
  const radius = config.authentication.radius;
  // The dialogs' value labels; a value without one (a newer lab keyword) shows as stored.
  const modeLabels = authModeLabels(t);
  const ipsecLabels = ipsecModeLabels(t);
  const mppeText = mppeModeLabels(t);
  const logLevelText = logLevelLabels(t);
  const labelOf = (labels: Record<string, string>, value: string | null | undefined) =>
    value ? labels[value] ?? value : value;
  const yes = t("yes");
  const no = t("no");

  return (
    <AppLayout>
      <div className="flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-6 border-b bg-background">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-xl bg-primary/10">
                <Lock className="h-8 w-8 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold">{t("page.title")}</h1>
                  {config.configured ? (
                    <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("page.configured")}</Badge>
                  ) : (
                    <Badge variant="secondary">{tc("notConfigured")}</Badge>
                  )}
                </div>
                <p className="text-muted-foreground">{t("page.subtitle")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openConfirm({ kind: "l2tp" })}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("page.deleteL2tp")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={writeBusy}>
                <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {/* A failed reload keeps the loaded config on screen and says so. */}
          <FormErrorLine message={error} />

          {/* Stats */}
          <div className="grid grid-cols-4 gap-3 mt-4">
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-blue-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("page.localUsers")}</p>
                  <p className="font-semibold">{totals.local_users}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-purple-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("page.radiusServers")}</p>
                  <p className="font-semibold">{totals.radius_servers}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-green-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("page.ipPools")}</p>
                  <p className="font-semibold">{totals.client_ip_pools}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-cyan-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("page.ipv6Pools")}</p>
                  <p className="font-semibold">{totals.client_ipv6_pools}</p>
                </div>
              </div>
            </Card>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex-1 overflow-hidden">
          <Tabs value={activeTab} onValueChange={(tab) => setTabChoice({ param: tabParam, tab })} className="flex flex-col h-full">
            <div className="px-6 pt-4 border-b">
              <TabsList>
                <TabsTrigger value="overview">{t("page.overview")}</TabsTrigger>
                <TabsTrigger value="users">{t("page.localUsers")}</TabsTrigger>
                <TabsTrigger value="radius">{t("auth.modeRadius")}</TabsTrigger>
                <TabsTrigger value="pools">{t("page.ipPools")}</TabsTrigger>
                <TabsTrigger value="ipv6pools">{t("page.ipv6Pools")}</TabsTrigger>
                <TabsTrigger value="auth">{t("page.authentication")}</TabsTrigger>
              </TabsList>
            </div>

            <div className="flex-1 overflow-auto">
              <div className="p-6">
                {/* Overview Tab */}
                <TabsContent value="overview" className="mt-0">
                  <div className="grid grid-cols-2 gap-6">
                    {/* General Settings Card */}
                    <Card className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-medium">{t("general.title")}</h4>
                        {hasWrite && (
                          <Button variant="ghost" size="sm" onClick={() => openModal("general", setShowGeneralModal)} disabled={writeBusy}>
                            <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                          </Button>
                        )}
                      </div>
                      <div className="space-y-2 text-sm">
                        <InfoRow label={tc("description")} value={config.description} />
                        <InfoRow label={t("general.outsideAddress")} value={config.outside_address} />
                        <InfoRow label={t("general.gatewayAddress")} value={config.gateway_address} />
                        <InfoRow label={t("general.mtu")} value={config.mtu} />
                        <InfoRow label={t("general.nameServers")} value={config.name_servers.join(", ")} />
                        <InfoRow label={t("general.winsServers")} value={config.wins_servers.join(", ")} />
                        <InfoRow label={t("general.defaultPool")} value={config.default_pool} />
                        <InfoRow label={t("general.defaultIpv6Pool")} value={config.default_ipv6_pool} />
                        <InfoRow label={t("general.maxSessions")} value={config.max_concurrent_sessions} />
                        <InfoRow label={t("general.threadCount")} value={config.thread_count} />
                      </div>
                    </Card>

                    {/* IPsec Settings Card */}
                    <Card className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-medium">{t("ipsec.title")}</h4>
                        {hasWrite && (
                          <div className="flex items-center gap-1">
                            {ipsec.configured && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-destructive hover:text-destructive"
                                onClick={() => openConfirm({ kind: "ipsec" })}
                                disabled={writeBusy}
                              >
                                <Trash2 className="h-3 w-3 mr-1" /> {t("page.removeIpsec")}
                              </Button>
                            )}
                            <Button variant="ghost" size="sm" onClick={() => openModal("ipsec", setShowIPSecModal)} disabled={writeBusy}>
                              <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                            </Button>
                          </div>
                        )}
                      </div>
                      <div className="space-y-2 text-sm">
                        <InfoRow label={t("ipsec.authMode")} value={labelOf(ipsecLabels, ipsec.authentication.mode)} />
                        <InfoRow label={t("ipsec.ikeGroup")} value={ipsec.ike_group} />
                        <InfoRow label={t("ipsec.espGroup")} value={ipsec.esp_group} />
                        <InfoRow label={t("ipsec.ikeLifetime")} value={ipsec.ike_lifetime} />
                        <InfoRow label={t("ipsec.lifetime")} value={ipsec.lifetime} />
                        {ipsec.authentication.mode === IPSEC_X509 && (
                          <>
                            <InfoRow label={t("ipsec.caCertificates")} value={ipsec.authentication.x509.ca_certificates.join(", ")} />
                            <InfoRow label={t("ipsec.certificate")} value={ipsec.authentication.x509.certificate} />
                          </>
                        )}
                      </div>
                    </Card>

                    {/* PPP Options Card */}
                    <Card className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-medium">{t("ppp.title")}</h4>
                        {hasWrite && (
                          <Button variant="ghost" size="sm" onClick={() => openModal("pppOptions", setShowPPPModal)} disabled={writeBusy}>
                            <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                          </Button>
                        )}
                      </div>
                      <div className="space-y-2 text-sm">
                        <InfoRow label={t("ppp.ipv4Mode")} value={config.ppp_options.ipv4} />
                        <InfoRow label={t("ppp.ipv6Mode")} value={config.ppp_options.ipv6} />
                        <InfoRow label={t("ppp.mppe")} value={labelOf(mppeText, config.ppp_options.mppe)} />
                        <YesNoRow label={t("ppp.disableCcp")} value={config.ppp_options.disable_ccp} yes={yes} no={no} />
                        <InfoRow label={t("page.lcpEchoInterval")} value={config.ppp_options.lcp_echo_interval} />
                        <InfoRow label={t("ppp.minMtu")} value={config.ppp_options.min_mtu} />
                        <InfoRow label={t("ppp.mru")} value={config.ppp_options.mru} />
                      </div>
                    </Card>

                    {/* Advanced Settings Card */}
                    <Card className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-medium">{t("advanced.title")}</h4>
                        {hasWrite && (
                          <Button variant="ghost" size="sm" onClick={() => openModal("advanced", setShowAdvancedModal)} disabled={writeBusy}>
                            <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                          </Button>
                        )}
                      </div>
                      <div className="space-y-2 text-sm">
                        <InfoRow label={t("page.lnsHostName")} value={config.lns.host_name} />
                        <InfoRow label={t("page.lnsSharedSecret")} value={config.lns.shared_secret ? MASKED_SECRET : null} />
                        <InfoRow label={t("advanced.connLimit")} value={config.limits.connection_limit} />
                        <InfoRow label={t("advanced.burst")} value={config.limits.burst} />
                        <InfoRow label={t("timeout")} value={config.limits.timeout} />
                        <InfoRow label={t("advanced.logLevel")} value={labelOf(logLevelText, config.log.level)} />
                        <YesNoRow label={t("advanced.shaper")} value={config.shaper.enabled} yes={yes} no={no} />
                        <InfoRow label={t("advanced.fwmark")} value={config.shaper.fwmark} />
                        <YesNoRow label={t("advanced.snmpMasterAgent")} value={config.snmp.master_agent} yes={yes} no={no} />
                      </div>
                    </Card>
                  </div>
                </TabsContent>

                {/* Local Users Tab */}
                <TabsContent value="users" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("page.localUsers")}</h3>
                    {hasWrite && (
                      <Button size="sm" onClick={() => { setEditingUser(null); openModal("localUser", setShowUserModal); }} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-1" /> {tc("addUser")}
                      </Button>
                    )}
                  </div>
                  {config.authentication.local_users.length === 0 ? (
                    <EmptyState icon={Users} label={t("page.noUsers")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("username")}</TableHead>
                          <TableHead>{t("user.staticIp")}</TableHead>
                          <TableHead>{t("user.rateDownload")}</TableHead>
                          <TableHead>{t("user.rateUpload")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.authentication.local_users.map((user) => (
                          <TableRow key={user.username} className="group">
                            <TableCell className="font-medium font-mono">{user.username}</TableCell>
                            <TableCell>
                              {user.static_ip ? (
                                <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{user.static_ip}</code>
                              ) : "-"}
                            </TableCell>
                            <TableCell>{user.rate_limit.download || "-"}</TableCell>
                            <TableCell>{user.rate_limit.upload || "-"}</TableCell>
                            <TableCell>
                              {user.disabled ? (
                                <Badge variant="secondary" className="bg-red-500/10 text-red-600">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="secondary" className="bg-green-500/10 text-green-600">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <RowActions
                                  editLabel={t("editRow", { name: user.username })}
                                  deleteLabel={t("deleteRow", { name: user.username })}
                                  onEdit={() => { setEditingUser(user); openModal("localUser", setShowUserModal); }}
                                  onDelete={() => openConfirm({ kind: "localUser", username: user.username })}
                                  disabled={writeBusy}
                                />
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </TabsContent>

                {/* RADIUS Tab */}
                <TabsContent value="radius" className="mt-0">
                  <div className="mb-6">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="font-semibold">{t("radiusSettings.title")}</h3>
                      {hasWrite && (
                        <Button variant="outline" size="sm" onClick={() => openModal("radiusSettings", setShowRadiusSettingsModal)} disabled={writeBusy}>
                          <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-6">
                      <Card className="p-4 space-y-2 text-sm">
                        <h4 className="text-sm font-medium mb-2">{t("page.general")}</h4>
                        <InfoRow label={tc("sourceAddress")} value={radius.source_address} />
                        <InfoRow label={t("timeout")} value={radius.timeout} />
                        <InfoRow label={t("radiusSettings.maxTry")} value={radius.max_try} />
                        <InfoRow label={t("radiusSettings.nasIdentifier")} value={radius.nas_identifier} />
                        <InfoRow label={t("radiusSettings.nasIpAddress")} value={radius.nas_ip_address} />
                        <YesNoRow label={t("radiusSettings.preallocateVif")} value={radius.preallocate_vif} yes={yes} no={no} />
                      </Card>
                      <Card className="p-4 space-y-2 text-sm">
                        <h4 className="text-sm font-medium mb-2">{t("page.daeRateLimit")}</h4>
                        <InfoRow label={t("radiusSettings.daeServer")} value={radius.dynamic_author.server} />
                        <InfoRow label={t("radiusSettings.daePort")} value={radius.dynamic_author.port} />
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">{t("radiusSettings.rateLimiting")}</span>
                          <Badge variant={radius.rate_limit.enable ? "default" : "secondary"}>
                            {radius.rate_limit.enable ? tc("enabled") : tc("disabled")}
                          </Badge>
                        </div>
                        <InfoRow label={t("radiusSettings.interimInterval")} value={radius.accounting_interim_interval} />
                      </Card>
                    </div>
                  </div>

                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("page.radiusServers")}</h3>
                    {hasWrite && (
                      <Button size="sm" onClick={() => { setEditingRadiusServer(null); openModal("radiusServer", setShowRadiusServerModal); }} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-1" /> {tc("addServer")}
                      </Button>
                    )}
                  </div>
                  {radius.servers.length === 0 ? (
                    <EmptyState icon={Server} label={t("page.noServers")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("radiusServer.serverAddress")}</TableHead>
                          <TableHead>{t("radiusServer.authPort")}</TableHead>
                          <TableHead>{t("radiusServer.acctPort")}</TableHead>
                          <TableHead>{t("priority")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {radius.servers.map((srv) => (
                          <TableRow key={srv.address} className="group">
                            <TableCell>
                              <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{srv.address}</code>
                            </TableCell>
                            <TableCell>{srv.port || "-"}</TableCell>
                            <TableCell>{srv.acct_port || "-"}</TableCell>
                            <TableCell>{srv.priority || "-"}</TableCell>
                            <TableCell>
                              <div className="flex gap-1">
                                {srv.disabled ? (
                                  <Badge variant="secondary" className="bg-red-500/10 text-red-600">{tc("disabled")}</Badge>
                                ) : (
                                  <Badge variant="secondary" className="bg-green-500/10 text-green-600">{tc("enabled")}</Badge>
                                )}
                                {srv.backup && <Badge variant="outline">{t("page.backup")}</Badge>}
                              </div>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <RowActions
                                  editLabel={t("editRow", { name: srv.address })}
                                  deleteLabel={t("deleteRow", { name: srv.address })}
                                  onEdit={() => { setEditingRadiusServer(srv); openModal("radiusServer", setShowRadiusServerModal); }}
                                  onDelete={() => openConfirm({ kind: "radiusServer", address: srv.address })}
                                  disabled={writeBusy}
                                />
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </TabsContent>

                {/* IP Pools Tab */}
                <TabsContent value="pools" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("page.ipv4PoolsTitle")}</h3>
                    {hasWrite && (
                      <Button size="sm" onClick={() => { setEditingIPPool(null); openModal("ipPool", setShowIPPoolModal); }} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-1" /> {t("page.addPool")}
                      </Button>
                    )}
                  </div>
                  {config.client_ip_pools.length === 0 ? (
                    <EmptyState icon={Network} label={t("page.noIpv4Pools")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("ipPool.ranges")}</TableHead>
                          <TableHead>{t("ipPool.nextPool")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.client_ip_pools.map((pool) => (
                          <TableRow key={pool.name} className="group">
                            <TableCell className="font-medium font-mono">{pool.name}</TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {pool.ranges.map((r) => (
                                  <Badge key={r} variant="secondary" className="font-mono text-xs">{r}</Badge>
                                ))}
                                {pool.ranges.length === 0 && "-"}
                              </div>
                            </TableCell>
                            <TableCell>{pool.next_pool || "-"}</TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <RowActions
                                  editLabel={t("editRow", { name: pool.name })}
                                  deleteLabel={t("deleteRow", { name: pool.name })}
                                  onEdit={() => { setEditingIPPool(pool); openModal("ipPool", setShowIPPoolModal); }}
                                  onDelete={() => openConfirm({ kind: "ipPool", name: pool.name })}
                                  disabled={writeBusy}
                                />
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </TabsContent>

                {/* IPv6 Pools Tab */}
                <TabsContent value="ipv6pools" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("page.ipv6PoolsTitle")}</h3>
                    {hasWrite && (
                      <Button size="sm" onClick={() => { setEditingIPv6Pool(null); openModal("ipv6Pool", setShowIPv6PoolModal); }} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-1" /> {t("page.addPool")}
                      </Button>
                    )}
                  </div>
                  {config.client_ipv6_pools.length === 0 ? (
                    <EmptyState icon={Network} label={t("page.noIpv6Pools")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("ipv6Pool.prefixes")}</TableHead>
                          <TableHead>{t("ipv6Pool.delegatePrefixes")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.client_ipv6_pools.map((pool) => (
                          <TableRow key={pool.name} className="group">
                            <TableCell className="font-medium font-mono">{pool.name}</TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {pool.prefixes.map((p) => (
                                  <Badge key={p.prefix} variant="outline" className="text-xs font-mono">
                                    {p.mask ? t("page.prefixWithLength", { prefix: p.prefix, length: p.mask }) : p.prefix}
                                  </Badge>
                                ))}
                                {pool.prefixes.length === 0 && "-"}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {pool.delegates.map((d) => (
                                  <Badge key={d.prefix} variant="outline" className="text-xs font-mono">
                                    {d.delegation_prefix
                                      ? t("page.prefixWithLength", { prefix: d.prefix, length: d.delegation_prefix })
                                      : d.prefix}
                                  </Badge>
                                ))}
                                {pool.delegates.length === 0 && "-"}
                              </div>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <RowActions
                                  editLabel={t("editRow", { name: pool.name })}
                                  deleteLabel={t("deleteRow", { name: pool.name })}
                                  onEdit={() => { setEditingIPv6Pool(pool); openModal("ipv6Pool", setShowIPv6PoolModal); }}
                                  onDelete={() => openConfirm({ kind: "ipv6Pool", name: pool.name })}
                                  disabled={writeBusy}
                                />
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </TabsContent>

                {/* Authentication Tab */}
                <TabsContent value="auth" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("auth.title")}</h3>
                    {hasWrite && (
                      <Button size="sm" onClick={() => openModal("auth", setShowAuthModal)} disabled={writeBusy}>
                        <Pencil className="h-4 w-4 mr-1" /> {tc("edit")}
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-6">
                    <Card className="p-4 space-y-3">
                      <h4 className="text-sm font-medium">{t("auth.mode")}</h4>
                      <div className="flex items-center gap-2">
                        <Key className="h-4 w-4 text-muted-foreground" />
                        <Badge variant="outline" className="text-sm">
                          {labelOf(modeLabels, config.authentication.mode) || tc("default")}
                        </Badge>
                      </div>
                    </Card>
                    <Card className="p-4 space-y-3">
                      <h4 className="text-sm font-medium">{t("auth.protocols")}</h4>
                      <div className="flex flex-wrap gap-2">
                        {config.authentication.protocols.length > 0 ? (
                          config.authentication.protocols.map((p) => (
                            <Badge key={p} variant="outline" className="font-mono">{p}</Badge>
                          ))
                        ) : (
                          <span className="text-sm text-muted-foreground">{t("page.noProtocols")}</span>
                        )}
                      </div>
                    </Card>
                  </div>
                </TabsContent>
              </div>
            </div>
          </Tabs>
        </div>
      </div>

      {/* Modals */}
      <GeneralSettingsModal
        key={`general-${modalKeys.general}`}
        open={showGeneralModal}
        onOpenChange={setShowGeneralModal}
        onSuccess={onSuccess}
        config={config}
        capabilities={capabilities}
      />
      <IPSecSettingsModal
        key={`ipsec-${modalKeys.ipsec}`}
        open={showIPSecModal}
        onOpenChange={setShowIPSecModal}
        onSuccess={onSuccess}
        currentSettings={config.ipsec_settings}
        outsideAddress={config.outside_address}
        capabilities={capabilities}
      />
      <PPPOptionsModal
        key={`ppp-${modalKeys.pppOptions}`}
        open={showPPPModal}
        onOpenChange={setShowPPPModal}
        onSuccess={onSuccess}
        currentOptions={config.ppp_options}
        capabilities={capabilities}
      />
      <AdvancedSettingsModal
        key={`advanced-${modalKeys.advanced}`}
        open={showAdvancedModal}
        onOpenChange={setShowAdvancedModal}
        onSuccess={onSuccess}
        config={config}
        capabilities={capabilities}
      />
      <AuthSettingsModal
        key={`auth-${modalKeys.auth}`}
        open={showAuthModal}
        onOpenChange={setShowAuthModal}
        onSuccess={onSuccess}
        currentAuth={config.authentication}
        poolCount={config.client_ip_pools.length + config.client_ipv6_pools.length}
        capabilities={capabilities}
      />
      <RadiusSettingsModal
        key={`radius-${modalKeys.radiusSettings}`}
        open={showRadiusSettingsModal}
        onOpenChange={setShowRadiusSettingsModal}
        onSuccess={onSuccess}
        currentSettings={config.authentication.radius}
      />
      <LocalUserModal
        key={`user-${modalKeys.localUser}`}
        open={showUserModal}
        onOpenChange={setShowUserModal}
        onSuccess={onSuccess}
        existingUser={editingUser}
        configuredUsers={config.authentication.local_users.map((user) => user.username)}
      />
      <RadiusServerModal
        key={`server-${modalKeys.radiusServer}`}
        open={showRadiusServerModal}
        onOpenChange={setShowRadiusServerModal}
        onSuccess={onSuccess}
        existingServer={editingRadiusServer}
        configuredServers={config.authentication.radius.servers.map((srv) => srv.address)}
      />
      <IPPoolModal
        key={`pool-${modalKeys.ipPool}`}
        open={showIPPoolModal}
        onOpenChange={setShowIPPoolModal}
        onSuccess={onSuccess}
        existingPool={editingIPPool}
        pools={config.client_ip_pools}
      />
      <IPv6PoolModal
        key={`pool6-${modalKeys.ipv6Pool}`}
        open={showIPv6PoolModal}
        onOpenChange={setShowIPv6PoolModal}
        onSuccess={onSuccess}
        existingPool={editingIPv6Pool}
        poolNames={config.client_ipv6_pools.map((pool) => pool.name)}
      />
      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </AppLayout>
  );
}

function RowActions({
  editLabel,
  deleteLabel,
  onEdit,
  onDelete,
  disabled,
}: {
  editLabel: string;
  deleteLabel: string;
  onEdit: () => void;
  onDelete: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={editLabel} onClick={onEdit} disabled={disabled}>
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 text-destructive hover:text-destructive"
        aria-label={deleteLabel}
        onClick={onDelete}
        disabled={disabled}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );
}

function YesNoRow({ label, value, yes, no }: { label: string; value?: boolean; yes: string; no: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <Badge variant={value ? "default" : "secondary"}>{value ? yes : no}</Badge>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span>{value || "-"}</span>
    </div>
  );
}

function EmptyState({ icon: Icon, label }: { icon: React.ComponentType<{ className?: string }>; label: string }) {
  return (
    <div className="text-center py-12">
      <Icon className="h-12 w-12 text-muted-foreground/30 mx-auto mb-4" />
      <p className="text-muted-foreground">{label}</p>
    </div>
  );
}

export default function L2TPPage() {
  return (
    <Suspense>
      <L2TPPageInner />
    </Suspense>
  );
}
