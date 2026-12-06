"use client";

import { useState, useEffect, useCallback, type MouseEvent } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  Radio,
  ShieldCheck,
  MapPin,
  Power,
  Loader2,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  lldpService,
  type LLDPConfig,
  type LLDPCapabilities,
  type LLDPInterface,
} from "@/lib/api/lldp";
import type { ApiError } from "@/lib/types/api";
import { LLDPSettingsModal } from "./LLDPSettingsModal";
import { LLDPInterfaceModal } from "./LLDPInterfaceModal";
import { DeleteLLDPInterfaceModal } from "./DeleteLLDPInterfaceModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

type ModeKey = "rxTx" | "rx" | "tx" | "disable";

const MODE_KEYS: Record<string, ModeKey> = {
  "rx-tx": "rxTx",
  rx: "rx",
  tx: "tx",
  disable: "disable",
};

/** The interface's effective mode: 1.5 `mode` (or its default), 1.4 `disable`. */
function effectiveMode(iface: LLDPInterface, capabilities: LLDPCapabilities): string {
  if (capabilities.features.interface_mode) {
    return iface.mode ?? capabilities.defaults.mode ?? "rx-tx";
  }
  return iface.disable ? "disable" : "rx-tx";
}

type ServiceAction = "enable" | "remove";

export function LLDPContent() {
  const t = useTranslations("lldp");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.LLDP);

  const [config, setConfig] = useState<LLDPConfig | null>(null);
  const [capabilities, setCapabilities] = useState<LLDPCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [interfaceModalOpen, setInterfaceModalOpen] = useState(false);
  const [editingInterface, setEditingInterface] = useState<LLDPInterface | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  // The service action the confirm dialog shows, kept after close so its text
  // does not flip during the close animation, and the `configured` state it
  // was opened for: a refresh that changes it closes the dialog.
  const [serviceAction, setServiceAction] = useState<ServiceAction>("enable");
  const [serviceOpenFor, setServiceOpenFor] = useState<boolean | null>(null);
  const [serviceSaving, setServiceSaving] = useState(false);
  const [serviceError, setServiceError] = useState<string | null>(null);

  const loadData = useCallback(
    async (refreshData: boolean) => {
      try {
        const [cfg, caps] = await Promise.all([
          lldpService.getConfig(refreshData),
          lldpService.getCapabilities(),
        ]);
        setConfig(cfg);
        setCapabilities(caps);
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

  const refresh = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  const openService = (action: ServiceAction) => {
    if (!config) return;
    setServiceError(null);
    setServiceAction(action);
    setServiceOpenFor(config.configured);
  };

  const handleServiceOpenChange = (next: boolean) => {
    if (!next && serviceSaving) return;
    if (!next) setServiceOpenFor(null);
  };

  const handleService = async (event: MouseEvent) => {
    event.preventDefault();
    if (!hasWrite) return;
    setServiceSaving(true);
    setServiceError(null);
    try {
      await lldpService.setService(serviceAction === "enable");
      setServiceOpenFor(null);
      void refresh();
    } catch (err) {
      setServiceError(
        (err as ApiError).message ||
          t(serviceAction === "enable" ? "service.enableFailed" : "service.removeFailed"),
      );
    } finally {
      setServiceSaving(false);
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
        <p className="text-destructive whitespace-pre-wrap">{error ?? t("content.loadFailed")}</p>
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  if (serviceOpenFor !== null && serviceOpenFor !== config.configured && !serviceSaving) {
    setServiceOpenFor(null);
  }
  const serviceOpen = serviceOpenFor !== null && serviceOpenFor === config.configured;

  const protocols = capabilities.values.legacy_protocols.filter(
    (protocol) => config.legacy_protocols[protocol as keyof LLDPConfig["legacy_protocols"]],
  );
  const existingNames = config.interfaces.map((i) => i.name);
  const writeBusy = refreshing || serviceSaving;

  const modeLabel = (mode: string) => {
    const key = MODE_KEYS[mode];
    return key ? t(`mode.${key}`) : mode;
  };

  const locationSummary = (iface: LLDPInterface) => {
    const parts: string[] = [];
    const coordinate = iface.location?.coordinate_based;
    if (coordinate) {
      const value = [coordinate.latitude, coordinate.longitude].filter(Boolean).join(", ");
      parts.push(value ? t("location.coord", { value }) : t("location.coordinate"));
    }
    if (iface.location?.elin) parts.push(t("location.elin", { value: iface.location.elin }));
    return parts.length > 0 ? parts.join(" · ") : "—";
  };

  const openAdd = () => {
    setEditingInterface(null);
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
                  <h1 className="text-2xl font-bold text-foreground">LLDP</h1>
                  {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">{t("content.subtitle")}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {hasWrite && (
                <Button size="sm" onClick={() => setSettingsOpen(true)} disabled={writeBusy}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {t("content.editSettings")}
                </Button>
              )}
              {hasWrite && !config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openService("enable")}
                  disabled={writeBusy}
                >
                  <Power className="h-4 w-4 mr-2" />
                  {t("service.enable")}
                </Button>
              )}
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openService("remove")}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("service.remove")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={writeBusy}>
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
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <StatCard
              icon={<Power className="h-4 w-4 text-primary" />}
              label={t("content.service")}
              value={config.configured ? tc("enabled") : tc("disabled")}
            />
            <StatCard
              icon={<MapPin className="h-4 w-4 text-primary" />}
              label={t("content.managementAddresses")}
              value={String(config.management_addresses.length)}
            />
            <StatCard
              icon={<ShieldCheck className="h-4 w-4 text-primary" />}
              label="SNMP"
              value={config.snmp_enabled ? tc("enabled") : tc("disabled")}
            />
            <StatCard
              icon={<Radio className="h-4 w-4 text-primary" />}
              label={t("content.legacyProtocols")}
              value={`${protocols.length} / ${capabilities.values.legacy_protocols.length}`}
            />
          </div>

          {/* Global Settings */}
          <Card>
            <CardHeader className="pb-2 pt-4 px-4">
              <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                <Network className="h-4 w-4" />
                {t("content.globalSettings")}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 space-y-4">
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-2">
                  {t("content.managementAddresses")}
                </p>
                {config.management_addresses.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {config.management_addresses.map((addr) => (
                      <Badge key={addr} variant="secondary" className="font-mono">
                        {addr}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("content.noneConfigured")}</p>
                )}
              </div>

              <div>
                <p className="text-xs font-medium text-muted-foreground mb-2">
                  {t("content.legacyDiscoveryProtocols")}
                </p>
                {protocols.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {protocols.map((protocol) => (
                      <Badge
                        key={protocol}
                        variant="secondary"
                        className="font-mono bg-blue-500/10 text-blue-600 dark:text-blue-400"
                      >
                        {protocol}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("content.noneActive")}</p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Interfaces */}
          <Card>
            <CardHeader className="pb-2 pt-4 px-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                  <Network className="h-4 w-4" />
                  {t("content.interfaceOverrides")}
                </CardTitle>
                {hasWrite && (
                  <Button size="sm" variant="outline" onClick={openAdd} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-1" />
                    {t("content.addOverride")}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              {config.interfaces.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("content.colInterface")}</TableHead>
                      <TableHead>{t("content.colMode")}</TableHead>
                      <TableHead>{t("content.colLocation")}</TableHead>
                      {hasWrite && <TableHead className="w-[80px]" />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {config.interfaces.map((iface) => {
                      const mode = effectiveMode(iface, capabilities);
                      return (
                        <TableRow key={iface.name}>
                          <TableCell className="font-mono font-medium">{iface.name}</TableCell>
                          <TableCell>
                            <Badge
                              variant="secondary"
                              className={
                                mode === "disable"
                                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                  : "bg-green-500/10 text-green-600 dark:text-green-500"
                              }
                            >
                              {modeLabel(mode)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {locationSummary(iface)}
                          </TableCell>
                          {hasWrite && (
                            <TableCell>
                              <div className="flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  aria-label={t("content.editInterface", { name: iface.name })}
                                  disabled={writeBusy}
                                  onClick={() => {
                                    setEditingInterface(iface);
                                    setInterfaceModalOpen(true);
                                  }}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive hover:text-destructive"
                                  aria-label={t("content.removeInterface", { name: iface.name })}
                                  disabled={writeBusy}
                                  onClick={() => setDeleteTarget(iface.name)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              ) : (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <div className="rounded-full p-3 bg-muted mb-3">
                    <Network className="h-6 w-6 text-muted-foreground/50" />
                  </div>
                  <p className="text-sm font-medium mb-1">{t("content.emptyTitle")}</p>
                  <p className="text-xs text-muted-foreground">{t("content.emptyHint")}</p>
                  {hasWrite && (
                    <Button size="sm" variant="outline" className="mt-4" onClick={openAdd} disabled={writeBusy}>
                      <Plus className="h-4 w-4 mr-1" />
                      {t("content.addOverride")}
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {settingsOpen && (
        <LLDPSettingsModal
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          config={config}
          capabilities={capabilities}
          onSuccess={() => void refresh()}
        />
      )}

      {interfaceModalOpen && (
        <LLDPInterfaceModal
          open={interfaceModalOpen}
          onOpenChange={setInterfaceModalOpen}
          existing={editingInterface}
          capabilities={capabilities}
          existingNames={existingNames}
          onSuccess={() => void refresh()}
        />
      )}

      {deleteTarget && (
        <DeleteLLDPInterfaceModal
          open={!!deleteTarget}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
          interfaceName={deleteTarget}
          onSuccess={() => void refresh()}
        />
      )}

      <AlertDialog open={serviceOpen} onOpenChange={handleServiceOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {serviceAction === "enable" ? t("service.enableTitle") : t("service.removeTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {serviceAction === "enable"
                ? t("service.enableDescription")
                : t("service.removeDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <FormErrorLine message={serviceError} />

          <AlertDialogFooter>
            <AlertDialogCancel disabled={serviceSaving}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleService}
              disabled={serviceSaving}
              className={
                serviceAction === "remove"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
            >
              {serviceSaving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {serviceAction === "enable" ? t("service.enable") : t("service.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ---- Helpers ----

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: string;
}

function StatCard({ icon, label, value }: StatCardProps) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-3">
          <div className="rounded-md p-2 bg-primary/10">{icon}</div>
          <div>
            <p className="text-2xl font-bold">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
