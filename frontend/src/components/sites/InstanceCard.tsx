"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Server, Power, PowerOff, Loader2, MoreVertical, Pencil, Trash2, MoveRight } from "lucide-react";
import { Instance } from "@/lib/api/session";
import { type InstanceEditorTab } from "@/lib/query-tabs";
import { ReachabilityState } from "@/lib/api/system-updates";
import { ReachabilityDot } from "./ReachabilityDot";
import { SshUnavailableBadge } from "./SshUnavailableBadge";
import { sshUnavailable } from "./router-access";
import { hostPortText } from "./sites-form";

interface InstanceCardProps {
  instance: Instance;
  isActive: boolean;
  /** The signed-in user may edit, move and delete instances: a System Administrator. */
  canManage: boolean;
  reachability?: ReachabilityState;
  /** This instance is being connected to. */
  connecting: boolean;
  /** Why the last connect to this instance failed. */
  connectError: string | null;
  /** A reload, a connect or the instance count for a site delete is running: the controls that start a change wait for it. */
  busy: boolean;
  onConnect: (instance: Instance) => void;
  onDisconnect: (instance: Instance) => void;
  /** Opens the instance's dialog, on the tab asked for. */
  onEdit: (instance: Instance, tab?: InstanceEditorTab) => void;
  onMove: (instance: Instance) => void;
  onDelete: (instance: Instance) => void;
}

export function InstanceCard({
  instance,
  isActive,
  canManage,
  reachability,
  connecting,
  connectError,
  busy,
  onConnect,
  onDisconnect,
  onEdit,
  onMove,
  onDelete,
}: InstanceCardProps) {
  const t = useTranslations("sites");
  const ts = useTranslations("sidebar");
  const tc = useTranslations("common");

  return (
    <div
      className={`rounded-lg border p-4 transition-all ${
        isActive
          ? "border-primary bg-primary/5"
          : "border-border bg-card hover:border-primary/50"
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`shrink-0 rounded-lg p-2 ${
              isActive ? "bg-primary/10" : "bg-muted"
            }`}
          >
            <Server
              className={`h-5 w-5 ${
                isActive ? "text-primary" : "text-muted-foreground"
              }`}
            />
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-foreground break-words">{instance.name}</h3>
            <p className="text-sm text-muted-foreground break-all">
              {hostPortText(instance.host, instance.port)}
            </p>
          </div>
        </div>

        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          {/* Reachability (API + creds) of an instance we poll; an inactive one says so the same way */}
          {instance.is_active
            ? reachability && <ReachabilityDot state={reachability} showLabel />
            : !isActive && <ReachabilityDot state="inactive" showLabel />}

          {sshUnavailable(instance) && (
            <SshUnavailableBadge onOpen={canManage ? () => onEdit(instance, "ssh") : undefined} disabled={busy} />
          )}

          {isActive && (
            <Badge variant="default" className="bg-primary">
              {ts("connected")}
            </Badge>
          )}

          {/* Instance Management Dropdown */}
          {canManage && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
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
      </div>

      {/* Description */}
      {instance.description && (
        <p className="text-sm text-muted-foreground mb-3">
          {instance.description}
        </p>
      )}

      {connectError && (
        <div className="mb-3">
          <FormErrorLine message={connectError} />
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2">
        {!isActive ? (
          <Button
            onClick={() => onConnect(instance)}
            disabled={busy || !instance.is_active}
            size="sm"
            className="w-full"
          >
            {connecting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {t("connecting")}
              </>
            ) : (
              <>
                <Power className="h-4 w-4 mr-2" />
                {t("connect")}
              </>
            )}
          </Button>
        ) : (
          <Button
            onClick={() => onDisconnect(instance)}
            disabled={busy}
            variant="outline"
            size="sm"
            className="w-full"
          >
            <PowerOff className="h-4 w-4 mr-2" />
            {t("disconnect")}
          </Button>
        )}
      </div>
    </div>
  );
}
