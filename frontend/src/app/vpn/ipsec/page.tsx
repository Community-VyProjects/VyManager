"use client";

export const dynamic = 'force-dynamic';

import { useCallback, useEffect, useRef, useState, Suspense, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  Plus,
  RefreshCw,
  Loader2,
  Pencil,
  Trash2,
  Network,
  Key,
  Wifi,
  Database,
  Settings,
  Server,
  Lock,
} from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { cn } from "@/lib/utils";
import {
  ipsecService,
  type IPSecConfigResponse,
  type IPSecCapabilities,
  type IKEGroup,
  type ESPGroup,
  type SiteToSitePeer,
  type RAConnection,
  type RAPool,
  type AuthPSK,
  type AuthPPK,
  type IPSecProfile,
  type RARadiusServer,
  type IPSecStatus,
} from "@/lib/api/ipsec";
import {
  deleteProblem,
  espModes,
  ikeKeyExchanges,
  RA_DEFAULT_SERVER_MODE,
  settingsCurrent,
  type IPSecDeleteSubject,
} from "@/lib/api/ipsec-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import {
  IKEGroupModal,
  ESPGroupModal,
  SiteToSiteModal,
  RemoteAccessModal,
  PoolModal,
  AuthPSKModal,
  SettingsModal,
  ProfileModal,
  RadiusServerModal,
} from "@/components/vpn/ipsec";

/** What a page confirm was opened for. */
type ConfirmSubject =
  | { kind: "s2sPeer"; name: string }
  | { kind: "raConnection"; name: string }
  | { kind: "ikeGroup"; name: string }
  | { kind: "espGroup"; name: string }
  | { kind: "psk"; name: string }
  | { kind: "ppk"; name: string }
  | { kind: "pool"; name: string }
  | { kind: "radiusServer"; address: string }
  | { kind: "profile"; name: string }
  | { kind: "peerReset"; name: string }
  | { kind: "allPeersReset" }
  | { kind: "raReset" };

type ModalName = "ike" | "esp" | "s2s" | "ra" | "pool" | "psk" | "ppk" | "profile" | "radius" | "settings";

const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;

function IPSecPageInner() {
  const t = useTranslations("ipsec");
  const ts = useTranslations("ipsecSettings");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();
  const { canRead, canWrite, isLoading: permissionsLoading } = usePermissions();
  const hasRead = canRead(FeatureGroup.IPSEC);
  const hasWrite = canWrite(FeatureGroup.IPSEC);

  // `loading` covers the first load and Retry; `refreshing` covers the reload
  // after a save, so open dialogs stay mounted while it runs.
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<IPSecConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<IPSecCapabilities | null>(null);

  const tabParam = searchParams.get("tab") ?? "s2s";
  // A hand-picked tab holds until the link changes: any other query (or none) starts from its tab again.
  const linkKey = searchParams.toString();
  const [tabChoice, setTabChoice] = useState<{ link: string; tab: string } | null>(null);
  const activeTab = tabChoice && tabChoice.link === linkKey ? tabChoice.tab : tabParam;

  // Modal state. Each open bumps the modal's key, so it mounts with the values on screen; the
  // edited row stays set after close so an Edit dialog does not turn into Add while it animates out.
  const [modalKeys, setModalKeys] = useState<Record<ModalName, number>>({
    ike: 0, esp: 0, s2s: 0, ra: 0, pool: 0, psk: 0, ppk: 0, profile: 0, radius: 0, settings: 0,
  });
  const [showIKEModal, setShowIKEModal] = useState(false);
  const [editingIKE, setEditingIKE] = useState<IKEGroup | null>(null);
  const [showESPModal, setShowESPModal] = useState(false);
  const [editingESP, setEditingESP] = useState<ESPGroup | null>(null);
  const [showS2SModal, setShowS2SModal] = useState(false);
  const [editingS2S, setEditingS2S] = useState<SiteToSitePeer | null>(null);
  const [showRAModal, setShowRAModal] = useState(false);
  const [editingRA, setEditingRA] = useState<RAConnection | null>(null);
  const [showPoolModal, setShowPoolModal] = useState(false);
  const [editingPool, setEditingPool] = useState<RAPool | null>(null);
  const [showPSKModal, setShowPSKModal] = useState(false);
  const [editingPSK, setEditingPSK] = useState<AuthPSK | null>(null);
  const [showPPKModal, setShowPPKModal] = useState(false);
  const [editingPPK, setEditingPPK] = useState<AuthPPK | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [editingProfile, setEditingProfile] = useState<IPSecProfile | null>(null);
  const [showRadiusModal, setShowRadiusModal] = useState(false);
  const [editingRadius, setEditingRadius] = useState<RARadiusServer | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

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
          ipsecService.getConfig(refresh),
          ipsecService.getCapabilities(),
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

  // ---- Live tunnel status (operational, separate from config) ----
  const [tunnelStatus, setTunnelStatus] = useState<IPSecStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  // The success notice of the last reset, shown on the tab that holds its button.
  const [notice, setNotice] = useState<{ tab: "s2s" | "ra"; text: string } | null>(null);
  // The status re-read after a reset; cleared on unmount.
  const recheckTimer = useRef<number | null>(null);

  /** Reads the live status. State is set only after the await, so the mount effect may call it. */
  const loadStatus = useCallback(async () => {
    try {
      const status = await ipsecService.getStatus();
      setTunnelStatus(status);
      setStatusError(null);
    } catch (err) {
      // The last snapshot stays on screen; the failure shows on the site-to-site tab.
      setStatusError(caughtMessage(err, t("page.s2s.statusFailed")));
    } finally {
      setStatusLoading(false);
    }
  }, [t]);

  /** The Refresh Status button and the re-read after a reset. */
  const refreshStatus = () => {
    setStatusLoading(true);
    void loadStatus();
  };

  useEffect(() => () => {
    if (recheckTimer.current !== null) window.clearTimeout(recheckTimer.current);
  }, []);

  /** Shows a reset's notice and re-reads the live status once strongSwan had a moment to re-establish. */
  const resetDone = (tab: "s2s" | "ra", text: string, recheck: boolean) => {
    setNotice({ tab, text });
    if (!recheck) return;
    if (recheckTimer.current !== null) window.clearTimeout(recheckTimer.current);
    recheckTimer.current = window.setTimeout(() => {
      recheckTimer.current = null;
      refreshStatus();
    }, 2000);
  };

  /** Runs a reset; the notice of an earlier one goes first. */
  const resetRun = (reset: () => Promise<unknown>) => () => {
    setNotice(null);
    return reset();
  };

  /** Live tunnels belonging to a peer (names look like "<peer>-tunnel-<n>"). */
  const peerTunnels = (peerName: string) =>
    (tunnelStatus?.tunnels ?? []).filter((tunnel) => (tunnel.name ?? "").startsWith(`${peerName}-tunnel-`));

  useEffect(() => {
    if (!hasRead) return;
    void loadData(false);
    void loadStatus();
  }, [hasRead, loadData, loadStatus]);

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
   * Sends a delete unless the lab verify would refuse it (a group or pool another leaf names, the
   * last RADIUS server a connection needs); then the dialog stays open with the keyed reason.
   */
  const checkedDelete = (subject: IPSecDeleteSubject, send: () => Promise<unknown>) => () => {
    const issue = deleteProblem(config, subject);
    if (!issue) return send();
    return Promise.reject(new Error(t(`deleteProblem.${issue.problem}`, issue.params)));
  };

  /** The change the confirm runs, built each render from the config on screen. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const shared = { title: tc("delete"), confirmLabel: tc("delete"), destructive: true, onSuccess: () => void reload() };
    switch (subject.kind) {
      case "s2sPeer":
        return {
          ...shared,
          description: t.rich("confirm.s2sPeer", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.s2sPeer"),
          run: () => ipsecService.deleteS2SPeer(subject.name),
        };
      case "raConnection":
        return {
          ...shared,
          description: t.rich("confirm.raConnection", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.raConnection"),
          run: () => ipsecService.deleteRAConnection(subject.name),
        };
      case "ikeGroup":
        return {
          ...shared,
          description: t.rich("confirm.ikeGroup", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.ikeGroup"),
          run: checkedDelete(subject, () => ipsecService.deleteIKEGroup(subject.name)),
        };
      case "espGroup":
        return {
          ...shared,
          description: t.rich("confirm.espGroup", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.espGroup"),
          run: checkedDelete(subject, () => ipsecService.deleteESPGroup(subject.name)),
        };
      case "psk":
        return {
          ...shared,
          description: t.rich("confirm.psk", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.psk"),
          run: () => ipsecService.deleteAuthPSK(subject.name),
        };
      case "ppk":
        return {
          ...shared,
          description: t.rich("confirm.ppk", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.ppk"),
          run: () => ipsecService.deleteAuthPPK(subject.name),
        };
      case "pool":
        return {
          ...shared,
          description: t.rich("confirm.pool", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.pool"),
          run: checkedDelete(subject, () => ipsecService.deleteRAPool(subject.name)),
        };
      case "radiusServer":
        return {
          ...shared,
          description: t.rich("confirm.radiusServer", { address: subject.address, mono }),
          failedMessage: t("confirmFailed.radiusServer"),
          run: checkedDelete(subject, () => ipsecService.deleteRARadiusServer(subject.address)),
        };
      case "profile":
        return {
          ...shared,
          description: t.rich("confirm.profile", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.profile"),
          run: () => ipsecService.deleteProfile(subject.name),
        };
      // A reset changes the live tunnels, not the config; its Apply is the button's own label.
      case "peerReset":
        return {
          title: t("page.s2s.bounceTitle"),
          description: t.rich("confirm.peerReset", { name: subject.name, mono }),
          confirmLabel: t("page.s2s.bounce"),
          failedMessage: t("page.bouncePeerFailed"),
          run: resetRun(() => ipsecService.resetPeer(subject.name)),
          onSuccess: () => resetDone("s2s", t("page.bouncedPeer", { name: subject.name }), true),
        };
      case "allPeersReset":
        return {
          title: t("page.s2s.resetAllTitle"),
          description: t("confirm.allPeersReset"),
          confirmLabel: t("page.s2s.resetAll"),
          failedMessage: t("page.bouncePeersFailed"),
          run: resetRun(() => ipsecService.resetAllPeers()),
          onSuccess: () => resetDone("s2s", t("page.bouncedAll"), true),
        };
      case "raReset":
        return {
          title: t("page.ra.resetSessionsTitle"),
          description: t("confirm.raReset"),
          confirmLabel: t("page.ra.resetSessions"),
          failedMessage: t("page.resetSessionsFailed"),
          run: resetRun(() => ipsecService.resetRemoteAccess()),
          onSuccess: () => resetDone("ra", t("page.resetRaDone"), false),
        };
    }
  };

  const radiusServers = config.remote_access.radius.servers ?? [];

  /** The confirm's subject is still there (a reload may have dropped it). */
  const present = (subject: ConfirmSubject): boolean => {
    switch (subject.kind) {
      case "s2sPeer": return config.site_to_site_peers.some((peer) => peer.name === subject.name);
      case "raConnection": return config.remote_access.connections.some((conn) => conn.name === subject.name);
      case "ikeGroup": return config.ike_groups.some((group) => group.name === subject.name);
      case "espGroup": return config.esp_groups.some((group) => group.name === subject.name);
      case "psk": return config.authentication.psk.some((psk) => psk.name === subject.name);
      case "ppk": return config.authentication.ppk.some((ppk) => ppk.name === subject.name);
      case "pool": return config.remote_access.pools.some((pool) => pool.name === subject.name);
      case "radiusServer": return radiusServers.some((srv) => srv.address === subject.address);
      case "profile": return config.profiles.some((profile) => profile.name === subject.name);
      case "peerReset": return config.site_to_site_peers.some((peer) => peer.name === subject.name);
      case "allPeersReset": return config.site_to_site_peers.length > 0;
      case "raReset": return config.remote_access.connections.length > 0;
    }
  };
  const subjectPresent = confirmSubject !== null && present(confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const writeBusy = refreshing;
  const totals = config.totals;
  const ikeGroupNames = config.ike_groups.map((group) => group.name);
  const ikeKeyExchange = ikeKeyExchanges(config.ike_groups);
  const espGroupNames = config.esp_groups.map((group) => group.name);
  const ppkIds = config.authentication.ppk.flatMap((ppk) => ppk.identities ?? []);
  const rangeSupported = !!capabilities?.features.pool_range.supported;
  const retransmissionSupported = !!capabilities?.features.retransmission_options.supported;
  const yes = t("page.settings.yes");
  const no = t("page.settings.no");

  const noticeLine = (tab: "s2s" | "ra") => notice?.tab === tab && (
    <div role="status" className="mb-4 rounded-md border border-green-500/30 bg-green-500/10 px-3 py-2 text-sm text-green-700 dark:text-green-400">
      {notice.text}
    </div>
  );

  return (
    <AppLayout>
      <div className="flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-6 border-b bg-background">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-xl bg-primary/10">
                <Shield className="h-8 w-8 text-primary" />
              </div>
              <div>
                <h1 className="text-2xl font-bold">{t("page.title")}</h1>
                <p className="text-muted-foreground">{t("page.subtitle")}</p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => void reload()} disabled={refreshing}>
              <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
              {tc("refresh")}
            </Button>
          </div>
          {error && <div className="mt-3"><FormErrorLine message={error} /></div>}

          {/* Stats */}
          <div className="grid grid-cols-6 gap-3 mt-4">
            <StatCard icon={Network} color="text-blue-500" label={t("page.stats.s2sPeers")} value={totals?.site_to_site_peers} />
            <StatCard icon={Wifi} color="text-green-500" label={t("page.stats.raConns")} value={totals?.remote_access_connections} />
            <StatCard icon={Shield} color="text-purple-500" label={t("page.ikeGroups")} value={totals?.ike_groups} />
            <StatCard icon={Lock} color="text-amber-500" label={t("page.espGroups")} value={totals?.esp_groups} />
            <StatCard icon={Database} color="text-cyan-500" label={t("page.pools")} value={totals?.remote_access_pools} />
            <StatCard icon={Settings} color="text-gray-500" label={t("page.profiles")} value={totals?.profiles} />
          </div>
        </div>

        {/* Tabs */}
        <div className="flex-1 overflow-hidden">
          <Tabs
            value={activeTab}
            onValueChange={(tab) => setTabChoice({ link: linkKey, tab })}
            className="flex flex-col h-full"
          >
            <div className="px-6 pt-4 border-b">
              <TabsList>
                <TabsTrigger value="s2s">{t("page.tabs.siteToSite")}</TabsTrigger>
                <TabsTrigger value="ra">{t("page.tabs.remoteAccess")}</TabsTrigger>
                <TabsTrigger value="ike">{t("page.ikeGroups")}</TabsTrigger>
                <TabsTrigger value="esp">{t("page.espGroups")}</TabsTrigger>
                <TabsTrigger value="auth">{t("page.tabs.authentication")}</TabsTrigger>
                <TabsTrigger value="pools">{t("page.pools")}</TabsTrigger>
                <TabsTrigger value="settings">{t("page.tabs.settings")}</TabsTrigger>
              </TabsList>
            </div>

            <ScrollArea className="flex-1 min-h-0">
              <div className="p-6">
                {/* Site-to-Site Tab */}
                <TabsContent value="s2s" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("page.s2s.title")}</h3>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" onClick={refreshStatus} disabled={statusLoading}>
                        <RefreshCw className={cn("h-4 w-4 mr-1", statusLoading && "animate-spin")} /> {t("page.s2s.refreshStatus")}
                      </Button>
                      {hasWrite && config.site_to_site_peers.length > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openConfirm({ kind: "allPeersReset" })}
                          disabled={writeBusy}
                          title={t("page.s2s.resetAllTitle")}
                        >
                          <Lock className="h-4 w-4 mr-1" />
                          {t("page.s2s.resetAll")}
                        </Button>
                      )}
                      {hasWrite && (
                        <Button size="sm" disabled={writeBusy} onClick={() => { setEditingS2S(null); openModal("s2s", setShowS2SModal); }}>
                          <Plus className="h-4 w-4 mr-1" /> {t("page.s2s.addPeer")}
                        </Button>
                      )}
                    </div>
                  </div>
                  {noticeLine("s2s")}
                  {statusError && <div className="mb-4"><FormErrorLine message={statusError} /></div>}
                  {config.site_to_site_peers.length === 0 ? (
                    <EmptyState icon={Network} label={t("page.s2s.empty")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("page.s2s.peer")}</TableHead>
                          <TableHead>{t("page.s2s.remoteAddress")}</TableHead>
                          <TableHead>{t("page.ikeGroup")}</TableHead>
                          <TableHead>{t("page.espGroup")}</TableHead>
                          <TableHead>{t("page.s2s.vti")}</TableHead>
                          <TableHead>{t("page.s2s.tunnels")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.site_to_site_peers.map((peer) => {
                          const live = peerTunnels(peer.name);
                          const up = live.filter((tunnel) => (tunnel.state ?? "").toLowerCase() === "up").length;
                          const allUp = up === live.length;
                          return (
                            <TableRow key={peer.name} className="group">
                              <TableCell>
                                <div>
                                  <span className="font-medium">{peer.name}</span>
                                  {peer.description && <p className="text-xs text-muted-foreground">{peer.description}</p>}
                                </div>
                              </TableCell>
                              <TableCell>
                                <code className="text-xs bg-muted px-1.5 py-0.5 rounded">
                                  {(peer.remote_address || []).join(", ") || t("page.na")}
                                </code>
                              </TableCell>
                              <TableCell>{peer.ike_group || "-"}</TableCell>
                              <TableCell>{peer.default_esp_group || "-"}</TableCell>
                              <TableCell>
                                {peer.vti?.bind ? (
                                  <Badge variant="secondary" className="font-mono text-xs">{peer.vti.bind}</Badge>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </TableCell>
                              <TableCell><Badge variant="outline">{peer.tunnels.length}</Badge></TableCell>
                              <TableCell>
                                <div className="flex flex-col gap-1">
                                  {peer.disabled ? (
                                    <Badge variant="secondary" className="bg-red-500/10 text-red-600 w-fit">{tc("disabled")}</Badge>
                                  ) : (
                                    <Badge variant="secondary" className="bg-green-500/10 text-green-600 w-fit">{tc("enabled")}</Badge>
                                  )}
                                  {live.length > 0 && (
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        "text-xs w-fit gap-1",
                                        allUp ? "border-green-500/30 text-green-600" : "border-amber-500/30 text-amber-600",
                                      )}
                                      title={t("page.s2s.liveStatus")}
                                    >
                                      <span className={cn("inline-block h-1.5 w-1.5 rounded-full", allUp ? "bg-green-500" : "bg-amber-500")} />
                                      {t("page.s2s.tunnelsUp", { up, total: live.length })}
                                    </Badge>
                                  )}
                                </div>
                              </TableCell>
                              {hasWrite && (
                                <TableCell className="text-right">
                                  <RowActions
                                    editLabel={t("page.editRow", { name: peer.name })}
                                    deleteLabel={t("page.deleteRow", { name: peer.name })}
                                    onEdit={() => { setEditingS2S(peer); openModal("s2s", setShowS2SModal); }}
                                    onDelete={() => openConfirm({ kind: "s2sPeer", name: peer.name })}
                                    disabled={writeBusy}
                                  >
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8"
                                      disabled={writeBusy}
                                      onClick={() => openConfirm({ kind: "peerReset", name: peer.name })}
                                      title={t("page.s2s.bounceTitle")}
                                      aria-label={t("page.s2s.bounceRow", { name: peer.name })}
                                    >
                                      <RefreshCw className="h-4 w-4" />
                                    </Button>
                                  </RowActions>
                                </TableCell>
                              )}
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </TabsContent>

                {/* Remote Access Tab */}
                <TabsContent value="ra" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("page.ra.title")}</h3>
                    <div className="flex items-center gap-2">
                      {hasWrite && config.remote_access.connections.length > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openConfirm({ kind: "raReset" })}
                          disabled={writeBusy}
                          title={t("page.ra.resetSessionsTitle")}
                        >
                          <RefreshCw className="h-4 w-4 mr-1" />
                          {t("page.ra.resetSessions")}
                        </Button>
                      )}
                      {hasWrite && (
                        <Button size="sm" disabled={writeBusy} onClick={() => { setEditingRA(null); openModal("ra", setShowRAModal); }}>
                          <Plus className="h-4 w-4 mr-1" /> {t("page.ra.addConnection")}
                        </Button>
                      )}
                    </div>
                  </div>
                  {noticeLine("ra")}
                  {config.remote_access.connections.length === 0 ? (
                    <EmptyState icon={Wifi} label={t("page.ra.empty")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("page.types.connection")}</TableHead>
                          <TableHead>{t("page.ra.localAddress")}</TableHead>
                          <TableHead>{t("page.ikeGroup")}</TableHead>
                          <TableHead>{t("page.espGroup")}</TableHead>
                          <TableHead>{t("page.pools")}</TableHead>
                          <TableHead>{t("page.ra.auth")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.remote_access.connections.map((conn) => (
                          <TableRow key={conn.name} className="group">
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <span className="font-medium">{conn.name}</span>
                                {conn.disabled && <Badge variant="secondary" className="text-xs bg-red-500/10 text-red-600">{tc("disabled")}</Badge>}
                              </div>
                              {conn.description && <p className="text-xs text-muted-foreground">{conn.description}</p>}
                            </TableCell>
                            <TableCell><code className="text-xs bg-muted px-1.5 py-0.5 rounded">{conn.local_address || "-"}</code></TableCell>
                            <TableCell>{conn.ike_group || "-"}</TableCell>
                            <TableCell>{conn.esp_group || "-"}</TableCell>
                            <TableCell>{(conn.pools || []).join(", ") || "-"}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-xs">{conn.auth_server_mode || RA_DEFAULT_SERVER_MODE}</Badge>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <RowActions
                                  editLabel={t("page.editRow", { name: conn.name })}
                                  deleteLabel={t("page.deleteRow", { name: conn.name })}
                                  onEdit={() => { setEditingRA(conn); openModal("ra", setShowRAModal); }}
                                  onDelete={() => openConfirm({ kind: "raConnection", name: conn.name })}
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

                {/* IKE Groups Tab */}
                <TabsContent value="ike" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("page.ikeGroups")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingIKE(null); openModal("ike", setShowIKEModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {t("page.ike.add")}
                      </Button>
                    )}
                  </div>
                  {config.ike_groups.length === 0 ? (
                    <EmptyState icon={Shield} label={t("page.ike.empty")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("page.ike.keyExchange")}</TableHead>
                          <TableHead>{t("page.lifetime")}</TableHead>
                          <TableHead>{t("page.ike.dpd")}</TableHead>
                          <TableHead>{ts("shared.proposals")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.ike_groups.map((g) => (
                          <TableRow key={g.name} className="group">
                            <TableCell className="font-medium">{g.name}</TableCell>
                            <TableCell>{g.key_exchange ? <Badge variant="outline">{g.key_exchange}</Badge> : "-"}</TableCell>
                            <TableCell>{g.lifetime ? t("page.seconds", { value: g.lifetime }) : "-"}</TableCell>
                            <TableCell>{g.dpd_action || "-"}</TableCell>
                            <TableCell>{g.proposals.length}</TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <RowActions
                                  editLabel={t("page.editRow", { name: g.name })}
                                  deleteLabel={t("page.deleteRow", { name: g.name })}
                                  onEdit={() => { setEditingIKE(g); openModal("ike", setShowIKEModal); }}
                                  onDelete={() => openConfirm({ kind: "ikeGroup", name: g.name })}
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

                {/* ESP Groups Tab */}
                <TabsContent value="esp" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("page.espGroups")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingESP(null); openModal("esp", setShowESPModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {t("page.esp.add")}
                      </Button>
                    )}
                  </div>
                  {config.esp_groups.length === 0 ? (
                    <EmptyState icon={Lock} label={t("page.esp.empty")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{ts("shared.mode")}</TableHead>
                          <TableHead>{t("page.esp.pfs")}</TableHead>
                          <TableHead>{t("page.lifetime")}</TableHead>
                          <TableHead>{ts("shared.proposals")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.esp_groups.map((g) => (
                          <TableRow key={g.name} className="group">
                            <TableCell className="font-medium">{g.name}</TableCell>
                            <TableCell>{g.mode || "-"}</TableCell>
                            <TableCell>{g.pfs || "-"}</TableCell>
                            <TableCell>{g.lifetime ? t("page.seconds", { value: g.lifetime }) : "-"}</TableCell>
                            <TableCell>{g.proposals.length}</TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <RowActions
                                  editLabel={t("page.editRow", { name: g.name })}
                                  deleteLabel={t("page.deleteRow", { name: g.name })}
                                  onEdit={() => { setEditingESP(g); openModal("esp", setShowESPModal); }}
                                  onDelete={() => openConfirm({ kind: "espGroup", name: g.name })}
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
                    <h3 className="font-semibold">{t("page.psk.title")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingPSK(null); openModal("psk", setShowPSKModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {t("page.psk.add")}
                      </Button>
                    )}
                  </div>
                  {config.authentication.psk.length === 0 ? (
                    <EmptyState icon={Key} label={t("page.psk.empty")} />
                  ) : (
                    <AuthKeyTable
                      keys={config.authentication.psk}
                      hasWrite={hasWrite}
                      disabled={writeBusy}
                      onEdit={(psk) => { setEditingPSK(psk); openModal("psk", setShowPSKModal); }}
                      onDelete={(name) => openConfirm({ kind: "psk", name })}
                    />
                  )}
                  {capabilities?.features.ipsec.ppk && (
                    <div className="mt-8">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="font-semibold">{t("page.ppk.title")}</h3>
                        {hasWrite && (
                          <Button size="sm" disabled={writeBusy} onClick={() => { setEditingPPK(null); openModal("ppk", setShowPPKModal); }}>
                            <Plus className="h-4 w-4 mr-1" /> {t("page.ppk.add")}
                          </Button>
                        )}
                      </div>
                      {config.authentication.ppk.length === 0 ? (
                        <EmptyState icon={Key} label={t("page.ppk.empty")} />
                      ) : (
                        <AuthKeyTable
                          keys={config.authentication.ppk}
                          hasWrite={hasWrite}
                          disabled={writeBusy}
                          onEdit={(ppk) => { setEditingPPK(ppk); openModal("ppk", setShowPPKModal); }}
                          onDelete={(name) => openConfirm({ kind: "ppk", name })}
                        />
                      )}
                    </div>
                  )}
                </TabsContent>

                {/* Pools Tab */}
                <TabsContent value="pools" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("page.pool.title")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingPool(null); openModal("pool", setShowPoolModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {t("page.pool.add")}
                      </Button>
                    )}
                  </div>
                  {config.remote_access.pools.length === 0 ? (
                    <EmptyState icon={Database} label={t("page.pool.empty")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("page.pool.prefix")}</TableHead>
                          {rangeSupported && <TableHead>{t("page.pool.range")}</TableHead>}
                          <TableHead>{t("page.pool.dnsServers")}</TableHead>
                          <TableHead>{t("page.pool.exclude")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.remote_access.pools.map((pool) => (
                          <TableRow key={pool.name} className="group">
                            <TableCell className="font-medium">{pool.name}</TableCell>
                            <TableCell className="font-mono text-xs">{pool.prefix || "-"}</TableCell>
                            {rangeSupported && (
                              <TableCell className="font-mono text-xs">
                                {pool.range_start || pool.range_stop
                                  ? `${pool.range_start || "?"} - ${pool.range_stop || "?"}`
                                  : "-"}
                              </TableCell>
                            )}
                            <TableCell className="font-mono text-xs">{(pool.name_servers || []).join(", ") || "-"}</TableCell>
                            <TableCell className="font-mono text-xs">{(pool.exclude || []).join(", ") || "-"}</TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <RowActions
                                  editLabel={t("page.editRow", { name: pool.name })}
                                  deleteLabel={t("page.deleteRow", { name: pool.name })}
                                  onEdit={() => { setEditingPool(pool); openModal("pool", setShowPoolModal); }}
                                  onDelete={() => openConfirm({ kind: "pool", name: pool.name })}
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

                {/* Settings Tab */}
                <TabsContent value="settings" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("page.settings.title")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => openModal("settings", setShowSettingsModal)}>
                        <Pencil className="h-4 w-4 mr-1" /> {t("page.settings.edit")}
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-6">
                    <Card className="p-4 space-y-3">
                      <h4 className="text-sm font-medium">{t("page.settings.options")}</h4>
                      <div className="space-y-2 text-sm">
                        <YesNoRow label={t("page.settings.disableRouteAutoinstall")} value={config.options.disable_route_autoinstall} yes={yes} no={no} />
                        <YesNoRow label={t("page.settings.flexvpn")} value={config.options.flexvpn} yes={yes} no={no} />
                        <YesNoRow label={t("page.settings.virtualIp")} value={config.options.virtual_ip} yes={yes} no={no} />
                        <YesNoRow label={t("page.settings.disableUniqReqIds")} value={config.disable_uniqreqids} yes={yes} no={no} />
                        <InfoRow label={t("page.settings.optionsInterface")} value={config.options.interface} />
                      </div>
                    </Card>
                    <Card className="p-4 space-y-3">
                      <h4 className="text-sm font-medium">{t("page.settings.logging")}</h4>
                      <div className="space-y-2 text-sm">
                        <InfoRow label={t("page.settings.level")} value={config.log.level} />
                        <InfoRow label={t("page.settings.subsystems")} value={(config.log.subsystems || []).join(", ")} />
                      </div>
                      {retransmissionSupported && (
                        <>
                          <h4 className="text-sm font-medium pt-2">{t("page.settings.retransmission")}</h4>
                          <div className="space-y-2 text-sm">
                            <InfoRow label={t("page.settings.attempts")} value={config.options.retransmission_attempts} />
                            <InfoRow label={t("page.settings.base")} value={config.options.retransmission_base} />
                            <InfoRow label={t("page.settings.timeout")} value={config.options.retransmission_timeout} />
                          </div>
                        </>
                      )}
                    </Card>
                    <Card className="p-4 space-y-3">
                      <h4 className="text-sm font-medium">{t("page.settings.interfaces")}</h4>
                      {config.interfaces.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {config.interfaces.map((iface) => (
                            <Badge key={iface} variant="outline" className="font-mono">{iface}</Badge>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">{t("page.settings.noInterfaces")}</p>
                      )}
                    </Card>
                    <Card className="p-4 space-y-3">
                      <h4 className="text-sm font-medium">{t("page.tabs.remoteAccess")}</h4>
                      <div className="space-y-2 text-sm">
                        <InfoRow label={t("page.settings.dhcpInterface")} value={config.remote_access.dhcp.interface} />
                        <InfoRow label={t("page.settings.dhcpServer")} value={config.remote_access.dhcp.server} />
                        <InfoRow label={t("page.settings.nasIdentifier")} value={config.remote_access.radius.nas_identifier} />
                        <InfoRow label={t("page.settings.radiusTimeout")} value={config.remote_access.radius.timeout} />
                      </div>
                    </Card>
                  </div>

                  <div className="flex items-center justify-between mt-8 mb-4">
                    <h3 className="font-semibold">{t("page.radius.title")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingRadius(null); openModal("radius", setShowRadiusModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {tc("addServer")}
                      </Button>
                    )}
                  </div>
                  {radiusServers.length === 0 ? (
                    <EmptyState icon={Server} label={t("page.radius.empty")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("radiusModal.address")}</TableHead>
                          <TableHead>{tc("port")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {radiusServers.map((server) => (
                          <TableRow key={server.address} className="group">
                            <TableCell className="font-mono">{server.address}</TableCell>
                            <TableCell>{server.port || "-"}</TableCell>
                            <TableCell>
                              <div className="flex gap-1">
                                <Badge variant={server.disabled ? "secondary" : "default"}>{server.disabled ? tc("disabled") : tc("enabled")}</Badge>
                                {server.disable_accounting && <Badge variant="outline">{t("radiusModal.disableAccounting")}</Badge>}
                              </div>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <RowActions
                                  editLabel={t("page.editRow", { name: server.address })}
                                  deleteLabel={t("page.deleteRow", { name: server.address })}
                                  onEdit={() => { setEditingRadius(server); openModal("radius", setShowRadiusModal); }}
                                  onDelete={() => openConfirm({ kind: "radiusServer", address: server.address })}
                                  disabled={writeBusy}
                                />
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}

                  <div className="flex items-center justify-between mt-8 mb-4">
                    <h3 className="font-semibold">{t("page.profiles")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingProfile(null); openModal("profile", setShowProfileModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {t("page.profile.add")}
                      </Button>
                    )}
                  </div>
                  {config.profiles.length === 0 ? (
                    <EmptyState icon={Settings} label={t("page.profile.empty")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("page.ikeGroup")}</TableHead>
                          <TableHead>{t("page.espGroup")}</TableHead>
                          <TableHead>{t("profileModal.bindTunnels")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.profiles.map((profile) => (
                          <TableRow key={profile.name} className="group">
                            <TableCell className="font-medium">
                              <div className="flex items-center gap-2">
                                {profile.name}
                                {profile.disabled && <Badge variant="secondary" className="text-xs bg-red-500/10 text-red-600">{tc("disabled")}</Badge>}
                              </div>
                            </TableCell>
                            <TableCell>{profile.ike_group || "-"}</TableCell>
                            <TableCell>{profile.esp_group || "-"}</TableCell>
                            <TableCell className="font-mono text-xs">{(profile.bind_tunnels || []).join(", ") || "-"}</TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <RowActions
                                  editLabel={t("page.editRow", { name: profile.name })}
                                  deleteLabel={t("page.deleteRow", { name: profile.name })}
                                  onEdit={() => { setEditingProfile(profile); openModal("profile", setShowProfileModal); }}
                                  onDelete={() => openConfirm({ kind: "profile", name: profile.name })}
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
              </div>
            </ScrollArea>
          </Tabs>
        </div>
      </div>

      {/* Modals */}
      <IKEGroupModal
        key={`ike-${modalKeys.ike}`}
        open={showIKEModal}
        onOpenChange={setShowIKEModal}
        onSuccess={onSuccess}
        capabilities={capabilities}
        existingGroup={editingIKE}
        groupNames={ikeGroupNames}
        users={{ peers: config.site_to_site_peers, connections: config.remote_access.connections }}
      />
      <ESPGroupModal
        key={`esp-${modalKeys.esp}`}
        open={showESPModal}
        onOpenChange={setShowESPModal}
        onSuccess={onSuccess}
        capabilities={capabilities}
        existingGroup={editingESP}
        groupNames={espGroupNames}
        peers={config.site_to_site_peers}
      />
      <SiteToSiteModal
        key={`s2s-${modalKeys.s2s}`}
        open={showS2SModal}
        onOpenChange={setShowS2SModal}
        onSuccess={onSuccess}
        capabilities={capabilities}
        ikeGroups={ikeGroupNames}
        espGroups={espGroupNames}
        ppkIds={ppkIds}
        existingPeer={editingS2S}
        context={{
          peers: config.site_to_site_peers.map((peer) => peer.name),
          ikeKeyExchange,
          espMode: espModes(config.esp_groups),
        }}
      />
      <RemoteAccessModal
        key={`ra-${modalKeys.ra}`}
        open={showRAModal}
        onOpenChange={setShowRAModal}
        onSuccess={onSuccess}
        capabilities={capabilities}
        ikeGroups={ikeGroupNames}
        espGroups={espGroupNames}
        poolNames={config.remote_access.pools.map((pool) => pool.name)}
        ppkIds={ppkIds}
        existingConnection={editingRA}
        context={{
          connections: config.remote_access.connections.map((conn) => conn.name),
          dhcpServer: config.remote_access.dhcp.server,
          radiusServers: radiusServers.length,
          ikeKeyExchange,
        }}
      />
      <PoolModal
        key={`pool-${modalKeys.pool}`}
        open={showPoolModal}
        onOpenChange={setShowPoolModal}
        onSuccess={onSuccess}
        capabilities={capabilities}
        existingPool={editingPool}
        poolNames={config.remote_access.pools.map((pool) => pool.name)}
      />
      <AuthPSKModal
        key={`psk-${modalKeys.psk}`}
        kind="psk"
        open={showPSKModal}
        onOpenChange={setShowPSKModal}
        onSuccess={onSuccess}
        capabilities={capabilities}
        existingKey={editingPSK}
        keys={config.authentication.psk}
      />
      <AuthPSKModal
        key={`ppk-${modalKeys.ppk}`}
        kind="ppk"
        open={showPPKModal}
        onOpenChange={setShowPPKModal}
        onSuccess={onSuccess}
        capabilities={capabilities}
        existingKey={editingPPK}
        keys={config.authentication.ppk}
      />
      <ProfileModal
        key={`profile-${modalKeys.profile}`}
        open={showProfileModal}
        onOpenChange={setShowProfileModal}
        onSuccess={onSuccess}
        capabilities={capabilities}
        ikeGroups={ikeGroupNames}
        espGroups={espGroupNames}
        existingProfile={editingProfile}
        profileNames={config.profiles.map((profile) => profile.name)}
      />
      <RadiusServerModal
        key={`radius-${modalKeys.radius}`}
        open={showRadiusModal}
        onOpenChange={setShowRadiusModal}
        onSuccess={onSuccess}
        existingServer={editingRadius}
        configuredServers={radiusServers.map((srv) => srv.address)}
      />
      <SettingsModal
        key={`settings-${modalKeys.settings}`}
        open={showSettingsModal}
        onOpenChange={setShowSettingsModal}
        onSuccess={onSuccess}
        capabilities={capabilities}
        current={settingsCurrent(config)}
        connections={config.remote_access.connections}
      />
      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </AppLayout>
  );
}

function StatCard({
  icon: Icon,
  color,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  color: string;
  label: string;
  value: number | undefined;
}) {
  return (
    <Card className="p-3">
      <div className="flex items-center gap-2">
        <Icon className={cn("h-4 w-4", color)} />
        <div>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="font-semibold">{value ?? 0}</p>
        </div>
      </div>
    </Card>
  );
}

/** The PSK and PPK tables: the secret is never shown. */
function AuthKeyTable<K extends AuthPPK | AuthPSK>({
  keys,
  hasWrite,
  disabled,
  onEdit,
  onDelete,
}: {
  keys: K[];
  hasWrite: boolean;
  disabled: boolean;
  onEdit: (key: K) => void;
  onDelete: (name: string) => void;
}) {
  const t = useTranslations("ipsec");
  const tc = useTranslations("common");
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{tc("name")}</TableHead>
          <TableHead>{t("page.psk.identities")}</TableHead>
          <TableHead>{t("page.psk.type")}</TableHead>
          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {keys.map((key) => (
          <TableRow key={key.name} className="group">
            <TableCell className="font-medium">{key.name}</TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {(key.identities || []).map((id) => (
                  <Badge key={id} variant="outline" className="text-xs font-mono">{id}</Badge>
                ))}
              </div>
            </TableCell>
            <TableCell>{key.secret_type || "-"}</TableCell>
            {hasWrite && (
              <TableCell className="text-right">
                <RowActions
                  editLabel={t("page.editRow", { name: key.name })}
                  deleteLabel={t("page.deleteRow", { name: key.name })}
                  onEdit={() => onEdit(key)}
                  onDelete={() => onDelete(key.name)}
                  disabled={disabled}
                />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function RowActions({
  editLabel,
  deleteLabel,
  onEdit,
  onDelete,
  disabled,
  children,
}: {
  editLabel: string;
  deleteLabel: string;
  onEdit: () => void;
  onDelete: () => void;
  disabled: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
      {children}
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
      <span className="font-mono">{value || "-"}</span>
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

export default function IPSecPage() {
  return (
    <Suspense>
      <IPSecPageInner />
    </Suspense>
  );
}
