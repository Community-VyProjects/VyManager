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
  Network,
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
  ndpProxyService,
  NdpProxyCapabilities,
  NdpProxyConfig,
  NdpProxyInterface,
} from "@/lib/api/ndp-proxy";
import { prefixDraft } from "@/lib/api/ndp-proxy-save-ops";
import type { ApiError } from "@/lib/types/api";
import { NdpProxyGlobalModal } from "./NdpProxyGlobalModal";
import { NdpProxyInterfaceModal } from "./NdpProxyInterfaceModal";
import { DeleteNdpProxyInterfaceModal } from "./DeleteNdpProxyInterfaceModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

export function NdpProxyContent() {
  const t = useTranslations("ndpProxy");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.NDP_PROXY);

  const [config, setConfig] = useState<NdpProxyConfig | null>(null);
  const [capabilities, setCapabilities] = useState<NdpProxyCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedInterface, setExpandedInterface] = useState<string | null>(null);

  const [globalModalOpen, setGlobalModalOpen] = useState(false);
  const [interfaceModalOpen, setInterfaceModalOpen] = useState(false);
  const [editingInterface, setEditingInterface] = useState<NdpProxyInterface | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NdpProxyInterface | null>(null);

  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeSaving, setRemoveSaving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [caps, cfg] = await Promise.all([
          ndpProxyService.getCapabilities(),
          ndpProxyService.getConfig(refresh),
        ]);
        setCapabilities(caps);
        setConfig(cfg);
        setError(null);
      } catch (err) {
        setError((err as ApiError).message || t("content.loadFailed"));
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
      await ndpProxyService.deleteService();
      setRemoveOpen(false);
      void reload();
    } catch (err) {
      setRemoveError((err as ApiError).message || t("remove.failed"));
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

  const features = capabilities.features;
  const totalPrefixes = config.interfaces.reduce((sum, i) => sum + i.prefixes.length, 0);
  const disabledInterfaces = config.interfaces.filter((i) => i.disabled).length;
  const existingNames = config.interfaces.map((i) => i.name);
  const msValue = (value: number | null, fallback: number) =>
    value !== null
      ? t("content.msValue", { value })
      : t("content.defaultValue", { value: t("content.msValue", { value: fallback }) });

  const openInterfaceModal = (iface: NdpProxyInterface | null) => {
    setEditingInterface(iface);
    setInterfaceModalOpen(true);
  };

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Network className="h-5 w-5 text-primary" />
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
                  {!hasWrite && (
                    <Badge variant="secondary">{tc("readOnly")}</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {t("content.subtitle")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {hasWrite && (
                <Button size="sm" onClick={() => setGlobalModalOpen(true)} disabled={writeBusy}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {t("content.editSettings")}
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
              icon={<Network className="h-4 w-4 text-primary" />}
              iconBg="bg-primary/10"
              label={t("content.totalInterfaces")}
              value={String(config.interfaces.length)}
            />
            <StatCard
              icon={<Network className="h-4 w-4 text-primary" />}
              iconBg="bg-primary/10"
              label={t("content.totalPrefixes")}
              value={String(totalPrefixes)}
            />
            <StatCard
              icon={<Network className="h-4 w-4 text-amber-500" />}
              iconBg="bg-amber-500/10"
              label={t("content.disabledInterfaces")}
              value={String(disabledInterfaces)}
            />
          </div>

          {/* Global Settings card */}
          <Card>
            <CardHeader className="pb-2 pt-4 px-4">
              <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                <Network className="h-4 w-4" />
                {t("content.globalSettings")}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              <div className="flex items-center gap-4 text-sm">
                <span className="text-muted-foreground">{t("content.routeRefresh")}</span>
                <span className="font-mono">
                  {msValue(config.route_refresh, features.route_refresh.default)}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Interfaces card */}
          <Card>
            <CardHeader className="pb-2 pt-4 px-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                  <Network className="h-4 w-4" />
                  {t("content.interfaces")}
                </CardTitle>
                {hasWrite && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openInterfaceModal(null)}
                    disabled={writeBusy}
                  >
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
                      <TableHead className="w-8" />
                      <TableHead>{t("content.colInterface")}</TableHead>
                      <TableHead>{tc("status")}</TableHead>
                      <TableHead>{t("content.colTimeout")}</TableHead>
                      <TableHead>{t("content.colTtl")}</TableHead>
                      <TableHead>{t("content.colPrefixes")}</TableHead>
                      {hasWrite && <TableHead className="w-[80px]" />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {config.interfaces.map((iface) => (
                      <Fragment key={iface.name}>
                        <TableRow
                          className="cursor-pointer"
                          onClick={() =>
                            setExpandedInterface(
                              expandedInterface === iface.name ? null : iface.name
                            )
                          }
                        >
                          <TableCell className="text-muted-foreground">
                            {expandedInterface === iface.name ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </TableCell>
                          <TableCell className="font-mono font-medium">
                            {iface.name}
                            {iface.enable_router_bit && (
                              <Badge variant="secondary" className="ml-2 text-xs">{t("content.routerBitBadge")}</Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="secondary"
                              className={
                                iface.disabled
                                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                  : "bg-green-500/10 text-green-600 dark:text-green-500"
                              }
                            >
                              {iface.disabled ? tc("disabled") : tc("enabled")}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground font-mono">
                            {msValue(iface.timeout, features.interface_timeout.default)}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground font-mono">
                            {msValue(iface.ttl, features.interface_ttl.default)}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {iface.prefixes.length}
                          </TableCell>
                          {hasWrite && (
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() => openInterfaceModal(iface)}
                                  disabled={writeBusy}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive hover:text-destructive"
                                  onClick={() => setDeleteTarget(iface)}
                                  disabled={writeBusy}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          )}
                        </TableRow>

                        {/* Expanded prefix rows */}
                        {expandedInterface === iface.name && iface.prefixes.length > 0 && (
                          <TableRow>
                            <TableCell colSpan={hasWrite ? 7 : 6} className="bg-muted/30 py-2 px-4">
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead className="text-xs h-7">{t("content.colPrefix")}</TableHead>
                                    <TableHead className="text-xs h-7">{tc("status")}</TableHead>
                                    <TableHead className="text-xs h-7">{t("content.colMode")}</TableHead>
                                    <TableHead className="text-xs h-7">{t("content.colFwdInterface")}</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {iface.prefixes.map((prefix) => (
                                    <TableRow key={prefix.prefix}>
                                      <TableCell className="font-mono text-sm py-1.5">
                                        {prefix.prefix}
                                      </TableCell>
                                      <TableCell className="py-1.5">
                                        {prefix.disabled ? (
                                          <Badge variant="secondary" className="text-xs bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                            {tc("disabled")}
                                          </Badge>
                                        ) : (
                                          <Badge variant="secondary" className="text-xs bg-green-500/10 text-green-600 dark:text-green-500">
                                            {tc("enabled")}
                                          </Badge>
                                        )}
                                      </TableCell>
                                      <TableCell className="py-1.5">
                                        <Badge variant="secondary" className="text-xs">
                                          {tc(`shown.${prefixDraft(prefix).mode}`)}
                                        </Badge>
                                      </TableCell>
                                      <TableCell className="font-mono text-sm text-muted-foreground py-1.5">
                                        {prefix.interface ?? "—"}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </TableCell>
                          </TableRow>
                        )}

                        {expandedInterface === iface.name && iface.prefixes.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={hasWrite ? 7 : 6} className="bg-muted/30 py-3 px-4 text-sm text-muted-foreground text-center">
                              {t("content.noPrefixes")}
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
                    <Network className="h-6 w-6 text-muted-foreground/50" />
                  </div>
                  <p className="text-sm font-medium mb-1">{t("content.emptyTitle")}</p>
                  <p className="text-xs text-muted-foreground">
                    {t("content.emptyHint")}
                  </p>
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

      {globalModalOpen && (
        <NdpProxyGlobalModal
          open={globalModalOpen}
          onOpenChange={setGlobalModalOpen}
          config={config}
          routeRefresh={features.route_refresh}
          onSuccess={() => void reload()}
        />
      )}

      {interfaceModalOpen && (
        <NdpProxyInterfaceModal
          open={interfaceModalOpen}
          onOpenChange={setInterfaceModalOpen}
          existing={editingInterface}
          existingNames={existingNames}
          timeout={features.interface_timeout}
          ttl={features.interface_ttl}
          onSuccess={() => void reload()}
        />
      )}

      {deleteTarget && (
        <DeleteNdpProxyInterfaceModal
          open={!!deleteTarget}
          onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
          interfaceName={deleteTarget.name}
          prefixCount={deleteTarget.prefixes.length}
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
