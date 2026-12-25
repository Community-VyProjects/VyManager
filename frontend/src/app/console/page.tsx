"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AlertCircle, Loader2, RefreshCw, Terminal } from "lucide-react";
import { consoleService, type ConsoleStatus } from "@/lib/api/console";
import { ConsoleTerminal } from "@/components/console/ConsoleTerminal";
import { SSHNotConfigured } from "@/components/console/SSHNotConfigured";
import type { ConsoleStatus as WsStatus } from "@/hooks/useConsoleWebSocket";
import { cn } from "@/lib/utils";

const STATUS_COLORS: Record<WsStatus, string> = {
  disconnected: "bg-gray-400",
  connecting: "bg-yellow-400 animate-pulse",
  connected: "bg-green-400",
  error: "bg-red-400",
};

const STATUS_LABEL_KEYS = {
  disconnected: "status.disconnected",
  connecting: "status.connecting",
  connected: "status.connected",
  error: "status.error",
} as const satisfies Record<WsStatus, string>;

function ConsoleScreen() {
  const t = useTranslations("console");
  const tc = useTranslations("common");
  const [sshStatus, setSshStatus] = useState<ConsoleStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [wsStatus, setWsStatus] = useState<WsStatus>("disconnected");
  const [wsError, setWsError] = useState<string | null>(null);

  // Refs to trigger connect/disconnect from the page without re-mounting the terminal
  const connectRef = useRef<(() => void) | null>(null);
  const disconnectRef = useRef<(() => void) | null>(null);

  const handleReconnect = useCallback(() => {
    setWsError(null);
    connectRef.current?.();
  }, []);

  const handleDisconnect = useCallback(() => {
    disconnectRef.current?.();
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setLoadError(null);
        const data = await consoleService.getStatus();
        setSshStatus(data);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : t("loadFailed");
        setLoadError(msg);
      } finally {
        setLoading(false);
      }
    };
    load();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount; a language switch re-renders via router.refresh()
  }, []);

  return (
    <AppLayout>
      <div className="flex flex-col h-full p-6 gap-4">
        {/* Header */}
        <div className="flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/10">
              <Terminal className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h1 className="text-xl font-semibold">{t("title")}</h1>
              <p className="text-sm text-muted-foreground">
                {t("subtitle")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Connection status indicator */}
            {!loading && sshStatus?.configured && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span
                  className={cn("h-2 w-2 rounded-full", STATUS_COLORS[wsStatus])}
                />
                <span>{t(STATUS_LABEL_KEYS[wsStatus])}</span>
              </div>
            )}

            {/* Reconnect / Disconnect buttons */}
            {!loading && sshStatus?.configured && (
              wsStatus === "disconnected" || wsStatus === "error" ? (
                <Button size="sm" onClick={handleReconnect} variant="outline">
                  <RefreshCw className="h-4 w-4 mr-2" />
                  {wsStatus === "error" ? tc("retry") : t("connect")}
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={handleDisconnect}
                  variant="outline"
                  disabled={wsStatus === "connecting"}
                >
                  {t("disconnect")}
                </Button>
              )
            )}
          </div>
        </div>

        {/* Body */}
        {loading ? (
          <div className="flex items-center justify-center flex-1">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : loadError ? (
          <Card>
            <CardContent className="flex items-center gap-3 p-6 text-destructive">
              <AlertCircle className="h-5 w-5 flex-shrink-0" />
              <span className="text-sm">{loadError}</span>
            </CardContent>
          </Card>
        ) : !sshStatus?.configured ? (
          <SSHNotConfigured />
        ) : (
          <>
            {/* WebSocket error banner — only when not currently connected */}
            {wsError && wsStatus !== "connected" && (
              <Card className="border-destructive/50 bg-destructive/5 flex-shrink-0">
                <CardContent className="flex items-center gap-3 p-4 text-destructive">
                  <AlertCircle className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">{wsError}</span>
                </CardContent>
              </Card>
            )}

            {/* Terminal — fills remaining vertical space */}
            <div className="flex-1 min-h-0 rounded-lg overflow-hidden border border-border">
              <ConsoleTerminal
                onStatusChange={setWsStatus}
                onErrorChange={setWsError}
                connectRef={connectRef}
                disconnectRef={disconnectRef}
              />
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
}

export default function ConsolePage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.SSH_CONSOLE} page={navTitle("Console")}>
      <ConsoleScreen />
    </ReadGate>
  );
}
