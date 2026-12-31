"use client";

import { Fragment } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Loader2, MoreVertical, Power, PowerOff, Pencil, Trash2, MoveRight } from "lucide-react";
import { ReachabilityState } from "@/lib/api/system-updates";
import { Instance } from "@/lib/api/session";
import { type InstanceEditorTab } from "@/lib/query-tabs";
import { ReachabilityDot } from "./ReachabilityDot";
import { SshUnavailableBadge } from "./SshUnavailableBadge";
import { sshUnavailable } from "./router-access";

interface InstanceTableViewProps {
  instances: Instance[];
  isActiveInstance: (instanceId: string) => boolean;
  /** The signed-in user may edit, move and delete instances: a System Administrator. */
  canManage: boolean;
  reachability?: (instanceId: string) => ReachabilityState;
  /** The instance being connected to. */
  connectingId: string | null;
  /** Why the last connect failed, and for which instance. */
  connectError: { instanceId: string; message: string } | null;
  /** A reload, a connect or the instance count for a site delete is running: the controls that start a change wait for it. */
  busy: boolean;
  onConnect: (instance: Instance) => void;
  onDisconnect: (instance: Instance) => void;
  /** Opens the instance's dialog, on the tab asked for. */
  onEdit: (instance: Instance, tab?: InstanceEditorTab) => void;
  onMove: (instance: Instance) => void;
  onDelete: (instance: Instance) => void;
}

const COLUMNS = 6;

export function InstanceTableView({
  instances,
  isActiveInstance,
  canManage,
  reachability,
  connectingId,
  connectError,
  busy,
  onConnect,
  onDisconnect,
  onEdit,
  onMove,
  onDelete,
}: InstanceTableViewProps) {
  const t = useTranslations("sites");
  const ts = useTranslations("sidebar");
  const tc = useTranslations("common");
  return (
    <div className="rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{tc("name")}</TableHead>
            <TableHead>{t("host")}</TableHead>
            <TableHead>{tc("port")}</TableHead>
            <TableHead>{t("instanceTable.version")}</TableHead>
            <TableHead>{tc("status")}</TableHead>
            <TableHead className="text-right">{tc("actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {instances.map((instance) => {
            const isConnected = isActiveInstance(instance.id);
            return (
              <Fragment key={instance.id}>
                <TableRow>
                  <TableCell>
                    <div>
                      <p className="font-medium">{instance.name}</p>
                      {instance.description && (
                        <p className="text-xs text-muted-foreground">
                          {instance.description}
                        </p>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-sm">{instance.host}</TableCell>
                  <TableCell>{instance.port}</TableCell>
                  <TableCell>
                    {instance.vyos_version && (
                      <Badge variant="outline">{instance.vyos_version}</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      {isConnected ? (
                        <>
                          <div className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
                          <span className="text-xs font-medium text-green-600 dark:text-green-400">
                            {ts("connected")}
                          </span>
                        </>
                      ) : (
                        <ReachabilityDot
                          state={
                            !instance.is_active
                              ? "inactive"
                              : reachability
                                ? reachability(instance.id)
                                : "unknown"
                          }
                          showLabel
                        />
                      )}
                      {sshUnavailable(instance) && (
                        <SshUnavailableBadge
                          onOpen={canManage ? () => onEdit(instance, "ssh") : undefined}
                          disabled={busy}
                        />
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      {/* Connect/Disconnect Button */}
                      {isConnected ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onDisconnect(instance)}
                          disabled={busy}
                          className="gap-2"
                        >
                          <PowerOff className="h-3 w-3" />
                          {t("disconnect")}
                        </Button>
                      ) : (
                        <Button
                          variant="default"
                          size="sm"
                          onClick={() => onConnect(instance)}
                          disabled={busy || !instance.is_active}
                          className="gap-2"
                        >
                          {connectingId === instance.id ? (
                            <>
                              <Loader2 className="h-3 w-3 animate-spin" />
                              {t("connecting")}
                            </>
                          ) : (
                            <>
                              <Power className="h-3 w-3" />
                              {t("connect")}
                            </>
                          )}
                        </Button>
                      )}

                      {/* Actions Dropdown */}
                      {canManage && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0"
                              disabled={busy}
                              aria-label={t("actionsFor", { name: instance.name })}
                            >
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => onEdit(instance)}>
                              <Pencil className="h-4 w-4 mr-2" />
                              {tc("edit")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => onMove(instance)}>
                              <MoveRight className="h-4 w-4 mr-2" />
                              {t("moveToSite")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => onDelete(instance)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              {tc("delete")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
                {connectError?.instanceId === instance.id && (
                  <TableRow>
                    <TableCell colSpan={COLUMNS}>
                      <FormErrorLine message={connectError.message} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
