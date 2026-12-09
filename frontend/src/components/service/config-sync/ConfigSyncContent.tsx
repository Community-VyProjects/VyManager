"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RefreshCw, Pencil, RefreshCwOff, Key, CheckCircle2, Trash2, AlertTriangle } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import {
  configSyncService,
  type ConfigSyncCapabilities,
  type ConfigSyncConfig,
} from "@/lib/api/config-sync";
import { configSyncRanges, type ConfigSyncRanges } from "@/lib/api/config-sync-save-ops";
import type { ApiError } from "@/lib/types/api";
import { ConfigSyncModal } from "./ConfigSyncModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

export function ConfigSyncContent() {
  const t = useTranslations("configSync");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.CONFIG_SYNC);

  const [config, setConfig] = useState<ConfigSyncConfig | null>(null);
  const [capabilities, setCapabilities] = useState<ConfigSyncCapabilities | null>(null);
  const [ranges, setRanges] = useState<ConfigSyncRanges | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);
  const [removeOpen, setRemoveOpen] = useState(false);

  // Every state update comes after the request, so the mount effect sets no state synchronously.
  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [data, caps] = await Promise.all([
          configSyncService.getConfig(refresh),
          configSyncService.getCapabilities(),
        ]);
        const bounds = configSyncRanges(caps);
        if (!bounds) {
          setError(t("content.loadFailed"));
          return;
        }
        setConfig(data);
        setCapabilities(caps);
        setRanges(bounds);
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

  const openModal = () => {
    setModalKey((key) => key + 1);
    setModalOpen(true);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (!config || !capabilities || !ranges) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-destructive whitespace-pre-wrap">{error ?? t("content.loadFailed")}</p>
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  const tree = capabilities.features.sections.tree;
  const sections = Object.entries(config.sections);
  const secondary = config.secondary;

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <RefreshCw className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                  {!hasWritePermission && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">{t("content.subtitle")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
              {hasWritePermission && (
                <Button size="sm" onClick={openModal} disabled={refreshing}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {config.configured ? t("content.editConfiguration") : t("content.configure")}
                </Button>
              )}
              {hasWritePermission && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setRemoveOpen(true)}
                  disabled={refreshing}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("content.removeService")}
                </Button>
              )}
            </div>
          </div>

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span className="whitespace-pre-wrap">{error}</span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 p-6 overflow-auto">
          {!config.configured ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <RefreshCwOff className="h-12 w-12 text-muted-foreground/30 mb-4" />
                <p className="text-sm text-muted-foreground mb-4">{t("content.notConfigured")}</p>
                {hasWritePermission && (
                  <Button size="sm" onClick={openModal}>
                    {t("content.configure")}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {/* Connection Card */}
              <Card>
                <CardContent className="p-5 space-y-3">
                  <p className="text-sm font-semibold">{t("content.connection")}</p>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-20 shrink-0">{t("content.mode")}</span>
                      {config.mode ? (
                        <Badge variant="secondary" className="uppercase font-mono text-xs">
                          {config.mode}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-20 shrink-0">{t("content.address")}</span>
                      {secondary.address ? (
                        <span className="font-mono">{secondary.address}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-20 shrink-0">{t("content.port")}</span>
                      <span className="font-mono">
                        {secondary.port ?? capabilities.features.secondary.port.default}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-20 shrink-0">{t("content.timeout")}</span>
                      <span className="font-mono">
                        {t("content.timeoutValue", {
                          value: String(secondary.timeout ?? capabilities.features.secondary.timeout.default),
                        })}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-20 shrink-0">{t("content.apiKey")}</span>
                      {secondary.key !== null ? (
                        <span className="flex items-center gap-1 text-green-600">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t("content.keyConfigured")}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <Key className="h-3.5 w-3.5" />
                          {t("content.notSetKey")}
                        </span>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Sections Card */}
              <Card>
                <CardContent className="p-5 space-y-3">
                  <p className="text-sm font-semibold">{t("content.syncSections")}</p>
                  {sections.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t("content.noSections")}</p>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1">
                        {sections
                          .filter(([name]) => (tree[name]?.length ?? 0) === 0)
                          .map(([name]) => (
                            <Badge key={name} variant="secondary" className="text-xs font-mono">
                              {name}
                            </Badge>
                          ))}
                      </div>
                      {sections
                        .filter(([name]) => (tree[name]?.length ?? 0) > 0)
                        .map(([name, children]) => (
                          <div key={name} className="flex flex-wrap gap-1 items-center">
                            <span className="text-xs text-muted-foreground font-mono mr-1">{name}</span>
                            {children.length === 0 ? (
                              <Badge variant="secondary" className="text-xs">
                                {t("content.all")}
                              </Badge>
                            ) : (
                              children.map((child) => (
                                <Badge key={child} variant="secondary" className="text-xs font-mono">
                                  {child}
                                </Badge>
                              ))
                            )}
                          </div>
                        ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>

      {hasWritePermission && modalOpen && (
        <ConfigSyncModal
          key={modalKey}
          open={modalOpen}
          onOpenChange={setModalOpen}
          config={config}
          capabilities={capabilities}
          ranges={ranges}
          onSuccess={() => void refresh()}
        />
      )}

      <PageConfirmDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        action={{
          title: t("remove.title"),
          description: t("remove.description"),
          confirmLabel: t("remove.apply"),
          failedMessage: t("remove.failed"),
          destructive: true,
          run: () => configSyncService.deleteConfigSync(),
          onSuccess: () => void refresh(),
        }}
      />
    </>
  );
}
