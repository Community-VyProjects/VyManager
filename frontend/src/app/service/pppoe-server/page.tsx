"use client";

export const dynamic = "force-dynamic";

import { useState, useEffect, useCallback, useRef, Suspense, useMemo, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate } from "@/components/layout/ReadGate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Lock,
  Plus,
  RefreshCw,
  Loader2,
  Pencil,
  Trash2,
  Server,
  Network,
  Key,
  User,
  Activity,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Search,
  X,
} from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { cn } from "@/lib/utils";
import { useColumnVisibility, type ColumnDef } from "@/hooks/useColumnVisibility";
import { ColumnToggleButton } from "@/components/column-toggle/ColumnToggleButton";
import {
  pppoeServerService,
  type PPPoEConfigResponse,
  type PPPoECapabilities,
  type PPPoEInterface,
  type PPPoELocalUser,
  type PPPoERadiusServer,
  type PPPoEIPv4Pool,
  type PPPoEIPv6Pool,
  type PPPoESessionLabelDefinition,
  type PPPoESessionsResponse,
} from "@/lib/api/pppoe-server";
import { caughtMessage } from "@/lib/api-error";
import { fromNamedListValue, toNamedListValue } from "@/lib/named-list-select-options";
import { readAccess } from "@/hooks/permissions-state";
import { usePermissions } from "@/hooks/usePermissions";
import { useDashboardSSE } from "@/hooks/useDashboardSSE";
import { FeatureGroup } from "@/lib/api/user-management";
import {
  GeneralSettingsModal,
  AuthSettingsModal,
  authModeLabels,
  sessionControlLabels,
  mppeModeLabels,
  logLevelLabels,
  LocalUserModal,
  RadiusServerModal,
  RadiusSettingsModal,
  IPPoolModal,
  IPv6PoolModal,
  InterfaceModal,
  PPPOptionsModal,
  AdvancedSettingsModal,
  PPPoEStatsChart,
} from "@/components/service/pppoe-server";
import { SessionLabelRegistryDialog } from "@/components/service/pppoe-server/SessionLabelRegistryDialog";
import type { PPPoEStatsPoint } from "@/components/service/pppoe-server/PPPoEStatsChart";
import {
  sessionKey,
  sessionLabelDefinitions,
  sessionLabelDraft,
  sessionLabelsProblem,
  sessionRecognizedLabels,
  type SessionLabelDraft,
  type SessionWithRates,
} from "@/lib/pppoe/sessionLabels";

/** What a page confirm was opened for. */
type ConfirmSubject =
  | { kind: "server" }
  | { kind: "sessionReset"; username: string }
  | { kind: "interface"; name: string }
  | { kind: "localUser"; username: string }
  | { kind: "radiusServer"; address: string }
  | { kind: "ipPool"; name: string }
  | { kind: "ipv6Pool"; name: string };

type ModalName =
  | "general"
  | "auth"
  | "pppOptions"
  | "advanced"
  | "radiusSettings"
  | "localUser"
  | "radiusServer"
  | "ipPool"
  | "ipv6Pool"
  | "interface";

const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;

function sessionLabelClass(severity?: string): string {
  if (severity === "danger") {
    return "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300";
  }
  if (severity === "warning") {
    return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300";
  }
  return "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300";
}

const PPPOE_SESSION_COLUMNS: ColumnDef[] = [
  { id: "username", label: "User" },
  { id: "interface", label: "Interface" },
  { id: "ip", label: "IP address" },
  { id: "mtu", label: "MTU" },
  { id: "calling_sid", label: "Calling SID" },
  { id: "uptime", label: "Uptime" },
  { id: "rxRate", label: "RX rate (upload)" },
  { id: "txRate", label: "TX rate (download)" },
  { id: "rx_bytes", label: "RX total (upload)" },
  { id: "tx_bytes", label: "TX total (download)" },
  { id: "labels", label: "Labels" },
];

/** The sessions on screen with the counters and history their rates and charts are computed from. */
interface SessionData {
  sessions: SessionWithRates[];
  total: number;
  /** Byte counters of the last sample per session key. */
  counters: Record<string, { rx: number; tx: number; at: number }>;
  history: Record<string, PPPoEStatsPoint[]>;
}

const NO_SESSION_DATA: SessionData = { sessions: [], total: 0, counters: {}, history: {} };

/** The next session data for a response: rates from the previous counters, two minutes of history. */
function nextSessionData(previous: SessionData, response: PPPoESessionsResponse, now: number): SessionData {
  // Counters and history keep only the sessions in this response.
  const counters: SessionData["counters"] = {};
  const history: SessionData["history"] = {};
  const sessions = response.sessions.map((session) => {
    const key = sessionKey(session);
    const before = previous.counters[key];
    const elapsed = before ? (now - before.at) / 1000 : 0;
    const result: SessionWithRates = { ...session };
    if (before && elapsed > 0) {
      result.rxRate = Math.max(0, (session.rx_bytes - before.rx) * 8 / elapsed);
      result.txRate = Math.max(0, (session.tx_bytes - before.tx) * 8 / elapsed);
    }
    result.rxPps = session.rx_pps ?? undefined;
    result.txPps = session.tx_pps ?? undefined;
    counters[key] = { rx: session.rx_bytes, tx: session.tx_bytes, at: now };
    const point: PPPoEStatsPoint = {
      timestamp: now,
      rxRate: result.rxRate ?? 0,
      txRate: result.txRate ?? 0,
      rxPps: result.rxPps ?? 0,
      txPps: result.txPps ?? 0,
      rxBytes: session.rx_bytes,
      txBytes: session.tx_bytes,
    };
    history[key] = [...(previous.history[key] ?? []), point]
      .filter((item) => item.timestamp >= now - 120_000)
      .slice(-120);
    return result;
  });
  return { sessions, total: response.total, counters, history };
}

/** The screen, mounted by the read gate only while the user may read PPPoE. */
function PPPoEServerScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("pppoeServer");
  const ts = useTranslations("pppoeServerSettings");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();

  // `loading` covers the first load and Retry; `refreshing` covers the reload
  // after a save, so open dialogs stay mounted while it runs.
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<PPPoEConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<PPPoECapabilities | null>(null);
  const [sessionLabels, setSessionLabels] = useState<PPPoESessionLabelDefinition[]>([]);
  const [showLabelEditor, setShowLabelEditor] = useState(false);
  const [labelDraft, setLabelDraft] = useState<SessionLabelDraft[]>([]);
  const [labelError, setLabelError] = useState<string | null>(null);
  const [labelSaving, setLabelSaving] = useState(false);
  // The registry editor saves the whole catalog, so it opens only after a successful load.
  const [labelsLoad, setLabelsLoad] = useState<{ state: "loading" | "loaded" | "failed"; error: string | null }>({
    state: "loading",
    error: null,
  });
  const [sessionRefreshing, setSessionRefreshing] = useState(false);
  /**
   * Session feed bookkeeping. Every new stream error event or payload gets
   * the next sequence number, so an error is shown only while nothing newer
   * (a stream payload or a successful manual fetch) has arrived since. `data` holds the sessions
   * on screen, so a fetch result and a stream payload are ordered by the same sequence.
   */
  const [sessionFeed, setSessionFeed] = useState<{
    data: SessionData;
    streamErrorId: number;
    streamPayload: PPPoESessionsResponse | null;
    seq: number;
    streamErrorSeq: number;
    payloadSeq: number;
    fetchedSeq: number;
    fetchError: string | null;
    fetchErrorSeq: number;
    fetchStartSeq: number;
  }>({
    data: NO_SESSION_DATA,
    streamErrorId: 0,
    streamPayload: null,
    seq: 0,
    streamErrorSeq: 0,
    payloadSeq: 0,
    fetchedSeq: -1,
    fetchError: null,
    fetchErrorSeq: 0,
    fetchStartSeq: 0,
  });
  const fetchToken = useRef(0);
  const [selectedStatsKey, setSelectedStatsKey] = useState<string | null>(null);
  const [sessionPaused, setSessionPaused] = useState(false);
  const [sessionSearch, setSessionSearch] = useState("");
  const [minPps, setMinPps] = useState("");
  const [maxPps, setMaxPps] = useState("");
  const [ipv6Filter, setIpv6Filter] = useState<"all" | "yes" | "no">("all");
  const [mtuFilter, setMtuFilter] = useState("");
  const [minRxBytes, setMinRxBytes] = useState("");
  const [maxRxBytes, setMaxRxBytes] = useState("");
  const [minTxBytes, setMinTxBytes] = useState("");
  const [maxTxBytes, setMaxTxBytes] = useState("");
  const [sessionLabelFilter, setSessionLabelFilter] = useState("");
  const [sessionSortField, setSessionSortField] = useState<SessionSortField>("username");
  const [sessionSortDirection, setSessionSortDirection] = useState<"asc" | "desc">("asc");
  const [sessionPage, setSessionPage] = useState(1);
  const sessionPageSize = 50;
  const {
    visibleColumns,
    toggleColumn,
    orderedColumns,
    reorderColumns,
    resetToDefault,
  } = useColumnVisibility("pppoe-session-columns", PPPOE_SESSION_COLUMNS);
  const sessionColumnLabels: Record<string, string> = {
    username: t("sessionColumns.username"),
    interface: t("interfaces.interface"),
    ip: t("sessionColumns.ip"),
    mtu: ts("general.mtu"),
    calling_sid: t("sessionColumns.callingSid"),
    uptime: t("sessionColumns.uptime"),
    rxRate: t("sessionColumns.rxRate"),
    txRate: t("sessionColumns.txRate"),
    rx_bytes: t("sessionColumns.rxBytes"),
    tx_bytes: t("sessionColumns.txBytes"),
    labels: t("sessionColumns.labels"),
  };
  const translatedColumns = orderedColumns.map((column) => ({ ...column, label: sessionColumnLabels[column.id] ?? column.label }));
  // The tab follows ?tab= until the user picks one for that URL.
  const tabParam = searchParams.get("tab") ?? "overview";
  const [tabChoice, setTabChoice] = useState<{ param: string; tab: string } | null>(null);
  const activeTab = tabChoice && tabChoice.param === tabParam ? tabChoice.tab : tabParam;

  // Modal state. Each open bumps the modal's key, so it mounts with the values on screen; the
  // edited row stays set after close so an Edit dialog does not turn into Add while it animates out.
  const [modalKeys, setModalKeys] = useState<Record<ModalName, number>>({
    general: 0,
    auth: 0,
    pppOptions: 0,
    advanced: 0,
    radiusSettings: 0,
    localUser: 0,
    radiusServer: 0,
    ipPool: 0,
    ipv6Pool: 0,
    interface: 0,
  });
  const [showGeneralModal, setShowGeneralModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showPPPOptionsModal, setShowPPPOptionsModal] = useState(false);
  const [showAdvancedModal, setShowAdvancedModal] = useState(false);
  const [showRadiusSettingsModal, setShowRadiusSettingsModal] = useState(false);

  const [showLocalUserModal, setShowLocalUserModal] = useState(false);
  const [editingLocalUser, setEditingLocalUser] = useState<PPPoELocalUser | null>(null);

  const [showRadiusServerModal, setShowRadiusServerModal] = useState(false);
  const [editingRadiusServer, setEditingRadiusServer] = useState<PPPoERadiusServer | null>(null);

  const [showIPPoolModal, setShowIPPoolModal] = useState(false);
  const [editingIPPool, setEditingIPPool] = useState<PPPoEIPv4Pool | null>(null);

  const [showIPv6PoolModal, setShowIPv6PoolModal] = useState(false);
  const [editingIPv6Pool, setEditingIPv6Pool] = useState<PPPoEIPv6Pool | null>(null);

  const [showInterfaceModal, setShowInterfaceModal] = useState(false);
  const [editingInterface, setEditingInterface] = useState<PPPoEInterface | null>(null);

  // The subject stays set after close, so the dialog text does not change while it animates out.
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const openModal = (name: ModalName, setOpen: (open: boolean) => void) => {
    setModalKeys((keys) => ({ ...keys, [name]: keys[name] + 1 }));
    setOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  /** Read config and capabilities; state is set only after the await. */
  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [configData, capsData] = await Promise.all([
          pppoeServerService.getConfig(refresh),
          pppoeServerService.getCapabilities(),
        ]);
        setConfig(configData);
        setCapabilities(capsData);
        setError(null);
      } catch (err) {
        setError(caughtMessage(err, t("errors.loadConfig")));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t],
  );

  /** Re-reads the device after a save or on Refresh; the page stays on screen meanwhile. */
  const reload = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(true);
  };

  const fetchSessions = async () => {
    // Only the newest request applies its result: an older response that lands
    // later (a refresh overlapping the reset dialog's re-read) is dropped.
    const token = ++fetchToken.current;
    // Stamp the result with the sequence at request start (read from state, not
    // a closure that may be stale): a stream payload or error that arrives while
    // the request runs is newer than its result.
    setSessionFeed((feed) => ({ ...feed, fetchStartSeq: feed.seq }));
    setSessionRefreshing(true);
    try {
      const response = await pppoeServerService.getSessions();
      if (token !== fetchToken.current) return;
      const now = Date.now();
      // A stream payload that landed while the request ran is newer: its counters stay, and
      // the fetched sessions are dropped (older counters would clamp rates and dip the chart).
      setSessionFeed((feed) => ({
        ...feed,
        data: feed.payloadSeq > feed.fetchStartSeq ? feed.data : nextSessionData(feed.data, response, now),
        fetchError: null,
        fetchedSeq: feed.fetchStartSeq,
      }));
    } catch (err) {
      if (token !== fetchToken.current) return;
      const message = caughtMessage(err, t("errors.loadSessions"));
      setSessionFeed((feed) => ({ ...feed, fetchError: message, fetchErrorSeq: feed.fetchStartSeq }));
    } finally {
      if (token === fetchToken.current) setSessionRefreshing(false);
    }
  };

  const liveSessions = !sessionPaused;
  const { data: sessionStream, channelErrors, channelErrorSeq, status: sessionStreamStatus } = useDashboardSSE({
    interests: ["pppoe-sessions"],
    enabled: liveSessions,
  });
  const sessionStreamError = channelErrors["pppoe-sessions"] ?? null;
  const sessionStreamErrorId = channelErrorSeq["pppoe-sessions"] ?? 0;

  const loadSessionLabels = useCallback(async () => {
    try {
      const labels = await pppoeServerService.getSessionLabelDefinitions();
      setSessionLabels(labels ?? []);
      setLabelsLoad({ state: "loaded", error: null });
    } catch (err) {
      setSessionLabels([]);
      setLabelsLoad({ state: "failed", error: caughtMessage(err, t("errors.loadLabels")) });
    }
  }, [t]);

  const retryLabels = () => {
    setLabelsLoad({ state: "loading", error: null });
    void loadSessionLabels();
  };

  useEffect(() => {
    void loadData(false);
    void loadSessionLabels();
  }, [loadData, loadSessionLabels]);

  // Number each stream change while rendering (no effect): a new error event
  // (even with the same text) or a new payload takes the next sequence number,
  // and a new payload becomes the sessions on screen.
  const streamErrorChanged = sessionFeed.streamErrorId !== sessionStreamErrorId;
  const streamPayloadChanged = sessionFeed.streamPayload !== sessionStream.pppoeSessions;
  if (streamErrorChanged || streamPayloadChanged) {
    const payload = sessionStream.pppoeSessions;
    setSessionFeed((feed) => {
      const seq = feed.seq + 1;
      const newPayload = streamPayloadChanged && !!payload;
      return {
        ...feed,
        data: streamPayloadChanged && payload ? nextSessionData(feed.data, payload, Date.now()) : feed.data,
        streamErrorId: sessionStreamErrorId,
        streamPayload: payload,
        seq,
        streamErrorSeq: streamErrorChanged ? seq : feed.streamErrorSeq,
        payloadSeq: newPayload ? seq : feed.payloadSeq,
      };
    });
  }
  const { sessions, total: sessionTotal, history: statsHistory } = sessionFeed.data;
  const newestData = Math.max(sessionFeed.payloadSeq, sessionFeed.fetchedSeq);
  // Session counts are known once a stream payload or a fetch has landed.
  const hasSessionData = sessionFeed.payloadSeq > 0 || sessionFeed.fetchedSeq >= 0;
  const streamError = sessionStreamError !== null && sessionFeed.streamErrorSeq > newestData
    ? (sessionStreamError || t("errors.loadSessions"))
    : null;
  const fetchError = sessionFeed.fetchError !== null && sessionFeed.fetchErrorSeq >= sessionFeed.payloadSeq
    ? sessionFeed.fetchError
    : null;
  // A stream that drops before its first payload is an error, not an empty list.
  const streamDown = liveSessions && sessionStreamStatus === "error" && !hasSessionData ? t("errors.loadSessions") : null;
  const shownSessionError = fetchError ?? streamError ?? streamDown;
  const showSessionCounts = hasSessionData && shownSessionError === null;
  // A session error, or the session leaving, closes its chart: the history is no longer current.
  if (selectedStatsKey !== null && (shownSessionError !== null || !statsHistory[selectedStatsKey])) {
    setSelectedStatsKey(null);
  }
  const labelsReady = labelsLoad.state === "loaded";

  const openLabelEditor = () => {
    if (!hasWrite || !labelsReady) return;
    setLabelDraft(sessionLabels.map(sessionLabelDraft));
    setLabelError(null);
    setShowLabelEditor(true);
  };

  const saveLabelEditor = async () => {
    // Saving replaces the whole catalog: never from a draft seeded by a failed load.
    if (!labelsReady) return;
    const issue = sessionLabelsProblem(labelDraft);
    if (issue) {
      setLabelError(t(`errors.${issue.problem}`, issue.params));
      return;
    }
    try {
      setLabelSaving(true);
      setLabelError(null);
      const saved = (await pppoeServerService.saveSessionLabelDefinitions(sessionLabelDefinitions(labelDraft))) ?? [];
      setSessionLabels(saved);
      setLabelDraft(saved.map(sessionLabelDraft));
      setShowLabelEditor(false);
    } catch (err) {
      setLabelError(caughtMessage(err, t("errors.saveLabels")));
    } finally {
      setLabelSaving(false);
    }
  };

  const onSuccess = () => void reload();

  const parseOptionalNumber = (value: string) => {
    const parsed = Number(value);
    return value.trim() === "" || !Number.isFinite(parsed) ? null : parsed;
  };

  const filteredSessions = sessions.filter((session) => {
    const search = sessionSearch.trim().toLowerCase();
    const haystack = `${session.username} ${session.interface} ${session.ip ?? ""} ${session.ipv6 ?? ""} ${session.calling_sid ?? ""}`.toLowerCase();
    const pps = Math.max(session.rxPps ?? 0, session.txPps ?? 0);
    const minimum = parseOptionalNumber(minPps);
    const maximum = parseOptionalNumber(maxPps);
    const minRx = parseOptionalNumber(minRxBytes);
    const maxRx = parseOptionalNumber(maxRxBytes);
    const minTx = parseOptionalNumber(minTxBytes);
    const maxTx = parseOptionalNumber(maxTxBytes);
    if (search && !haystack.includes(search)) return false;
    if (minimum !== null && pps < minimum) return false;
    if (maximum !== null && pps > maximum) return false;
    if (minRx !== null && session.rx_bytes < minRx) return false;
    if (maxRx !== null && session.rx_bytes > maxRx) return false;
    if (minTx !== null && session.tx_bytes < minTx) return false;
    if (maxTx !== null && session.tx_bytes > maxTx) return false;
    if (ipv6Filter === "yes" && !session.ipv6) return false;
    if (ipv6Filter === "no" && session.ipv6) return false;
    if (mtuFilter && String(session.mtu ?? "") !== mtuFilter.trim()) return false;
    if (sessionLabelFilter && !sessionRecognizedLabels(session, sessionLabels).some((label) => label.name === sessionLabelFilter)) return false;
    return true;
  });

  const sortedSessions = useMemo(() => {
    const dir = sessionSortDirection === "asc" ? 1 : -1;
    const rows = [...filteredSessions];
    rows.sort((a, b) => {
      const left = sessionValue(a, sessionSortField);
      const right = sessionValue(b, sessionSortField);
      if (typeof left === "number" && typeof right === "number") {
        return (left - right) * dir;
      }
      const textA = String(left ?? "").toLowerCase();
      const textB = String(right ?? "").toLowerCase();
      return textA.localeCompare(textB) * dir;
    });
    return rows;
  }, [filteredSessions, sessionSortDirection, sessionSortField]);

  const filteredPageCount = Math.max(1, Math.ceil(filteredSessions.length / sessionPageSize));
  // A page past the end (the list or a filter shrank it) becomes the last one and is stored, so
  // the table does not jump back to the old page when the list grows again.
  const currentPage = Math.min(sessionPage, filteredPageCount);
  if (sessionPage !== currentPage) setSessionPage(currentPage);

  const handleSessionSort = (field: SessionSortField) => {
    if (sessionSortField === field) {
      setSessionSortDirection((direction) => direction === "asc" ? "desc" : "asc");
    } else {
      setSessionSortField(field);
      setSessionSortDirection("asc");
    }
  };

  const sessionSortLabel = (field: SessionSortField) => {
    const active = sessionSortField === field;
    return active ? (sessionSortDirection === "asc" ? "▲" : "▼") : "↕";
  };

  // An unset authentication mode is the lab default, local.
  const isLocalAuth = (config?.authentication.mode || "local") === "local";
  const modeLabels = authModeLabels(ts);
  const authModeLabel = (mode: string | null | undefined) =>
    mode ? modeLabels[mode] ?? mode : tc("default");
  // The dialogs' value labels; a value without one (a newer lab keyword) shows as stored.
  const sessionControlText = sessionControlLabels(ts);
  const mppeText = mppeModeLabels(ts);
  const logLevelText = logLevelLabels(ts);
  const labelOf = (labels: Record<string, string>, value: string | null | undefined) =>
    value ? labels[value] ?? value : value;
  const vlanMonSupported = capabilities?.features.vlan_mon ?? false;

  if (!config) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-[calc(100vh-200px)]">
          {loading ? (
            <div className="text-center space-y-4">
              <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto" />
              <p className="text-muted-foreground">{t("loadingConfig")}</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              <FormErrorLine message={error} />
              <Button onClick={retry}>
                <RefreshCw className="h-4 w-4 mr-2" /> {tc("retry")}
              </Button>
            </div>
          )}
        </div>
      </AppLayout>
    );
  }

  /** The change the confirm runs, built each render from the config on screen. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const shared = { confirmLabel: tc("delete"), destructive: true, onSuccess: () => void reload() };
    switch (subject.kind) {
      case "server":
        return {
          ...shared,
          title: t("deleteServer.button"),
          description: t("confirm.server"),
          failedMessage: t("confirmFailed.server"),
          run: () => pppoeServerService.deletePPPoEServer(),
        };
      case "sessionReset":
        return {
          title: t("sessions.resetLabel"),
          description: t.rich("confirm.sessionReset", { name: subject.username, mono }),
          confirmLabel: t("sessions.resetLabel"),
          destructive: true,
          failedMessage: t("confirmFailed.sessionReset"),
          run: () => pppoeServerService.resetSession(subject.username),
          // A reset changes the sessions, not the config.
          onSuccess: () => void fetchSessions(),
        };
      case "interface":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.interface", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.interface"),
          run: () => pppoeServerService.deleteInterface(subject.name),
        };
      case "localUser":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.localUser", { name: subject.username, mono }),
          failedMessage: t("confirmFailed.localUser"),
          run: () => pppoeServerService.deleteLocalUser(subject.username),
        };
      case "radiusServer":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.radiusServer", { address: subject.address, mono }),
          failedMessage: t("confirmFailed.radiusServer"),
          run: () => pppoeServerService.deleteRadiusServer(subject.address),
        };
      case "ipPool":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.ipPool", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.ipPool"),
          run: () => pppoeServerService.deleteIPPool(subject.name),
        };
      case "ipv6Pool":
        return {
          ...shared,
          title: tc("delete"),
          description: t.rich("confirm.ipv6Pool", { name: subject.name, mono }),
          failedMessage: t("confirmFailed.ipv6Pool"),
          run: () => pppoeServerService.deleteIPv6Pool(subject.name),
        };
    }
  };

  /** The confirm's subject is still there (a reload or a session update may have dropped it). */
  const present = (subject: ConfirmSubject): boolean => {
    switch (subject.kind) {
      case "server": return config.configured;
      // A stream update may drop the session while its reset runs; closing then would hide a
      // failed reset's error, so a reset confirm stays until the user closes it.
      case "sessionReset": return true;
      case "interface": return config.interfaces.some((iface) => iface.interface === subject.name);
      case "localUser": return config.authentication.local_users.some((user) => user.username === subject.username);
      case "radiusServer": return config.authentication.radius.servers.some((srv) => srv.address === subject.address);
      case "ipPool": return config.client_ip_pools.some((pool) => pool.name === subject.name);
      case "ipv6Pool": return config.client_ipv6_pools.some((pool) => pool.name === subject.name);
    }
  };
  const subjectPresent = confirmSubject !== null && present(confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const writeBusy = refreshing;
  const totals = config.totals;
  const filtersSet = sessionSearch || minPps || maxPps || ipv6Filter !== "all" || mtuFilter || minRxBytes || maxRxBytes
    || minTxBytes || maxTxBytes || sessionLabelFilter;

  return (
    <AppLayout>
      <div className="flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-6 border-b bg-background">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-xl bg-primary/10">
                <Lock className="h-8 w-8 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold">{t("title")}</h1>
                  {config.configured ? (
                    <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("configured")}</Badge>
                  ) : (
                    <Badge variant="secondary">{tc("notConfigured")}</Badge>
                  )}
                </div>
                <p className="text-muted-foreground">{t("subtitle")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openConfirm({ kind: "server" })}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("deleteServer.button")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={writeBusy}>
                <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mt-4">
              <FormErrorLine message={error} />
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-4">
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("stats.connectedClients")}</p>
                  <p className="font-semibold">{showSessionCounts ? sessionTotal : "-"}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                {isLocalAuth ? (
                  <User className="h-4 w-4 text-orange-500" />
                ) : (
                  <Server className="h-4 w-4 text-purple-500" />
                )}
                <div>
                  <p className="text-xs text-muted-foreground">{isLocalAuth ? t("auth.localUsers") : t("radius.serversTitle")}</p>
                  <p className="font-semibold">{isLocalAuth ? totals.local_users : totals.radius_servers}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-green-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("tabs.ipPools")}</p>
                  <p className="font-semibold">{totals.client_ip_pools}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-cyan-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("tabs.ipv6Pools")}</p>
                  <p className="font-semibold">{totals.client_ipv6_pools}</p>
                </div>
              </div>
            </Card>
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-blue-500" />
                <div>
                  <p className="text-xs text-muted-foreground">{t("tabs.interfaces")}</p>
                  <p className="font-semibold">{totals.interfaces}</p>
                </div>
              </div>
            </Card>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex-1 overflow-hidden">
          <Tabs value={activeTab} onValueChange={(tab) => setTabChoice({ param: tabParam, tab })} className="flex flex-col h-full">
            <div className="px-6 pt-4 border-b">
              <TabsList>
                <TabsTrigger value="overview">{t("tabs.overview")}</TabsTrigger>
                <TabsTrigger value="sessions">{t("tabs.sessions")}</TabsTrigger>
                <TabsTrigger value="interfaces">{t("tabs.interfaces")}</TabsTrigger>
                <TabsTrigger value="auth">{t("tabs.authentication")}</TabsTrigger>
                <TabsTrigger value="pools">{t("tabs.ipPools")}</TabsTrigger>
                <TabsTrigger value="ipv6pools">{t("tabs.ipv6Pools")}</TabsTrigger>
                <TabsTrigger value="ppp-options">{ts("pppOptions.title")}</TabsTrigger>
                <TabsTrigger value="advanced">{t("tabs.advanced")}</TabsTrigger>
              </TabsList>
            </div>

            <div className="flex-1 overflow-auto">
              <div className="p-6">

                {/* Overview Tab */}
                <TabsContent value="overview" className="mt-0">
                  <div className="grid grid-cols-2 gap-6">
                    <Card className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-medium">{ts("general.title")}</h4>
                        {hasWrite && (
                          <Button variant="ghost" size="sm" disabled={writeBusy} onClick={() => openModal("general", setShowGeneralModal)}>
                            <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                          </Button>
                        )}
                      </div>
                      <div className="space-y-2 text-sm">
                        <InfoRow label={tc("description")} value={config.description} />
                        <InfoRow label={ts("general.accessConcentrator")} value={config.access_concentrator} />
                        <InfoRow label={ts("general.serviceNames")} value={config.service_names.join(", ")} />
                        <InfoRow label={ts("general.gatewayAddress")} value={config.gateway_address} />
                        <InfoRow label={ts("general.nameServers")} value={config.name_servers.join(", ")} />
                        <InfoRow label={ts("general.winsServers")} value={config.wins_servers.join(", ")} />
                        <InfoRow label={ts("general.mtu")} value={config.mtu} />
                        <InfoRow label={ts("general.maxSessions")} value={config.max_concurrent_sessions} />
                        <InfoRow label={t("overview.threads")} value={config.thread_count} />
                        <InfoRow label={ts("general.defaultPool")} value={config.default_pool} />
                        <InfoRow label={ts("general.defaultIpv6Pool")} value={config.default_ipv6_pool} />
                        <InfoRow label={ts("general.sessionControl")} value={labelOf(sessionControlText, config.session_control)} />
                      </div>
                    </Card>

                    <Card className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-medium">{ts("pppOptions.title")}</h4>
                        {hasWrite && (
                          <Button variant="ghost" size="sm" disabled={writeBusy} onClick={() => openModal("pppOptions", setShowPPPOptionsModal)}>
                            <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                          </Button>
                        )}
                      </div>
                      <div className="space-y-2 text-sm">
                        <InfoRow label={ts("pppOptions.ipv4")} value={config.ppp_options.ipv4} />
                        <InfoRow label={ts("pppOptions.ipv6")} value={config.ppp_options.ipv6} />
                        <InfoRow label={ts("pppOptions.mppe")} value={labelOf(mppeText, config.ppp_options.mppe)} />
                        <InfoRow label={ts("pppOptions.minMtu")} value={config.ppp_options.min_mtu} />
                        <InfoRow label={ts("pppOptions.mru")} value={config.ppp_options.mru} />
                        <InfoRow label={t("pppOptions.lcpFailure")} value={config.ppp_options.lcp_echo_failure} />
                        <InfoRow label={t("pppOptions.lcpInterval")} value={config.ppp_options.lcp_echo_interval} />
                        <YesNoRow label={ts("pppOptions.disableCcp")} value={config.ppp_options.disable_ccp} yes={t("yes")} no={t("no")} />
                      </div>
                    </Card>
                  </div>
                </TabsContent>

                <TabsContent value="sessions" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3 className="font-semibold">{t("sessions.title")}</h3>
                      <p className="text-sm text-muted-foreground">
                        {sessionPaused ? t("sessions.paused") : t("sessions.live")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {showSessionCounts && (
                        <span className="text-xs text-muted-foreground">{t("sessions.count", { count: String(sessionTotal) })}</span>
                      )}
                      <Button variant="outline" size="sm" onClick={() => setSessionPaused((paused) => !paused)}>
                        {sessionPaused ? <Play className="h-4 w-4 mr-2" /> : <Pause className="h-4 w-4 mr-2" />}
                        {sessionPaused ? t("sessions.resume") : t("sessions.pause")}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => void fetchSessions()} disabled={sessionRefreshing}>
                        <RefreshCw className={cn("h-4 w-4 mr-2", sessionRefreshing && "animate-spin")} />
                        {tc("refresh")}
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mb-4 rounded-md border bg-muted/20 p-3">
                    <div className="relative">
                      <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                      <Input
                        value={sessionSearch}
                        onChange={(event) => setSessionSearch(event.target.value)}
                        aria-label={t("sessions.searchPlaceholder")}
                        placeholder={t("sessions.searchPlaceholder")}
                        className="h-8 w-52 pl-8 text-xs"
                      />
                    </div>
                    {hasWrite && (
                      <Button variant="outline" size="sm" className="h-8 px-3 text-xs" onClick={openLabelEditor} disabled={!labelsReady || writeBusy}>
                        <Pencil className="h-3.5 w-3.5 mr-1" /> {t("sessionColumns.labels")}
                      </Button>
                    )}
                    <Input value={minPps} onChange={(event) => setMinPps(event.target.value)} inputMode="numeric" aria-label={t("sessions.minPps")} placeholder={t("sessions.minPps")} className="h-8 w-24 text-xs" />
                    <Input value={maxPps} onChange={(event) => setMaxPps(event.target.value)} inputMode="numeric" aria-label={t("sessions.maxPps")} placeholder={t("sessions.maxPps")} className="h-8 w-24 text-xs" />
                    <Select value={ipv6Filter} onValueChange={(value) => setIpv6Filter(value as "all" | "yes" | "no")}>
                      <SelectTrigger aria-label={t("sessions.ipv6Filter")} className="h-8 w-36 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("sessions.ipv6All")}</SelectItem>
                        <SelectItem value="yes">{t("sessions.ipv6Present")}</SelectItem>
                        <SelectItem value="no">{t("sessions.ipv6Absent")}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input value={mtuFilter} onChange={(event) => setMtuFilter(event.target.value)} inputMode="numeric" aria-label={ts("general.mtu")} placeholder={ts("general.mtu")} className="h-8 w-20 text-xs" />
                    <Input value={minRxBytes} onChange={(event) => setMinRxBytes(event.target.value)} inputMode="numeric" aria-label={t("sessions.minRxBytes")} placeholder={t("sessions.minRxBytes")} className="h-8 w-32 text-xs" />
                    <Input value={maxRxBytes} onChange={(event) => setMaxRxBytes(event.target.value)} inputMode="numeric" aria-label={t("sessions.maxRxBytes")} placeholder={t("sessions.maxRxBytes")} className="h-8 w-32 text-xs" />
                    <Input value={minTxBytes} onChange={(event) => setMinTxBytes(event.target.value)} inputMode="numeric" aria-label={t("sessions.minTxBytes")} placeholder={t("sessions.minTxBytes")} className="h-8 w-32 text-xs" />
                    <Input value={maxTxBytes} onChange={(event) => setMaxTxBytes(event.target.value)} inputMode="numeric" aria-label={t("sessions.maxTxBytes")} placeholder={t("sessions.maxTxBytes")} className="h-8 w-32 text-xs" />
                    <Select value={toNamedListValue(sessionLabelFilter)} onValueChange={(value) => setSessionLabelFilter(fromNamedListValue(value))}>
                      <SelectTrigger aria-label={t("sessions.labelFilter")} className="h-8 w-36 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={toNamedListValue("")}>{t("sessions.labelsAll")}</SelectItem>
                        {sessionLabels.map((label) => <SelectItem key={label.code} value={label.name}>{label.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <ColumnToggleButton columns={translatedColumns} visibleColumns={visibleColumns} onToggle={toggleColumn} onReorder={reorderColumns} onReset={resetToDefault} />
                    {filtersSet && (
                      <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => { setSessionSearch(""); setMinPps(""); setMaxPps(""); setIpv6Filter("all"); setMtuFilter(""); setMinRxBytes(""); setMaxRxBytes(""); setMinTxBytes(""); setMaxTxBytes(""); setSessionLabelFilter(""); }}>
                        <X className="h-3.5 w-3.5 mr-1" /> {tc("clear")}
                      </Button>
                    )}
                    {showSessionCounts && (
                      <span className="ml-auto text-xs text-muted-foreground">{t("sessions.matching", { count: String(filteredSessions.length) })}</span>
                    )}
                  </div>
                  {labelsLoad.state === "failed" && (
                    <div className="mb-4 flex items-start gap-2">
                      <div className="flex-1">
                        <FormErrorLine message={labelsLoad.error} />
                      </div>
                      <Button variant="outline" size="sm" onClick={retryLabels}>
                        {tc("retry")}
                      </Button>
                    </div>
                  )}
                  {shownSessionError !== null ? (
                    <FormErrorLine message={shownSessionError} />
                  ) : sessions.length === 0 ? (
                    <EmptyState icon={Activity} label={hasSessionData ? t("sessions.empty") : t("sessions.loading")} />
                  ) : filteredSessions.length === 0 ? (
                    <EmptyState icon={Search} label={t("sessions.noMatch")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {translatedColumns.filter((column) => visibleColumns.has(column.id)).map((column) => (
                            <TableHead key={column.id} className={column.id.includes("bytes") ? "text-right" : undefined}>
                              {column.id === "labels" ? column.label : <button className="font-medium" onClick={() => handleSessionSort(column.id as SessionSortField)}>{column.label} {sessionSortLabel(column.id as SessionSortField)}</button>}
                            </TableHead>
                          ))}
                          <TableHead className="text-right">{tc("actions")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sortedSessions.slice((currentPage - 1) * sessionPageSize, currentPage * sessionPageSize).map((session) => {
                          return (
                            <TableRow key={sessionKey(session)}>
                              {orderedColumns.filter((column) => visibleColumns.has(column.id)).map((column) => {
                                const labels = sessionRecognizedLabels(session, sessionLabels);
                                if (column.id === "username") return <TableCell key={column.id} className="font-medium">{session.username}</TableCell>;
                                if (column.id === "interface") return <TableCell key={column.id} className="font-mono">{session.interface}</TableCell>;
                                if (column.id === "ip") return <TableCell key={column.id} className="font-mono"><div>{session.ip || "-"}</div>{session.ipv6 && <div className="text-xs text-muted-foreground">{session.ipv6}</div>}{session.ipv6_delegated && <div className="text-xs text-muted-foreground">{t("sessions.delegatedValue", { value: session.ipv6_delegated })}</div>}</TableCell>;
                                if (column.id === "mtu") return <TableCell key={column.id}>{session.mtu || "-"}</TableCell>;
                                if (column.id === "calling_sid") return <TableCell key={column.id} className="font-mono text-xs">{session.calling_sid || "-"}</TableCell>;
                                if (column.id === "uptime") return <TableCell key={column.id}>{session.uptime || "-"}</TableCell>;
                                if (column.id === "rxRate") return <TableCell key={column.id}>{formatRate(session.rxRate)} <span className="text-xs text-muted-foreground">/ {formatPps(session.rxPps)}</span></TableCell>;
                                if (column.id === "txRate") return <TableCell key={column.id}>{formatRate(session.txRate)} <span className="text-xs text-muted-foreground">/ {formatPps(session.txPps)}</span></TableCell>;
                                if (column.id === "rx_bytes") return <TableCell key={column.id} className="text-right whitespace-nowrap">{t("sessions.rxValue", { value: formatBytes(session.rx_bytes) })}</TableCell>;
                                if (column.id === "tx_bytes") return <TableCell key={column.id} className="text-right whitespace-nowrap">{t("sessions.txValue", { value: formatBytes(session.tx_bytes) })}</TableCell>;
                                return (
                                  <TableCell key={column.id}>
                                    {labels.length > 0 ? (
                                      <div className="flex flex-wrap gap-1">
                                        {labels.map((label) => (
                                          <span
                                            key={label.code}
                                            className={cn(
                                              "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                              sessionLabelClass(label.severity),
                                            )}
                                          >
                                            {label.name}
                                          </span>
                                        ))}
                                      </div>
                                    ) : "-"}
                                  </TableCell>
                                );
                              })}
                              <TableCell className="text-right whitespace-nowrap">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  aria-label={t("sessions.graphTitle", { username: session.username })}
                                  onClick={() => setSelectedStatsKey(sessionKey(session))}
                                >
                                  <Activity className="h-4 w-4" />
                                </Button>
                                {hasWrite && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("sessions.resetTitle", { username: session.username })}
                                    onClick={() => openConfirm({ kind: "sessionReset", username: session.username })}
                                    disabled={writeBusy}
                                  >
                                    <RotateCcw className="h-4 w-4" />
                                  </Button>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                  {shownSessionError === null && filteredSessions.length > sessionPageSize && (
                    <div className="flex items-center justify-between border-t mt-3 pt-3">
                      <span className="text-xs text-muted-foreground">
                        {t("sessions.pageOf", { page: String(currentPage), total: String(filteredPageCount) })}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => setSessionPage(Math.max(1, currentPage - 1))}
                          disabled={currentPage === 1}
                          aria-label={t("sessions.previousPage")}
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => setSessionPage(Math.min(filteredPageCount, currentPage + 1))}
                          disabled={currentPage === filteredPageCount}
                          aria-label={t("sessions.nextPage")}
                        >
                          <ChevronRight className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  )}
                </TabsContent>

                {/* Interfaces Tab */}
                <TabsContent value="interfaces" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("interfaces.title")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingInterface(null); openModal("interface", setShowInterfaceModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {tc("addInterface")}
                      </Button>
                    )}
                  </div>
                  {config.interfaces.length === 0 ? (
                    <EmptyState icon={Network} label={t("interfaces.empty")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("interfaces.interface")}</TableHead>
                          <TableHead>{tc("shown.vlans")}</TableHead>
                          {vlanMonSupported && <TableHead>{t("interfaces.vlanMon")}</TableHead>}
                          <TableHead>{t("interfaces.combined")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.interfaces.map((iface) => (
                          <TableRow key={iface.interface} className="group">
                            <TableCell className="font-medium font-mono">{iface.interface}</TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {iface.vlans.slice(0, 4).map((v) => (
                                  <Badge key={v} variant="secondary" className="text-xs font-mono">{v}</Badge>
                                ))}
                                {iface.vlans.length > 4 && (
                                  <Badge variant="secondary" className="text-xs">+{iface.vlans.length - 4}</Badge>
                                )}
                                {iface.vlans.length === 0 && "-"}
                              </div>
                            </TableCell>
                            {vlanMonSupported && (
                              <TableCell>
                                {iface.vlan_mon ? (
                                  <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("yes")}</Badge>
                                ) : "-"}
                              </TableCell>
                            )}
                            <TableCell>
                              {iface.combined ? (
                                <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("yes")}</Badge>
                              ) : "-"}
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("editRow", { name: iface.interface })}
                                    onClick={() => { setEditingInterface(iface); openModal("interface", setShowInterfaceModal); }}
                                    disabled={writeBusy}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("deleteRow", { name: iface.interface })}
                                    onClick={() => openConfirm({ kind: "interface", name: iface.interface })}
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
                  )}
                </TabsContent>

                {/* Authentication Tab */}
                <TabsContent value="auth" className="mt-0">
                  <div className="mb-6">
                    <Card className="p-4">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-sm font-medium">{ts("auth.mode")}</h4>
                        {hasWrite && (
                          <Button variant="ghost" size="sm" disabled={writeBusy} onClick={() => openModal("auth", setShowAuthModal)}>
                            <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                          </Button>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <Key className="h-4 w-4 text-muted-foreground" />
                        <Badge variant="outline" className="text-sm">
                          {authModeLabel(config.authentication.mode)}
                        </Badge>
                        {config.authentication.protocols.length > 0 && (
                          <div className="flex gap-1">
                            {config.authentication.protocols.map((p) => (
                              <Badge key={p} variant="secondary" className="font-mono text-xs">{p}</Badge>
                            ))}
                          </div>
                        )}
                        {capabilities?.features.auth_any_login && config.authentication.any_login && (
                          <Badge variant="secondary">{ts("auth.anyLogin")}</Badge>
                        )}
                      </div>
                    </Card>
                  </div>

                  {/* Both lists stay reachable: a mode switch needs its users or servers first. */}
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("auth.localUsers")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingLocalUser(null); openModal("localUser", setShowLocalUserModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {tc("addUser")}
                      </Button>
                    )}
                  </div>
                  {config.authentication.local_users.length === 0 ? (
                    <EmptyState icon={User} label={t("auth.noLocalUsers")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("username")}</TableHead>
                          <TableHead>{t("auth.staticIp")}</TableHead>
                          <TableHead>{t("auth.rateDown")}</TableHead>
                          <TableHead>{t("auth.rateUp")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.authentication.local_users.map((user) => (
                          <TableRow key={user.username} className="group">
                            <TableCell className="font-medium font-mono">{user.username}</TableCell>
                            <TableCell>
                              {user.static_ip ? (
                                <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{user.static_ip}</code>
                              ) : "-"}
                            </TableCell>
                            <TableCell>{user.rate_limit.download || "-"}</TableCell>
                            <TableCell>{user.rate_limit.upload || "-"}</TableCell>
                            <TableCell>
                              {user.disabled ? (
                                <Badge variant="secondary" className="bg-red-500/10 text-red-600">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("auth.active")}</Badge>
                              )}
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("editRow", { name: user.username })}
                                    onClick={() => { setEditingLocalUser(user); openModal("localUser", setShowLocalUserModal); }}
                                    disabled={writeBusy}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("deleteRow", { name: user.username })}
                                    onClick={() => openConfirm({ kind: "localUser", username: user.username })}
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
                  )}

                  <div className="mt-8 mb-6">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="font-semibold">{t("radius.settingsTitle")}</h3>
                      {hasWrite && (
                        <Button variant="outline" size="sm" disabled={writeBusy} onClick={() => openModal("radiusSettings", setShowRadiusSettingsModal)}>
                          <Pencil className="h-3 w-3 mr-1" /> {t("radius.editSettings")}
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-6">
                      <Card className="p-4 space-y-2 text-sm">
                        <h4 className="text-sm font-medium mb-2">{ts("radiusSettings.general")}</h4>
                        <InfoRow label={tc("sourceAddress")} value={config.authentication.radius.source_address} />
                        <InfoRow label={ts("timeout")} value={config.authentication.radius.timeout} />
                        <InfoRow label={ts("radiusSettings.maxTry")} value={config.authentication.radius.max_try} />
                        <InfoRow label={ts("radiusSettings.nasIdentifier")} value={config.authentication.radius.nas_identifier} />
                        <InfoRow label={ts("radiusSettings.nasIpAddress")} value={config.authentication.radius.nas_ip_address} />
                        <InfoRow label={ts("radiusSettings.calledSidFormat")} value={config.authentication.radius.called_sid_format} />
                        <YesNoRow label={ts("radiusSettings.preallocateVif")} value={config.authentication.radius.preallocate_vif} yes={t("yes")} no={t("no")} />
                      </Card>
                      <Card className="p-4 space-y-2 text-sm">
                        <h4 className="text-sm font-medium mb-2">{t("radius.daeRateLimit")}</h4>
                        <InfoRow label={ts("radiusSettings.daeServer")} value={config.authentication.radius.dynamic_author.server} />
                        <InfoRow label={ts("radiusSettings.daePort")} value={config.authentication.radius.dynamic_author.port} />
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">{t("radius.rateLimit")}</span>
                          <Badge variant={config.authentication.radius.rate_limit.enable ? "default" : "secondary"}>
                            {config.authentication.radius.rate_limit.enable ? tc("enabled") : tc("disabled")}
                          </Badge>
                        </div>
                        <InfoRow label={ts("radiusSettings.attribute")} value={config.authentication.radius.rate_limit.attribute} />
                        <InfoRow label={ts("radiusSettings.vendor")} value={config.authentication.radius.rate_limit.vendor} />
                        <InfoRow label={ts("radiusSettings.multiplier")} value={config.authentication.radius.rate_limit.multiplier} />
                      </Card>
                    </div>
                  </div>

                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("radius.serversTitle")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingRadiusServer(null); openModal("radiusServer", setShowRadiusServerModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {tc("addServer")}
                      </Button>
                    )}
                  </div>
                  {config.authentication.radius.servers.length === 0 ? (
                    <EmptyState icon={Server} label={t("radius.noServers")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("radius.address")}</TableHead>
                          <TableHead>{tc("port")}</TableHead>
                          <TableHead>{t("radius.acctPort")}</TableHead>
                          <TableHead>{ts("priority")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.authentication.radius.servers.map((srv) => (
                          <TableRow key={srv.address} className="group">
                            <TableCell>
                              <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{srv.address}</code>
                            </TableCell>
                            <TableCell>{srv.port || "1812"}</TableCell>
                            <TableCell>{srv.acct_port || "1813"}</TableCell>
                            <TableCell>{srv.priority || "-"}</TableCell>
                            <TableCell>
                              <div className="flex gap-1">
                                {srv.disabled ? (
                                  <Badge variant="secondary" className="bg-red-500/10 text-red-600">{tc("disabled")}</Badge>
                                ) : (
                                  <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("auth.active")}</Badge>
                                )}
                                {srv.backup && <Badge variant="outline">{t("radius.backup")}</Badge>}
                              </div>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("editRow", { name: srv.address })}
                                    onClick={() => { setEditingRadiusServer(srv); openModal("radiusServer", setShowRadiusServerModal); }}
                                    disabled={writeBusy}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("deleteRow", { name: srv.address })}
                                    onClick={() => openConfirm({ kind: "radiusServer", address: srv.address })}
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
                  )}
                </TabsContent>

                {/* IP Pools Tab */}
                <TabsContent value="pools" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("pools.ipv4Title")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingIPPool(null); openModal("ipPool", setShowIPPoolModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {t("pools.addPool")}
                      </Button>
                    )}
                  </div>
                  {config.client_ip_pools.length === 0 ? (
                    <EmptyState icon={Network} label={t("pools.noIpv4Pools")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{ts("ipPool.ranges")}</TableHead>
                          <TableHead>{t("pools.nextPool")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.client_ip_pools.map((pool) => (
                          <TableRow key={pool.name} className="group">
                            <TableCell className="font-medium">{pool.name}</TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {pool.ranges.map((r) => (
                                  <Badge key={r} variant="secondary" className="font-mono text-xs">{r}</Badge>
                                ))}
                                {pool.ranges.length === 0 && "-"}
                              </div>
                            </TableCell>
                            <TableCell>{pool.next_pool || "-"}</TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("editRow", { name: pool.name })}
                                    onClick={() => { setEditingIPPool(pool); openModal("ipPool", setShowIPPoolModal); }}
                                    disabled={writeBusy}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("deleteRow", { name: pool.name })}
                                    onClick={() => openConfirm({ kind: "ipPool", name: pool.name })}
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
                  )}
                </TabsContent>

                {/* IPv6 Pools Tab */}
                <TabsContent value="ipv6pools" className="mt-0">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("pools.ipv6Title")}</h3>
                    {hasWrite && (
                      <Button size="sm" disabled={writeBusy} onClick={() => { setEditingIPv6Pool(null); openModal("ipv6Pool", setShowIPv6PoolModal); }}>
                        <Plus className="h-4 w-4 mr-1" /> {t("pools.addPool")}
                      </Button>
                    )}
                  </div>
                  {config.client_ipv6_pools.length === 0 ? (
                    <EmptyState icon={Network} label={t("pools.noIpv6Pools")} />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{ts("ipv6Pool.prefixes")}</TableHead>
                          <TableHead>{t("pools.delegates")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.client_ipv6_pools.map((pool) => (
                          <TableRow key={pool.name} className="group">
                            <TableCell className="font-medium">{pool.name}</TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {pool.prefixes.map((p) => (
                                  <Badge key={p.prefix} variant="outline" className="text-xs font-mono">
                                    {p.prefix}{p.mask ? ` /${p.mask}` : ""}
                                  </Badge>
                                ))}
                                {pool.prefixes.length === 0 && "-"}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {pool.delegates.map((d) => (
                                  <Badge key={d.prefix} variant="outline" className="text-xs font-mono">
                                    {d.prefix}{d.delegation_prefix ? ` /${d.delegation_prefix}` : ""}
                                  </Badge>
                                ))}
                                {pool.delegates.length === 0 && "-"}
                              </div>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("editRow", { name: pool.name })}
                                    onClick={() => { setEditingIPv6Pool(pool); openModal("ipv6Pool", setShowIPv6PoolModal); }}
                                    disabled={writeBusy}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("deleteRow", { name: pool.name })}
                                    onClick={() => openConfirm({ kind: "ipv6Pool", name: pool.name })}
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
                  )}
                </TabsContent>

                {/* PPP Options Tab */}
                <TabsContent value="ppp-options" className="mt-0">
                  <Card className="p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-medium">{ts("pppOptions.title")}</h4>
                      {hasWrite && (
                        <Button variant="ghost" size="sm" disabled={writeBusy} onClick={() => openModal("pppOptions", setShowPPPOptionsModal)}>
                          <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-6 text-sm">
                      <div className="space-y-2">
                        <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{ts("pppOptions.ipNegotiation")}</h5>
                        <InfoRow label={ts("pppOptions.ipv4")} value={config.ppp_options.ipv4} />
                        <InfoRow label={ts("pppOptions.ipv6")} value={config.ppp_options.ipv6} />
                        <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide pt-2">{ts("pppOptions.encryption")}</h5>
                        <InfoRow label={ts("pppOptions.mppe")} value={labelOf(mppeText, config.ppp_options.mppe)} />
                        <YesNoRow label={ts("pppOptions.disableCcp")} value={config.ppp_options.disable_ccp} yes={t("yes")} no={t("no")} />
                        <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide pt-2">{ts("pppOptions.mtuMru")}</h5>
                        <InfoRow label={ts("pppOptions.minMtu")} value={config.ppp_options.min_mtu} />
                        <InfoRow label={ts("pppOptions.mru")} value={config.ppp_options.mru} />
                        <InfoRow label={ts("pppOptions.interfaceCache")} value={config.ppp_options.interface_cache} />
                      </div>
                      <div className="space-y-2">
                        <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{t("pppOptions.lcpEcho")}</h5>
                        <InfoRow label={ts("pppOptions.failure")} value={config.ppp_options.lcp_echo_failure} />
                        <InfoRow label={ts("pppOptions.interval")} value={config.ppp_options.lcp_echo_interval} />
                        <InfoRow label={ts("timeout")} value={config.ppp_options.lcp_echo_timeout} />
                        <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide pt-2">{ts("pppOptions.ipv6InterfaceIds")}</h5>
                        <InfoRow label={ts("pppOptions.interfaceId")} value={config.ppp_options.ipv6_interface_id} />
                        <InfoRow label={ts("pppOptions.peerInterfaceId")} value={config.ppp_options.ipv6_peer_interface_id} />
                        <YesNoRow label={t("pppOptions.acceptPeerId")} value={config.ppp_options.ipv6_accept_peer_interface_id} yes={t("yes")} no={t("no")} />
                      </div>
                    </div>
                  </Card>
                </TabsContent>

                {/* Advanced Tab */}
                <TabsContent value="advanced" className="mt-0">
                  <Card className="p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-medium">{ts("advanced.title")}</h4>
                      {hasWrite && (
                        <Button variant="ghost" size="sm" disabled={writeBusy} onClick={() => openModal("advanced", setShowAdvancedModal)}>
                          <Pencil className="h-3 w-3 mr-1" /> {tc("edit")}
                        </Button>
                      )}
                    </div>

                    {/* PADO Delays */}
                    <div className="space-y-2">
                      <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{ts("advanced.padoDelays")}</h5>
                      {config.pado_delays.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t("advanced.noPadoDelays")}</p>
                      ) : (
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>{t("advanced.delay")}</TableHead>
                              <TableHead>{t("advanced.sessions")}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {config.pado_delays.map((d) => (
                              <TableRow key={d.delay}>
                                <TableCell className="font-mono text-sm">{d.delay}</TableCell>
                                <TableCell>{d.sessions || "-"}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-6 text-sm">
                      <div className="space-y-2">
                        <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{t("advanced.limits")}</h5>
                        <YesNoRow label={ts("advanced.connectionLimits")} value={config.limits.enabled} yes={t("yes")} no={t("no")} />
                        <InfoRow label={ts("advanced.burst")} value={config.limits.burst} />
                        <InfoRow label={ts("advanced.connLimit")} value={config.limits.connection_limit} />
                        <InfoRow label={ts("timeout")} value={config.limits.timeout} />
                        <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide pt-2">{t("advanced.logShaper")}</h5>
                        <InfoRow label={ts("advanced.logLevel")} value={labelOf(logLevelText, config.log.level)} />
                        <YesNoRow label={ts("advanced.shaper")} value={config.shaper.enabled} yes={t("yes")} no={t("no")} />
                        <InfoRow label={t("advanced.shaperFwmark")} value={config.shaper.fwmark} />
                        <YesNoRow label={ts("advanced.snmp")} value={config.snmp.enabled} yes={t("yes")} no={t("no")} />
                        <YesNoRow label={ts("advanced.snmpMasterAgent")} value={config.snmp.master_agent} yes={t("yes")} no={t("no")} />
                      </div>
                      <div className="space-y-2">
                        <h5 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{ts("advanced.extendedScripts")}</h5>
                        <YesNoRow label={tc("enabled")} value={config.extended_scripts.enabled} yes={t("yes")} no={t("no")} />
                        <InfoRow label={ts("advanced.onChange")} value={config.extended_scripts.on_change} />
                        <InfoRow label={ts("advanced.onDown")} value={config.extended_scripts.on_down} />
                        <InfoRow label={ts("advanced.onPreUp")} value={config.extended_scripts.on_pre_up} />
                        <InfoRow label={ts("advanced.onUp")} value={config.extended_scripts.on_up} />
                      </div>
                    </div>
                  </Card>
                </TabsContent>

              </div>
            </div>
          </Tabs>
        </div>
      </div>

      <Dialog open={!!selectedStatsKey && !!statsHistory[selectedStatsKey]} onOpenChange={(open) => { if (!open) setSelectedStatsKey(null); }}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{t("statsDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("statsDialog.description")}
            </DialogDescription>
          </DialogHeader>
          {selectedStatsKey && statsHistory[selectedStatsKey] && (
            <PPPoEStatsChart points={statsHistory[selectedStatsKey]} />
          )}
        </DialogContent>
      </Dialog>

      <SessionLabelRegistryDialog
        open={showLabelEditor}
        onOpenChange={(open) => {
          setShowLabelEditor(open);
          if (!open) setLabelError(null);
        }}
        draft={labelDraft}
        onDraftChange={setLabelDraft}
        onSave={() => void saveLabelEditor()}
        canSave={labelsReady}
        saving={labelSaving}
        error={labelError}
      />

      {/* Modals */}
      <GeneralSettingsModal
        key={`general-${modalKeys.general}`}
        open={showGeneralModal}
        onOpenChange={setShowGeneralModal}
        onSuccess={onSuccess}
        config={config}
        capabilities={capabilities}
      />
      <AuthSettingsModal
        key={`auth-${modalKeys.auth}`}
        open={showAuthModal}
        onOpenChange={setShowAuthModal}
        onSuccess={onSuccess}
        currentAuth={config.authentication}
        capabilities={capabilities}
      />
      <PPPOptionsModal
        key={`ppp-${modalKeys.pppOptions}`}
        open={showPPPOptionsModal}
        onOpenChange={setShowPPPOptionsModal}
        onSuccess={onSuccess}
        current={config.ppp_options}
        capabilities={capabilities}
      />
      <AdvancedSettingsModal
        key={`advanced-${modalKeys.advanced}`}
        open={showAdvancedModal}
        onOpenChange={setShowAdvancedModal}
        onSuccess={onSuccess}
        config={config}
        capabilities={capabilities}
      />
      <RadiusSettingsModal
        key={`radius-${modalKeys.radiusSettings}`}
        open={showRadiusSettingsModal}
        onOpenChange={setShowRadiusSettingsModal}
        onSuccess={onSuccess}
        currentSettings={config.authentication.radius}
        capabilities={capabilities}
      />
      <LocalUserModal
        key={`user-${modalKeys.localUser}`}
        open={showLocalUserModal}
        onOpenChange={setShowLocalUserModal}
        onSuccess={onSuccess}
        existingUser={editingLocalUser}
        configuredUsers={config.authentication.local_users.map((user) => user.username)}
      />
      <RadiusServerModal
        key={`server-${modalKeys.radiusServer}`}
        open={showRadiusServerModal}
        onOpenChange={setShowRadiusServerModal}
        onSuccess={onSuccess}
        existingServer={editingRadiusServer}
        configuredServers={config.authentication.radius.servers.map((srv) => srv.address)}
      />
      <IPPoolModal
        key={`pool-${modalKeys.ipPool}`}
        open={showIPPoolModal}
        onOpenChange={setShowIPPoolModal}
        onSuccess={onSuccess}
        existingPool={editingIPPool}
        poolNames={config.client_ip_pools.map((pool) => pool.name)}
      />
      <IPv6PoolModal
        key={`pool6-${modalKeys.ipv6Pool}`}
        open={showIPv6PoolModal}
        onOpenChange={setShowIPv6PoolModal}
        onSuccess={onSuccess}
        existingPool={editingIPv6Pool}
        poolNames={config.client_ipv6_pools.map((pool) => pool.name)}
      />
      <InterfaceModal
        key={`iface-${modalKeys.interface}`}
        open={showInterfaceModal}
        onOpenChange={setShowInterfaceModal}
        onSuccess={onSuccess}
        existingInterface={editingInterface}
        capabilities={capabilities}
        configuredInterfaces={config.interfaces.map((iface) => iface.interface)}
      />
      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </AppLayout>
  );
}

function YesNoRow({ label, value, yes, no }: { label: string; value?: boolean; yes: string; no: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <Badge variant={value ? "default" : "secondary"}>{value ? yes : no}</Badge>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span>{value || "-"}</span>
    </div>
  );
}

type SessionSortField =
  | "username"
  | "interface"
  | "ip"
  | "mtu"
  | "calling_sid"
  | "uptime"
  | "rxRate"
  | "txRate"
  | "rx_bytes"
  | "tx_bytes";

function sessionValue(session: SessionWithRates, field: SessionSortField): string | number {
  switch (field) {
    case "username":
      return session.username;
    case "interface":
      return session.interface;
    case "ip":
      return session.ip ?? "";
    case "mtu":
      return session.mtu ?? 0;
    case "calling_sid":
      return session.calling_sid ?? "";
    case "uptime":
      return session.uptime ?? "";
    case "rxRate":
      return session.rxRate ?? 0;
    case "txRate":
      return session.txRate ?? 0;
    case "rx_bytes":
      return session.rx_bytes ?? 0;
    case "tx_bytes":
      return session.tx_bytes ?? 0;
    default:
      return "";
  }
}

function formatBytes(value: number): string {
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GiB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MiB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KiB`;
  return `${value} B`;
}

function formatRate(value?: number): string {
  if (value === undefined) return "-";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} Mbit/s`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)} kbit/s`;
  return `${Math.round(value)} bit/s`;
}

function formatPps(value?: number): string {
  return value === undefined ? "-" : `${Math.round(value)} pps`;
}

function EmptyState({ icon: Icon, label }: { icon: React.ComponentType<{ className?: string }>; label: string }) {
  return (
    <div className="text-center py-12">
      <Icon className="h-12 w-12 text-muted-foreground/30 mx-auto mb-4" />
      <p className="text-muted-foreground">{label}</p>
    </div>
  );
}

/** Permissions decide whether the screen mounts, so it never shows what an earlier router answered. */
function PPPoEPageInner() {
  const t = useTranslations("pppoeServer");
  const { canRead, canWrite, isLoading, error } = usePermissions();
  return (
    <ReadGate
      access={readAccess(isLoading, canRead(FeatureGroup.PPPOE), error)}
      error={error}
      loadingLabel={t("loadingConfig")}
      deniedTitle={t("accessDenied")}
      deniedText={t("noPermission")}
    >
      <PPPoEServerScreen hasWrite={canWrite(FeatureGroup.PPPOE)} />
    </ReadGate>
  );
}

export default function PPPoEServerPage() {
  return (
    <Suspense>
      <PPPoEPageInner />
    </Suspense>
  );
}
