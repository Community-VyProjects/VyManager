"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  RefreshCw,
  Plus,
  Pencil,
  Trash2,
  Settings2,
  Loader2,
  Globe,
} from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  dnsDynamicService,
  DNSDynamicCapabilities,
  DNSDynamicConfig,
  DynamicNameEntry,
  DynamicDnsHostStatus,
} from "@/lib/api/dns-dynamic";
import { caughtMessage } from "@/lib/api-error";
import { resolvedAddresses } from "@/lib/dns-dynamic-status";
import { DNSDynamicGlobalModal } from "./DNSDynamicGlobalModal";
import { DNSDynamicEntryModal } from "./DNSDynamicEntryModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";

/** What the page confirm deletes: one entry by name, or the whole service. */
type ConfirmSubject = { kind: "entry"; name: string } | { kind: "service" };

export function DNSDynamicContent() {
  const t = useTranslations("dnsDynamic");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.DNS_DYNAMIC);

  const [config, setConfig] = useState<DNSDynamicConfig | null>(null);
  const [capabilities, setCapabilities] = useState<DNSDynamicCapabilities | null>(null);
  const [hosts, setHosts] = useState<DynamicDnsHostStatus[]>([]);
  const [statusUnavailable, setStatusUnavailable] = useState(false);
  const [statusPending, setStatusPending] = useState(true);
  const statusSeen = useRef(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [globalModalOpen, setGlobalModalOpen] = useState(false);
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<DynamicNameEntry | null>(null);
  const [modalKey, setModalKey] = useState(0);

  // The action outlives the close so the dialog text does not flip while it animates out.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [configLoads] = useState(() => new Loads());
  const loadData = useCallback(
    async (refresh: boolean) => {
      const overtaken = configLoads.begin();
      try {
        const [caps, cfg] = await Promise.all([
          dnsDynamicService.getCapabilities(),
          dnsDynamicService.getConfig(refresh),
        ]);
        if (overtaken()) return;
        setCapabilities(caps);
        setConfig(cfg);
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
    [t, configLoads],
  );

  const [statusLoads] = useState(() => new Loads());
  const loadStatus = useCallback(async () => {
    const overtaken = statusLoads.begin();
    try {
      const status = await dnsDynamicService.getStatus();
      if (overtaken()) return;
      if (!status.available) {
        if (!statusSeen.current) setStatusUnavailable(true);
        return;
      }
      statusSeen.current = true;
      setHosts(status.hosts);
      setStatusUnavailable(false);
    } catch {
      if (!overtaken() && !statusSeen.current) setStatusUnavailable(true);
    } finally {
      if (!overtaken()) setStatusPending(false);
    }
  }, [statusLoads]);

  useEffect(() => {
    void loadData(false);
    void loadStatus();
  }, [loadData, loadStatus]);

  const reload = () => {
    setRefreshing(true);
    void loadStatus();
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
    void loadStatus();
  };

  const writeBusy = refreshing;

  const openEntry = (entry: DynamicNameEntry | null) => {
    setEditingEntry(entry);
    setModalKey((key) => key + 1);
    setEntryModalOpen(true);
  };

  const openGlobal = () => {
    setModalKey((key) => key + 1);
    setGlobalModalOpen(true);
  };

  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction =>
    subject.kind === "entry"
      ? {
          title: t("content.deleteTitle"),
          description: t.rich("content.deleteConfirm", {
            name: subject.name,
            mono: (chunks) => <span className="font-mono">{chunks}</span>,
          }),
          confirmLabel: tc("delete"),
          failedMessage: tc("deleteFailed"),
          destructive: true,
          run: () => dnsDynamicService.deleteEntry(subject.name),
          onSuccess: () => void reload(),
        }
      : {
          title: t("content.deleteServiceTitle"),
          description: t("content.deleteServiceConfirm"),
          confirmLabel: tc("delete"),
          failedMessage: tc("deleteFailed"),
          destructive: true,
          run: () => dnsDynamicService.deleteService(),
          onSuccess: () => void reload(),
        };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWritePermission) return;
    setConfirmSubject(subject);
    setConfirm(pageConfirm(subject));
    setConfirmOpen(true);
  };

  const renderResolvedIp = (entry: DynamicNameEntry) => {
    const rows = resolvedAddresses(entry.hostnames, hosts);
    if (statusPending && rows.length === 0 && !statusUnavailable) {
      return <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />;
    }
    if (rows.length === 0) {
      return (
        <span className="text-muted-foreground">
          {statusUnavailable ? t("content.statusUnavailable") : "—"}
        </span>
      );
    }
    const showHost = new Set(rows.map((row) => row.host.toLowerCase())).size > 1;
    const groups: { host: string; rows: typeof rows }[] = [];
    for (const row of rows) {
      const last = groups[groups.length - 1];
      if (last && last.host === row.host) last.rows.push(row);
      else groups.push({ host: row.host, rows: [row] });
    }
    return (
      <div className="flex flex-col gap-1">
        {groups.map((group) => (
          <div key={group.host} className="font-mono text-xs">
            {showHost && <div className="text-muted-foreground">{group.host}</div>}
            {group.rows.map((row) => (
              <div key={row.ip}>
                {row.ip}
                {row.status ? <span className="text-muted-foreground"> {row.status}</span> : null}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  };

  if (loading) {
    return <PageLoading />;
  }

  if (!config || !capabilities) {
    return <PageLoadFailed message={error ?? t("content.loadFailed")} onRetry={retry} />;
  }

  const entries = config.entries;
  const configured = config.configured;

  // A refresh that no longer shows the subject the confirm was opened for closes it.
  const subjectPresent =
    confirmSubject?.kind === "entry"
      ? entries.some((entry) => entry.name === confirmSubject.name)
      : configured;
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <RefreshCw className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                  {!hasWritePermission && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                  <Badge variant={configured ? "default" : "secondary"} className={configured ? "bg-green-500/10 text-green-600 border-green-500/20" : ""}>
                    {configured ? t("content.configured") : tc("notConfigured")}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {t("content.subtitle")}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {hasWritePermission && (
                <>
                  <Button variant="outline" size="sm" onClick={openGlobal} disabled={writeBusy}>
                    <Settings2 className="h-4 w-4 mr-2" />
                    {t("content.globalSettings")}
                  </Button>
                  <Button size="sm" onClick={() => openEntry(null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("addEntry")}
                  </Button>
                </>
              )}
              {hasWritePermission && configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openConfirm({ kind: "service" })}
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

          {/* Refresh error while a loaded config is shown */}
          {error && (
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}

          {/* Global settings card */}
          {(config.interval !== null || config.vrf) && (
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-6 text-sm">
                  <div>
                    <span className="text-muted-foreground">{tc("inlineLabel", { label: t("content.checkInterval") })}</span>{" "}
                    <span className="font-mono">
                      {config.interval !== null
                        ? `${config.interval}s`
                        : tc("defaultPlaceholder", { value: `${capabilities.defaults.interval}s` })}
                    </span>
                  </div>
                  {config.vrf && (
                    <div>
                      <span className="text-muted-foreground">{tc("inlineLabel", { label: tc("vrf") })}</span>{" "}
                      <span className="font-mono">{config.vrf}</span>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Entries */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          {entries.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Globe className="h-12 w-12 text-muted-foreground/30 mb-4" />
                <p className="text-sm text-muted-foreground mb-2">{t("content.empty")}</p>
                <p className="text-xs text-muted-foreground mb-4">{t("content.emptyHelp")}</p>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => openEntry(null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-2" />{t("addEntry")}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <ScrollArea>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("protocol")}</TableHead>
                      <TableHead>{tc("server")}</TableHead>
                      <TableHead>{t("hostnames")}</TableHead>
                      <TableHead>{t("content.resolvedIp")}</TableHead>
                      <TableHead>{t("ipVersion")}</TableHead>
                      {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {entries.map((e) => (
                      <TableRow key={e.name}>
                        <TableCell className="font-mono font-medium">{e.name}</TableCell>
                        <TableCell className="font-mono">{e.protocol ?? <span className="text-muted-foreground">—</span>}</TableCell>
                        <TableCell className="font-mono">{e.server ?? <span className="text-muted-foreground">—</span>}</TableCell>
                        <TableCell>
                          {e.hostnames.length === 0 ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {e.hostnames.slice(0, 2).map((h) => (
                                <Badge key={h} variant="secondary" className="font-mono text-xs">{h}</Badge>
                              ))}
                              {e.hostnames.length > 2 && (
                                <Badge variant="outline" className="text-xs text-muted-foreground">+{e.hostnames.length - 2}</Badge>
                              )}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>{renderResolvedIp(e)}</TableCell>
                        <TableCell>
                          {e.ip_version ? (
                            <Badge variant="outline" className="text-xs">{e.ip_version}</Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        {hasWritePermission && (
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                aria-label={tc("edit")}
                                title={tc("edit")}
                                onClick={() => openEntry(e)}
                                disabled={writeBusy}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive hover:text-destructive"
                                aria-label={tc("delete")}
                                title={tc("delete")}
                                onClick={() => openConfirm({ kind: "entry", name: e.name })}
                                disabled={writeBusy}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollArea>
            </Card>
          )}
        </div>
      </div>

      {/* Modals */}
      <DNSDynamicGlobalModal
        key={`global-${modalKey}`}
        open={globalModalOpen}
        onOpenChange={setGlobalModalOpen}
        config={config}
        capabilities={capabilities}
        onSuccess={() => void reload()}
      />

      <DNSDynamicEntryModal
        key={`entry-${modalKey}`}
        open={entryModalOpen}
        onOpenChange={setEntryModalOpen}
        entry={editingEntry}
        existingNames={entries.map((entry) => entry.name)}
        capabilities={capabilities}
        onSuccess={() => void reload()}
      />

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </>
  );
}
