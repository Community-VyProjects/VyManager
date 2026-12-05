"use client";

import { useState, useEffect, useCallback, type MouseEvent } from "react";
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
  FolderUp,
  RefreshCw,
  Pencil,
  Trash2,
  Plus,
  AlertTriangle,
  AlertCircle,
  Settings2,
  Radio,
  Check,
  X,
  Loader2,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  tftpServerService,
  TFTPServerConfig,
  TFTPServerCapabilities,
  TFTPServerListenAddress,
} from "@/lib/api/tftp-server";
import {
  tftpCanDeleteListen,
  tftpPortRange,
  type TFTPServerPortRange,
} from "@/lib/api/tftp-server-save-ops";
import type { ApiError } from "@/lib/types/api";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { TFTPServerGeneralModal } from "./TFTPServerGeneralModal";
import { TFTPServerListenAddressModal } from "./TFTPServerListenAddressModal";
import { DeleteListenAddressModal } from "./DeleteListenAddressModal";

function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

export function TFTPServerContent() {
  const t = useTranslations("tftpServer");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.TFTP_SERVER);

  const [config, setConfig] = useState<TFTPServerConfig | null>(null);
  const [capabilities, setCapabilities] = useState<TFTPServerCapabilities | null>(null);
  const [portRange, setPortRange] = useState<TFTPServerPortRange | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [generalOpen, setGeneralOpen] = useState(false);
  const [listenModal, setListenModal] = useState<{ open: boolean; edit: TFTPServerListenAddress | null }>({ open: false, edit: null });
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeSaving, setRemoveSaving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const loadData = useCallback(
    async (refreshData: boolean) => {
      try {
        const [cfg, caps] = await Promise.all([
          tftpServerService.getConfig(refreshData),
          tftpServerService.getCapabilities(),
        ]);
        const range = tftpPortRange(caps);
        if (!range) {
          setError(t("content.loadFailed"));
          return;
        }
        setConfig(cfg);
        setCapabilities(caps);
        setPortRange(range);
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
      await tftpServerService.deleteService();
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

  if (!config || !capabilities || !portRange) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-destructive whitespace-pre-wrap">{error ?? t("content.loadFailed")}</p>
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  const writeBusy = refreshing || removeSaving;
  // Verify keeps the last listen address; the service delete removes it.
  const canDeleteListen = tftpCanDeleteListen(config);

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <FolderUp className="h-5 w-5 text-primary" />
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
            <div className="flex items-center gap-2">
              {hasWrite && (
                <Button size="sm" onClick={() => setGeneralOpen(true)} disabled={writeBusy}>
                  {config.configured ? <Pencil className="h-4 w-4 mr-2" /> : <Plus className="h-4 w-4 mr-2" />}
                  {config.configured ? t("content.editSettings") : t("content.setup")}
                </Button>
              )}
              {hasWrite && config.configured && (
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
          {!config.configured ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <FolderUp className="h-12 w-12 text-muted-foreground/30 mb-4" />
                <p className="text-sm text-muted-foreground mb-4">{t("content.notConfigured")}</p>
                {hasWrite && (
                  <Button size="sm" onClick={() => setGeneralOpen(true)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("content.setup")}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Settings */}
              <Card>
                <CardHeader className="pb-2 pt-4 px-4">
                  <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                    <Settings2 className="h-4 w-4" />
                    {t("content.settings")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-4">
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-sm">
                    <div className="flex flex-col sm:col-span-2">
                      <dt className="text-xs text-muted-foreground">{t("content.directory")}</dt>
                      <dd className="text-sm font-mono">
                        {config.directory ? config.directory : <Dash />}
                      </dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">{t("content.port")}</dt>
                      <dd className="text-sm">
                        {config.port ?? t("content.defaultPort", { value: String(capabilities.features.port.default) })}
                      </dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">{t("content.uploads")}</dt>
                      <dd className="text-sm">
                        <span className="flex items-center gap-1.5">
                          {config.allow_upload ? (
                            <>
                              <Check className="h-4 w-4 text-green-600 dark:text-green-400" />
                              {t("content.allowed")}
                            </>
                          ) : (
                            <>
                              <X className="h-4 w-4 text-muted-foreground" />
                              <span className="text-muted-foreground">{t("content.readOnlyUploads")}</span>
                            </>
                          )}
                        </span>
                      </dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>

              {/* Listen addresses */}
              <Card>
                <CardHeader className="pb-2 pt-4 px-4">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                      <Radio className="h-4 w-4" />
                      {t("content.listenAddresses")}
                      {config.listen_addresses.length > 0 && (
                        <Badge variant="secondary">{config.listen_addresses.length}</Badge>
                      )}
                    </CardTitle>
                    {hasWrite && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setListenModal({ open: true, edit: null })}
                        disabled={writeBusy}
                      >
                        <Plus className="h-4 w-4 mr-1" />
                        {tc("add")}
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="px-4 pb-4">
                  {config.listen_addresses.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-4 text-center">
                      {t("content.listenEmpty")}
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("content.colAddress")}</TableHead>
                          <TableHead>VRF</TableHead>
                          {hasWrite && <TableHead className="w-[80px]" />}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.listen_addresses.map((a) => (
                          <TableRow key={a.address}>
                            <TableCell className="font-mono font-medium">{a.address}</TableCell>
                            <TableCell className="font-mono">{a.vrf ?? <Dash />}</TableCell>
                            {hasWrite && (
                              <TableCell>
                                <div className="flex items-center gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    aria-label={tc("edit")}
                                    onClick={() => setListenModal({ open: true, edit: a })}
                                    disabled={writeBusy}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-destructive hover:text-destructive"
                                    aria-label={tc("delete")}
                                    title={canDeleteListen ? undefined : t("delete.lastAddress")}
                                    onClick={() => setDeleteTarget(a.address)}
                                    disabled={writeBusy || !canDeleteListen}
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
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>

      {/* Modals */}
      {generalOpen && (
        <TFTPServerGeneralModal
          open={generalOpen}
          onOpenChange={setGeneralOpen}
          config={config}
          capabilities={capabilities}
          portRange={portRange}
          onSuccess={() => void refresh()}
        />
      )}
      {listenModal.open && (
        <TFTPServerListenAddressModal
          open={listenModal.open}
          onOpenChange={(o) => setListenModal((p) => ({ ...p, open: o }))}
          existing={listenModal.edit}
          existingAddresses={config.listen_addresses.map((a) => a.address)}
          onSuccess={() => void refresh()}
        />
      )}
      {deleteTarget && (
        <DeleteListenAddressModal
          open={!!deleteTarget}
          onOpenChange={(o) => {
            if (!o) setDeleteTarget(null);
          }}
          address={deleteTarget}
          onSuccess={() => void refresh()}
        />
      )}

      <AlertDialog open={removeOpen} onOpenChange={handleRemoveOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("remove.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("remove.description")}</AlertDialogDescription>
          </AlertDialogHeader>

          {removeError && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
              <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
              <p className="text-sm text-destructive whitespace-pre-wrap">{removeError}</p>
            </div>
          )}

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
