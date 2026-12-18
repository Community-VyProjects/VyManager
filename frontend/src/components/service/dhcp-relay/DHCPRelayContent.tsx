"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Network,
  RefreshCw,
  Pencil,
  CheckCircle2,
  Ban,
  AlertTriangle,
  Server,
  ArrowDownToLine,
  ArrowUpFromLine,
  Radio,
  Settings2,
  Trash2,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { dhcpRelayService, DHCPRelayCapabilities, DHCPRelayConfig } from "@/lib/api/dhcp-relay";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { DHCPRelayModal } from "./DHCPRelayModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

type ConfirmKind = "disable" | "enable" | "delete";

export function DHCPRelayContent() {
  const t = useTranslations("dhcpRelay");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.DHCP_RELAY);

  const [config, setConfig] = useState<DHCPRelayConfig | null>(null);
  const [capabilities, setCapabilities] = useState<DHCPRelayCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  // The action stays set after close so the dialog text does not change while it animates out.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmKind, setConfirmKind] = useState<ConfirmKind | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [caps, cfg] = await Promise.all([
          dhcpRelayService.getCapabilities(),
          dhcpRelayService.getConfig(refresh),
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

  const openModal = () => {
    setModalKey((key) => key + 1);
    setModalOpen(true);
  };

  const openConfirm = (kind: ConfirmKind) => {
    if (!hasWritePermission) return;
    setConfirmKind(kind);
    setConfirm({
      title: t(`confirm.${kind}Title`),
      description: t(`confirm.${kind}Description`),
      confirmLabel:
        kind === "delete" ? tc("delete") : kind === "disable" ? t("content.disableService") : t("content.enableService"),
      failedMessage: kind === "delete" ? t("content.deleteFailed") : t("content.statusFailed"),
      destructive: kind === "delete",
      run: () => (kind === "delete" ? dhcpRelayService.deleteRelay() : dhcpRelayService.setDisabled(kind === "disable")),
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

  const configured = config.configured;
  const options = config.relay_options;
  const hasOptions = options.hop_count !== null || options.max_size !== null || options.relay_agents_packets !== null;
  const toggleKind: ConfirmKind = config.disabled ? "enable" : "disable";
  // A refresh that no longer shows the state the confirm was opened for closes it.
  const confirmSubjectPresent =
    configured && (confirmKind === "delete" || (confirmKind === "enable") === config.disabled);
  if (confirmOpen && !confirmSubjectPresent) setConfirmOpen(false);

  const statusBadge = !configured ? (
    <Badge variant="secondary" className="bg-muted text-muted-foreground">{t("content.unconfigured")}</Badge>
  ) : config.disabled ? (
    <Badge variant="secondary" className="bg-amber-500/10 text-amber-600 dark:text-amber-400">{tc("disabled")}</Badge>
  ) : (
    <Badge variant="secondary" className="bg-green-500/10 text-green-600 dark:text-green-500">{t("content.active")}</Badge>
  );

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Network className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                  {statusBadge}
                  {!hasWritePermission && (
                    <Badge variant="secondary">{tc("readOnly")}</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {t("content.subtitle")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {hasWritePermission && configured && (
                <Button
                  variant={config.disabled ? "default" : "outline"}
                  size="sm"
                  onClick={() => openConfirm(toggleKind)}
                  disabled={writeBusy}
                >
                  {config.disabled ? t("content.enableService") : t("content.disableService")}
                </Button>
              )}
              {hasWritePermission && (
                <Button size="sm" onClick={openModal} disabled={writeBusy}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {configured ? t("content.editConfiguration") : t("content.configure")}
                </Button>
              )}
              {hasWritePermission && configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openConfirm("delete")}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {tc("delete")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={writeBusy}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {/* Disabled warning banner */}
          {configured && config.disabled && (
            <div className="mb-4 flex items-center gap-3 p-3 rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="text-sm font-medium">
                {t("content.disabledBanner")}
              </span>
              {hasWritePermission && (
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto border-amber-500/30 hover:bg-amber-500/10"
                  onClick={() => openConfirm("enable")}
                  disabled={writeBusy}
                >
                  {t("content.reenable")}
                </Button>
              )}
            </div>
          )}

          {/* Refresh error while a loaded config is shown */}
          {error && (
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          {!configured ? (
            /* Empty state */
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16">
                <div className="rounded-full p-4 bg-muted mb-4">
                  <Network className="h-10 w-10 text-muted-foreground/50" />
                </div>
                <h3 className="text-base font-semibold mb-1">{t("content.emptyTitle")}</h3>
                <p className="text-sm text-muted-foreground text-center max-w-sm mb-6">
                  {t("content.emptyDescription")}
                </p>
                {hasWritePermission && (
                  <Button onClick={openModal} disabled={writeBusy}>
                    <Pencil className="h-4 w-4 mr-2" />
                    {t("content.configureRelay")}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-6">
              {/* Stat cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <StatCard
                  icon={config.disabled
                    ? <Ban className="h-4 w-4 text-amber-500" />
                    : <CheckCircle2 className="h-4 w-4 text-green-500" />}
                  iconBg={config.disabled ? "bg-amber-500/10" : "bg-green-500/10"}
                  label={t("content.serviceStatus")}
                  value={config.disabled ? tc("disabled") : t("content.active")}
                />
                <StatCard
                  icon={<Server className="h-4 w-4 text-primary" />}
                  iconBg="bg-primary/10"
                  label={t("content.dhcpServers")}
                  value={String(config.servers.length)}
                />
                <StatCard
                  icon={<ArrowDownToLine className="h-4 w-4 text-primary" />}
                  iconBg="bg-primary/10"
                  label={t("content.listenInterfaces")}
                  value={String(config.listen_interfaces.length)}
                />
                <StatCard
                  icon={<ArrowUpFromLine className="h-4 w-4 text-primary" />}
                  iconBg="bg-primary/10"
                  label={t("content.upstreamInterfaces")}
                  value={String(config.upstream_interfaces.length)}
                />
              </div>

              {/* Config detail grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Left column */}
                <div className="space-y-4">
                  <DetailCard
                    title={t("content.dhcpServers")}
                    icon={<Server className="h-4 w-4 text-muted-foreground" />}
                  >
                    {config.servers.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {config.servers.map((s) => (
                          <Badge key={s} variant="secondary" className="font-mono">{s}</Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">{t("content.noServers")}</p>
                    )}
                  </DetailCard>

                  <DetailCard
                    title={t("content.relayOptions")}
                    icon={<Settings2 className="h-4 w-4 text-muted-foreground" />}
                  >
                    {hasOptions ? (
                      <dl className="space-y-2 text-sm">
                        {options.hop_count !== null && (
                          <div className="flex justify-between">
                            <dt className="text-muted-foreground">{t("content.hopCount")}</dt>
                            <dd className="font-mono font-medium">{options.hop_count}</dd>
                          </div>
                        )}
                        {options.max_size !== null && (
                          <div className="flex justify-between">
                            <dt className="text-muted-foreground">{t("content.maxPacketSize")}</dt>
                            <dd className="font-mono font-medium">{t("content.bytes", { value: String(options.max_size) })}</dd>
                          </div>
                        )}
                        {options.relay_agents_packets !== null && (
                          <div className="flex justify-between">
                            <dt className="text-muted-foreground">{t("content.relayAgentsPolicy")}</dt>
                            <dd className="font-mono font-medium">{options.relay_agents_packets}</dd>
                          </div>
                        )}
                      </dl>
                    ) : (
                      <p className="text-sm text-muted-foreground">{t("content.usingDefaults")}</p>
                    )}
                  </DetailCard>
                </div>

                {/* Right column */}
                <div className="space-y-4">
                  {config.listen_interfaces.length > 0 && (
                    <DetailCard
                      title={t("content.listenInterfaces")}
                      icon={<ArrowDownToLine className="h-4 w-4 text-muted-foreground" />}
                    >
                      <div className="flex flex-wrap gap-2">
                        {config.listen_interfaces.map((i) => (
                          <Badge key={i} variant="secondary" className="font-mono">{i}</Badge>
                        ))}
                      </div>
                    </DetailCard>
                  )}

                  {config.upstream_interfaces.length > 0 && (
                    <DetailCard
                      title={t("content.upstreamInterfaces")}
                      icon={<ArrowUpFromLine className="h-4 w-4 text-muted-foreground" />}
                    >
                      <div className="flex flex-wrap gap-2">
                        {config.upstream_interfaces.map((i) => (
                          <Badge key={i} variant="secondary" className="font-mono">{i}</Badge>
                        ))}
                      </div>
                    </DetailCard>
                  )}

                  {config.interfaces.length > 0 && (
                    <DetailCard
                      title={t("content.broadcastInterfaces")}
                      icon={<Radio className="h-4 w-4 text-muted-foreground" />}
                    >
                      <div className="flex flex-wrap gap-2">
                        {config.interfaces.map((i) => (
                          <Badge key={i} variant="secondary" className="font-mono">{i}</Badge>
                        ))}
                      </div>
                    </DetailCard>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <DHCPRelayModal
        key={modalKey}
        open={modalOpen}
        onOpenChange={setModalOpen}
        config={config}
        capabilities={capabilities}
        onSuccess={() => void reload()}
      />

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

interface DetailCardProps {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}

function DetailCard({ title, icon, children }: DetailCardProps) {
  return (
    <Card>
      <CardHeader className="pb-2 pt-4 px-4">
        <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
          {icon}
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4">
        {children}
      </CardContent>
    </Card>
  );
}
