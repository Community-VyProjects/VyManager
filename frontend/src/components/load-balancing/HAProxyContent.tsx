"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tabs, TabsContent, TabsList, TabsTrigger,
} from "@/components/ui/tabs";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  AlertCircle, Database, Globe, Info, Pencil, Plus,
  RefreshCw, Search, Server, Settings2, Trash2, Zap,
} from "lucide-react";
import {
  lbService, type LBConfig, type LBCapabilities,
} from "@/lib/api/load-balancing";
import { backendDeleteIssue, usesSsl } from "@/lib/api/load-balancing-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { shownSection, type SectionPick } from "@/lib/query-tabs";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { HAProxyBackendModal } from "./HAProxyBackendModal";
import { HAProxyServiceModal } from "./HAProxyServiceModal";
import { HAProxyGlobalsModal } from "./HAProxyGlobalsModal";
import { HAProxyQuickSetupModal } from "./HAProxyQuickSetupModal";
import { SslIcon, useHaproxyIssueText } from "./HAProxyFields";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";

const HAPROXY_TABS = ["backends", "services"] as const;
type HaproxyTab = (typeof HAPROXY_TABS)[number];

type OpenDialog = "globals" | "quickSetup" | "backend" | "service";

export function HAProxyContent() {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const issueText = useHaproxyIssueText();
  const searchParams = useSearchParams();
  const { canWrite } = usePermissions();
  const canEdit = canWrite(FeatureGroup.LOAD_BALANCING);

  const [config, setConfig] = useState<LBConfig | null>(null);
  const [capabilities, setCapabilities] = useState<LBCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [backendSearch, setBackendSearch] = useState("");
  const [serviceSearch, setServiceSearch] = useState("");

  // Create dialogs; an edit starts on the detail page.
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // A tab from the URL applies until the user picks one for that URL.
  const [pickedTab, setPickedTab] = useState<SectionPick<HaproxyTab> | null>(null);
  const link = searchParams.toString();
  const tab = shownSection(HAPROXY_TABS, searchParams.get("tab"), link, pickedTab) ?? "backends";

  const [loads] = useState(() => new Loads());
  const loadData = useCallback(async (refresh = false) => {
    const overtaken = loads.begin();
    try {
      const [cap, cfg] = await Promise.all([
        lbService.getCapabilities(),
        lbService.getConfig(refresh),
      ]);
      if (overtaken()) return;
      setCapabilities(cap);
      setConfig(cfg);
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
    loadData();
  }, [loadData]);

  const handleRefresh = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const reload = () => void handleRefresh();
  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };

  const proxy = config?.reverse_proxy;
  const localAddresses = config?.local_addresses ?? [];
  const backends = proxy?.backends ?? [];
  const services = proxy?.services ?? [];

  const openConfirm = (action: Pick<PageConfirmAction, "title" | "description" | "confirmLabel" | "run">) => {
    setConfirm({ ...action, failedMessage: tc("deleteFailed"), destructive: true, onSuccess: reload });
    setConfirmOpen(true);
  };

  const confirmRemove = (description: string) =>
    openConfirm({
      title: t("content.removeTitle"),
      description,
      confirmLabel: tc("remove"),
      run: () => lbService.deleteReverseProxy(),
    });

  // VyOS refuses the section without a backend or without a service, so the last one goes with the whole of it.
  const confirmDeleteBackend = (name: string) => {
    if (backends.length === 1) {
      confirmRemove(t("content.removeLastBackend", { name }));
      return;
    }
    openConfirm({
      title: t("content.deleteBackendTitle", { name }),
      description: t("content.deleteBackendDescription"),
      confirmLabel: tc("delete"),
      run: async () => {
        const issue = backendDeleteIssue(services, name);
        if (issue) throw new Error(issueText(issue));
        await lbService.deleteBackend(name);
      },
    });
  };

  const confirmDeleteService = (name: string) => {
    if (services.length === 1) {
      confirmRemove(t("content.removeLastService", { name }));
      return;
    }
    openConfirm({
      title: t("content.deleteServiceTitle", { name }),
      description: t("content.deleteServiceDescription"),
      confirmLabel: tc("delete"),
      run: () => lbService.deleteService(name),
    });
  };

  const filteredBackends = backends.filter(
    (b) =>
      b.name.toLowerCase().includes(backendSearch.toLowerCase()) ||
      b.description?.toLowerCase().includes(backendSearch.toLowerCase())
  );

  const filteredServices = services.filter(
    (s) =>
      s.name.toLowerCase().includes(serviceSearch.toLowerCase()) ||
      s.description?.toLowerCase().includes(serviceSearch.toLowerCase())
  );

  if (loading) {
    return <PageLoading />;
  }

  if (error && !config) {
    return <PageLoadFailed message={error} onRetry={() => void handleRefresh()} busy={refreshing} />;
  }

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">HAProxy</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {t("content.subtitle")}
            {capabilities && (
              <span className="ml-2">
                <Badge variant="outline" className="text-xs">{capabilities.rp_key}</Badge>
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && proxy?.configured && (
            <Button
              variant="outline" size="sm" className="text-destructive hover:text-destructive"
              disabled={refreshing}
              onClick={() => confirmRemove(t("content.removeDescription"))}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              {t("content.remove")}
            </Button>
          )}
          {canEdit && (
            <Button variant="outline" size="sm" onClick={() => setDialog("globals")} disabled={refreshing}>
              <Settings2 className="h-4 w-4 mr-2" />
              {t("globals.title")}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
            {tc("refresh")}
          </Button>
        </div>
      </div>

      <FormErrorLine message={error} />

      {/* VyOS constraint: both backend + service must exist together */}
      {backends.length === 0 && services.length === 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-blue-500/30 bg-blue-500/5 p-4">
          <Info className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-blue-700 dark:text-blue-400">{t("content.gettingStartedTitle")}</p>
            <p className="text-xs text-blue-600/80 dark:text-blue-400/80 mt-0.5">
              {t.rich("content.gettingStartedBody", { strong: (chunks) => <strong>{chunks}</strong> })}
            </p>
          </div>
          {canEdit && (
            <Button size="sm" disabled={refreshing} onClick={() => setDialog("quickSetup")} className="shrink-0">
              <Zap className="h-3.5 w-3.5 mr-1.5" />
              {t("quickSetup")}
            </Button>
          )}
        </div>
      )}

      {/* Imbalance warning */}
      {((backends.length > 0 && services.length === 0) || (backends.length === 0 && services.length > 0)) && (
        <div className="flex items-start gap-3 rounded-lg border border-yellow-500/30 bg-yellow-500/5 p-4">
          <AlertCircle className="h-4 w-4 text-yellow-600 dark:text-yellow-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-medium text-yellow-700 dark:text-yellow-400">{t("content.incompleteTitle")}</p>
            <p className="text-xs text-yellow-600/80 dark:text-yellow-400/80 mt-0.5">
              {backends.length === 0
                ? t("content.incompleteNoBackends")
                : t("content.incompleteNoServices")}
            </p>
          </div>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10">
                <Database className="h-4 w-4 text-blue-500" />
              </div>
              <div>
                <p className="text-2xl font-bold">{backends.length}</p>
                <p className="text-xs text-muted-foreground">{t("backends")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-green-500/10">
                <Globe className="h-4 w-4 text-green-500" />
              </div>
              <div>
                <p className="text-2xl font-bold">{services.length}</p>
                <p className="text-xs text-muted-foreground">{t("services")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-500/10">
                <Server className="h-4 w-4 text-purple-500" />
              </div>
              <div>
                <p className="text-2xl font-bold">
                  {backends.reduce((sum, b) => sum + b.servers.length, 0)}
                </p>
                <p className="text-xs text-muted-foreground">{t("content.totalServers")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <Tabs value={tab} onValueChange={(id) => setPickedTab({ link, id: id as HaproxyTab })}>
        <TabsList>
          <TabsTrigger value="backends">
            {t("backends")}
            <Badge variant="secondary" className="ml-2 text-xs">{backends.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="services">
            {t("services")}
            <Badge variant="secondary" className="ml-2 text-xs">{services.length}</Badge>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="backends" className="mt-4">
          <div className="rounded-lg border border-border bg-card">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <div className="relative w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  className="pl-9 h-8 text-sm"
                  placeholder={t("content.searchBackends")}
                  aria-label={t("content.searchBackends")}
                  value={backendSearch}
                  onChange={(e) => setBackendSearch(e.target.value)}
                />
              </div>
              {canEdit && (
                <Button size="sm" disabled={refreshing} onClick={() => setDialog("backend")}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> {t("content.addBackend")}
                </Button>
              )}
            </div>

            {backends.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted mb-3">
                  <Database className="h-5 w-5 text-muted-foreground" />
                </div>
                <p className="text-sm font-medium">{t("content.noBackends")}</p>
                <p className="text-xs text-muted-foreground mt-1 mb-4">
                  {services.length === 0
                    ? t("content.useQuickSetupHint")
                    : t("content.noBackendsHint")}
                </p>
                {canEdit && (
                  <div className="flex gap-2">
                    {services.length === 0 && (
                      <Button size="sm" disabled={refreshing} onClick={() => setDialog("quickSetup")}>
                        <Zap className="h-3.5 w-3.5 mr-1" /> {t("quickSetup")}
                      </Button>
                    )}
                    <Button size="sm" variant="outline" disabled={refreshing} onClick={() => setDialog("backend")}>
                      <Plus className="h-3.5 w-3.5 mr-1" />
                      {services.length === 0 ? t("content.backendOnly") : t("content.addBackend")}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <ScrollArea>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("mode")}</TableHead>
                      <TableHead>{t("balanceAlgorithm")}</TableHead>
                      <TableHead>{t("servers")}</TableHead>
                      <TableHead>{t("healthCheck")}</TableHead>
                      <TableHead>SSL</TableHead>
                      <TableHead>{t("rules")}</TableHead>
                      <TableHead className="w-20" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredBackends.map((backend) => (
                      <TableRow key={backend.name} className="group">
                        <TableCell>
                          <Link
                            href={`/load-balancing/haproxy/backend/${encodeURIComponent(backend.name)}`}
                            className="font-medium text-sm hover:underline hover:text-primary"
                          >
                            {backend.name}
                          </Link>
                          {backend.description && (
                            <p className="text-xs text-muted-foreground">{backend.description}</p>
                          )}
                        </TableCell>
                        <TableCell>
                          {backend.mode ? (
                            <Badge variant="outline" className="text-xs uppercase">{backend.mode}</Badge>
                          ) : (
                            <span className="text-sm text-muted-foreground">{tc("default")}</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="text-sm text-muted-foreground">{backend.balance ?? tc("default")}</span>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <Server className="h-3.5 w-3.5 text-muted-foreground" />
                            <span className="text-sm">{backend.servers.length}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          {backend.http_check || backend.health_check ? (
                            <Badge variant="secondary" className="text-xs">{backend.http_check ? t("httpCheck") : backend.health_check}</Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {usesSsl(backend.ssl)
                            ? <SslIcon />
                            : <span className="text-xs text-muted-foreground">—</span>
                          }
                        </TableCell>
                        <TableCell>
                          {backend.rules.length > 0 ? (
                            <Link href={`/load-balancing/haproxy/backend/${encodeURIComponent(backend.name)}?tab=rules`}>
                              <Badge variant="secondary" className="text-xs cursor-pointer hover:bg-secondary/80">
                                {t("content.ruleCount", { count: backend.rules.length })}
                              </Badge>
                            </Link>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {canEdit && (
                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <Button asChild variant="ghost" size="sm" className="h-7 w-7 p-0">
                                <Link href={`/load-balancing/haproxy/backend/${encodeURIComponent(backend.name)}`} aria-label={tc("edit")}>
                                  <Pencil className="h-3.5 w-3.5" />
                                </Link>
                              </Button>
                              <Button
                                variant="ghost" size="sm"
                                className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                                disabled={refreshing}
                                aria-label={tc("delete")}
                                onClick={() => confirmDeleteBackend(backend.name)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                    {filteredBackends.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                          {tc("noMatch", { search: backendSearch })}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </ScrollArea>
            )}
          </div>
        </TabsContent>

        <TabsContent value="services" className="mt-4">
          <div className="rounded-lg border border-border bg-card">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <div className="relative w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  className="pl-9 h-8 text-sm"
                  placeholder={t("content.searchServices")}
                  aria-label={t("content.searchServices")}
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                />
              </div>
              {canEdit && (
                <Button size="sm" disabled={refreshing} onClick={() => setDialog("service")}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> {t("content.addService")}
                </Button>
              )}
            </div>

            {services.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted mb-3">
                  <Globe className="h-5 w-5 text-muted-foreground" />
                </div>
                <p className="text-sm font-medium">{t("content.noServices")}</p>
                <p className="text-xs text-muted-foreground mt-1 mb-4">
                  {backends.length === 0
                    ? t("content.useQuickSetupHint")
                    : t("content.noServicesHint")}
                </p>
                {canEdit && (
                  <div className="flex gap-2">
                    {backends.length === 0 && (
                      <Button size="sm" disabled={refreshing} onClick={() => setDialog("quickSetup")}>
                        <Zap className="h-3.5 w-3.5 mr-1" /> {t("quickSetup")}
                      </Button>
                    )}
                    <Button size="sm" variant="outline" disabled={refreshing} onClick={() => setDialog("service")}>
                      <Plus className="h-3.5 w-3.5 mr-1" />
                      {backends.length === 0 ? t("content.serviceOnly") : t("content.addService")}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <ScrollArea>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("mode")}</TableHead>
                      <TableHead>{tc("port")}</TableHead>
                      <TableHead>{t("backends")}</TableHead>
                      <TableHead>SSL</TableHead>
                      <TableHead>{t("rules")}</TableHead>
                      <TableHead className="w-20" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredServices.map((svc) => (
                      <TableRow key={svc.name} className="group">
                        <TableCell>
                          <Link
                            href={`/load-balancing/haproxy/service/${encodeURIComponent(svc.name)}`}
                            className="font-medium text-sm hover:underline hover:text-primary"
                          >
                            {svc.name}
                          </Link>
                          {svc.description && (
                            <p className="text-xs text-muted-foreground">{svc.description}</p>
                          )}
                        </TableCell>
                        <TableCell>
                          {svc.mode ? (
                            <Badge variant="outline" className="text-xs uppercase">{svc.mode}</Badge>
                          ) : (
                            <span className="text-sm text-muted-foreground">{tc("default")}</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="text-sm font-mono">{svc.port ?? "—"}</span>
                        </TableCell>
                        <TableCell>
                          {svc.backends.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {svc.backends.slice(0, 2).map((be) => (
                                <Badge key={be} variant="outline" className="text-xs">{be}</Badge>
                              ))}
                              {svc.backends.length > 2 && (
                                <Badge variant="outline" className="text-xs">+{svc.backends.length - 2}</Badge>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {usesSsl(svc.ssl) ? (
                            <div className="flex items-center gap-1">
                              <SslIcon />
                              {svc.redirect_http_to_https && (
                                <Badge variant="outline" className="text-xs">{t("content.redirectBadge")}</Badge>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {svc.rules.length > 0 ? (
                            <Link href={`/load-balancing/haproxy/service/${encodeURIComponent(svc.name)}?tab=rules`}>
                              <Badge variant="secondary" className="text-xs cursor-pointer hover:bg-secondary/80">
                                {t("content.ruleCount", { count: svc.rules.length })}
                              </Badge>
                            </Link>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {canEdit && (
                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <Button asChild variant="ghost" size="sm" className="h-7 w-7 p-0">
                                <Link href={`/load-balancing/haproxy/service/${encodeURIComponent(svc.name)}`} aria-label={tc("edit")}>
                                  <Pencil className="h-3.5 w-3.5" />
                                </Link>
                              </Button>
                              <Button
                                variant="ghost" size="sm"
                                className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                                disabled={refreshing}
                                aria-label={tc("delete")}
                                onClick={() => confirmDeleteService(svc.name)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                    {filteredServices.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                          {tc("noMatch", { search: serviceSearch })}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </ScrollArea>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {proxy && capabilities && dialog === "quickSetup" && (
        <HAProxyQuickSetupModal
          proxy={proxy}
          localAddresses={localAddresses}
          capabilities={capabilities}
          onOpenChange={closeDialog}
          onSuccess={reload}
        />
      )}
      {proxy && capabilities && dialog === "globals" && (
        <HAProxyGlobalsModal proxy={proxy} capabilities={capabilities} onOpenChange={closeDialog} onSuccess={reload} />
      )}
      {proxy && capabilities && dialog === "backend" && (
        <HAProxyBackendModal backend={null} proxy={proxy} capabilities={capabilities} onOpenChange={closeDialog} onSuccess={reload} />
      )}
      {proxy && capabilities && dialog === "service" && (
        <HAProxyServiceModal
          service={null}
          proxy={proxy}
          localAddresses={localAddresses}
          capabilities={capabilities}
          onOpenChange={closeDialog}
          onSuccess={reload}
        />
      )}

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </div>
  );
}
