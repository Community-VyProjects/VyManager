"use client";

export const dynamic = 'force-dynamic';

import { useState, useEffect } from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Badge } from "@/components/ui/badge";
import {
  Activity,
  AlertCircle,
  Play,
  SlidersHorizontal,
  Square,
  X,
} from "lucide-react";
import { monitoringService, MonitoringCommand, MonitoringStatus } from "@/lib/api/monitoring";
import { sessionService, ActiveSession } from "@/lib/api/session";
import { useMonitoringWebSocket } from "@/hooks/useMonitoringWebSocket";
import { TrafficTable } from "@/components/monitoring/TrafficTable";
import { LogTable } from "@/components/monitoring/LogTable";
import { FilterBuilderModal } from "@/components/monitoring/FilterBuilderModal";
import { SSHNotConfigured } from "@/components/console/SSHNotConfigured";
import { answeredMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { inRange, wholeText, type NumberRange } from "@/lib/validators/number-range";

/** What the backend takes as `lines` (LINES_PATTERN in monitoring_commands.py), and its default for none. */
const LOG_LINES_RANGE: NumberRange = { min: 1, max: 99999 };
const LOG_LINES_DEFAULT = "50";

// Commands that use the parsed table views
const TABLE_COMMANDS = {
  monitor_traffic: "traffic",
  monitor_log: "log",
  show_log_tail: "log",
  show_log_vpn_ipsec: "log",
  show_log_openvpn: "log",
  show_log_l2tp: "log",
  monitor_protocol_bgp: "log",
  monitor_protocol_ospf: "log",
} as const;

type TableView = (typeof TABLE_COMMANDS)[keyof typeof TABLE_COMMANDS];

function getTableView(command: string): TableView | null {
  return TABLE_COMMANDS[command as keyof typeof TABLE_COMMANDS] ?? null;
}

function MonitoringScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("monitoring");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [sshStatus, setSSHStatus] = useState<MonitoringStatus | null>(null);
  const [commands, setCommands] = useState<MonitoringCommand[]>([]);
  const [selectedCommand, setSelectedCommand] = useState<string>("");
  const [logLines, setLogLines] = useState(LOG_LINES_DEFAULT);
  const [linesError, setLinesError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Counts the asks: a retry after a failed first load runs the load again.
  const [attempt, setAttempt] = useState(0);

  // monitor_traffic specific capture params
  const [captureIface, setCaptureIface] = useState("");
  const [captureFilter, setCaptureFilter] = useState("");
  const [filterBuilderOpen, setFilterBuilderOpen] = useState(false);
  const [ifaceError, setIfaceError] = useState(false);

  // Session tracking for resetting tables on new capture
  const [sessionKey, setSessionKey] = useState(0);
  const [activeCommand, setActiveCommand] = useState<string | null>(null);
  const [activeParams, setActiveParams] = useState<Record<string, string>>({});

  const { status, output, statusMessage, error, start, stop, clear } =
    useMonitoringWebSocket();

  const isRunning =
    status === "running" ||
    status === "connecting" ||
    status === "ready" ||
    status === "stopping";

  // Load page data
  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setLoadError(null);
        const currentSession = await sessionService.getCurrentSession();
        setSession(currentSession);
        if (!currentSession) return;

        const [statusData, commandsData] = await Promise.all([
          monitoringService.getMonitoringStatus(),
          monitoringService.getCommands(),
        ]);
        setSSHStatus(statusData);
        setCommands(commandsData.commands);
        if (commandsData.commands.length > 0) {
          setSelectedCommand(commandsData.commands[0].name);
        }
      } catch (err: unknown) {
        setLoadError(answeredMessage(err, t("page.loadFailed")));
      } finally {
        setLoading(false);
      }
    };
    load();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load on mount and on a retry; a language switch re-renders via router.refresh()
  }, [attempt]);

  const startSession = (command: string, params: Record<string, string>) => {
    setSessionKey((k) => k + 1);
    setActiveCommand(command);
    setActiveParams(params);
    // The tables start over: the last run's lines are not this one's.
    clear();
    start(command, params);
  };

  const handleStartClick = () => {
    if (!selectedCommand) return;

    if (selectedCommand === "monitor_traffic") {
      if (!captureIface) {
        setIfaceError(true);
        return;
      }
      setIfaceError(false);
      const params: Record<string, string> = { iface: captureIface };
      if (captureFilter.trim()) params.filter = captureFilter.trim();
      startSession("monitor_traffic", params);
    } else if (selectedCommand === "show_log_tail") {
      const lines = wholeText(logLines);
      if (!inRange(lines, LOG_LINES_RANGE)) {
        setLinesError(t("page.linesRange", LOG_LINES_RANGE));
        return;
      }
      startSession("show_log_tail", { lines: lines || LOG_LINES_DEFAULT });
    } else {
      startSession(selectedCommand, {});
    }
  };

  const handleClear = () => {
    clear();
  };

  const handleStop = () => {
    stop();
  };

  useEffect(() => {
    if (commands.length === 0) return;

    const requestedCommand = searchParams.get("command");
    const requestedIface = searchParams.get("iface");

    if (requestedCommand && commands.some((cmd) => cmd.name === requestedCommand)) {
      setSelectedCommand(requestedCommand);
      if (requestedCommand === "monitor_traffic") {
        setCaptureIface(requestedIface || "any");
      }
    }
  }, [commands, searchParams]);

  const currentCommandDef = commands.find((c) => c.name === selectedCommand);
  const tableView = activeCommand ? getTableView(activeCommand) : null;

  // Status label
  const statusLabel =
    status === "connecting"
      ? t("page.statusConnecting")
      : status === "ready"
      ? t("page.statusStarting")
      : status === "running"
      ? t("page.statusLive")
      : status === "stopping"
      ? t("page.statusStopping")
      : null;

  const startDisabled =
    !selectedCommand ||
    (selectedCommand === "monitor_traffic" && !captureIface);

  if (loading) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  if (loadError) {
    return (
      <AppLayout>
        <PageLoadFailed message={loadError} onRetry={() => setAttempt((count) => count + 1)} />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="p-6 space-y-4">
        {/* Page Header */}
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-primary/10 p-2">
            <Activity className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold flex flex-wrap items-center gap-2">
              {t("page.title")}
              {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t("page.subtitle")}
            </p>
          </div>
          {session && (
            <Badge variant="outline" className="ml-auto text-xs">
              {session.instance_name}
            </Badge>
          )}
        </div>

        {/* No Session states */}
        {!session ? (
          <Card>
            <CardContent className="py-12 text-center space-y-2">
              <AlertCircle className="h-8 w-8 text-muted-foreground mx-auto" />
              <p className="text-sm font-medium">{t("page.noInstance")}</p>
              <p className="text-sm text-muted-foreground">
                {t("page.noInstanceHelp")}
              </p>
            </CardContent>
          </Card>
        ) : !sshStatus?.configured ? (
          <SSHNotConfigured />
        ) : hasWrite && (
          <>
            {/* Command Controls */}
            <Card>
              <CardContent className="p-4 space-y-3">
                {/* Row 1: Command selector + params + start/stop + status */}
                <div className="flex items-center gap-3 flex-wrap">
                  {/* Command Selector */}
                  <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
                    <Select
                      value={selectedCommand}
                      onValueChange={(v) => {
                        setSelectedCommand(v);
                        setIfaceError(false);
                        setLinesError(null);
                      }}
                      disabled={isRunning}
                    >
                      <SelectTrigger className="w-[320px]">
                        <SelectValue placeholder={t("page.selectCommand")} />
                      </SelectTrigger>
                      <SelectContent>
                        {commands.map((cmd) => (
                          <SelectItem key={cmd.name} value={cmd.name}>
                            {cmd.description}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {/* Inline param for show_log_tail */}
                    {selectedCommand === "show_log_tail" && !isRunning && (
                      <NumberField
                        id="monitoring-log-lines"
                        className="flex items-center gap-2"
                        labelClassName="text-sm text-muted-foreground whitespace-nowrap"
                        inputClassName="w-20 h-9"
                        label={t("page.lines")}
                        value={logLines}
                        onChange={(value) => {
                          setLogLines(value);
                          setLinesError(null);
                        }}
                        range={LOG_LINES_RANGE}
                        placeholder={LOG_LINES_DEFAULT}
                      />
                    )}

                    {/* Command description */}
                    {currentCommandDef &&
                      !isRunning &&
                      selectedCommand !== "monitor_traffic" && (
                        <p className="text-xs text-muted-foreground hidden sm:block">
                          {currentCommandDef.description}
                        </p>
                      )}
                  </div>

                  {/* Start / Stop */}
                  {!isRunning ? (
                    <Button
                      onClick={handleStartClick}
                      disabled={startDisabled}
                      className="gap-2"
                    >
                      <Play className="h-4 w-4" />
                      {t("page.start")}
                    </Button>
                  ) : (
                    <Button
                      variant="destructive"
                      onClick={handleStop}
                      disabled={status === "stopping"}
                      className="gap-2"
                    >
                      <Square className="h-4 w-4" />
                      {t("page.stop")}
                    </Button>
                  )}

                  {isRunning && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <div
                        className={cn(
                          "h-2 w-2 rounded-full animate-pulse",
                          status === "running" ? "bg-green-500" : "bg-yellow-500"
                        )}
                      />
                      <span>{statusLabel}</span>
                      {statusMessage && (
                        <span className="text-muted-foreground/70 truncate max-w-[200px]">
                          — {statusMessage}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Why a run failed */}
                <FormErrorLine message={error} />
                <FormErrorLine message={linesError} />

                {/* Row 2: monitor_traffic — interface + filter bar */}
                {selectedCommand === "monitor_traffic" && (
                  <div className="flex items-end gap-3 flex-wrap border-t pt-3">
                    {/* Interface */}
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        {t("page.interface")}{" "}
                        <span className="text-destructive">*</span>
                      </Label>
                      <InterfaceSelect
                        value={captureIface}
                        onValueChange={(v) => {
                          setCaptureIface(v);
                          setIfaceError(false);
                        }}
                        disabled={isRunning}
                        placeholder={t("page.selectPlaceholder")}
                        className={cn(
                          "w-36 h-8 text-sm",
                          ifaceError && "border-destructive ring-destructive/20"
                        )}
                        noneOption={{ label: "any", value: "any" }}
                      />
                      {ifaceError && (
                        <p className="text-[10px] text-destructive">{t("page.required")}</p>
                      )}
                    </div>

                    {/* Filter bar */}
                    <div className="flex-1 min-w-[200px] space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        {t("filter.filterExpression")}
                        <span className="ml-1 text-muted-foreground/60 font-normal">
                          {t("page.filterHint")}
                        </span>
                      </Label>
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1">
                          <Input
                            value={captureFilter}
                            onChange={(e) => setCaptureFilter(e.target.value)}
                            // eslint-disable-next-line vymanager/no-untranslated-text -- example value
                            placeholder="tcp and port 443…"
                            disabled={isRunning}
                            className="h-8 font-mono text-xs pr-7"
                          />
                          {captureFilter && !isRunning && (
                            <button
                              onClick={() => setCaptureFilter("")}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        {!isRunning && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 px-2.5 gap-1.5 text-xs whitespace-nowrap flex-shrink-0"
                            onClick={() => setFilterBuilderOpen(true)}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            {t("filter.title")}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Data View */}
            {activeCommand ? (
              <>
                {tableView === "traffic" && (
                  <TrafficTable
                    key={sessionKey}
                    output={output}
                    isRunning={isRunning}
                    iface={activeParams.iface ?? ""}
                    filter={activeParams.filter ?? ""}
                    onClear={handleClear}
                  />
                )}
                {tableView === "log" && (
                  <LogTable
                    key={sessionKey}
                    output={output}
                    isRunning={isRunning}
                    onClear={handleClear}
                  />
                )}
              </>
            ) : (
              <Card>
                <CardContent className="py-16 text-center space-y-2">
                  <Activity className="h-10 w-10 text-muted-foreground mx-auto" />
                  <p className="text-sm font-medium text-muted-foreground">
                    {t("page.emptyState")}
                  </p>
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>

      {/* Filter Builder Modal */}
      <FilterBuilderModal
        open={filterBuilderOpen}
        onOpenChange={setFilterBuilderOpen}
        onApply={(bpf) => setCaptureFilter(bpf)}
      />
    </AppLayout>
  );
}

function MonitoringPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.MONITORING} page={navTitle("Monitoring")}>
      {({ hasWrite }) => <MonitoringScreen hasWrite={hasWrite} />}
    </ReadGate>
  );
}

export default function MonitoringPage() {
  return (
    <Suspense>
      <MonitoringPageInner />
    </Suspense>
  );
}
