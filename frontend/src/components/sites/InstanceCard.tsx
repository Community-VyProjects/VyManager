"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Server, Power, PowerOff, Loader2, MoreVertical, Pencil, Trash2, MoveRight } from "lucide-react";
import { Instance } from "@/lib/api/session";
import { ApiError } from "@/lib/types/api";
import { ReachabilityState } from "@/lib/api/system-updates";
import { ReachabilityDot } from "./ReachabilityDot";

interface InstanceCardProps {
  instance: Instance;
  isActive: boolean;
  userRole: string;
  reachability?: ReachabilityState;
  onConnect: (instanceId: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onEdit: (instance: Instance) => void;
  onMove: (instance: Instance) => void;
  onDelete: (instance: Instance) => void;
}

export function InstanceCard({
  instance,
  isActive,
  userRole,
  reachability,
  onConnect,
  onDisconnect,
  onEdit,
  onMove,
  onDelete,
}: InstanceCardProps) {
  const t = useTranslations("sites");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canManage = userRole === "ADMIN";

  const handleConnect = async () => {
    setLoading(true);
    setError(null);
    try {
      await onConnect(instance.id);
    } catch (err) {
      setError((err as ApiError).message || t("instanceCard.connectFailed"));
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setLoading(true);
    setError(null);
    try {
      await onDisconnect();
    } catch (err) {
      setError((err as ApiError).message || t("instanceCard.disconnectFailed"));
    } finally {
      setLoading(false);
    }
  };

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
              {instance.host}:{instance.port}
            </p>
          </div>
        </div>

        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          {/* Reachability (API + creds) — shown for active instances we poll */}
          {instance.is_active && reachability && (
            <ReachabilityDot state={reachability} showLabel />
          )}

          {/* Status Badge */}
          {isActive && (
            <Badge variant="default" className="bg-primary">
              {t("connected")}
            </Badge>
          )}
          {!instance.is_active && !isActive && (
            <Badge variant="secondary">{t("inactive")}</Badge>
          )}

          {/* Instance Management Dropdown */}
          {canManage && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm">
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

      {/* Error Message */}
      {error && (
        <div className="mb-3 p-2 rounded bg-destructive/10 border border-destructive/20">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2">
        {!isActive ? (
          <Button
            onClick={handleConnect}
            disabled={loading || !instance.is_active}
            size="sm"
            className="w-full"
          >
            {loading ? (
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
            onClick={handleDisconnect}
            disabled={loading}
            variant="outline"
            size="sm"
            className="w-full"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {t("disconnecting")}
              </>
            ) : (
              <>
                <PowerOff className="h-4 w-4 mr-2" />
                {t("disconnect")}
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
