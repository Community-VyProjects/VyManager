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
  Bot,
  RefreshCw,
  Pencil,
  Server,
  Tag,
  Clock,
  ShieldCheck,
  AlertTriangle,
  Link,
  Network,
  Trash2,
  Loader2,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  saltMinionService,
  type SaltMinionCapabilities,
  type SaltMinionConfig,
} from "@/lib/api/salt-minion";
import {
  saltMinionIntervalRange,
  type SaltMinionIntervalRange,
} from "@/lib/api/salt-minion-save-ops";
import type { ApiError } from "@/lib/types/api";
import { SaltMinionSettingsModal } from "./SaltMinionSettingsModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

export function SaltMinionContent() {
  const t = useTranslations("saltMinion");
  const tc = useTranslations("common");
  const tn = useTranslations("navigation");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.SALT_MINION);

  const [config, setConfig] = useState<SaltMinionConfig | null>(null);
  const [capabilities, setCapabilities] = useState<SaltMinionCapabilities | null>(null);
  const [intervalRange, setIntervalRange] = useState<SaltMinionIntervalRange | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeSaving, setRemoveSaving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const loadData = useCallback(
    async (refreshData: boolean) => {
      try {
        const [cfg, caps] = await Promise.all([
          saltMinionService.getConfig(refreshData),
          saltMinionService.getCapabilities(),
        ]);
        const range = saltMinionIntervalRange(caps);
        if (!range) {
          setError(t("content.loadFailed"));
          return;
        }
        setConfig(cfg);
        setCapabilities(caps);
        setIntervalRange(range);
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
      await saltMinionService.deleteService();
      setRemoveOpen(false);
      void refresh();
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

  if (!config || !capabilities || !intervalRange) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-destructive whitespace-pre-wrap">{error ?? t("content.loadFailed")}</p>
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  const supported = capabilities.features.salt_minion.supported;
  const writeBusy = refreshing || removeSaving;

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Bot className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{tn("saltMinion")}</h1>
                  {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {t("content.subtitle")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {supported && hasWrite && (
                <Button size="sm" onClick={() => setSettingsOpen(true)} disabled={writeBusy}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {t("content.editSettings")}
                </Button>
              )}
              {supported && hasWrite && config.configured && (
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
              <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={writeBusy}>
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
          {!supported ? (
            <div className="mx-auto max-w-2xl rounded-md border p-6">
              <h2 className="text-lg font-semibold">{t("content.unsupportedTitle")}</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {t("content.unsupportedBody")}
              </p>
            </div>
          ) : (
            <>
              {/* Stat cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <StatCard
                  icon={<Server className="h-4 w-4 text-primary" />}
                  iconBg="bg-primary/10"
                  label={t("content.masters")}
                  value={String(config.masters.length)}
                />
                <StatCard
                  icon={<Tag className="h-4 w-4 text-blue-600 dark:text-blue-400" />}
                  iconBg="bg-blue-500/10"
                  label={t("content.minionId")}
                  value={config.id ?? t("content.hostname")}
                  mono
                />
                <StatCard
                  icon={<Clock className="h-4 w-4 text-green-600 dark:text-green-400" />}
                  iconBg="bg-green-500/10"
                  label={t("content.interval")}
                  value={
                    config.interval !== null
                      ? t("content.intervalValue", { value: String(config.interval) })
                      : t("content.intervalDefault", {
                          value: String(capabilities.features.interval.default),
                        })
                  }
                />
                <StatCard
                  icon={<ShieldCheck className="h-4 w-4 text-purple-600 dark:text-purple-400" />}
                  iconBg="bg-purple-500/10"
                  label={t("content.hash")}
                  value={
                    config.hash ??
                    t("content.hashDefault", { value: capabilities.features.hash.default })
                  }
                  mono
                />
              </div>

              {/* Masters card */}
              <Card>
                <CardHeader className="pb-2 pt-4 px-4">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                      <Server className="h-4 w-4" />
                      {t("content.masterServers")}
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="px-4 pb-4">
                  {config.masters.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {config.masters.map((master) => (
                        <Badge key={master} variant="secondary" className="font-mono">
                          {master}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-10 text-center">
                      <div className="rounded-full p-3 bg-muted mb-3">
                        <Server className="h-6 w-6 text-muted-foreground/50" />
                      </div>
                      <p className="text-sm font-medium mb-1">{t("content.noMasters")}</p>
                      <p className="text-xs text-muted-foreground">
                        {t("content.noMastersHint")}
                      </p>
                      {hasWrite && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-4"
                          onClick={() => setSettingsOpen(true)}
                          disabled={writeBusy}
                        >
                          <Pencil className="h-4 w-4 mr-1" />
                          {t("content.editSettings")}
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Configuration card */}
              <Card>
                <CardHeader className="pb-2 pt-4 px-4">
                  <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                    <Bot className="h-4 w-4" />
                    {t("content.configuration")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-4">
                  <div className="space-y-4">
                    <ConfigRow
                      icon={<Link className="h-4 w-4 text-muted-foreground" />}
                      label={t("content.masterKeyUrl")}
                      value={config.master_key}
                      placeholder={t("content.notConfigured")}
                      mono
                    />
                    <ConfigRow
                      icon={<Network className="h-4 w-4 text-muted-foreground" />}
                      label={t("content.sourceInterface")}
                      value={config.source_interface}
                      placeholder={t("content.defaultRoute")}
                      mono
                    />
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>

      {supported && settingsOpen && (
        <SaltMinionSettingsModal
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          config={config}
          capabilities={capabilities}
          intervalRange={intervalRange}
          onSuccess={() => void refresh()}
        />
      )}

      <AlertDialog open={removeOpen} onOpenChange={handleRemoveOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("remove.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("remove.description")}</AlertDialogDescription>
          </AlertDialogHeader>

          <FormErrorLine message={removeError} />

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

// ---- Helpers ----

interface StatCardProps {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: string;
  mono?: boolean;
}

function StatCard({ icon, iconBg, label, value, mono }: StatCardProps) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-3">
          <div className={`rounded-md p-2 shrink-0 ${iconBg}`}>{icon}</div>
          <div className="min-w-0">
            <p
              className={`text-lg font-bold truncate ${mono ? "font-mono" : ""}`}
              title={value}
            >
              {value}
            </p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

interface ConfigRowProps {
  icon: React.ReactNode;
  label: string;
  value: string | null;
  placeholder: string;
  mono?: boolean;
}

function ConfigRow({ icon, label, value, placeholder, mono }: ConfigRowProps) {
  return (
    <div className="flex items-center gap-3">
      <div className="shrink-0">{icon}</div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        {value ? (
          <p className={`text-sm font-medium truncate ${mono ? "font-mono" : ""}`} title={value}>
            {value}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">{placeholder}</p>
        )}
      </div>
    </div>
  );
}
