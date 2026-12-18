"use client";

import { useState, useEffect, useCallback } from "react";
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
  FolderUp,
  RefreshCw,
  Pencil,
  Trash2,
  Plus,
  Settings2,
  Radio,
  Check,
  X,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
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
import { caughtMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { TFTPServerGeneralModal } from "./TFTPServerGeneralModal";
import { TFTPServerListenAddressModal } from "./TFTPServerListenAddressModal";

/** What a page confirm was opened for. */
type ConfirmSubject = { kind: "deleteListen"; address: string } | { kind: "removeService" };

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

  // The subject stays set after close so the dialog text does not change while it animates out.
  // The action is built each render, so a listen address delete checks the config on screen.
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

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

  const refresh = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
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
        <FormErrorLine message={error ?? t("content.loadFailed")} />
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  const writeBusy = refreshing;
  // Verify keeps the last listen address; the service delete removes it.
  const canDeleteListen = tftpCanDeleteListen(config);

  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction =>
    subject.kind === "deleteListen"
      ? {
          title: t("delete.title"),
          description: t.rich("delete.description", {
            address: subject.address,
            mono: (chunks) => <span className="font-mono font-medium text-foreground">{chunks}</span>,
          }),
          confirmLabel: tc("remove"),
          failedMessage: t("delete.failed"),
          destructive: true,
          run: async () => {
            if (!tftpCanDeleteListen(config)) throw new Error(t("delete.lastAddress", { address: subject.address }));
            await tftpServerService.deleteListenAddress(subject.address);
          },
          onSuccess: () => void refresh(),
        }
      : {
          title: t("remove.title"),
          description: t("remove.description"),
          confirmLabel: tc("apply"),
          failedMessage: t("remove.failed"),
          destructive: true,
          run: () => tftpServerService.deleteService(),
          onSuccess: () => void refresh(),
        };

  // A refresh that no longer shows the subject the confirm was opened for closes it.
  const subjectPresent =
    confirmSubject?.kind === "deleteListen"
      ? config.listen_addresses.some((a) => a.address === confirmSubject.address)
      : config.configured;
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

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
                  onClick={() => openConfirm({ kind: "removeService" })}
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
                      <dt className="text-xs text-muted-foreground">{tc("port")}</dt>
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
                          <TableHead>{tc("vrf")}</TableHead>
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
                                    onClick={() => openConfirm({ kind: "deleteListen", address: a.address })}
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

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </>
  );
}
