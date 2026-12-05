"use client";

import { useState, useEffect, useCallback, useRef, type MouseEvent } from "react";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  RefreshCw,
  Plus,
  Pencil,
  Trash2,
  Settings2,
  Loader2,
  Globe,
  AlertCircle,
  AlertTriangle,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  dnsDynamicService,
  DNSDynamicCapabilities,
  DNSDynamicConfig,
  DynamicNameEntry,
  DynamicDnsHostStatus,
} from "@/lib/api/dns-dynamic";
import { thrownMessage } from "@/lib/api-error";
import { resolvedAddresses } from "@/lib/dns-dynamic-status";
import { DNSDynamicGlobalModal } from "./DNSDynamicGlobalModal";
import { DNSDynamicEntryModal } from "./DNSDynamicEntryModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

/** What the page-level confirm deletes: one entry by name, or the whole service. */
type DeleteTarget = { kind: "entry"; name: string } | { kind: "service" };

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

  // The target outlives the close so the dialog text does not flip while it animates out.
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>({ kind: "service" });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [caps, cfg] = await Promise.all([
          dnsDynamicService.getCapabilities(),
          dnsDynamicService.getConfig(refresh),
        ]);
        setCapabilities(caps);
        setConfig(cfg);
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

  const loadStatus = useCallback(async () => {
    try {
      const status = await dnsDynamicService.getStatus();
      if (!status.available) {
        if (!statusSeen.current) setStatusUnavailable(true);
        return;
      }
      statusSeen.current = true;
      setHosts(status.hosts);
      setStatusUnavailable(false);
    } catch {
      if (!statusSeen.current) setStatusUnavailable(true);
    } finally {
      setStatusPending(false);
    }
  }, []);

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

  const writeBusy = refreshing || deleteSaving;

  const openEntry = (entry: DynamicNameEntry | null) => {
    setEditingEntry(entry);
    setModalKey((key) => key + 1);
    setEntryModalOpen(true);
  };

  const openGlobal = () => {
    setModalKey((key) => key + 1);
    setGlobalModalOpen(true);
  };

  const openDelete = (target: DeleteTarget) => {
    setDeleteTarget(target);
    setDeleteError(null);
    setDeleteOpen(true);
  };

  const handleDeleteOpenChange = (next: boolean) => {
    if (!next && deleteSaving) return;
    setDeleteOpen(next);
  };

  const handleDelete = async (event: MouseEvent) => {
    event.preventDefault();
    if (!hasWritePermission) return;
    setDeleteSaving(true);
    setDeleteError(null);
    try {
      if (deleteTarget.kind === "entry") await dnsDynamicService.deleteEntry(deleteTarget.name);
      else await dnsDynamicService.deleteService();
      setDeleteOpen(false);
      void reload();
    } catch (err) {
      setDeleteError(thrownMessage(err, t("content.deleteFailed")));
    } finally {
      setDeleteSaving(false);
    }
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
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (!config || !capabilities) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-destructive whitespace-pre-wrap">{error}</p>
        <Button variant="outline" onClick={retry}>{tc("retry")}</Button>
      </div>
    );
  }

  const entries = config.entries;
  const configured = config.configured;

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
                    {configured ? t("content.configured") : t("content.unconfigured")}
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
                  onClick={() => openDelete({ kind: "service" })}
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
            <div className="mb-4 flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span className="whitespace-pre-wrap">{error}</span>
            </div>
          )}

          {/* Global settings card */}
          {(config.interval !== null || config.vrf) && (
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-6 text-sm">
                  <div>
                    <span className="text-muted-foreground">{t("content.checkInterval")}</span>
                    <span className="font-mono">
                      {config.interval !== null
                        ? `${config.interval}s`
                        : t("defaultValue", { value: `${capabilities.ranges.interval.default}s` })}
                    </span>
                  </div>
                  {config.vrf && (
                    <div>
                      <span className="text-muted-foreground">{t("content.vrf")}</span>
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
                      <TableHead>{t("content.server")}</TableHead>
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
                                onClick={() => openDelete({ kind: "entry", name: e.name })}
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

      <AlertDialog open={deleteOpen} onOpenChange={handleDeleteOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTarget.kind === "entry" ? t("content.deleteTitle") : t("content.deleteServiceTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget.kind === "entry"
                ? t.rich("content.deleteConfirm", {
                    name: deleteTarget.name,
                    mono: (chunks) => <span className="font-mono">{chunks}</span>,
                  })
                : t("content.deleteServiceConfirm")}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {deleteError && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
              <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
              <p className="text-sm text-destructive whitespace-pre-wrap">{deleteError}</p>
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteSaving}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleteSaving}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {tc("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
