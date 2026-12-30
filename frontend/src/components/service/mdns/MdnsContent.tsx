"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RadioTower, RefreshCw, Pencil, Network, Globe, Database, Power, Trash2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { mdnsService, type MdnsCapabilities, type MdnsConfig } from "@/lib/api/mdns";
import { mdnsCacheEntriesRange } from "@/lib/api/mdns-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";
import { caughtMessage } from "@/lib/api-error";
import { MdnsSettingsModal } from "./MdnsSettingsModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";

export function MdnsContent() {
  const t = useTranslations("mdns");
  const tc = useTranslations("common");
  const tn = useTranslations("navigation");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.MDNS);

  const [config, setConfig] = useState<MdnsConfig | null>(null);
  const [capabilities, setCapabilities] = useState<MdnsCapabilities | null>(null);
  const [cacheEntriesRange, setCacheEntriesRange] = useState<NumberRange | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // The action stays set after close so the dialog text does not change while it animates out.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [loads] = useState(() => new Loads());
  const loadData = useCallback(
    async (refreshData: boolean) => {
      const overtaken = loads.begin();
      try {
        const [cfg, caps] = await Promise.all([
          mdnsService.getConfig(refreshData),
          mdnsService.getCapabilities(),
        ]);
        if (overtaken()) return;
        const range = mdnsCacheEntriesRange(caps);
        if (!range) {
          setError(t("content.loadFailed"));
          return;
        }
        setConfig(cfg);
        setCapabilities(caps);
        setCacheEntriesRange(range);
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

  const refresh = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  const openConfirm = () => {
    if (!hasWrite) return;
    setConfirm({
      title: t("remove.title"),
      description: t("remove.description"),
      confirmLabel: tc("remove"),
      failedMessage: t("remove.failed"),
      destructive: true,
      run: () => mdnsService.deleteService(),
      onSuccess: () => void refresh(),
    });
    setConfirmOpen(true);
  };

  if (loading) {
    return <PageLoading />;
  }

  if (!config || !capabilities || !cacheEntriesRange) {
    return <PageLoadFailed message={error ?? t("content.loadFailed")} onRetry={retry} />;
  }

  const writeBusy = refreshing;

  // A refresh that shows the service already removed closes the confirm.
  const subjectPresent = config.configured;
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const status = !config.repeater_configured
    ? tc("notConfigured")
    : config.disable
      ? tc("disabled")
      : tc("enabled");
  // Repeating on VRRP interfaces that are not master: off with the flag, and with the repeater itself.
  const vrrpNonMaster = !config.repeater_configured
    ? tc("notConfigured")
    : config.disable || config.vrrp_disable
      ? tc("disabled")
      : tc("enabled");

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <RadioTower className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{tn("mdns")}</h1>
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
              iconBg="bg-primary/10"
              label={tc("status")}
              value={status}
            />
            <StatCard
              icon={<Network className="h-4 w-4 text-blue-600 dark:text-blue-400" />}
              iconBg="bg-blue-500/10"
              label={t("content.interfaces")}
              value={String(config.interfaces.length)}
            />
            <StatCard
              icon={<Globe className="h-4 w-4 text-green-600 dark:text-green-400" />}
              iconBg="bg-green-500/10"
              label={t("content.ipVersion")}
              value={config.ip_version ?? tc("defaultPlaceholder", { value: capabilities.defaults.ip_version })}
            />
            <StatCard
              icon={<Database className="h-4 w-4 text-purple-600 dark:text-purple-400" />}
              iconBg="bg-purple-500/10"
              label={t("content.cacheEntries")}
              value={config.cache_entries ?? tc("defaultPlaceholder", { value: capabilities.defaults.cache_entries })}
            />
          </div>

          <Card>
            <CardHeader className="pb-2 pt-4 px-4">
              <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                <RadioTower className="h-4 w-4" />
                {t("content.repeater")}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              <div className="space-y-4">
                <ValueList label={t("content.interfaces")} values={config.interfaces} empty={tc("notConfigured")} />
                <ValueList label={t("content.allowServices")} values={config.allow_services} empty={tc("notConfigured")} />
                <ValueList label={t("content.browseDomains")} values={config.browse_domains} empty={tc("notConfigured")} />
                <div>
                  <p className="text-xs text-muted-foreground">{t("content.vrrpNonMaster")}</p>
                  <p className="text-sm font-medium">{vrrpNonMaster}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {settingsOpen && (
        <MdnsSettingsModal
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          config={config}
          capabilities={capabilities}
          cacheEntriesRange={cacheEntriesRange}
          onSuccess={() => void refresh()}
        />
      )}

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </>
  );
}

// ---- Helpers ----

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
          <div className={`rounded-md p-2 shrink-0 ${iconBg}`}>{icon}</div>
          <div className="min-w-0">
            <p className="text-lg font-bold truncate" title={value}>
              {value}
            </p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

interface ValueListProps {
  label: string;
  values: string[];
  empty: string;
}

function ValueList({ label, values, empty }: ValueListProps) {
  return (
    <div>
      <p className="text-xs text-muted-foreground mb-1">{label}</p>
      {values.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {values.map((value) => (
            <Badge key={value} variant="secondary" className="font-mono">
              {value}
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}
