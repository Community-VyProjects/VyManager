"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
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
import { Clock, RefreshCw, Pencil, Trash2, Plus, Globe, ShieldCheck, Server } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import { ntpService, type NTPCapabilities, type NTPConfig, type NTPServer } from "@/lib/api/ntp";
import { thrownMessage } from "@/lib/api-error";
import { NTPGlobalSettingsModal } from "./NTPGlobalSettingsModal";
import { NTPServerModal } from "./NTPServerModal";
import { useLeapSecondLabels, useTimestampLabels } from "./ntp-form";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

function ServerFlagBadges({ server }: { server: NTPServer }) {
  const t = useTranslations("ntp");
  const badges: { shown: boolean; label: string; className: string }[] = [
    { shown: server.prefer, label: t("content.preferred"), className: "bg-green-500/10 text-green-600 dark:text-green-400" },
    { shown: server.pool, label: t("field.pool"), className: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
    { shown: server.nts, label: t("field.nts"), className: "bg-purple-500/10 text-purple-600 dark:text-purple-400" },
    { shown: server.noselect, label: t("field.noSelect"), className: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
    { shown: server.interleave, label: t("field.interleave"), className: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400" },
    { shown: server.ptp, label: t("field.ptp"), className: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400" },
  ];
  const shown = badges.filter((badge) => badge.shown);
  if (shown.length === 0) return <span className="text-sm text-muted-foreground">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((badge) => (
        <Badge key={badge.label} variant="secondary" className={`text-xs ${badge.className}`}>
          {badge.label}
        </Badge>
      ))}
    </div>
  );
}

/** A read-only setting: label above its value. */
function SettingLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground mb-2">{label}</p>
      {children}
    </div>
  );
}

function ValueBadges({ values, empty }: { values: string[]; empty: string }) {
  if (values.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {values.map((value) => (
        <Badge key={value} variant="secondary" className="font-mono">
          {value}
        </Badge>
      ))}
    </div>
  );
}

export function NTPContent() {
  const t = useTranslations("ntp");
  const tc = useTranslations("common");
  const leapSecondLabels = useLeapSecondLabels();
  const timestampLabels = useTimestampLabels();
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.NTP);

  const [config, setConfig] = useState<NTPConfig | null>(null);
  const [capabilities, setCapabilities] = useState<NTPCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [editingServer, setEditingServer] = useState<NTPServer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // The `configured` state the remove dialog was opened for; a refresh that changes it resets this to null.
  const [removeOpenFor, setRemoveOpenFor] = useState<boolean | null>(null);

  const loadData = useCallback(
    async (refreshData: boolean) => {
      try {
        const [cfg, caps] = await Promise.all([
          ntpService.getConfig(refreshData),
          ntpService.getCapabilities(),
        ]);
        setConfig(cfg);
        setCapabilities(caps);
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

  const refresh = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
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

  const features = capabilities.features;
  // A refresh that dropped the server being deleted closes its dialog.
  if (deleteOpen && deleteTarget && !config.servers.some((s) => s.name === deleteTarget)) setDeleteOpen(false);
  // A refresh that changed `configured` closes the remove dialog for good, so it cannot reopen later.
  if (removeOpenFor !== null && removeOpenFor !== config.configured) setRemoveOpenFor(null);
  const writeBusy = refreshing;
  const preferredServer = config.servers.find((s) => s.prefer);
  const ntsCount = config.servers.filter((s) => s.nts).length;
  const leapDefault = features.leap_second.default;
  const leapLabel = (value: string) => leapSecondLabels[value] ?? value;

  const openAdd = () => {
    setEditingServer(null);
    setServerModalOpen(true);
  };

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Clock className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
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
                  onClick={() => setRemoveOpenFor(config.configured)}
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
          {/* Stat cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <StatCard
              icon={<Server className="h-4 w-4 text-primary" />}
              iconBg="bg-primary/10"
              label={t("content.servers")}
              value={String(config.servers.length)}
            />
            <StatCard
              icon={<Clock className="h-4 w-4 text-green-600 dark:text-green-400" />}
              iconBg="bg-green-500/10"
              label={t("content.preferred")}
              value={preferredServer?.name ?? "—"}
              mono
            />
            <StatCard
              icon={<ShieldCheck className="h-4 w-4 text-purple-600 dark:text-purple-400" />}
              iconBg="bg-purple-500/10"
              label={t("content.ntsSecured")}
              value={String(ntsCount)}
            />
            <StatCard
              icon={<Globe className="h-4 w-4 text-primary" />}
              iconBg="bg-primary/10"
              label={t("content.clientRestrictions")}
              value={config.allow_clients.length > 0 ? String(config.allow_clients.length) : tc("none")}
            />
          </div>

          {/* Servers card */}
          <Card>
            <CardHeader className="pb-2 pt-4 px-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                  <Server className="h-4 w-4" />
                  {t("content.servers")}
                </CardTitle>
                {hasWrite && (
                  <Button size="sm" variant="outline" onClick={openAdd} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-1" />
                    {tc("addServer")}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              {config.servers.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("server")}</TableHead>
                      <TableHead>{t("content.colFlags")}</TableHead>
                      {hasWrite && (
                        <TableHead className="w-[80px]">
                          <span className="sr-only">{tc("actions")}</span>
                        </TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {config.servers.map((server) => (
                      <TableRow key={server.name}>
                        <TableCell className="font-mono font-medium">{server.name}</TableCell>
                        <TableCell>
                          <ServerFlagBadges server={server} />
                        </TableCell>
                        {hasWrite && (
                          <TableCell>
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                aria-label={t("content.editServer", { name: server.name })}
                                disabled={writeBusy}
                                onClick={() => {
                                  setEditingServer(server);
                                  setServerModalOpen(true);
                                }}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-destructive hover:text-destructive"
                                aria-label={t("content.removeServer", { name: server.name })}
                                disabled={writeBusy}
                                onClick={() => {
                                  setDeleteTarget(server.name);
                                  setDeleteOpen(true);
                                }}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <div className="rounded-full p-3 bg-muted mb-3">
                    <Server className="h-6 w-6 text-muted-foreground/50" />
                  </div>
                  <p className="text-sm font-medium mb-1">{t("content.emptyTitle")}</p>
                  <p className="text-xs text-muted-foreground">{t("content.emptyHint")}</p>
                  {hasWrite && (
                    <Button size="sm" variant="outline" className="mt-4" onClick={openAdd} disabled={writeBusy}>
                      <Plus className="h-4 w-4 mr-1" />
                      {tc("addServer")}
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Global Settings card */}
          <Card>
            <CardHeader className="pb-2 pt-4 px-4">
              <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                <Globe className="h-4 w-4" />
                {t("content.globalSettings")}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 space-y-4">
              <SettingLine label={t("field.listenAddresses")}>
                <ValueBadges values={config.listen_addresses} empty={t("content.allInterfaces")} />
              </SettingLine>

              <SettingLine label={t("field.allowClients")}>
                <ValueBadges values={config.allow_clients} empty={t("content.unrestricted")} />
              </SettingLine>

              <SettingLine label={t("field.interface")}>
                <ValueBadges
                  values={config.interface ? [config.interface] : []}
                  empty={t("content.allInterfaces")}
                />
              </SettingLine>

              {features.source_address.supported && (
                <SettingLine label={t("field.sourceAddresses")}>
                  <ValueBadges values={config.source_addresses} empty={tc("none")} />
                </SettingLine>
              )}

              {features.source_interface.supported && (
                <SettingLine label={tc("sourceInterface")}>
                  <ValueBadges
                    values={config.source_interface ? [config.source_interface] : []}
                    empty={tc("none")}
                  />
                </SettingLine>
              )}

              {features.timestamp.supported && (
                <SettingLine label={t("field.timestampInterfaces")}>
                  <ValueBadges
                    values={config.timestamp_interfaces.map((row) =>
                      t("content.timestampRow", {
                        name: timestampLabels.interface(row.interface),
                        filter: row.receive_filter
                          ? (timestampLabels.labels[row.receive_filter] ?? row.receive_filter)
                          : tc("default"),
                      }),
                    )}
                    empty={tc("none")}
                  />
                </SettingLine>
              )}

              <div className="flex flex-wrap gap-6 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">{t("field.leapSecond")}</span>
                  <Badge variant="secondary">
                    {config.leap_second
                      ? leapLabel(config.leap_second)
                      : t("defaultValue", { value: leapLabel(leapDefault) })}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">{tc("vrf")}</span>
                  {config.vrf ? (
                    <Badge variant="secondary" className="font-mono">
                      {config.vrf}
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </div>
                {features.local_stratum.supported && (
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">{t("field.localStratum")}</span>
                    <span className="font-mono">{config.local_stratum ?? "—"}</span>
                  </div>
                )}
                {features.ptp.supported && (
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">{t("field.ptp")}</span>
                    <Badge variant="secondary">{config.ptp ? tc("enabled") : tc("disabled")}</Badge>
                  </div>
                )}
                {features.ptp.supported && config.ptp && (
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">{t("field.ptpPort")}</span>
                    <span className="font-mono">{config.ptp_port ?? "—"}</span>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {hasWrite && settingsOpen && (
        <NTPGlobalSettingsModal
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          config={config}
          capabilities={capabilities}
          onSuccess={() => void refresh()}
        />
      )}

      {hasWrite && serverModalOpen && (
        <NTPServerModal
          open={serverModalOpen}
          onOpenChange={setServerModalOpen}
          existing={editingServer}
          config={config}
          capabilities={capabilities}
          onSuccess={() => void refresh()}
        />
      )}

      <PageConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        action={
          deleteTarget !== null
            ? {
                title: t("delete.title"),
                description: t.rich("delete.description", {
                  name: deleteTarget,
                  mono: (chunks) => <span className="font-mono font-medium text-foreground">{chunks}</span>,
                }),
                confirmLabel: tc("remove"),
                failedMessage: tc("deleteFailed"),
                destructive: true,
                run: () => ntpService.deleteServer(deleteTarget),
                onSuccess: () => void refresh(),
              }
            : null
        }
      />

      <PageConfirmDialog
        open={removeOpenFor !== null && removeOpenFor === config.configured}
        onOpenChange={(next) => {
          if (!next) setRemoveOpenFor(null);
        }}
        action={{
          title: t("service.remove"),
          description: t("service.removeDescription"),
          confirmLabel: tc("remove"),
          failedMessage: t("service.removeFailed"),
          destructive: true,
          run: () => ntpService.deleteService(),
          onSuccess: () => void refresh(),
        }}
      />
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
            <p className={`text-lg font-bold truncate ${mono ? "font-mono" : ""}`} title={value}>
              {value}
            </p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
