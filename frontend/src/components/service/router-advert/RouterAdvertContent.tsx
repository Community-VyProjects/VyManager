"use client";

import { Fragment, useState, useEffect, useCallback, type MouseEvent } from "react";
import { useTranslations } from "next-intl";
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Radio,
  RefreshCw,
  Pencil,
  Trash2,
  Plus,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  routerAdvertService,
  type RouterAdvertCapabilities,
  type RouterAdvertConfig,
  type RouterAdvertInterface,
} from "@/lib/api/router-advert";
import { thrownMessage } from "@/lib/api-error";
import { RouterAdvertInterfaceModal } from "./RouterAdvertInterfaceModal";
import { DeleteRouterAdvertInterfaceModal } from "./DeleteRouterAdvertInterfaceModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

export function RouterAdvertContent() {
  const t = useTranslations("routerAdvert");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.ROUTER_ADVERT);

  const [config, setConfig] = useState<RouterAdvertConfig | null>(null);
  const [capabilities, setCapabilities] = useState<RouterAdvertCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedInterface, setExpandedInterface] = useState<string | null>(null);

  // The edited / deleted subject stays set after close so the dialog text does not change while it animates out.
  const [interfaceModalOpen, setInterfaceModalOpen] = useState(false);
  const [interfaceModalKey, setInterfaceModalKey] = useState(0);
  const [editingInterface, setEditingInterface] = useState<RouterAdvertInterface | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteKey, setDeleteKey] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<RouterAdvertInterface | null>(null);

  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeSaving, setRemoveSaving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [caps, cfg] = await Promise.all([
          routerAdvertService.getCapabilities(),
          routerAdvertService.getConfig(refresh),
        ]);
        setCapabilities(caps);
        setConfig(cfg);
        setError(null);
      } catch (err) {
        setError(thrownMessage(err, t("content.loadFailed")));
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

  const reload = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  const writeBusy = refreshing || removeSaving;

  const openInterfaceModal = (iface: RouterAdvertInterface | null) => {
    setEditingInterface(iface);
    setInterfaceModalKey((k) => k + 1);
    setInterfaceModalOpen(true);
  };

  const openDelete = (iface: RouterAdvertInterface) => {
    setDeleteTarget(iface);
    setDeleteKey((k) => k + 1);
    setDeleteOpen(true);
  };

  const openRemove = () => {
    setRemoveError(null);
    setRemoveOpen(true);
  };

  const handleRemoveOpenChange = (next: boolean) => {
    if (!next && removeSaving) return;
    setRemoveOpen(next);
  };

  const handleRemove = async (event: MouseEvent) => {
    event.preventDefault();
    if (!hasWrite) return;
    setRemoveSaving(true);
    setRemoveError(null);
    try {
      await routerAdvertService.deleteService();
      setRemoveOpen(false);
      void reload();
    } catch (err) {
      setRemoveError(thrownMessage(err, t("remove.failed")));
    } finally {
      setRemoveSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (!config || !capabilities) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-destructive whitespace-pre-wrap">{error}</p>
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  const defaults = capabilities.defaults;
  const totalPrefixes = config.interfaces.reduce((s, i) => s + i.prefixes.length, 0);
  const totalRoutes = config.interfaces.reduce((s, i) => s + i.routes.length, 0);
  const configuredNames = config.interfaces.map((i) => i.name);
  const defaultValue = (value: string) => t("content.defaultValue", { value });

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Radio className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                  <Badge
                    variant={config.configured ? "default" : "secondary"}
                    className={config.configured ? "bg-green-500/10 text-green-600 border-green-500/20" : ""}
                  >
                    {config.configured ? t("content.configured") : t("content.unconfigured")}
                  </Badge>
                  {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">{t("content.subtitle")}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {hasWrite && (
                <Button size="sm" onClick={() => openInterfaceModal(null)} disabled={writeBusy}>
                  <Plus className="h-4 w-4 mr-2" />
                  {tc("addInterface")}
                </Button>
              )}
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={openRemove}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("content.removeService")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={writeBusy}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mt-3 flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span className="whitespace-pre-wrap">{error}</span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 p-6 pt-4 overflow-auto space-y-6">
          {/* Stat cards */}
          <div className="grid grid-cols-3 gap-4">
            <StatCard
              icon={<Radio className="h-4 w-4 text-primary" />}
              iconBg="bg-primary/10"
              label={t("content.totalInterfaces")}
              value={String(config.interfaces.length)}
            />
            <StatCard
              icon={<Radio className="h-4 w-4 text-primary" />}
              iconBg="bg-primary/10"
              label={t("content.totalPrefixes")}
              value={String(totalPrefixes)}
            />
            <StatCard
              icon={<Radio className="h-4 w-4 text-primary" />}
              iconBg="bg-primary/10"
              label={t("content.totalRoutes")}
              value={String(totalRoutes)}
            />
          </div>

          {/* Interfaces card */}
          <Card>
            <CardHeader className="pb-2 pt-4 px-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                  <Radio className="h-4 w-4" />
                  {t("content.interfaces")}
                </CardTitle>
                {hasWrite && (
                  <Button size="sm" variant="outline" onClick={() => openInterfaceModal(null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-1" />
                    {tc("addInterface")}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              {config.interfaces.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8" aria-label={t("content.colExpand")} />
                      <TableHead>{t("content.colInterface")}</TableHead>
                      <TableHead>{t("content.colManaged")}</TableHead>
                      <TableHead>{t("content.colOtherConfig")}</TableHead>
                      <TableHead>{t("content.colPreference")}</TableHead>
                      <TableHead>{t("content.colPrefixes")}</TableHead>
                      <TableHead>{t("content.colRoutes")}</TableHead>
                      {hasWrite && <TableHead className="w-[80px]">{tc("actions")}</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {config.interfaces.map((iface) => (
                      <Fragment key={iface.name}>
                        <TableRow
                          className="cursor-pointer"
                          onClick={() => setExpandedInterface(expandedInterface === iface.name ? null : iface.name)}
                        >
                          <TableCell className="text-muted-foreground">
                            {expandedInterface === iface.name ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </TableCell>
                          <TableCell className="font-mono font-medium">{iface.name}</TableCell>
                          <TableCell>
                            <Badge
                              variant="secondary"
                              className={
                                iface.managed_flag
                                  ? "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                                  : "text-muted-foreground"
                              }
                            >
                              {iface.managed_flag ? t("content.yes") : t("content.no")}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="secondary"
                              className={
                                iface.other_config_flag
                                  ? "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                                  : "text-muted-foreground"
                              }
                            >
                              {iface.other_config_flag ? t("content.yes") : t("content.no")}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {iface.default_preference ?? defaultValue(defaults.default_preference)}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">{iface.prefixes.length}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">{iface.routes.length}</TableCell>
                          {hasWrite && (
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() => openInterfaceModal(iface)}
                                  disabled={writeBusy}
                                  aria-label={t("content.editInterface", { name: iface.name })}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive hover:text-destructive"
                                  onClick={() => openDelete(iface)}
                                  disabled={writeBusy}
                                  aria-label={t("content.deleteInterface", { name: iface.name })}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          )}
                        </TableRow>

                        {expandedInterface === iface.name && (
                          <TableRow>
                            <TableCell colSpan={hasWrite ? 8 : 7} className="bg-muted/30 py-3 px-4">
                              <ExpandedDetail iface={iface} defaults={defaults} />
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <div className="rounded-full p-3 bg-muted mb-3">
                    <Radio className="h-6 w-6 text-muted-foreground/50" />
                  </div>
                  <p className="text-sm font-medium mb-1">{t("content.emptyTitle")}</p>
                  <p className="text-xs text-muted-foreground">{t("content.emptyHint")}</p>
                  {hasWrite && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-4"
                      onClick={() => openInterfaceModal(null)}
                      disabled={writeBusy}
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      {tc("addInterface")}
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {hasWrite && (
        <RouterAdvertInterfaceModal
          key={`interface-${interfaceModalKey}`}
          open={interfaceModalOpen}
          onOpenChange={setInterfaceModalOpen}
          existing={editingInterface}
          configuredNames={configuredNames}
          capabilities={capabilities}
          onSuccess={() => void reload()}
        />
      )}

      {hasWrite && deleteTarget && (
        <DeleteRouterAdvertInterfaceModal
          key={`delete-${deleteKey}`}
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          interfaceName={deleteTarget.name}
          configuredNames={configuredNames}
          prefixCount={deleteTarget.prefixes.length}
          routeCount={deleteTarget.routes.length}
          nat64Count={deleteTarget.nat64_prefixes.length}
          onSuccess={() => void reload()}
        />
      )}

      <AlertDialog open={removeOpen} onOpenChange={handleRemoveOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("remove.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("remove.description")}</AlertDialogDescription>
          </AlertDialogHeader>

          {removeError && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
              <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
              <p className="text-sm text-destructive whitespace-pre-wrap">{removeError}</p>
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeSaving}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRemove}
              disabled={removeSaving}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {removeSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("remove.apply")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ---- Expanded detail panel ----

function ExpandedDetail({
  iface,
  defaults,
}: {
  iface: RouterAdvertInterface;
  defaults: RouterAdvertCapabilities["defaults"];
}) {
  const t = useTranslations("routerAdvert");
  const defaultValue = (value: string) => t("content.defaultValue", { value });
  const flagBadge = (label: string, tone: string) => (
    <Badge variant="secondary" className={`text-xs ${tone}`}>
      {label}
    </Badge>
  );
  const amber = "bg-amber-500/10 text-amber-600 dark:text-amber-400";
  return (
    <div className="space-y-4">
      {/* Prefixes */}
      {iface.prefixes.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
            {t("detail.prefixes")}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs h-7">{t("detail.prefix")}</TableHead>
                <TableHead className="text-xs h-7">{t("detail.validLt")}</TableHead>
                <TableHead className="text-xs h-7">{t("detail.preferredLt")}</TableHead>
                <TableHead className="text-xs h-7">{t("detail.flags")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {iface.prefixes.map((p) => (
                <TableRow key={p.prefix}>
                  <TableCell className="font-mono text-sm py-1.5">{p.prefix}</TableCell>
                  <TableCell className="text-sm py-1.5 text-muted-foreground">
                    {p.valid_lifetime ?? defaultValue(defaults.prefix_valid_lifetime)}
                  </TableCell>
                  <TableCell className="text-sm py-1.5 text-muted-foreground">
                    {p.preferred_lifetime ?? defaultValue(defaults.prefix_preferred_lifetime)}
                  </TableCell>
                  <TableCell className="py-1.5">
                    <div className="flex gap-1 flex-wrap">
                      {p.decrement_lifetime && flagBadge(t("detail.decrementLifetime"), "")}
                      {p.deprecate_prefix && flagBadge(t("detail.deprecatePrefix"), "")}
                      {p.no_autonomous_flag && flagBadge(t("detail.noAutonomous"), amber)}
                      {p.no_on_link_flag && flagBadge(t("detail.noOnLink"), amber)}
                      {!p.decrement_lifetime && !p.deprecate_prefix && !p.no_autonomous_flag && !p.no_on_link_flag && (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Routes */}
      {iface.routes.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
            {t("detail.routes")}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs h-7">{t("detail.route")}</TableHead>
                <TableHead className="text-xs h-7">{t("detail.preference")}</TableHead>
                <TableHead className="text-xs h-7">{t("detail.validLt")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {iface.routes.map((r) => (
                <TableRow key={r.route}>
                  <TableCell className="font-mono text-sm py-1.5">{r.route}</TableCell>
                  <TableCell className="text-sm py-1.5 text-muted-foreground">
                    {r.route_preference ?? defaultValue(defaults.route_preference)}
                  </TableCell>
                  <TableCell className="text-sm py-1.5 text-muted-foreground">
                    {r.valid_lifetime ?? defaultValue(defaults.route_valid_lifetime)}
                    {r.no_remove_route && (
                      <Badge variant="secondary" className="ml-2 text-xs bg-blue-500/10 text-blue-600 dark:text-blue-400">
                        {t("detail.noRemoveRoute")}
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* NAT64 */}
      {iface.nat64_prefixes.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
            {t("detail.nat64Prefixes")}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs h-7">{t("detail.nat64Prefix")}</TableHead>
                <TableHead className="text-xs h-7">{t("detail.validLt")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {iface.nat64_prefixes.map((n) => (
                <TableRow key={n.prefix}>
                  <TableCell className="font-mono text-sm py-1.5">{n.prefix}</TableCell>
                  <TableCell className="text-sm py-1.5 text-muted-foreground">
                    {n.valid_lifetime ?? defaultValue(defaults.nat64prefix_valid_lifetime)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* DNS */}
      {(iface.name_server.length > 0 || iface.dnssl.length > 0) && (
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
            {t("detail.dns")}
          </p>
          <div className="space-y-1.5 text-sm">
            {iface.name_server.length > 0 && (
              <div className="flex gap-2">
                <span className="text-muted-foreground w-28 shrink-0">{t("detail.nameServers")}</span>
                <span className="font-mono">{iface.name_server.join(", ")}</span>
              </div>
            )}
            {iface.dnssl.length > 0 && (
              <div className="flex gap-2">
                <span className="text-muted-foreground w-28 shrink-0">{t("detail.searchList")}</span>
                <span>{iface.dnssl.join(", ")}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {iface.prefixes.length === 0 &&
        iface.routes.length === 0 &&
        iface.nat64_prefixes.length === 0 &&
        iface.name_server.length === 0 &&
        iface.dnssl.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-2">{t("detail.noAdditional")}</p>
        )}
    </div>
  );
}

// ---- StatCard ----

interface StatCardProps {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: string;
}

function StatCard({ icon, iconBg, label, value }: StatCardProps) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-3">
          <div className={`rounded-md p-2 ${iconBg}`}>{icon}</div>
          <div>
            <p className="text-2xl font-bold">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
