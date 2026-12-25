"use client";

export const dynamic = "force-dynamic";

import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate } from "@/components/layout/ReadGate";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Wifi,
  Plus,
  RefreshCw,
  Loader2,
  Pencil,
  Trash2,
  Server,
  Network,
  Shield,
  Key,
} from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { cn } from "@/lib/utils";
import { ipoeServerService, type IPoEConfigResponse, type IPoECapabilities, type IPoEInterface, type IPoEAuthMac, type IPoERadiusServer, type IPoEClientIPPool, type IPoEClientIPv6Pool } from "@/lib/api/ipoe-server";
import { luaUsernameInUse } from "@/lib/api/ipoe-server-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { readAccess } from "@/hooks/permissions-state";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import {
  GeneralSettingsModal,
  AuthSettingsModal,
  InterfaceModal,
  AuthMacModal,
  RadiusServerModal,
  RadiusSettingsModal,
  IPPoolModal,
  IPv6PoolModal,
  AdvancedSettingsModal,
} from "@/components/service/ipoe-server";

/** What a page delete confirm was opened for. */
type ConfirmSubject =
  | { kind: "server" }
  | { kind: "interface"; name: string }
  | { kind: "authInterface"; name: string }
  | { kind: "authMac"; iface: string; mac: string }
  | { kind: "radiusServer"; address: string }
  | { kind: "ipPool"; name: string }
  | { kind: "ipv6Pool"; name: string };

type ModalName =
  | "general"
  | "auth"
  | "advanced"
  | "radiusSettings"
  | "interface"
  | "mac"
  | "radiusServer"
  | "ipPool"
  | "ipv6Pool";

const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;

/** The screen, mounted by the read gate only while the user may read IPoE. */
function IPoEServerScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("ipoeServer");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<IPoEConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<IPoECapabilities | null>(null);
  // A tab the user picked, kept only while the URL still asks for the tab it was picked under.
  const [pickedTab, setPickedTab] = useState<{ tab: string; under: string | null } | null>(null);

  // Local auth: the interface the user picked; the first configured one when it is gone.
  const [pickedAuthIface, setPickedAuthIface] = useState("");

  // Modal state. Each open bumps the modal's key, so it mounts with the values on screen; the
  // edited row stays set after close so an Edit dialog does not turn into Add while it animates out.
  const [modalKeys, setModalKeys] = useState<Record<ModalName, number>>({
    general: 0,
    auth: 0,
    advanced: 0,
    radiusSettings: 0,
    interface: 0,
    mac: 0,
    radiusServer: 0,
    ipPool: 0,
    ipv6Pool: 0,
  });
  const [showGeneralModal, setShowGeneralModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showAdvancedModal, setShowAdvancedModal] = useState(false);
  const [showRadiusSettingsModal, setShowRadiusSettingsModal] = useState(false);

  const [showInterfaceModal, setShowInterfaceModal] = useState(false);
  const [editingInterface, setEditingInterface] = useState<IPoEInterface | null>(null);

  const [showMacModal, setShowMacModal] = useState(false);
  const [editingMac, setEditingMac] = useState<IPoEAuthMac | null>(null);

  const [showRadiusServerModal, setShowRadiusServerModal] = useState(false);
  const [editingRadiusServer, setEditingRadiusServer] = useState<IPoERadiusServer | null>(null);

  const [showIPPoolModal, setShowIPPoolModal] = useState(false);
  const [editingIPPool, setEditingIPPool] = useState<IPoEClientIPPool | null>(null);

  const [showIPv6PoolModal, setShowIPv6PoolModal] = useState(false);
  const [editingIPv6Pool, setEditingIPv6Pool] = useState<IPoEClientIPv6Pool | null>(null);

  // The subject stays set after close, so the dialog text does not change while it animates out.
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [configData, capsData] = await Promise.all([
          ipoeServerService.getConfig(refresh),
          ipoeServerService.getCapabilities(),
        ]);
        setConfig(configData);
        setCapabilities(capsData);
        setError(null);
      } catch (err) {
        setError(caughtMessage(err, t("errors.loadIpoeConfig")));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  /** Re-reads the device after a save or on Refresh; the page stays on screen meanwhile. */
  const reload = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(true);
  };

  const writeBusy = refreshing;
  const onSuccess = () => void reload();

  const openModal = (name: ModalName, setOpen: (open: boolean) => void) => {
    setModalKeys((keys) => ({ ...keys, [name]: keys[name] + 1 }));
    setOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const tabParam = searchParams.get("tab");
  const activeTab = pickedTab && pickedTab.under === tabParam ? pickedTab.tab : (tabParam ?? "overview");

  // An unset mode is the lab default, local.
  const authMode = config?.authentication.mode || "local";
  const authInterfaces = config?.authentication.interfaces ?? [];
  const selectedAuthIface = authInterfaces.some((ai) => ai.interface === pickedAuthIface)
    ? pickedAuthIface
    : (authInterfaces[0]?.interface ?? "");
  const selectedAuthIfaceData = authInterfaces.find((ai) => ai.interface === selectedAuthIface);

  if (!config) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-[calc(100vh-200px)]">
          {loading ? (
            <div className="text-center space-y-4">
              <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto" />
              <p className="text-muted-foreground">{t("loadingConfig")}</p>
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

  /** The delete the confirm runs, built each render so the auth MAC delete reads the config on screen. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const shared = { confirmLabel: tc("delete"), destructive: true, onSuccess: () => void reload() };
    switch (subject.kind) {
      case "server":
        return {
          ...shared,
          title: t("deleteServer.button"),
          description: t("confirm.server"),
          failedMessage: t("confirmFailed.server"),
          run: () => ipoeServerService.deleteIPoEServer(),
        };
      case "interface":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.interface", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.interface"),
          run: () => ipoeServerService.deleteInterface(subject.name),
        };
      case "authInterface":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.authInterface", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.authInterface"),
          run: () => ipoeServerService.deleteAuthInterface(subject.name),
        };
      case "authMac": {
        // The last MAC deletes its auth interface, which local mode rejects empty.
        const macs = authInterfaces.find((ai) => ai.interface === subject.iface)?.macs ?? [];
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.authMac", { mac: subject.mac, iface: subject.iface, mono }),
          failedMessage: t("confirmFailed.authMac"),
          run: () => ipoeServerService.deleteAuthMac(subject.iface, subject.mac, macs.length <= 1),
        };
      }
      case "radiusServer":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.radiusServer", { address: subject.address, mono }),
          failedMessage: t("confirmFailed.radiusServer"),
          run: () => ipoeServerService.deleteRadiusServer(subject.address),
        };
      case "ipPool":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.ipPool", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.ipPool"),
          run: () => ipoeServerService.deleteIPPool(subject.name),
        };
      case "ipv6Pool":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.ipv6Pool", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.ipv6Pool"),
          run: () => ipoeServerService.deleteIPv6Pool(subject.name),
        };
    }
  };

  /** The confirm's subject is still configured (a reload may have dropped it). */
  const present = (subject: ConfirmSubject): boolean => {
    switch (subject.kind) {
      case "server": return config.configured;
      case "interface": return config.interfaces.some((iface) => iface.interface === subject.name);
      case "authInterface": return authInterfaces.some((ai) => ai.interface === subject.name);
      case "authMac":
        return authInterfaces.some((ai) => ai.interface === subject.iface && ai.macs.some((m) => m.mac === subject.mac));
      case "radiusServer":
        return config.authentication.radius.servers.some((srv) => srv.address === subject.address);
      case "ipPool": return config.client_ip_pools.some((pool) => pool.name === subject.name);
      case "ipv6Pool": return config.client_ipv6_pools.some((pool) => pool.name === subject.name);
    }
  };
  const subjectPresent = confirmSubject !== null && present(confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const totals = config.totals;

  return (
    <AppLayout>
      <div className="flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-6 border-b bg-background">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-xl bg-primary/10">
                <Wifi className="h-8 w-8 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold">{t("title")}</h1>
                  {config.configured ? (
                    <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("configured")}</Badge>
                  ) : (
                    <Badge variant="secondary">{tc("notConfigured")}</Badge>
                  )}
                </div>
                <p className="text-muted-foreground">{t("subtitle")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openConfirm({ kind: "server" })}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("deleteServer.button")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={writeBusy}>
                <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mt-4">
              <FormErrorLine message={error} />
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-5 gap-3 mt-4">
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-blue-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("stats.interfaces")}</p>
                  <p className="font-semibold">{totals.interfaces}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-orange-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("stats.authInterfaces")}</p>
                  <p className="font-semibold">{totals.auth_interfaces}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-purple-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("stats.radiusServers")}</p>
                  <p className="font-semibold">{totals.radius_servers}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-green-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("stats.ipPools")}</p>
                  <p className="font-semibold">{totals.client_ip_pools}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-cyan-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("stats.ipv6Pools")}</p>
                  <p className="font-semibold">{totals.client_ipv6_pools}</p>
                </div>
              </div>
            </Card>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex-1 overflow-hidden">
          <Tabs value={activeTab} onValueChange={(tab) => setPickedTab({ tab, under: tabParam })} className="flex flex-col h-full">
            <div className="px-6 pt-4 border-b">
              <TabsList>
                <TabsTrigger value="overview">{t("tabs.overview")}</TabsTrigger>
                <TabsTrigger value="interfaces">{t("tabs.interfaces")}</TabsTrigger>
                <TabsTrigger value="local-auth">{t("tabs.localAuth")}</TabsTrigger>
                <TabsTrigger value="radius">RADIUS</TabsTrigger>
                <TabsTrigger value="pools">{t("tabs.ipPools")}</TabsTrigger>
                <TabsTrigger value="ipv6pools">{t("tabs.ipv6Pools")}</TabsTrigger>
                <TabsTrigger value="advanced">{t("tabs.advanced")}</TabsTrigger>
              </TabsList>
            </div>

            <div className="flex-1 overflow-auto">
              <div className="p-6">

                {/* Overview Tab */}
                <TabsContent value="overview" className="mt-0">
                  <div className="grid grid-cols-2 gap-6">
                    <Card className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-medium">{t("overview.generalSettings")}</h4>
                        {hasWrite && (
                          <Button variant="ghost" size="sm" onClick={() => openModal("general", setShowGeneralModal)} disabled={writeBusy}>
                            <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                          </Button>
                        )}
                      </div>
                      <div className="space-y-2 text-sm">
                        <InfoRow label={tc("description")} value={config.description} />
                        <InfoRow label={t("overview.defaultPool")} value={config.default_pool} />
                        <InfoRow label={t("overview.defaultIpv6Pool")} value={config.default_ipv6_pool} />
                        <InfoRow label={t("overview.gatewayAddresses")} value={(config.gateway_addresses || []).join(", ")} />
                        <InfoRow label={t("overview.nameServers")} value={(config.name_servers || []).join(", ")} />
                        <InfoRow label={t("overview.maxSessions")} value={config.max_concurrent_sessions} />
                        <InfoRow label={t("overview.threads")} value={config.thread_count} />
                        <InfoRow label={t("overview.luaFile")} value={config.lua_file} />
                        {capabilities?.features.idle_timeout && (
                          <InfoRow label={t("overview.idleTimeout")} value={config.idle_timeout} />
                        )}
                      </div>
                    </Card>

                    <Card className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-medium">{t("overview.authSettings")}</h4>
                        {hasWrite && (
                          <Button variant="ghost" size="sm" onClick={() => openModal("auth", setShowAuthModal)} disabled={writeBusy}>
                            <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                          </Button>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-2">
                        <Key className="h-4 w-4 text-muted-foreground" />
                        <Badge variant="outline" className="text-sm">
                          {config.authentication.mode || tc("default")}
                        </Badge>
                      </div>
                    </Card>
                  </div>
                </TabsContent>

                {/* Interfaces Tab */}
                <TabsContent value="interfaces" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("interfaces.title")}</h3>
                    {hasWrite && (
                      <Button size="sm" onClick={() => { setEditingInterface(null); openModal("interface", setShowInterfaceModal); }} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-1" /> {tc("addInterface")}
                      </Button>
                    )}
                  </div>
                  {config.interfaces.length === 0 ? (
                    <EmptyState icon={Network} label={t("interfaces.empty")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("interfaces.interface")}</TableHead>
                          <TableHead>{t("interfaces.mode")}</TableHead>
                          <TableHead>{t("interfaces.network")}</TableHead>
                          <TableHead>{t("interfaces.startSession")}</TableHead>
                          <TableHead>{t("interfaces.clientSubnet")}</TableHead>
                          <TableHead>{tc("shown.vlans")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.interfaces.map((iface) => (
                          <TableRow key={iface.interface} className="group">
                            <TableCell className="font-medium font-mono">{iface.interface}</TableCell>
                            <TableCell><Badge variant="outline">{iface.mode || "-"}</Badge></TableCell>
                            <TableCell>{iface.network || "-"}</TableCell>
                            <TableCell>{iface.start_session || "-"}</TableCell>
                            <TableCell>
                              {iface.client_subnet ? (
                                <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{iface.client_subnet}</code>
                              ) : "-"}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {(iface.vlans || []).slice(0, 3).map((v) => (
                                  <Badge key={v} variant="secondary" className="text-xs font-mono">{v}</Badge>
                                ))}
                                {(iface.vlans || []).length > 3 && (
                                  <Badge variant="secondary" className="text-xs">+{(iface.vlans || []).length - 3}</Badge>
                                )}
                                {(iface.vlans || []).length === 0 && "-"}
                              </div>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("editRow", { name: iface.interface })}
                                    onClick={() => { setEditingInterface(iface); openModal("interface", setShowInterfaceModal); }}
                                    disabled={writeBusy}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("deleteRow", { name: iface.interface })}
                                    onClick={() => openConfirm({ kind: "interface", name: iface.interface })}
                                    disabled={writeBusy}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </TabsContent>

                {/* Local Auth Tab */}
                <TabsContent value="local-auth" className="mt-0">
                  {authMode !== "local" ? (
                    <Card className="p-6 text-center">
                      <Shield className="h-12 w-12 text-muted-foreground/30 mx-auto mb-4" />
                      <p className="font-medium">{t("localAuth.inactive")}</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        {t("localAuth.inactiveHelp")}{" "}
                        {t("localAuth.currentMode")} <Badge variant="outline">{authMode}</Badge>
                      </p>
                    </Card>
                  ) : (
                    <>
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <h3 className="font-semibold">{t("localAuth.title")}</h3>
                          {authInterfaces.length > 0 && (
                            <Select value={selectedAuthIface} onValueChange={setPickedAuthIface}>
                              <SelectTrigger
                                id="ipoe-auth-interface-picker"
                                aria-label={t("interfaces.interface")}
                                className="w-36 h-8 text-sm"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {authInterfaces.map((ai) => (
                                  <SelectItem key={ai.interface} value={ai.interface}>{ai.interface}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                          {hasWrite && selectedAuthIfaceData && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive"
                              aria-label={t("deleteRow", { name: selectedAuthIfaceData.interface })}
                              onClick={() => openConfirm({ kind: "authInterface", name: selectedAuthIfaceData.interface })}
                              disabled={writeBusy}
                            >
                              <Trash2 className="h-4 w-4 mr-1" /> {tc("delete")}
                            </Button>
                          )}
                        </div>
                        {hasWrite && (
                          <Button size="sm" onClick={() => { setEditingMac(null); openModal("mac", setShowMacModal); }} disabled={writeBusy}>
                            <Plus className="h-4 w-4 mr-1" /> {t("localAuth.addMac")}
                          </Button>
                        )}
                      </div>

                      {authInterfaces.length === 0 ? (
                        <EmptyState icon={Shield} label={t("localAuth.noInterfaces")} />
                      ) : !selectedAuthIfaceData || selectedAuthIfaceData.macs.length === 0 ? (
                        <EmptyState icon={Shield} label={t("localAuth.noMacs")} />
                      ) : (
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>{t("localAuth.macAddress")}</TableHead>
                              <TableHead>{t("localAuth.ipAddress")}</TableHead>
                              <TableHead>VLAN</TableHead>
                              <TableHead>{t("localAuth.rateDown")}</TableHead>
                              <TableHead>{t("localAuth.rateUp")}</TableHead>
                              {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {selectedAuthIfaceData.macs.map((mac) => (
                              <TableRow key={mac.mac} className="group">
                                <TableCell className="font-mono">{mac.mac}</TableCell>
                                <TableCell>
                                  {mac.ip_address ? (
                                    <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{mac.ip_address}</code>
                                  ) : "-"}
                                </TableCell>
                                <TableCell>{mac.vlan || "-"}</TableCell>
                                <TableCell>{mac.rate_limit?.download || "-"}</TableCell>
                                <TableCell>{mac.rate_limit?.upload || "-"}</TableCell>
                                {hasWrite && (
                                  <TableCell className="text-right">
                                    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8"
                                        aria-label={t("editRow", { name: mac.mac })}
                                        onClick={() => { setEditingMac(mac); openModal("mac", setShowMacModal); }}
                                        disabled={writeBusy}
                                      >
                                        <Pencil className="h-4 w-4" />
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 text-destructive hover:text-destructive"
                                        aria-label={t("deleteRow", { name: mac.mac })}
                                        onClick={() => openConfirm({ kind: "authMac", iface: selectedAuthIface, mac: mac.mac })}
                                        disabled={writeBusy}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    </div>
                                  </TableCell>
                                )}
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      )}
                    </>
                  )}
                </TabsContent>

                {/* RADIUS Tab */}
                <TabsContent value="radius" className="mt-0">
                  <div className="mb-6">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="font-semibold">{t("radius.settingsTitle")}</h3>
                      {hasWrite && (
                        <Button variant="outline" size="sm" onClick={() => openModal("radiusSettings", setShowRadiusSettingsModal)} disabled={writeBusy}>
                          <Pencil className="h-3 w-3 mr-1" /> {t("radius.editSettings")}
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-6">
                      <Card className="p-4 space-y-2 text-sm">
                        <h4 className="text-sm font-medium mb-2">{t("radius.general")}</h4>
                        <InfoRow label={tc("sourceAddress")} value={config.authentication.radius.source_address} />
                        <InfoRow label={t("radius.timeout")} value={config.authentication.radius.timeout} />
                        <InfoRow label={t("radius.maxTry")} value={config.authentication.radius.max_try} />
                        <InfoRow label={t("radius.nasIdentifier")} value={config.authentication.radius.nas_identifier} />
                        <InfoRow label={t("radiusSettingsModal.nasIpAddress")} value={config.authentication.radius.nas_ip_address} />
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">{t("radius.preallocateVif")}</span>
                          <Badge variant={config.authentication.radius.preallocate_vif ? "default" : "secondary"}>
                            {config.authentication.radius.preallocate_vif ? t("yes") : t("no")}
                          </Badge>
                        </div>
                        <InfoRow label={t("radius.acctInterval")} value={config.authentication.radius.accounting_interim_interval} />
                      </Card>
                      <Card className="p-4 space-y-2 text-sm">
                        <h4 className="text-sm font-medium mb-2">{t("radius.daeRateLimit")}</h4>
                        <InfoRow label={t("radius.daeServer")} value={config.authentication.radius.dynamic_author?.server} />
                        <InfoRow label={t("radius.daePort")} value={config.authentication.radius.dynamic_author?.port} />
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">{t("radius.rateLimit")}</span>
                          <Badge variant={config.authentication.radius.rate_limit?.enable ? "default" : "secondary"}>
                            {config.authentication.radius.rate_limit?.enable ? tc("enabled") : tc("disabled")}
                          </Badge>
                        </div>
                        <InfoRow label={t("radius.attribute")} value={config.authentication.radius.rate_limit?.attribute} />
                        <InfoRow label={t("radius.multiplier")} value={config.authentication.radius.rate_limit?.multiplier} />
                      </Card>
                    </div>
                  </div>

                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("radius.serversTitle")}</h3>
                    {hasWrite && (
                      <Button size="sm" onClick={() => { setEditingRadiusServer(null); openModal("radiusServer", setShowRadiusServerModal); }} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-1" /> {tc("addServer")}
                      </Button>
                    )}
                  </div>
                  {config.authentication.radius.servers.length === 0 ? (
                    <EmptyState icon={Server} label={t("radius.noServers")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("radius.address")}</TableHead>
                          <TableHead>{tc("port")}</TableHead>
                          <TableHead>{t("radius.acctPort")}</TableHead>
                          <TableHead>{t("radius.priority")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.authentication.radius.servers.map((srv) => (
                          <TableRow key={srv.address} className="group">
                            <TableCell>
                              <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{srv.address}</code>
                            </TableCell>
                            <TableCell>{srv.port || "1812"}</TableCell>
                            <TableCell>{srv.acct_port || "1813"}</TableCell>
                            <TableCell>{srv.priority || "-"}</TableCell>
                            <TableCell>
                              <div className="flex gap-1">
                                {srv.disabled ? (
                                  <Badge variant="secondary" className="bg-red-500/10 text-red-600">{tc("disabled")}</Badge>
                                ) : (
                                  <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("radius.active")}</Badge>
                                )}
                                {srv.backup && <Badge variant="outline">{t("radius.backup")}</Badge>}
                              </div>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("editRow", { name: srv.address })}
                                    onClick={() => { setEditingRadiusServer(srv); openModal("radiusServer", setShowRadiusServerModal); }}
                                    disabled={writeBusy}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("deleteRow", { name: srv.address })}
                                    onClick={() => openConfirm({ kind: "radiusServer", address: srv.address })}
                                    disabled={writeBusy}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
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
                    <h3 className="font-semibold">{t("pools.ipv4Title")}</h3>
                    {hasWrite && (
                      <Button size="sm" onClick={() => { setEditingIPPool(null); openModal("ipPool", setShowIPPoolModal); }} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-1" /> {t("pools.addPool")}
                      </Button>
                    )}
                  </div>
                  {config.client_ip_pools.length === 0 ? (
                    <EmptyState icon={Network} label={t("pools.noIpv4Pools")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("pools.ranges")}</TableHead>
                          <TableHead>{t("pools.nextPool")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.client_ip_pools.map((pool) => (
                          <TableRow key={pool.name} className="group">
                            <TableCell className="font-medium">{pool.name}</TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {(pool.ranges || []).map((r) => (
                                  <Badge key={r} variant="secondary" className="font-mono text-xs">{r}</Badge>
                                ))}
                                {(pool.ranges || []).length === 0 && "-"}
                              </div>
                            </TableCell>
                            <TableCell>{pool.next_pool || "-"}</TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("editRow", { name: pool.name })}
                                    onClick={() => { setEditingIPPool(pool); openModal("ipPool", setShowIPPoolModal); }}
                                    disabled={writeBusy}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("deleteRow", { name: pool.name })}
                                    onClick={() => openConfirm({ kind: "ipPool", name: pool.name })}
                                    disabled={writeBusy}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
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
                    <h3 className="font-semibold">{t("pools.ipv6Title")}</h3>
                    {hasWrite && (
                      <Button size="sm" onClick={() => { setEditingIPv6Pool(null); openModal("ipv6Pool", setShowIPv6PoolModal); }} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-1" /> {t("pools.addPool")}
                      </Button>
                    )}
                  </div>
                  {config.client_ipv6_pools.length === 0 ? (
                    <EmptyState icon={Network} label={t("pools.noIpv6Pools")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("pools.prefixes")}</TableHead>
                          <TableHead>{t("pools.delegates")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.client_ipv6_pools.map((pool) => (
                          <TableRow key={pool.name} className="group">
                            <TableCell className="font-medium">{pool.name}</TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {(pool.prefixes || []).map((p, i) => (
                                  <Badge key={i} variant="outline" className="text-xs font-mono">
                                    {p.prefix}{p.mask ? ` /${p.mask}` : ""}
                                  </Badge>
                                ))}
                                {(!pool.prefixes || pool.prefixes.length === 0) && "-"}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {(pool.delegates || []).map((d, i) => (
                                  <Badge key={i} variant="outline" className="text-xs font-mono">
                                    {d.prefix}{d.delegation_prefix ? ` /${d.delegation_prefix}` : ""}
                                  </Badge>
                                ))}
                                {(!pool.delegates || pool.delegates.length === 0) && "-"}
                              </div>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("editRow", { name: pool.name })}
                                    onClick={() => { setEditingIPv6Pool(pool); openModal("ipv6Pool", setShowIPv6PoolModal); }}
                                    disabled={writeBusy}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("deleteRow", { name: pool.name })}
                                    onClick={() => openConfirm({ kind: "ipv6Pool", name: pool.name })}
                                    disabled={writeBusy}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </TabsContent>

                {/* Advanced Tab */}
                <TabsContent value="advanced" className="mt-0">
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
                      <InfoRow label={t("advanced.logLevel")} value={config.log.level} />
                      <YesNoRow label={t("advancedModal.shaper")} value={config.shaper.enabled} yes={t("yes")} no={t("no")} />
                      <InfoRow label={t("advanced.shaperFwmark")} value={config.shaper.fwmark} />
                      <YesNoRow label={t("advancedModal.snmp")} value={config.snmp.enabled} yes={t("yes")} no={t("no")} />
                      <YesNoRow label={t("advanced.snmpMasterAgent")} value={config.snmp.master_agent} yes={t("yes")} no={t("no")} />
                      <YesNoRow label={t("advancedModal.connectionLimits")} value={config.limits.enabled} yes={t("yes")} no={t("no")} />
                      <InfoRow label={t("advanced.limitsBurst")} value={config.limits.burst} />
                      <InfoRow label={t("advanced.connLimit")} value={config.limits.connection_limit} />
                      <InfoRow label={t("advanced.limitsTimeout")} value={config.limits.timeout} />
                      <YesNoRow label={t("advancedModal.extendedScripts")} value={config.extended_scripts.enabled} yes={t("yes")} no={t("no")} />
                      <InfoRow label={t("advanced.scriptOnChange")} value={config.extended_scripts.on_change} />
                      <InfoRow label={t("advanced.scriptOnDown")} value={config.extended_scripts.on_down} />
                      <InfoRow label={t("advanced.scriptOnPreUp")} value={config.extended_scripts.on_pre_up} />
                      <InfoRow label={t("advanced.scriptOnUp")} value={config.extended_scripts.on_up} />
                    </div>
                  </Card>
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
      <AuthSettingsModal
        key={`auth-${modalKeys.auth}`}
        open={showAuthModal}
        onOpenChange={setShowAuthModal}
        onSuccess={onSuccess}
        currentMode={config.authentication.mode}
        capabilities={capabilities}
        luaUsernameInUse={luaUsernameInUse(config.interfaces)}
      />
      <RadiusSettingsModal
        key={`radius-settings-${modalKeys.radiusSettings}`}
        open={showRadiusSettingsModal}
        onOpenChange={setShowRadiusSettingsModal}
        onSuccess={onSuccess}
        currentSettings={config.authentication.radius}
      />
      <AdvancedSettingsModal
        key={`advanced-${modalKeys.advanced}`}
        open={showAdvancedModal}
        onOpenChange={setShowAdvancedModal}
        onSuccess={onSuccess}
        config={config}
        capabilities={capabilities}
      />
      <InterfaceModal
        key={`interface-${modalKeys.interface}`}
        open={showInterfaceModal}
        onOpenChange={setShowInterfaceModal}
        onSuccess={onSuccess}
        existingInterface={editingInterface}
        capabilities={capabilities}
        configuredInterfaces={config.interfaces.map((iface) => iface.interface)}
        context={{ luaFile: config.lua_file, authMode }}
      />
      <AuthMacModal
        key={`mac-${modalKeys.mac}`}
        open={showMacModal}
        onOpenChange={setShowMacModal}
        onSuccess={onSuccess}
        existingMac={editingMac}
        preselectedInterface={selectedAuthIface}
        authInterfaces={authInterfaces}
      />
      <RadiusServerModal
        key={`radius-server-${modalKeys.radiusServer}`}
        open={showRadiusServerModal}
        onOpenChange={setShowRadiusServerModal}
        onSuccess={onSuccess}
        existingServer={editingRadiusServer}
        configuredServers={config.authentication.radius.servers.map((srv) => srv.address)}
      />
      <IPPoolModal
        key={`ip-pool-${modalKeys.ipPool}`}
        open={showIPPoolModal}
        onOpenChange={setShowIPPoolModal}
        onSuccess={onSuccess}
        existingPool={editingIPPool}
        poolNames={config.client_ip_pools.map((pool) => pool.name)}
      />
      <IPv6PoolModal
        key={`ipv6-pool-${modalKeys.ipv6Pool}`}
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

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span>{value || "-"}</span>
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

function EmptyState({ icon: Icon, label }: { icon: React.ComponentType<{ className?: string }>; label: string }) {
  return (
    <div className="text-center py-12">
      <Icon className="h-12 w-12 text-muted-foreground/30 mx-auto mb-4" />
      <p className="text-muted-foreground">{label}</p>
    </div>
  );
}

/** Permissions decide whether the screen mounts, so it never shows what an earlier router answered. */
function IPoEPageInner() {
  const t = useTranslations("ipoeServer");
  const { canRead, canWrite, isLoading, error } = usePermissions();
  return (
    <ReadGate
      access={readAccess(isLoading, canRead(FeatureGroup.IPOE_SERVER), error)}
      error={error}
      loadingLabel={t("loadingConfig")}
      deniedTitle={t("accessDenied")}
      deniedText={t("noPermission")}
    >
      <IPoEServerScreen hasWrite={canWrite(FeatureGroup.IPOE_SERVER)} />
    </ReadGate>
  );
}

export default function IPoEServerPage() {
  return (
    <Suspense>
      <IPoEPageInner />
    </Suspense>
  );
}
