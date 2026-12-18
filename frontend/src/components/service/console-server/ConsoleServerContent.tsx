"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RefreshCw, Plus, Pencil, Trash2, MonitorSpeaker } from "lucide-react";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  consoleServerService,
  ConsoleDevice,
  ConsoleServerCapabilities,
  ConsoleServerConfig,
} from "@/lib/api/console-server";
import { consoleSshPortRange } from "@/lib/api/console-server-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";
import { caughtMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { ConsoleServerModal } from "./ConsoleServerModal";

/** What a page confirm was opened for. */
type ConfirmSubject = { kind: "deleteDevice"; name: string } | { kind: "removeAll" };

/**
 * Serial settings in the compact notation (8N1). An unset leaf shows the value the device uses
 * without it, from capabilities.
 */
function formatSerialConfig(device: ConsoleDevice, capabilities: ConsoleServerCapabilities): string {
  const { data_bits: dataBits, parity, stop_bits: stopBits } = capabilities.features;
  const bits = device.data_bits ?? dataBits?.default ?? "";
  const parityValue = device.parity ?? parity?.default ?? "";
  const stop = device.stop_bits ?? stopBits?.default ?? "";
  const parityChar = parityValue === "even" ? "E" : parityValue === "odd" ? "O" : parityValue === "none" ? "N" : "";
  return `${bits}${parityChar}${stop}`;
}

function Dash() {
  return <span className="text-muted-foreground text-xs">—</span>;
}

export function ConsoleServerContent() {
  const t = useTranslations("consoleServer");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.CONSOLE_SERVER);

  const [config, setConfig] = useState<ConsoleServerConfig | null>(null);
  const [capabilities, setCapabilities] = useState<ConsoleServerCapabilities | null>(null);
  const [portRange, setPortRange] = useState<NumberRange | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deviceModal, setDeviceModal] = useState<{ open: boolean; edit: ConsoleDevice | null }>({
    open: false,
    edit: null,
  });

  // The action stays set after close so the dialog text does not change while it animates out.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadData = useCallback(
    async (refreshData: boolean) => {
      try {
        const [data, caps] = await Promise.all([
          consoleServerService.getConfig(refreshData),
          consoleServerService.getCapabilities(),
        ]);
        const range = consoleSshPortRange(caps);
        if (!range) {
          setError(t("content.loadFailed"));
          return;
        }
        setConfig(data);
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
    if (!hasWritePermission) return;
    setConfirmSubject(subject);
    setConfirm(
      subject.kind === "deleteDevice"
        ? {
            title: t("deleteDevice.title"),
            description: t.rich("deleteDevice.description", {
              name: subject.name,
              mono: (chunks) => <span className="font-mono font-medium text-foreground">{chunks}</span>,
            }),
            confirmLabel: tc("remove"),
            failedMessage: t("content.deleteDeviceFailed"),
            destructive: true,
            run: () => consoleServerService.deleteDevice(subject.name),
            onSuccess: () => void refresh(),
          }
        : {
            title: t("deleteAll.title"),
            description: t("deleteAll.description"),
            confirmLabel: t("content.removeAll"),
            failedMessage: t("content.removeAllFailed"),
            destructive: true,
            run: () => consoleServerService.deleteConsoleServer(),
            onSuccess: () => void refresh(),
          },
    );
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

  const hasDevices = config.devices.length > 0;

  // A refresh that no longer shows the subject the confirm was opened for closes it.
  const subjectPresent =
    confirmSubject?.kind === "deleteDevice"
      ? config.devices.some((device) => device.name === confirmSubject.name)
      : config.configured;
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <MonitorSpeaker className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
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
              <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
              {hasWritePermission && (
                <>
                  <Button size="sm" onClick={() => setDeviceModal({ open: true, edit: null })} disabled={refreshing}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("content.addDevice")}
                  </Button>
                  {config.configured && (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => openConfirm({ kind: "removeAll" })}
                      disabled={refreshing}
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      {t("content.removeAll")}
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>

          {error && (
            <div className="mt-4">
              <FormErrorLine message={error} />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 p-6 overflow-auto">
          {!hasDevices ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <MonitorSpeaker className="h-12 w-12 text-muted-foreground/30 mb-4" />
                <p className="text-sm text-muted-foreground mb-4">
                  {t("content.empty")}
                </p>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => setDeviceModal({ open: true, edit: null })} disabled={refreshing}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("content.addDevice")}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[140px]">{t("content.colDevice")}</TableHead>
                    <TableHead>{t("content.colAlias")}</TableHead>
                    <TableHead className="w-[110px]">{t("content.colSpeed")}</TableHead>
                    <TableHead className="w-[80px]">{t("content.colConfig")}</TableHead>
                    <TableHead className="w-[100px]">{t("content.colSshPort")}</TableHead>
                    <TableHead>{tc("description")}</TableHead>
                    {hasWritePermission && (
                      <TableHead className="w-[100px] text-right">{tc("actions")}</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {config.devices.map((device) => (
                    <TableRow key={device.name}>
                      <TableCell className="font-mono font-medium">
                        {device.name}
                      </TableCell>
                      <TableCell>
                        {device.alias ? <span className="text-sm">{device.alias}</span> : <Dash />}
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-sm">{device.speed ?? <Dash />}</span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="font-mono text-xs">
                          {formatSerialConfig(device, capabilities)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {device.ssh?.port != null ? (
                          <Badge variant="outline" className="font-mono text-xs">
                            {device.ssh.port}
                          </Badge>
                        ) : (
                          <Dash />
                        )}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {device.description ?? ""}
                      </TableCell>
                      {hasWritePermission && (
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={tc("edit")}
                              onClick={() => setDeviceModal({ open: true, edit: device })}
                              disabled={refreshing}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive hover:text-destructive"
                              aria-label={tc("delete")}
                              onClick={() => openConfirm({ kind: "deleteDevice", name: device.name })}
                              disabled={refreshing}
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
            </Card>
          )}
        </div>
      </div>

      {deviceModal.open && (
        <ConsoleServerModal
          open={deviceModal.open}
          onOpenChange={(open) => setDeviceModal((current) => ({ ...current, open }))}
          device={deviceModal.edit}
          devices={config.devices}
          capabilities={capabilities}
          portRange={portRange}
          onSuccess={() => void refresh()}
        />
      )}

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </>
  );
}
