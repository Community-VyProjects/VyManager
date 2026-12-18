"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Gauge,
  RefreshCw,
  Pencil,
  CheckCircle2,
  Trash2,
  XCircle,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { slaService, SLACapabilities, SLAConfig, SLAServerConfig } from "@/lib/api/sla";
import { caughtMessage } from "@/lib/api-error";
import { SLASettingsModal } from "./SLASettingsModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

interface ServerCardProps {
  title: string;
  fullName: string;
  defaultPort: number;
  config: SLAServerConfig;
  description: string;
}

function ServerCard({
  title,
  fullName,
  defaultPort,
  config,
  description,
}: ServerCardProps) {
  const t = useTranslations("sla");
  const tc = useTranslations("common");
  const portLabel = config.enabled
    ? config.port !== null
      ? t("content.portCustom", { port: String(config.port) })
      : t("content.portDefault", { port: String(defaultPort) })
    : "—";

  return (
    <Card>
      <CardHeader className="pb-3 pt-4 px-4">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-semibold">{title}</CardTitle>
          {config.enabled ? (
            <Badge className="bg-green-500/10 text-green-600 dark:text-green-400 border-0 text-xs font-medium">
              <CheckCircle2 className="h-3 w-3 mr-1" />
              {tc("enabled")}
            </Badge>
          ) : (
            <Badge variant="secondary" className="text-xs font-medium">
              <XCircle className="h-3 w-3 mr-1" />
              {tc("disabled")}
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">{fullName}</p>
      </CardHeader>
      <CardContent className="px-4 pb-4 space-y-3">
        <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">{tc("port")}</span>
          <span className={`font-mono font-medium ${!config.enabled ? "text-muted-foreground" : ""}`}>
            {portLabel}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

export function SLAContent() {
  const t = useTranslations("sla");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.SLA);

  const [config, setConfig] = useState<SLAConfig | null>(null);
  const [capabilities, setCapabilities] = useState<SLACapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // The action stays set after close so the dialog text does not change while it animates out.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [caps, cfg] = await Promise.all([
          slaService.getCapabilities(),
          slaService.getConfig(refresh),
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

  const openConfirm = () => {
    if (!hasWrite) return;
    setConfirm({
      title: t("remove.title"),
      description: t("remove.description"),
      confirmLabel: tc("apply"),
      failedMessage: t("remove.failed"),
      destructive: true,
      run: () => slaService.deleteService(),
      onSuccess: () => void reload(),
    });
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

  // A refresh that shows the service already removed closes the confirm.
  const subjectPresent = config.configured;
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const enabledCount = [config.owamp_server.enabled, config.twamp_server.enabled].filter(Boolean).length;

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Gauge className="h-5 w-5 text-primary" />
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
                <p className="text-sm text-muted-foreground mt-0.5">
                  {t("content.subtitle")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {hasWrite && (
                <Button size="sm" onClick={() => setSettingsOpen(true)} disabled={writeBusy}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {t("content.editSettings")}
                </Button>
              )}
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={openConfirm}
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
          {/* Summary stat */}
          <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
            <Gauge className="h-4 w-4 text-muted-foreground shrink-0" />
            <span className="text-sm text-muted-foreground">
              {t("content.enabledCount", { count: enabledCount })}
            </span>
          </div>

          {/* Server cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ServerCard
              title={t("content.owampServer")}
              fullName={t("content.owampFullName")}
              defaultPort={capabilities.features.owamp_server.default}
              config={config.owamp_server}
              description={t("content.owampDescription")}
            />
            <ServerCard
              title={t("content.twampServer")}
              fullName={t("content.twampFullName")}
              defaultPort={capabilities.features.twamp_server.default}
              config={config.twamp_server}
              description={t("content.twampDescription")}
            />
          </div>
        </div>
      </div>

      {settingsOpen && (
        <SLASettingsModal
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          config={config}
          capabilities={capabilities}
          onSuccess={() => void reload()}
        />
      )}

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </>
  );
}
