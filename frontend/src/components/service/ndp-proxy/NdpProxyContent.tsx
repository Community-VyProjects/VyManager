"use client";

import { Fragment, useState, useEffect, useCallback } from "react";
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
  Network,
  RefreshCw,
  Pencil,
  Trash2,
  Plus,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  ndpProxyService,
  NdpProxyCapabilities,
  NdpProxyConfig,
  NdpProxyInterface,
} from "@/lib/api/ndp-proxy";
import { prefixDraft } from "@/lib/api/ndp-proxy-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { NdpProxyGlobalModal } from "./NdpProxyGlobalModal";
import { NdpProxyInterfaceModal } from "./NdpProxyInterfaceModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

/** What a page confirm was opened for. */
type ConfirmSubject = { kind: "deleteInterface"; name: string } | { kind: "removeService" };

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

  // The action stays set after close so the dialog text does not change while it animates out.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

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
        setError(caughtMessage(err, t("content.loadFailed")));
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

  const writeBusy = refreshing;

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirm(
      subject.kind === "deleteInterface"
        ? {
            title: t("delete.title"),
            description: t.rich("delete.description", {
              name: subject.name,
              mono: (chunks) => <span className="font-mono font-semibold">{chunks}</span>,
            }),
            confirmLabel: tc("remove"),
            failedMessage: tc("operationFailed"),
            destructive: true,
            run: () => ndpProxyService.deleteInterface(subject.name),
            onSuccess: () => void reload(),
          }
        : {
            title: t("remove.title"),
            description: t("remove.description"),
            confirmLabel: tc("apply"),
            failedMessage: t("remove.failed"),
            destructive: true,
            run: () => ndpProxyService.deleteService(),
            onSuccess: () => void reload(),
          },
    );
    setConfirmOpen(true);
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
        <FormErrorLine message={error} />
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

  // A refresh that no longer shows the subject the confirm was opened for closes it.
  const subjectPresent =
    confirmSubject?.kind === "deleteInterface"
      ? existingNames.includes(confirmSubject.name)
      : config.configured;
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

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
                  onClick={() => openConfirm({ kind: "removeService" })}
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
            <div className="mt-3">
              <FormErrorLine message={error} />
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
                          <TableCell className="text-muted-foreground" onClick={(e) => e.stopPropagation()}>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              aria-expanded={expandedInterface === iface.name}
                              aria-label={t("content.prefixesOf", { name: iface.name })}
                              onClick={() =>
                                setExpandedInterface(expandedInterface === iface.name ? null : iface.name)
                              }
                            >
                              {expandedInterface === iface.name ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </Button>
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
                                  aria-label={tc("edit")}
                                  onClick={() => openInterfaceModal(iface)}
                                  disabled={writeBusy}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive hover:text-destructive"
                                  aria-label={tc("delete")}
                                  onClick={() => openConfirm({ kind: "deleteInterface", name: iface.name })}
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

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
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
