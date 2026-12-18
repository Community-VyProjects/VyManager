"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Activity, RefreshCw, Trash2 } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  serviceMonitoringService,
  ServiceMonitoringConfig,
  ServiceMonitoringCapabilities,
} from "@/lib/api/service-monitoring";
import { caughtMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { TelegrafTab } from "./TelegrafTab";
import { ZabbixTab } from "./ZabbixTab";
import { PrometheusTab } from "./PrometheusTab";
import { NetworkEventTab } from "./NetworkEventTab";

export function ServiceMonitoringContent() {
  const t = useTranslations("serviceMonitoring");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.SERVICE_MONITORING);

  const [config, setConfig] = useState<ServiceMonitoringConfig | null>(null);
  const [caps, setCaps] = useState<ServiceMonitoringCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The action stays set after close so the dialog text does not change while it animates out.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Held here so the reload after a save, which swaps the page for the spinner, keeps the tab.
  const [activeTab, setActiveTab] = useState("telegraf");

  const loadData = useCallback(async (refresh = false) => {
    try {
      setLoading(true);
      setError(null);
      const [cfg, c] = await Promise.all([
        serviceMonitoringService.getConfig(refresh),
        serviceMonitoringService.getCapabilities(),
      ]);
      setConfig(cfg);
      setCaps(c);
    } catch (err) {
      setError(caughtMessage(err, t("content.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  /** Opens the page Cancel / Apply confirm; the tabs' remove buttons open it the same way. */
  const openConfirm = (action: PageConfirmAction) => {
    if (!hasWrite) return;
    setConfirm(action);
    setConfirmOpen(true);
  };

  const openRemoveAll = () => {
    openConfirm({
      title: t("content.removeAllTitle"),
      description: t("content.removeAllDescription"),
      confirmLabel: t("common.remove"),
      failedMessage: tc("operationFailed"),
      destructive: true,
      run: () => serviceMonitoringService.deleteServiceMonitoring(),
      onSuccess: () => void loadData(true),
    });
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (error && !config) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <FormErrorLine message={error} />
        <Button variant="outline" onClick={() => loadData()}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  const showPrometheus = caps?.features.prometheus.supported ?? false;
  const showNetworkEvent = caps?.features.network_event.supported ?? false;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="p-6 pb-4 border-b border-border">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <div className="rounded-md p-2 bg-primary/10">
              <Activity className="h-5 w-5 text-primary" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
              </div>
              <p className="text-sm text-muted-foreground mt-0.5">
                {t("content.subtitle")}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            {hasWrite && config?.configured && (
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={openRemoveAll}
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {t("content.removeAll")}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => loadData(true)}>
              <RefreshCw className="h-4 w-4 mr-2" />
              {tc("refresh")}
            </Button>
          </div>
        </div>

        {error && config && (
          <div className="mt-3">
            <FormErrorLine message={error} />
          </div>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 p-6 pt-4 overflow-auto">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList>
            <TabsTrigger value="telegraf">Telegraf</TabsTrigger>
            <TabsTrigger value="zabbix">{t("content.tabs.zabbixAgent")}</TabsTrigger>
            {showPrometheus && <TabsTrigger value="prometheus">Prometheus</TabsTrigger>}
            {showNetworkEvent && <TabsTrigger value="network-event">{t("content.tabs.networkEvents")}</TabsTrigger>}
          </TabsList>

          <TabsContent value="telegraf" className="mt-4">
            {config && caps && (
              <TelegrafTab
                config={config.telegraf ?? null}
                frrExporter={config.prometheus?.frr_exporter ?? null}
                caps={caps}
                hasWrite={hasWrite}
                onConfirm={openConfirm}
                onSuccess={() => loadData(true)}
              />
            )}
          </TabsContent>

          <TabsContent value="zabbix" className="mt-4">
            {config && caps && (
              <ZabbixTab
                config={config.zabbix_agent ?? null}
                caps={caps}
                hasWrite={hasWrite}
                onConfirm={openConfirm}
                onSuccess={() => loadData(true)}
              />
            )}
          </TabsContent>

          {showPrometheus && (
            <TabsContent value="prometheus" className="mt-4">
              {config && caps && (
                <PrometheusTab
                  config={config.prometheus ?? null}
                  telegraf={config.telegraf ?? null}
                  caps={caps}
                  hasWrite={hasWrite}
                  onConfirm={openConfirm}
                  onSuccess={() => loadData(true)}
                />
              )}
            </TabsContent>
          )}

          {showNetworkEvent && (
            <TabsContent value="network-event" className="mt-4">
              {config && caps && (
                <NetworkEventTab
                  config={config.network_event ?? null}
                  caps={caps}
                  hasWrite={hasWrite}
                  onConfirm={openConfirm}
                  onSuccess={() => loadData(true)}
                />
              )}
            </TabsContent>
          )}
        </Tabs>
      </div>

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </div>
  );
}
