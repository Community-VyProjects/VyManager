"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Globe,
  RefreshCw,
  Plus,
  Pencil,
  Trash2,
  Settings2,
  Server,
  Network,
  ShieldCheck,
  KeyRound,
} from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  webProxyService,
  WebProxyConfig,
  WebProxyCapabilities,
  CachePeer,
  ListenAddress,
  SquidGuardRule,
  SquidGuardSourceGroup,
  SquidGuardTimePeriod,
  SquidGuard,
} from "@/lib/api/webproxy";
import { caughtMessage } from "@/lib/api-error";
import { WebProxySettingsModal } from "./WebProxySettingsModal";
import { WebProxyAuthModal } from "./WebProxyAuthModal";
import { WebProxyCachePeerModal } from "./WebProxyCachePeerModal";
import { WebProxyListenAddressModal } from "./WebProxyListenAddressModal";
import { WebProxySquidGuardModal } from "./WebProxySquidGuardModal";
import { WebProxyRuleModal } from "./WebProxyRuleModal";
import { WebProxySourceGroupModal } from "./WebProxySourceGroupModal";
import { WebProxyTimePeriodModal } from "./WebProxyTimePeriodModal";
import { timePeriodDayKey } from "./time-period-days";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";

type Tab = "general" | "authentication" | "cache-peers" | "listen" | "url-filtering";

/** What a page confirm was opened for. */
type ConfirmSubject =
  | { kind: "deletePeer" | "deleteListen" | "deleteRule" | "deleteGroup" | "deletePeriod"; name: string }
  | { kind: "clear"; target: keyof typeof CLEAR_TARGETS }
  | { kind: "urlFiltering"; disable: boolean };

export function WebProxyContent() {
  const t = useTranslations("webproxy");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.WEBPROXY);

  const [config, setConfig] = useState<WebProxyConfig | null>(null);
  const [caps, setCaps] = useState<WebProxyCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept in state: a failed load and its retry swap the page for the spinner, and an uncontrolled Tabs would reset.
  const [activeTab, setActiveTab] = useState<Tab>("general");
  // Bumped on every open, so each modal starts from the loaded values.
  const [modalKey, setModalKey] = useState(0);

  // Modal state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [squidguardOpen, setSquidguardOpen] = useState(false);
  const [peerOpen, setPeerOpen] = useState(false);
  const [editingPeer, setEditingPeer] = useState<CachePeer | null>(null);
  const [listenOpen, setListenOpen] = useState(false);
  const [editingListen, setEditingListen] = useState<ListenAddress | null>(null);
  const [ruleOpen, setRuleOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<SquidGuardRule | null>(null);
  const [groupOpen, setGroupOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<SquidGuardSourceGroup | null>(null);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [editingPeriod, setEditingPeriod] = useState<SquidGuardTimePeriod | null>(null);

  // The action stays set after close so the dialog text does not change while it animates out.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [loads] = useState(() => new Loads());
  const loadData = useCallback(
    async (refresh: boolean) => {
      const overtaken = loads.begin();
      try {
        const [configData, capsData] = await Promise.all([
          webProxyService.getConfig(refresh),
          webProxyService.getCapabilities(),
        ]);
        if (overtaken()) return;
        setConfig(configData);
        setCaps(capsData);
        setError(null);
      } catch (err) {
        if (!overtaken()) setError(caughtMessage(err, t("content.loadFailed")));
      } finally {
        if (!overtaken()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [t, loads],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // A reload keeps the page (and an open modal) mounted; only the first load and a retry show the spinner.
  const reload = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  const writeBusy = refreshing;

  // Every open remounts the modal (`key`), so it seeds its fields from the loaded values.
  const openModal = (open: (value: boolean) => void) => {
    setModalKey((key) => key + 1);
    open(true);
  };

  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const onSuccess = () => void reload();
    const remove = (
      title: string,
      name: string,
      run: () => Promise<unknown>,
      confirmLabel = tc("delete"),
    ): PageConfirmAction => ({
      title,
      description: t.rich("content.deleteConfirm", { name, code: (chunks) => <span className="font-mono">{chunks}</span> }),
      confirmLabel,
      failedMessage: tc("operationFailed"),
      destructive: true,
      run,
      onSuccess,
    });
    switch (subject.kind) {
      case "deletePeer":
        return remove(t("content.deleteCachePeer"), subject.name, () => webProxyService.deleteCachePeer(subject.name));
      case "deleteListen":
        return remove(t("content.deleteListenAddress"), subject.name, () => webProxyService.deleteListenAddress(subject.name));
      case "deleteRule":
        return remove(t("content.deleteFilterRule"), subject.name, () => webProxyService.deleteRule(subject.name));
      case "deleteGroup":
        return remove(t("content.deleteSourceGroup"), subject.name, () => webProxyService.deleteSourceGroup(subject.name));
      case "deletePeriod":
        return remove(t("content.deleteTimePeriod"), subject.name, () => webProxyService.deleteTimePeriod(subject.name));
      case "clear": {
        const titles = {
          webproxy: t("content.deleteWebProxy"),
          authentication: t("content.clearAuthentication"),
          urlFiltering: t("content.clearUrlFiltering"),
          squidguard: t("content.clearSquidGuard"),
        };
        const runs = {
          webproxy: () => webProxyService.deleteWebProxy(),
          authentication: () => webProxyService.clearAuthentication(),
          urlFiltering: () => webProxyService.clearUrlFiltering(),
          squidguard: () => webProxyService.clearSquidGuard(),
        };
        // Deleting the whole service is a delete; the other targets clear a section.
        const label = subject.target === "webproxy" ? tc("delete") : tc("clear");
        return remove(titles[subject.target], CLEAR_TARGETS[subject.target], runs[subject.target], label);
      }
      case "urlFiltering":
        return {
          title: subject.disable ? t("content.disableFilteringTitle") : t("content.enableFilteringTitle"),
          description: subject.disable ? t("content.disableFilteringDescription") : t("content.enableFilteringDescription"),
          confirmLabel: subject.disable ? t("content.disable") : t("content.enable"),
          failedMessage: tc("operationFailed"),
          destructive: subject.disable,
          run: () => webProxyService.setUrlFilteringDisabled(subject.disable),
          onSuccess,
        };
    }
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWritePermission) return;
    setConfirmSubject(subject);
    setConfirm(pageConfirm(subject));
    setConfirmOpen(true);
  };

  if (loading) {
    return <PageLoading />;
  }

  if (!config || !caps) {
    return <PageLoadFailed message={error ?? t("content.loadFailed")} onRetry={retry} />;
  }

  const sg = config.url_filtering.squidguard;
  const listenCount = config.listen_addresses.length;
  const peerCount = config.cache_peers.length;
  const ruleCount = sg.rules.length;
  const sourceGroupNames = sg.source_groups.map((g) => g.name);
  const timePeriodNames = sg.time_periods.map((t) => t.name);
  const authConfigured = !!(config.authentication.method || config.authentication.ldap.server);
  const squidGuardConfigured = squidGuardHasConfig(sg);
  const urlFilteringConfigured = config.url_filtering.disable || squidGuardConfigured;
  const isConfigured = listenCount > 0 || config.default_port != null;

  // A refresh that no longer shows the subject the confirm was opened for closes it.
  const subjectPresent = (subject: ConfirmSubject): boolean => {
    switch (subject.kind) {
      case "deletePeer":
        return config.cache_peers.some((p) => p.name === subject.name);
      case "deleteListen":
        return config.listen_addresses.some((a) => a.address === subject.name);
      case "deleteRule":
        return sg.rules.some((r) => r.number === subject.name);
      case "deleteGroup":
        return sourceGroupNames.includes(subject.name);
      case "deletePeriod":
        return timePeriodNames.includes(subject.name);
      case "clear":
        return {
          webproxy: isConfigured,
          authentication: authConfigured,
          urlFiltering: urlFilteringConfigured,
          squidguard: squidGuardConfigured,
        }[subject.target];
      case "urlFiltering":
        return config.url_filtering.disable !== subject.disable;
    }
  };
  if (confirmOpen && (confirmSubject === null || !subjectPresent(confirmSubject))) setConfirmOpen(false);

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Globe className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                  {!hasWritePermission && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                  <Badge variant={isConfigured ? "default" : "secondary"} className={isConfigured ? "bg-green-500/10 text-green-600 border-green-500/20" : ""}>
                    {isConfigured ? t("content.configured") : tc("notConfigured")}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {t("content.subtitle")}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {hasWritePermission && (
                <Button variant="outline" size="sm" onClick={() => openModal(setSettingsOpen)} disabled={writeBusy}>
                  <Settings2 className="h-4 w-4 mr-2" />
                  {t("content.editSettings")}
                </Button>
              )}
              {hasWritePermission && isConfigured && (
                <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => openConfirm({ kind: "clear", target: "webproxy" })} disabled={writeBusy}>
                  <Trash2 className="h-4 w-4 mr-2" />
                  {tc("delete")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={refreshing}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-primary/10"><Network className="h-4 w-4 text-primary" /></div>
                  <div>
                    <p className="text-2xl font-bold">{config.default_port ?? "3128"}</p>
                    <p className="text-xs text-muted-foreground">{t("content.defaultPort")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-primary/10"><Server className="h-4 w-4 text-primary" /></div>
                  <div>
                    <p className="text-2xl font-bold">{listenCount}</p>
                    <p className="text-xs text-muted-foreground">{t("content.listenAddresses")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-primary/10"><Globe className="h-4 w-4 text-primary" /></div>
                  <div>
                    <p className="text-2xl font-bold">{peerCount}</p>
                    <p className="text-xs text-muted-foreground">{t("content.cachePeers")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-primary/10"><ShieldCheck className="h-4 w-4 text-primary" /></div>
                  <div>
                    <p className="text-2xl font-bold">{ruleCount}</p>
                    <p className="text-xs text-muted-foreground">{t("content.filterRules")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as Tab)}>
            <TabsList>
              <TabsTrigger value="general">{t("content.tabs.general")}</TabsTrigger>
              <TabsTrigger value="authentication">{t("content.tabs.authentication")}</TabsTrigger>
              <TabsTrigger value="cache-peers">{t("content.cachePeers")}</TabsTrigger>
              <TabsTrigger value="listen">{t("content.listenAddresses")}</TabsTrigger>
              <TabsTrigger value="url-filtering">{t("content.tabs.urlFiltering")}</TabsTrigger>
            </TabsList>

            {/* General Tab */}
            <TabsContent value="general" className="space-y-4 mt-4">
              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <h3 className="font-semibold">{t("content.proxySettings")}</h3>
                  {hasWritePermission && (
                    <Button size="sm" variant="outline" onClick={() => openModal(setSettingsOpen)} disabled={writeBusy}>
                      <Settings2 className="h-4 w-4 mr-2" />{tc("edit")}
                    </Button>
                  )}
                </div>
                <CardContent className="pt-4">
                  <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
                    <Row label={t("content.defaultPort")} value={config.default_port ?? tc("defaultPlaceholder", { value: "3128" })} />
                    <Row label={t("content.diskCacheSize")} value={config.cache_size != null ? `${config.cache_size} MB` : tc("defaultPlaceholder", { value: "100 MB" })} />
                    <Row label={t("content.memCacheSize")} value={config.mem_cache_size != null ? `${config.mem_cache_size} MB` : tc("defaultPlaceholder", { value: "20 MB" })} />
                    <Row label={t("content.maxObjectSize")} value={config.maximum_object_size != null ? `${config.maximum_object_size} KB` : "—"} />
                    <Row label={t("content.minObjectSize")} value={config.minimum_object_size != null ? `${config.minimum_object_size} KB` : "—"} />
                    <Row label={t("content.replyBodyMaxSize")} value={config.reply_body_max_size != null ? `${config.reply_body_max_size} KB` : "—"} />
                    <Row label={t("content.outgoingAddress")} value={config.outgoing_address ?? "—"} />
                    <Row label={t("content.appendDomain")} value={config.append_domain ?? "—"} />
                    <Row label={t("content.accessLogging")} value={config.disable_access_log ? tc("disabled") : tc("enabled")} />
                  </div>
                </CardContent>
              </Card>

              <div className="grid grid-cols-2 gap-4">
                <ChipCard title={t("content.safePorts")} items={config.safe_ports} />
                <ChipCard title={t("content.sslSafePorts")} items={config.ssl_safe_ports} />
                <ChipCard title={t("content.blockedDomains")} items={config.domain_block} />
                <ChipCard title={t("content.noncachedDomains")} items={config.domain_noncache} />
                <ChipCard title={t("content.blockedMimeTypes")} items={config.reply_block_mime} />
              </div>
            </TabsContent>

            {/* Authentication Tab */}
            <TabsContent value="authentication" className="mt-4">
              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <h3 className="font-semibold">{t("content.proxyAuthentication")}</h3>
                  <div className="flex items-center gap-2">
                    {authConfigured && hasWritePermission && (
                      <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => openConfirm({ kind: "clear", target: "authentication" })} disabled={writeBusy}>
                        <Trash2 className="h-4 w-4 mr-2" />{tc("clear")}
                      </Button>
                    )}
                    {hasWritePermission && (
                      <Button size="sm" variant="outline" onClick={() => openModal(setAuthOpen)} disabled={writeBusy}>
                        <KeyRound className="h-4 w-4 mr-2" />{authConfigured ? tc("edit") : t("content.configure")}
                      </Button>
                    )}
                  </div>
                </div>
                {!authConfigured ? (
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <KeyRound className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground">{t("content.authNotConfigured")}</p>
                    <p className="text-xs text-muted-foreground">{t("content.authNotConfiguredHelp")}</p>
                  </CardContent>
                ) : (
                  <CardContent className="pt-4">
                    <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
                      <Row label={t("content.method")} value={config.authentication.method ?? "—"} />
                      <Row label={t("content.realm")} value={config.authentication.realm ?? "—"} />
                      <Row label={t("content.helperProcesses")} value={config.authentication.children ?? tc("defaultPlaceholder", { value: "5" })} />
                      <Row label={t("content.credentialsTtl")} value={config.authentication.credentials_ttl != null ? t("content.minutes", { value: String(config.authentication.credentials_ttl) }) : tc("defaultPlaceholder", { value: t("content.minutes", { value: "60" }) })} />
                      <Row label={t("content.ldapServer")} value={config.authentication.ldap.server ?? "—"} />
                      <Row label={t("content.ldapPort")} value={config.authentication.ldap.port ?? tc("defaultPlaceholder", { value: "389" })} />
                      <Row label={t("content.ldapVersion")} value={config.authentication.ldap.version ?? tc("defaultPlaceholder", { value: "3" })} />
                      {/* eslint-disable-next-line vymanager/no-untranslated-text -- LDAP terms */}
                      <Row label="Base DN" value={config.authentication.ldap.base_dn ?? "—"} />
                      {/* eslint-disable-next-line vymanager/no-untranslated-text -- LDAP terms */}
                      <Row label="Bind DN" value={config.authentication.ldap.bind_dn ?? "—"} />
                      <Row label={t("content.useSslTls")} value={config.authentication.ldap.use_ssl ? t("content.yes") : t("content.no")} />
                      <Row label={t("content.persistentConnection")} value={config.authentication.ldap.persistent_connection ? t("content.yes") : t("content.no")} />
                    </div>
                  </CardContent>
                )}
              </Card>
            </TabsContent>

            {/* Cache Peers Tab */}
            <TabsContent value="cache-peers" className="mt-4">
              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <h3 className="font-semibold">{t("content.cachePeers")}</h3>
                  {hasWritePermission && (
                    <Button size="sm" variant="outline" onClick={() => { setEditingPeer(null); openModal(setPeerOpen); }} disabled={writeBusy}>
                      <Plus className="h-4 w-4 mr-2" />{t("content.addPeer")}
                    </Button>
                  )}
                </div>
                {peerCount === 0 ? (
                  <CardContent className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                    {t("content.noCachePeers")}
                  </CardContent>
                ) : (
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("content.address")}</TableHead>
                          <TableHead>{t("content.type")}</TableHead>
                          <TableHead>{t("content.httpPort")}</TableHead>
                          <TableHead>{t("content.icpPort")}</TableHead>
                          <TableHead>{t("content.options")}</TableHead>
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.cache_peers.map((p) => (
                          <TableRow key={p.name}>
                            <TableCell className="font-mono">{p.name}</TableCell>
                            <TableCell className="font-mono">{p.address ?? "—"}</TableCell>
                            <TableCell>{p.type ?? tc("shown.parent")}</TableCell>
                            <TableCell className="font-mono">{p.http_port ?? "3128"}</TableCell>
                            <TableCell className="font-mono">{p.icp_port ?? "0"}</TableCell>
                            <TableCell className="font-mono text-xs">{p.options ?? "—"}</TableCell>
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tc("edit")} title={tc("edit")} onClick={() => { setEditingPeer(p); openModal(setPeerOpen); }} disabled={writeBusy}><Pencil className="h-4 w-4" /></Button>
                                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" aria-label={tc("delete")} title={tc("delete")} onClick={() => openConfirm({ kind: "deletePeer", name: p.name })} disabled={writeBusy}><Trash2 className="h-4 w-4" /></Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                )}
              </Card>
            </TabsContent>

            {/* Listen Addresses Tab */}
            <TabsContent value="listen" className="mt-4">
              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <h3 className="font-semibold">{t("content.listenAddresses")}</h3>
                  {hasWritePermission && (
                    <Button size="sm" variant="outline" onClick={() => { setEditingListen(null); openModal(setListenOpen); }} disabled={writeBusy}>
                      <Plus className="h-4 w-4 mr-2" />{t("content.addAddress")}
                    </Button>
                  )}
                </div>
                {listenCount === 0 ? (
                  <CardContent className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                    {t("content.noListenAddresses")}
                  </CardContent>
                ) : (
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("content.address")}</TableHead>
                          <TableHead>{tc("port")}</TableHead>
                          <TableHead>{t("content.transparentMode")}</TableHead>
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.listen_addresses.map((a) => (
                          <TableRow key={a.address}>
                            <TableCell className="font-mono">{a.address}</TableCell>
                            <TableCell className="font-mono">{a.port ?? tc("shown.default")}</TableCell>
                            <TableCell>{a.disable_transparent ? <Badge variant="secondary">{tc("disabled")}</Badge> : <Badge variant="secondary" className="bg-green-500/10 text-green-600">{tc("enabled")}</Badge>}</TableCell>
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tc("edit")} title={tc("edit")} onClick={() => { setEditingListen(a); openModal(setListenOpen); }} disabled={writeBusy}><Pencil className="h-4 w-4" /></Button>
                                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" aria-label={tc("delete")} title={tc("delete")} onClick={() => openConfirm({ kind: "deleteListen", name: a.address })} disabled={writeBusy}><Trash2 className="h-4 w-4" /></Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                )}
              </Card>
            </TabsContent>

            {/* URL Filtering Tab */}
            <TabsContent value="url-filtering" className="space-y-4 mt-4">
              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold">squidGuard</h3>
                    {config.url_filtering.disable && <Badge variant="secondary" className="bg-muted text-muted-foreground">{tc("disabled")}</Badge>}
                  </div>
                  <div className="flex items-center gap-2">
                    {hasWritePermission && (
                      <Button size="sm" variant="outline" onClick={() => openConfirm({ kind: "urlFiltering", disable: !config.url_filtering.disable })} disabled={writeBusy}>
                        {config.url_filtering.disable ? t("content.enable") : t("content.disable")}
                      </Button>
                    )}
                    {hasWritePermission && squidGuardConfigured && (
                      <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => openConfirm({ kind: "clear", target: "squidguard" })} disabled={writeBusy}>
                        <Trash2 className="h-4 w-4 mr-2" />{t("content.clearSquidGuard")}
                      </Button>
                    )}
                    {hasWritePermission && urlFilteringConfigured && (
                      <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => openConfirm({ kind: "clear", target: "urlFiltering" })} disabled={writeBusy}>
                        <Trash2 className="h-4 w-4 mr-2" />{t("content.clearUrlFiltering")}
                      </Button>
                    )}
                    {hasWritePermission && (
                      <Button size="sm" variant="outline" onClick={() => openModal(setSquidguardOpen)} disabled={writeBusy}>
                        <Settings2 className="h-4 w-4 mr-2" />{t("content.editFiltering")}
                      </Button>
                    )}
                  </div>
                </div>
                <CardContent className="pt-4">
                  <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
                    <Row label={t("content.defaultAction")} value={sg.default_action ?? tc("defaultPlaceholder", { value: tc("shown.allow") })} />
                    <Row label={t("content.redirectUrl")} value={sg.redirect_url ?? tc("defaultPlaceholder", { value: "block.vyos.net" })} />
                    <Row label={t("squidguard.autoUpdateHour")} value={sg.auto_update_hour ?? "—"} />
                    <Row label={t("content.safeSearch")} value={sg.enable_safe_search ? tc("enabled") : tc("disabled")} />
                    <Row label={t("content.allowIpaddrUrl")} value={sg.allow_ipaddr_url ? t("content.yes") : t("content.no")} />
                  </div>
                  <div className="grid grid-cols-2 gap-4 mt-4">
                    <ChipCard title={t("content.allowCategories")} items={sg.allow_categories} />
                    <ChipCard title={t("content.blockCategories")} items={sg.block_categories} />
                    <ChipCard title={t("content.localBlock")} items={sg.local_block} />
                    <ChipCard title={t("content.localAllow")} items={sg.local_ok} />
                  </div>
                </CardContent>
              </Card>

              {/* Source Groups */}
              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <h3 className="font-semibold">{t("content.sourceGroups")}</h3>
                  {hasWritePermission && (
                    <Button size="sm" variant="outline" onClick={() => { setEditingGroup(null); openModal(setGroupOpen); }} disabled={writeBusy}>
                      <Plus className="h-4 w-4 mr-2" />{t("content.addGroup")}
                    </Button>
                  )}
                </div>
                {sg.source_groups.length === 0 ? (
                  <CardContent className="flex items-center justify-center py-8 text-sm text-muted-foreground">{t("content.noSourceGroups")}</CardContent>
                ) : (
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("content.addresses")}</TableHead>
                          <TableHead>{t("content.domains")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sg.source_groups.map((g) => (
                          <TableRow key={g.name}>
                            <TableCell className="font-mono">{g.name}</TableCell>
                            <TableCell><CellChips items={g.address} /></TableCell>
                            <TableCell><CellChips items={g.domain} /></TableCell>
                            <TableCell className="text-sm">{g.description ?? "—"}</TableCell>
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tc("edit")} title={tc("edit")} onClick={() => { setEditingGroup(g); openModal(setGroupOpen); }} disabled={writeBusy}><Pencil className="h-4 w-4" /></Button>
                                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" aria-label={tc("delete")} title={tc("delete")} onClick={() => openConfirm({ kind: "deleteGroup", name: g.name })} disabled={writeBusy}><Trash2 className="h-4 w-4" /></Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                )}
              </Card>

              {/* Time Periods */}
              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <h3 className="font-semibold">{t("content.timePeriods")}</h3>
                  {hasWritePermission && (
                    <Button size="sm" variant="outline" onClick={() => { setEditingPeriod(null); openModal(setPeriodOpen); }} disabled={writeBusy}>
                      <Plus className="h-4 w-4 mr-2" />{t("content.addPeriod")}
                    </Button>
                  )}
                </div>
                {sg.time_periods.length === 0 ? (
                  <CardContent className="flex items-center justify-center py-8 text-sm text-muted-foreground">{t("content.noTimePeriods")}</CardContent>
                ) : (
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("content.days")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sg.time_periods.map((period) => (
                          <TableRow key={period.name}>
                            <TableCell className="font-mono">{period.name}</TableCell>
                            <TableCell>
                              <CellChips items={period.days.map((d) => {
                                const key = timePeriodDayKey(d.day);
                                const label = key ? t(`period.days.${key}`) : d.day;
                                return `${label}${d.time ? ` ${d.time}` : ""}`;
                              })} />
                            </TableCell>
                            <TableCell className="text-sm">{period.description ?? "—"}</TableCell>
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tc("edit")} title={tc("edit")} onClick={() => { setEditingPeriod(period); openModal(setPeriodOpen); }} disabled={writeBusy}><Pencil className="h-4 w-4" /></Button>
                                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" aria-label={tc("delete")} title={tc("delete")} onClick={() => openConfirm({ kind: "deletePeriod", name: period.name })} disabled={writeBusy}><Trash2 className="h-4 w-4" /></Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                )}
              </Card>

              {/* Rules */}
              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <h3 className="font-semibold">{t("content.filterRules")}</h3>
                  {hasWritePermission && (
                    <Button size="sm" variant="outline" onClick={() => { setEditingRule(null); openModal(setRuleOpen); }} disabled={writeBusy}>
                      <Plus className="h-4 w-4 mr-2" />{t("content.addRule")}
                    </Button>
                  )}
                </div>
                {ruleCount === 0 ? (
                  <CardContent className="flex items-center justify-center py-8 text-sm text-muted-foreground">{t("content.noFilterRules")}</CardContent>
                ) : (
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("content.rule")}</TableHead>
                          <TableHead>{t("content.sourceGroup")}</TableHead>
                          <TableHead>{t("content.timePeriod")}</TableHead>
                          <TableHead>{t("content.defaultAction")}</TableHead>
                          <TableHead>{t("content.blockCategories")}</TableHead>
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sg.rules.map((r) => (
                          <TableRow key={r.number}>
                            <TableCell className="font-mono">{r.number}</TableCell>
                            <TableCell className="font-mono">{r.source_group ?? tc("shown.any")}</TableCell>
                            <TableCell className="font-mono">{r.time_period ?? tc("shown.always")}</TableCell>
                            <TableCell>{r.default_action ?? tc("shown.allow")}</TableCell>
                            <TableCell><CellChips items={r.block_categories} /></TableCell>
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tc("edit")} title={tc("edit")} onClick={() => { setEditingRule(r); openModal(setRuleOpen); }} disabled={writeBusy}><Pencil className="h-4 w-4" /></Button>
                                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" aria-label={tc("delete")} title={tc("delete")} onClick={() => openConfirm({ kind: "deleteRule", name: r.number })} disabled={writeBusy}><Trash2 className="h-4 w-4" /></Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                )}
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Modals: each open remounts its modal (`key`), which seeds its fields from the loaded values. */}
      <WebProxySettingsModal
        key={`settings-${modalKey}`}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={config}
        caps={caps}
        onSubmit={async (newConfig) => {
          await webProxyService.saveSettings(config, newConfig);
          await reload();
        }}
      />

      <WebProxyAuthModal
        key={`auth-${modalKey}`}
        open={authOpen}
        onOpenChange={setAuthOpen}
        auth={config.authentication}
        caps={caps}
        onSubmit={async (auth) => {
          await webProxyService.saveAuthentication(config.authentication, auth);
          await reload();
        }}
      />

      <WebProxyCachePeerModal
        key={`peer-${modalKey}`}
        open={peerOpen}
        onOpenChange={setPeerOpen}
        peer={editingPeer}
        existingNames={config.cache_peers.map((p) => p.name)}
        caps={caps}
        onSubmit={async (peer) => {
          await webProxyService.saveCachePeer(peer, editingPeer);
          await reload();
        }}
      />

      <WebProxyListenAddressModal
        key={`listen-${modalKey}`}
        open={listenOpen}
        onOpenChange={setListenOpen}
        listenAddress={editingListen}
        existingAddresses={config.listen_addresses.map((a) => a.address)}
        caps={caps}
        onSubmit={async (addr) => {
          await webProxyService.saveListenAddress(addr, editingListen);
          await reload();
        }}
      />

      <WebProxySquidGuardModal
        key={`squidguard-${modalKey}`}
        open={squidguardOpen}
        onOpenChange={setSquidguardOpen}
        squidguard={sg}
        caps={caps}
        onSubmit={async (newSg) => {
          await webProxyService.saveSquidGuardGlobal(sg, newSg);
          await reload();
        }}
      />

      <WebProxyRuleModal
        key={`rule-${modalKey}`}
        open={ruleOpen}
        onOpenChange={setRuleOpen}
        rule={editingRule}
        caps={caps}
        sourceGroups={sourceGroupNames}
        timePeriods={timePeriodNames}
        existingNumbers={sg.rules.map((r) => r.number)}
        onSubmit={async (rule) => {
          await webProxyService.saveRule(rule, editingRule);
          await reload();
        }}
      />

      <WebProxySourceGroupModal
        key={`group-${modalKey}`}
        open={groupOpen}
        onOpenChange={setGroupOpen}
        sourceGroup={editingGroup}
        existingNames={sourceGroupNames}
        onSubmit={async (group) => {
          await webProxyService.saveSourceGroup(group, editingGroup);
          await reload();
        }}
      />

      <WebProxyTimePeriodModal
        key={`period-${modalKey}`}
        open={periodOpen}
        onOpenChange={setPeriodOpen}
        timePeriod={editingPeriod}
        caps={caps}
        existingNames={timePeriodNames}
        onSubmit={async (period) => {
          await webProxyService.saveTimePeriod(period, editingPeriod);
          await reload();
        }}
      />

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </>
  );
}

/** CLI node each clear action deletes, shown in the confirm text. */
const CLEAR_TARGETS = {
  webproxy: "service webproxy",
  authentication: "service webproxy authentication",
  urlFiltering: "service webproxy url-filtering",
  squidguard: "service webproxy url-filtering squidguard",
} as const;

/** The parser returns an empty squidguard object when the node is absent. */
function squidGuardHasConfig(sg: SquidGuard): boolean {
  const lists = [
    sg.allow_categories,
    sg.block_categories,
    sg.log,
    sg.local_block,
    sg.local_block_keyword,
    sg.local_block_url,
    sg.local_ok,
    sg.local_ok_url,
    sg.rules,
    sg.source_groups,
    sg.time_periods,
  ];
  return (
    lists.some((list) => list.length > 0) ||
    sg.allow_ipaddr_url ||
    sg.enable_safe_search ||
    !!sg.default_action ||
    !!sg.redirect_url ||
    sg.auto_update_hour != null
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

function ChipCard({ title, items }: { title: string; items: string[] }) {
  return (
    <Card>
      <div className="p-3 border-b"><h4 className="font-semibold text-sm">{title}</h4></div>
      <CardContent className="pt-3">
        {items.length === 0 ? (
          <span className="text-sm text-muted-foreground">—</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {items.map((i) => <Badge key={i} variant="secondary" className="font-mono text-xs">{i}</Badge>)}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CellChips({ items }: { items: string[] }) {
  if (items.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((i) => <Badge key={i} variant="secondary" className="font-mono text-xs">{i}</Badge>)}
    </div>
  );
}
