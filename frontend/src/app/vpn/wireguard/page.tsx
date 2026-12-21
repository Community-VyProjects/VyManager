"use client";

import { useState, useEffect, useCallback, useRef, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ClickableClient } from "@/components/ui/clickable-items";
import { cn } from "@/lib/utils";
import {
  Shield,
  Plus,
  RefreshCw,
  Loader2,
  AlertCircle,
  Network,
  Key,
  Users,
  Globe,
  Trash2,
  Pencil,
  Copy,
  Check,
  QrCode,
  Wand2,
  Upload,
  CheckCircle2,
  XCircle,
  ArrowDownUp,
  Lock,
  Search,
} from "lucide-react";
import {
  wireguardService,
  type WireGuardInterface,
  type WireGuardPeer,
  type WireGuardCapabilities,
  type WireGuardConfigResponse,
  type InterfaceStatusResponse,
  getConnectionStatus,
} from "@/lib/api/wireguard";
import { peerDeleteProblem } from "@/lib/api/wireguard-save-ops";

// Helper function to format handshake time in a human-readable format
function formatHandshakeTime(
  seconds: number,
  t: ReturnType<typeof useTranslations<"wireguard">>
): string {
  if (seconds < 60) {
    return t("page.handshake.seconds", { count: seconds });
  } else if (seconds < 3600) {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    if (remainingSeconds === 0) {
      return t("page.handshake.minutes", { count: minutes });
    }
    return t("page.handshake.minutesSeconds", { minutes, seconds: remainingSeconds });
  } else {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (minutes === 0) {
      return t("page.handshake.hours", { count: hours });
    }
    return t("page.handshake.hoursMinutes", { hours, minutes });
  }
}

// Import modals
import { caughtMessage } from "@/lib/api-error";
import { copyText } from "@/lib/clipboard";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { InterfaceModal } from "@/components/vpn/InterfaceModal";
import { PeerModal } from "@/components/vpn/PeerModal";
import { GenerateClientConfigModal } from "@/components/vpn/GenerateClientConfigModal";
import { QuickSetupWizard } from "@/components/vpn/QuickSetupWizard";
import { ImportConfigModal } from "@/components/vpn/ImportConfigModal";
import { useWireGuardProblemText } from "@/components/vpn/wireguard-problem";

/** What a page confirm was opened for. */
type ConfirmSubject =
  | { kind: "interface"; name: string }
  | { kind: "peer"; interface: string; name: string };

const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;

export default function WireGuardPage() {
  const t = useTranslations("wireguard");
  const tc = useTranslations("common");
  const locale = useLocale();
  const problemText = useWireGuardProblemText();
  const { canRead, canWrite, isLoading: permissionsLoading } = usePermissions();
  const hasRead = canRead(FeatureGroup.WIREGUARD);
  const hasWrite = canWrite(FeatureGroup.WIREGUARD);
  // State
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<WireGuardConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<WireGuardCapabilities | null>(null);

  // Selection
  const [selectedInterface, setSelectedInterface] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Public key cache
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [loadingPublicKey, setLoadingPublicKey] = useState(false);
  const [publicKeyError, setPublicKeyError] = useState<string | null>(null);

  // Interface status (runtime data)
  const [interfaceStatus, setInterfaceStatus] = useState<InterfaceStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Modal states. The edited subject stays set after close, so an Edit dialog
  // does not turn into Add while it animates out; every open bumps `modalKey`,
  // which remounts the dialog with a fresh form.
  const [modalKey, setModalKey] = useState(0);
  const [interfaceModalOpen, setInterfaceModalOpen] = useState(false);
  const [editingInterface, setEditingInterface] = useState<WireGuardInterface | null>(null);
  const [peerModalOpen, setPeerModalOpen] = useState(false);
  const [editingPeer, setEditingPeer] = useState<WireGuardPeer | null>(null);
  const [showClientConfig, setShowClientConfig] = useState(false);
  const [showQuickSetup, setShowQuickSetup] = useState(false);

  const [showImportConfig, setShowImportConfig] = useState(false);

  const openInterfaceModal = (existing: WireGuardInterface | null) => {
    setModalKey((k) => k + 1);
    setEditingInterface(existing);
    setInterfaceModalOpen(true);
  };
  const openPeerModal = (existing: WireGuardPeer | null) => {
    setModalKey((k) => k + 1);
    setEditingPeer(existing);
    setPeerModalOpen(true);
  };
  const openTool = (open: (value: boolean) => void) => {
    setModalKey((k) => k + 1);
    open(true);
  };

  // The subject stays set after close, so the dialog text does not change while it animates out.
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  // Copy state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);


  const fetchConfig = useCallback(async (refresh: boolean = false) => {
    try {
      setLoading(true);
      setError(null);
      const [configData, capsData] = await Promise.all([
        wireguardService.getConfig(refresh),
        wireguardService.getCapabilities(),
      ]);
      setConfig(configData);
      setCapabilities(capsData);

      // Auto-select first interface if none selected
      if (configData.interfaces.length > 0) {
        setSelectedInterface((prev) => prev ?? configData.interfaces[0].name);
      }
    } catch (err) {
      setError(caughtMessage(err, t("page.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (hasRead) fetchConfig();
  }, [fetchConfig, hasRead]);

  // Fetch the public key of the selected interface, again after every reload
  // (an edit may have set a new private key). Only the latest request applies.
  // A newly selected interface drops the previous one's key before its own
  // request, so no dialog sees the wrong interface's key while it loads.
  const publicKeyOwner = useRef<string | null>(null);
  useEffect(() => {
    if (publicKeyOwner.current !== selectedInterface) {
      publicKeyOwner.current = selectedInterface;
      setPublicKey(null);
    }
    if (!selectedInterface) {
      setPublicKeyError(null);
      setLoadingPublicKey(false);
      return;
    }
    let cancelled = false;
    setLoadingPublicKey(true);
    setPublicKeyError(null);
    wireguardService
      .getInterfacePublicKey(selectedInterface)
      .then((result) => {
        if (!cancelled) setPublicKey(result?.public_key || null);
      })
      .catch((err) => {
        if (cancelled) return;
        setPublicKey(null);
        setPublicKeyError(caughtMessage(err, t("page.unableToRetrievePublicKey")));
      })
      .finally(() => {
        if (!cancelled) setLoadingPublicKey(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedInterface, config, t]);

  // Fetch interface status (handshake times, transfer). A reply for an
  // interface that is no longer selected, or for an older request, is dropped.
  const statusRequest = useRef(0);
  const fetchStatus = useCallback(async () => {
    const request = ++statusRequest.current;
    if (!selectedInterface) {
      setInterfaceStatus(null);
      setStatusError(null);
      setLoadingStatus(false);
      return;
    }

    setLoadingStatus(true);
    setStatusError(null);
    try {
      const result = await wireguardService.getInterfaceStatus(selectedInterface);
      if (request !== statusRequest.current) return;
      setInterfaceStatus(result);
    } catch (err) {
      if (request !== statusRequest.current) return;
      setInterfaceStatus(null);
      setStatusError(caughtMessage(err, t("page.statusLoadFailed")));
    } finally {
      if (request === statusRequest.current) setLoadingStatus(false);
    }
  }, [selectedInterface, t]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  // Helper to get peer status by public key
  const getPeerStatus = (peer: WireGuardPeer) => {
    if (!interfaceStatus || !peer.public_key) return null;
    return interfaceStatus.peers[peer.public_key] || null;
  };

  // Get currently selected interface
  const currentInterface = config?.interfaces.find(
    (iface) => iface.name === selectedInterface
  ) || null;

  // Filter peers based on search
  const filteredPeers = currentInterface?.peers.filter(
    (peer) =>
      searchQuery === "" ||
      peer.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      peer.public_key?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      peer.allowed_ips.some((ip) => ip.includes(searchQuery))
  ) || [];

  // An address list, not prose: "a, b, c" without a conjunction.
  const list = (values: string[]) => new Intl.ListFormat(locale, { type: "conjunction", style: "narrow" }).format(values);

  /** The interface a confirm subject belongs to, in the config on screen. */
  const subjectInterface = (subject: ConfirmSubject) =>
    config?.interfaces.find((i) => i.name === (subject.kind === "interface" ? subject.name : subject.interface));

  /** The change the confirm runs, built each render from the config on screen. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const shared = { title: tc("delete"), confirmLabel: tc("delete"), destructive: true };
    const iface = subjectInterface(subject);
    if (subject.kind === "interface") {
      const peerCount = iface?.peer_count ?? 0;
      return {
        ...shared,
        description: (
          <>
            <span className="block">{t.rich("deleteInterface.confirm", { name: subject.name, mono })}</span>
            {peerCount > 0 && (
              <span className="mt-2 block text-sm font-medium text-amber-600">
                {t("deleteInterface.peerWarning", { count: peerCount })}
              </span>
            )}
          </>
        ),
        failedMessage: t("deleteInterface.failed"),
        run: () => wireguardService.deleteInterface(subject.name),
        onSuccess: () => {
          // The deleted interface leaves the selection; the reload selects the first one left.
          setSelectedInterface((selected) => (selected === subject.name ? null : selected));
          void fetchConfig(true);
        },
      };
    }
    const peer = iface?.peers.find((p) => p.name === subject.name);
    const host = peer?.address || peer?.host_name;
    const endpoint = host && (host.includes(":") ? `[${host}]` : host) + (peer?.port ? `:${peer.port}` : "");
    // 1.4 cannot commit an interface without peers, so its last peer stays: Apply says why, without posting.
    const blocked = iface ? peerDeleteProblem(iface, capabilities) : null;
    return {
      ...shared,
      description: (
        <>
          <span className="block">
            {t.rich("deletePeer.confirm", { name: subject.name, interface: subject.interface, mono })}
          </span>
          {peer && (
            <span className="mt-2 block text-sm text-muted-foreground">
              <span className="block">
                {t("deletePeer.allowedIps", { ips: peer.allowed_ips.length > 0 ? list(peer.allowed_ips) : tc("none") })}
              </span>
              {endpoint && <span className="block">{t("deletePeer.endpoint", { endpoint })}</span>}
            </span>
          )}
        </>
      ),
      failedMessage: t("deletePeer.failed"),
      run: async () => {
        if (blocked) throw new Error(problemText(blocked));
        return wireguardService.deletePeer(subject.interface, subject.name);
      },
      onSuccess: () => void fetchConfig(true),
    };
  };

  // The page stays mounted across a reload: one that drops the subject closes the confirm.
  const confirmIface = confirmSubject && subjectInterface(confirmSubject);
  const subjectPresent =
    !!confirmIface &&
    (confirmSubject?.kind !== "peer" || confirmIface.peers.some((p) => p.name === confirmSubject.name));
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // Copy to clipboard helper
  const copyToClipboard = async (text: string, key: string) => {
    if (!(await copyText(text))) return;
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // While permissions load, `loading && !config` below shows the loading view.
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

  // Render loading state
  if (loading && !config) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-[calc(100vh-200px)]">
          <div className="text-center space-y-4">
            <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto" />
            <p className="text-muted-foreground">{t("page.loadingConfig")}</p>
          </div>
        </div>
      </AppLayout>
    );
  }

  // Render error state
  if (error && !config) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-[calc(100vh-200px)]">
          <div className="text-center space-y-4">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
            <p className="text-destructive font-medium">{t("page.loadFailedTitle")}</p>
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button onClick={() => fetchConfig(true)}>
              <RefreshCw className="h-4 w-4 mr-2" />
              {tc("retry")}
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="flex h-full overflow-hidden">
        {/* Left Sidebar - Interface List */}
        <div className="w-72 border-r border-border bg-card/50 flex flex-col">
          {/* Header */}
          <div className="p-4 border-b border-border">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Shield className="h-5 w-5 text-primary" />
                <h2 className="font-semibold">WireGuard</h2>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => fetchConfig(true)}
                disabled={loading}
                aria-label={tc("refresh")}
              >
                <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              </Button>
            </div>
            {hasWrite && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  className="flex-1"
                  onClick={() => openInterfaceModal(null)}
                  disabled={loading}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  {t("page.newTunnel")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openTool(setShowImportConfig)}
                  disabled={loading}
                  title={t("page.importConfFile")}
                  aria-label={t("page.importConfFile")}
                >
                  <Upload className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openTool(setShowQuickSetup)}
                  disabled={loading}
                  title={t("shared.quickSetupWizard")}
                  aria-label={t("shared.quickSetupWizard")}
                >
                  <Wand2 className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>

          {/* Interface List */}
          <ScrollArea className="flex-1 min-h-0">
            <div className="p-2">
              {!config?.interfaces.length ? (
                <div className="text-center py-8 px-4">
                  <Shield className="h-10 w-10 text-muted-foreground/50 mx-auto mb-3" />
                  <p className="text-sm font-medium text-foreground mb-1">{t("page.noTunnels")}</p>
                  <p className="text-xs text-muted-foreground mb-4">
                    {t("page.createFirstTunnel")}
                  </p>
                  {hasWrite && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openTool(setShowQuickSetup)}
                      disabled={loading}
                    >
                      <Wand2 className="h-4 w-4 mr-2" />
                      {t("page.quickSetup")}
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-1">
                  {config.interfaces.map((iface) => {
                    const isSelected = selectedInterface === iface.name;

                    return (
                      <div
                        key={iface.name}
                        className={cn(
                          "group w-full flex items-center gap-1 rounded-lg transition-all",
                          isSelected
                            ? "bg-accent text-accent-foreground shadow-sm"
                            : "hover:bg-accent/50 text-foreground",
                          iface.disabled && "opacity-60"
                        )}
                      >
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5 rounded-lg text-left"
                          onClick={() => setSelectedInterface(iface.name)}
                        >
                          <div className={cn(
                            "p-1.5 rounded-md flex-shrink-0",
                            iface.disabled ? "bg-gray-500/10" : "bg-primary/10"
                          )}>
                            <Shield className={cn(
                              "h-4 w-4",
                              iface.disabled ? "text-gray-500" : "text-primary"
                            )} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-medium truncate flex items-center gap-2">
                              {iface.name}
                              {iface.disabled && (
                                <Badge variant="secondary" className="text-[10px] px-1 py-0 bg-gray-500/10 text-gray-500">
                                  {tc("disabled")}
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground mt-0.5">
                              {t("shared.peerCount", { count: iface.peer_count })}
                              {iface.port && ` | ${t("page.port", { port: String(iface.port) })}`}
                            </div>
                          </div>
                        </button>
                        {hasWrite && (
                          <button
                            type="button"
                            className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 mr-2 p-1 rounded hover:bg-destructive/10 transition-opacity"
                            onClick={() => openConfirm({ kind: "interface", name: iface.name })}
                            disabled={loading}
                            title={t("page.deleteTunnel")}
                            aria-label={t("page.deleteTunnel")}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </ScrollArea>

          {/* Sidebar Stats */}
          <div className="p-4 border-t border-border bg-card/30">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-primary" />
                <span className="text-muted-foreground">{t("page.tunnelsLabel")}</span>
                <span className="font-medium">{config?.interfaces.length || 0}</span>
              </div>
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-purple-500" />
                <span className="text-muted-foreground">{t("page.peersLabel")}</span>
                <span className="font-medium">
                  {config?.interfaces.reduce((sum, i) => sum + i.peer_count, 0) || 0}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {error && (
            <div className="p-4 pb-0">
              <FormErrorLine message={error} />
            </div>
          )}
          {!currentInterface ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center">
                <Shield className="h-16 w-16 text-muted-foreground/30 mx-auto mb-4" />
                <p className="text-lg font-medium text-foreground mb-2">
                  {config?.interfaces.length
                    ? t("page.selectTunnel")
                    : t("page.noWireguardTunnels")}
                </p>
                <p className="text-sm text-muted-foreground mb-4">
                  {config?.interfaces.length
                    ? t("page.chooseTunnel")
                    : t("page.createFirstVpnTunnel")}
                </p>
                {!config?.interfaces.length && hasWrite && (
                  <Button onClick={() => openTool(setShowQuickSetup)} disabled={loading}>
                    <Wand2 className="h-4 w-4 mr-2" />
                    {t("shared.quickSetupWizard")}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Interface Header */}
              <div className="p-6 border-b bg-background">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-4">
                    <div className={cn(
                      "p-3 rounded-xl",
                      currentInterface.disabled ? "bg-gray-500/10" : "bg-primary/10"
                    )}>
                      <Shield className={cn(
                        "h-8 w-8",
                        currentInterface.disabled ? "text-gray-500" : "text-primary"
                      )} />
                    </div>
                    <div>
                      <div className="flex items-center gap-3">
                        <h1 className="text-2xl font-bold text-foreground">
                          {currentInterface.name}
                        </h1>
                        {currentInterface.disabled && (
                          <Badge variant="secondary" className="bg-amber-500/10 text-amber-600 gap-1">
                            <XCircle className="h-3 w-3" />
                            {tc("disabled")}
                          </Badge>
                        )}
                      </div>
                      <p className="text-muted-foreground mt-1">
                        {currentInterface.description || t("page.defaultDescription")}
                      </p>
                    </div>
                  </div>
                  {hasWrite && (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openTool(setShowClientConfig)}
                        disabled={loading}
                      >
                        <QrCode className="h-4 w-4 mr-2" />
                        {t("page.generateClient")}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openInterfaceModal(currentInterface)}
                        disabled={loading}
                      >
                        <Pencil className="h-4 w-4 mr-2" />
                        {tc("edit")}
                      </Button>
                    </div>
                  )}
                </div>

                {/* Interface Info Cards */}
                <div className="grid grid-cols-4 gap-4 mt-6">
                  {/* Listen Port */}
                  <Card className="p-4">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-blue-500/10">
                        <Globe className="h-5 w-5 text-blue-500" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">{t("shared.listenPort")}</p>
                        <p className="font-semibold">{currentInterface.port || t("page.auto")}</p>
                      </div>
                    </div>
                  </Card>

                  {/* Addresses */}
                  <Card className="p-4">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-green-500/10">
                        <Network className="h-5 w-5 text-green-500" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-muted-foreground">{t("page.addresses")}</p>
                        <p className="font-semibold font-mono text-sm truncate">
                          {currentInterface.addresses.length > 0
                            ? currentInterface.addresses[0]
                            : tc("notSet")}
                        </p>
                      </div>
                    </div>
                  </Card>

                  {/* Peers */}
                  <Card className="p-4">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-purple-500/10">
                        <Users className="h-5 w-5 text-purple-500" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">{t("page.peers")}</p>
                        <p className="font-semibold">{currentInterface.peer_count}</p>
                      </div>
                    </div>
                  </Card>

                  {/* Private Key Status */}
                  <Card className="p-4">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-amber-500/10">
                        <Key className="h-5 w-5 text-amber-500" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">{t("shared.privateKey")}</p>
                        <p className="font-semibold">
                          {currentInterface.private_key ? (
                            <Badge variant="secondary" className="bg-green-500/10 text-green-600">
                              {t("shared.configured")}
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="bg-red-500/10 text-red-600">
                              {tc("notSet")}
                            </Badge>
                          )}
                        </p>
                      </div>
                    </div>
                  </Card>
                </div>

                {/* Public Key Display */}
                {currentInterface.private_key && (
                  <div className="mt-4">
                    <Card className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-lg bg-primary/10">
                          <Key className="h-5 w-5 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs text-muted-foreground mb-1">{t("shared.publicKeyShare")}</p>
                          {loadingPublicKey ? (
                            <div className="flex items-center gap-2">
                              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                              <span className="text-sm text-muted-foreground">{tc("loading")}</span>
                            </div>
                          ) : publicKey ? (
                            <div className="flex items-center gap-2">
                              <code className="text-sm font-mono bg-muted px-2 py-1 rounded max-w-[500px] truncate">
                                {publicKey}
                              </code>
                              <button
                                onClick={() => copyToClipboard(publicKey, "interface-pk")}
                                className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted transition-colors"
                                title={t("page.copyPublicKey")}
                                aria-label={t("page.copyPublicKey")}
                              >
                                {copiedKey === "interface-pk" ? (
                                  <Check className="h-4 w-4 text-green-500" />
                                ) : (
                                  <Copy className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                          ) : publicKeyError ? (
                            <FormErrorLine message={publicKeyError} />
                          ) : (
                            <span className="text-sm text-muted-foreground">{t("page.unableToRetrievePublicKey")}</span>
                          )}
                        </div>
                      </div>
                    </Card>
                  </div>
                )}
              </div>

              {/* Peers Section */}
              <div className="flex-1 overflow-hidden flex flex-col">
                <div className="p-4 border-b flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <h3 className="font-semibold">{t("page.peers")}</h3>
                    <Input
                      aria-label={t("page.searchPeers")}
                      placeholder={t("page.searchPeers")}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-64"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => fetchStatus()}
                      disabled={loadingStatus}
                      title={t("page.refreshPeerStatus")}
                      aria-label={t("page.refreshPeerStatus")}
                    >
                      <RefreshCw className={cn("h-4 w-4", loadingStatus && "animate-spin")} />
                    </Button>
                  </div>
                  {hasWrite && (
                    <Button size="sm" onClick={() => openPeerModal(null)} disabled={loading}>
                      <Plus className="h-4 w-4 mr-2" />
                      {t("shared.addPeer")}
                    </Button>
                  )}
                </div>

                <ScrollArea className="flex-1 min-h-0">
                  <div className="p-4">
                    {statusError && (
                      <div className="mb-4">
                        <FormErrorLine message={statusError} />
                      </div>
                    )}
                    {filteredPeers.length === 0 && currentInterface.peers.length > 0 ? (
                      <div className="text-center py-12">
                        <Search className="h-12 w-12 text-muted-foreground/30 mx-auto mb-4" />
                        <p className="text-lg font-medium text-foreground mb-2">{t("page.noPeersMatchTitle")}</p>
                        <p className="text-sm text-muted-foreground">{t("page.noPeersMatchHint")}</p>
                      </div>
                    ) : filteredPeers.length === 0 ? (
                      <div className="text-center py-12">
                        <Users className="h-12 w-12 text-muted-foreground/30 mx-auto mb-4" />
                        <p className="text-lg font-medium text-foreground mb-2">{t("page.noPeers")}</p>
                        <p className="text-sm text-muted-foreground mb-4">
                          {t("page.noPeersHint")}
                        </p>
                        {hasWrite && (
                          <Button onClick={() => openPeerModal(null)} disabled={loading}>
                            <Plus className="h-4 w-4 mr-2" />
                            {t("page.addFirstPeer")}
                          </Button>
                        )}
                      </div>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t("shared.peerName")}</TableHead>
                            <TableHead>{tc("status")}</TableHead>
                            <TableHead>{t("page.table.connection")}</TableHead>
                            <TableHead>{t("page.table.latestHandshake")}</TableHead>
                            <TableHead>{t("shared.publicKey")}</TableHead>
                            <TableHead>{t("shared.allowedIps")}</TableHead>
                            <TableHead>{t("page.table.transfer")}</TableHead>
                            <TableHead className="text-right">{tc("actions")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredPeers.map((peer) => {
                            const peerStatus = getPeerStatus(peer);
                            const connectionStatus = peerStatus
                              ? getConnectionStatus(peerStatus.latest_handshake_seconds)
                              : "never";

                            return (
                              <TableRow key={peer.name} className="group">
                                {/* Peer Name */}
                                <TableCell>
                                  <div className="flex items-center gap-2">
                                    <div className="p-1.5 rounded bg-primary/10">
                                      <Users className="h-3.5 w-3.5 text-primary" />
                                    </div>
                                    <div>
                                      <ClickableClient
                                        clientName={peer.name}
                                        interfaceName={currentInterface.name}
                                        data={{ interface: currentInterface, peer }}
                                        variant="link"
                                        size="sm"
                                        showIcon={false}
                                        className="p-0 h-auto font-medium"
                                      >
                                        {peer.name}
                                      </ClickableClient>
                                      {peer.description && (
                                        <p className="text-xs text-muted-foreground truncate max-w-[150px]">
                                          {peer.description}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </TableCell>

                                {/* Status (Enabled/Disabled) */}
                                <TableCell>
                                  {peer.disabled ? (
                                    <Badge variant="secondary" className="bg-red-500/10 text-red-600 gap-1">
                                      <XCircle className="h-3 w-3" />
                                      {tc("disabled")}
                                    </Badge>
                                  ) : (
                                    <Badge variant="secondary" className="bg-green-500/10 text-green-600 gap-1">
                                      <CheckCircle2 className="h-3 w-3" />
                                      {tc("enabled")}
                                    </Badge>
                                  )}
                                </TableCell>

                                {/* Connection Status */}
                                <TableCell>
                                  {loadingStatus ? (
                                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                                  ) : connectionStatus === "connected" ? (
                                    <Badge variant="secondary" className="bg-green-500/10 text-green-600">
                                      {t("page.connected")}
                                    </Badge>
                                  ) : connectionStatus === "idle" ? (
                                    <Badge variant="secondary" className="bg-yellow-500/10 text-yellow-600">
                                      {t("page.idle")}
                                    </Badge>
                                  ) : (
                                    <Badge variant="secondary" className="bg-gray-500/10 text-gray-500">
                                      {t("page.disconnected")}
                                    </Badge>
                                  )}
                                </TableCell>

                                {/* Latest Handshake */}
                                <TableCell>
                                  {loadingStatus ? (
                                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                                  ) : peerStatus?.latest_handshake_seconds !== null && peerStatus?.latest_handshake_seconds !== undefined ? (
                                    <span className="text-sm text-muted-foreground">
                                      {formatHandshakeTime(peerStatus.latest_handshake_seconds, t)}
                                    </span>
                                  ) : (
                                    <span className="text-sm text-muted-foreground">{t("page.never")}</span>
                                  )}
                                </TableCell>

                                {/* Public Key */}
                                <TableCell>
                                  <div className="flex items-center gap-2">
                                    <code className="text-xs bg-muted px-2 py-1 rounded font-mono max-w-[150px] truncate">
                                      {peer.public_key || tc("notSet")}
                                    </code>
                                    {peer.public_key && (
                                      <button
                                        onClick={() => copyToClipboard(peer.public_key!, `pk-${peer.name}`)}
                                        className="text-muted-foreground hover:text-foreground"
                                        title={t("page.copyPublicKey")}
                                        aria-label={t("page.copyPublicKey")}
                                      >
                                        {copiedKey === `pk-${peer.name}` ? (
                                          <Check className="h-4 w-4 text-green-500" />
                                        ) : (
                                          <Copy className="h-4 w-4" />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </TableCell>

                                {/* Allowed IPs */}
                                <TableCell>
                                  <div className="flex flex-wrap gap-1">
                                    {peer.allowed_ips.slice(0, 2).map((ip, index) => (
                                      <Badge key={index} variant="outline" className="font-mono text-xs">
                                        {ip}
                                      </Badge>
                                    ))}
                                    {peer.allowed_ips.length > 2 && (
                                      <Badge variant="secondary" className="text-xs">
                                        {t("page.moreCount", { count: peer.allowed_ips.length - 2 })}
                                      </Badge>
                                    )}
                                  </div>
                                </TableCell>

                                {/* Transfer */}
                                <TableCell>
                                  {peerStatus?.transfer_rx || peerStatus?.transfer_tx ? (
                                    <div className="flex items-center gap-1 text-xs">
                                      <ArrowDownUp className="h-3.5 w-3.5 text-muted-foreground" />
                                      <span className="text-green-600">{peerStatus.transfer_rx || "0"}</span>
                                      <span className="text-muted-foreground">/</span>
                                      <span className="text-blue-600">{peerStatus.transfer_tx || "0"}</span>
                                    </div>
                                  ) : (
                                    <span className="text-muted-foreground text-xs">-</span>
                                  )}
                                </TableCell>

                                {/* Actions */}
                                <TableCell className="text-right">
                                  {hasWrite && (
                                    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8"
                                        onClick={() => openPeerModal(peer)}
                                        disabled={loading}
                                        aria-label={tc("edit")}
                                      >
                                        <Pencil className="h-4 w-4" />
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 hover:bg-destructive/10"
                                        onClick={() =>
                                          openConfirm({ kind: "peer", interface: currentInterface.name, name: peer.name })
                                        }
                                        disabled={loading}
                                        aria-label={tc("delete")}
                                      >
                                        <Trash2 className="h-4 w-4 text-destructive" />
                                      </Button>
                                    </div>
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    )}
                  </div>
                </ScrollArea>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Modals */}
      {hasWrite && (
        <>
          <InterfaceModal
            key={`interface-${modalKey}`}
            open={interfaceModalOpen}
            onOpenChange={setInterfaceModalOpen}
            onSuccess={() => fetchConfig(true)}
            capabilities={capabilities}
            interfaces={config?.interfaces ?? []}
            existing={editingInterface}
          />

          {currentInterface && (
            <>
              <PeerModal
                key={`peer-${modalKey}`}
                open={peerModalOpen}
                onOpenChange={setPeerModalOpen}
                interfaceData={currentInterface}
                interfacePublicKey={publicKey}
                capabilities={capabilities}
                existing={editingPeer}
                onSuccess={() => fetchConfig(true)}
              />

              <GenerateClientConfigModal
                key={`client-${modalKey}`}
                open={showClientConfig}
                onOpenChange={setShowClientConfig}
                interfaceData={currentInterface}
                capabilities={capabilities}
                onSuccess={() => fetchConfig(true)}
              />
            </>
          )}

          <QuickSetupWizard
            key={`setup-${modalKey}`}
            open={showQuickSetup}
            onOpenChange={setShowQuickSetup}
            onSuccess={() => fetchConfig(true)}
            capabilities={capabilities}
            interfaces={config?.interfaces ?? []}
          />

          <ImportConfigModal
            key={`import-${modalKey}`}
            open={showImportConfig}
            onOpenChange={setShowImportConfig}
            onSuccess={() => fetchConfig(true)}
            interfaces={config?.interfaces ?? []}
            capabilities={capabilities}
          />
        </>
      )}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </AppLayout>
  );
}
