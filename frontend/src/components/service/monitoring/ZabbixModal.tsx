"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { VrfSelect } from "@/components/ui/vrf-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { AlertCircle, Loader2, Plus, Trash2 } from "lucide-react";
import {
  MASKED_SECRET,
  ZabbixConfig,
  ZabbixServerActive,
  ServiceMonitoringCapabilities,
  serviceMonitoringService,
} from "@/lib/api/service-monitoring";
import type { ApiError } from "@/lib/types/api";
import { firstRangeProblem, type NumberRange } from "@/lib/validators/number-range";
import { withPendingValue } from "@/lib/multi-value-pending";
import { MONITORING_PORT_RANGE, ZABBIX_LOG_SIZE_RANGE } from "@/lib/api/service-monitoring-ranges";

interface ZabbixModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  original: ZabbixConfig | null;
  caps: ServiceMonitoringCapabilities;
  onSuccess: () => void;
}

/** The active servers with the typed address (and optional port) appended once; a blank address changes nothing. */
function withActiveServer(list: ZabbixServerActive[], address: string, port: string): ZabbixServerActive[] {
  const addr = address.trim();
  if (!addr || list.some((s) => s.address === addr)) return list;
  return [...list, { address: addr, port: port.trim() ? parseInt(port, 10) : null }];
}

export function ZabbixModal({ open, onOpenChange, original, caps, onSuccess }: ZabbixModalProps) {
  const t = useTranslations("serviceMonitoring");
  const tc = useTranslations("common");
  const [hostName, setHostName] = useState(original?.host_name ?? "");
  const [port, setPort] = useState(original?.port ? String(original.port) : "");
  const [directory, setDirectory] = useState(original?.directory ?? "");
  const [timeout, setTimeout] = useState(original?.timeout ? String(original.timeout) : "");

  const [listenAddresses, setListenAddresses] = useState<string[]>(original?.listen_addresses ?? []);
  // Text still in the add boxes; saved with the lists so a typed value is not lost.
  const [pendingListen, setPendingListen] = useState("");

  const [servers, setServers] = useState<string[]>(original?.servers ?? []);
  const [pendingServer, setPendingServer] = useState("");

  const [serversActive, setServersActive] = useState<ZabbixServerActive[]>(
    original?.servers_active ?? []
  );
  const [activeAddrInput, setActiveAddrInput] = useState("");
  const [activePortInput, setActivePortInput] = useState("");

  const [authMode, setAuthMode] = useState(original?.authentication?.mode ?? "");
  const [pskId, setPskId] = useState(original?.authentication?.psk_id ?? "");
  // Loads as the mask when set: unchanged keeps it, cleared deletes it, new text sets it.
  const [pskSecret, setPskSecret] = useState(original?.authentication?.psk_secret ?? "");
  const [vrf, setVrf] = useState(original?.vrf ?? "");

  const [bufferFlushInterval, setBufferFlushInterval] = useState(
    original?.limits?.buffer_flush_interval ? String(original.limits.buffer_flush_interval) : ""
  );
  const [bufferSize, setBufferSize] = useState(
    original?.limits?.buffer_size ? String(original.limits.buffer_size) : ""
  );

  const [debugLevel, setDebugLevel] = useState(original?.log?.debug_level ?? "");
  const [logSize, setLogSize] = useState(
    original?.log?.size != null ? String(original.log.size) : ""
  );
  const [remoteCommands, setRemoteCommands] = useState(original?.log?.remote_commands ?? false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authModes = caps.features.zabbix_agent.auth_modes;
  const debugLevels = caps.features.zabbix_agent.log_debug_levels;
  const timeoutRange = caps.features.zabbix_agent.timeout;
  const flushRange = caps.features.zabbix_agent.limits.buffer_flush_interval;
  const bufferSizeRange = caps.features.zabbix_agent.limits.buffer_size;

  /** The active-server port typed in the add row, when it is outside the lab range. */
  const activePortProblem = () =>
    firstRangeProblem({ activePort: activePortInput }, { activePort: MONITORING_PORT_RANGE });
  const rangeError = (field: string, range: NumberRange) =>
    t("common.fieldRange", { field, min: range.min, max: range.max });

  const addActiveServer = () => {
    const bad = activePortProblem();
    if (bad) {
      setError(rangeError(t("zabbix.activeServerPort"), bad.range));
      return;
    }
    setError(null);
    setServersActive((prev) => withActiveServer(prev, activeAddrInput, activePortInput));
    setActiveAddrInput("");
    setActivePortInput("");
  };

  const removeActiveServer = (addr: string) => {
    setServersActive((prev) => prev.filter((s) => s.address !== addr));
  };

  const handleOpenChange = (next: boolean) => {
    if (!submitting) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const savedServers = withPendingValue(servers, pendingServer);
    // The lab's verify requires at least one server.
    if (savedServers.length === 0) {
      setError(t("common.fieldRequired", { field: t("zabbix.passiveServers") }));
      return;
    }
    const bad = firstRangeProblem(
      { port, timeout, bufferFlushInterval, bufferSize, logSize },
      {
        port: MONITORING_PORT_RANGE,
        timeout: timeoutRange,
        bufferFlushInterval: flushRange,
        bufferSize: bufferSizeRange,
        logSize: ZABBIX_LOG_SIZE_RANGE,
      }
    );
    if (bad) {
      const labels = {
        port: t("common.port"),
        timeout: t("prometheus.timeout"),
        bufferFlushInterval: t("zabbix.flushInterval"),
        bufferSize: t("zabbix.bufferSize"),
        logSize: t("zabbix.logSizeMb"),
      };
      setError(rangeError(labels[bad.field], bad.range));
      return;
    }
    const badActive = activeAddrInput.trim() ? activePortProblem() : null;
    if (badActive) {
      setError(rangeError(t("zabbix.activeServerPort"), badActive.range));
      return;
    }
    const id = pskId.trim();
    if (authMode === "pre-shared-secret" && !id) {
      setError(t("common.fieldRequired", { field: t("zabbix.pskId") }));
      return;
    }
    if (authMode === "pre-shared-secret" && !pskSecret) {
      setError(t("common.fieldRequired", { field: t("zabbix.pskSecret") }));
      return;
    }
    // The mask is never sent, so typing it with no stored secret would set nothing.
    if (pskSecret === MASKED_SECRET && !original?.authentication?.psk_secret) {
      setError(t("common.secretIsMask", { field: t("zabbix.pskSecret") }));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await serviceMonitoringService.saveZabbix(original, {
        host_name: hostName || null,
        port: port ? parseInt(port, 10) : null,
        vrf: vrf || null,
        listen_addresses: withPendingValue(listenAddresses, pendingListen),
        directory: directory || null,
        timeout: timeout ? parseInt(timeout, 10) : null,
        servers: savedServers,
        servers_active: withActiveServer(serversActive, activeAddrInput, activePortInput),
        authentication: {
          mode: authMode || null,
          psk_id: id || null,
          psk_secret: pskSecret || null,
        },
        limits: {
          buffer_flush_interval: bufferFlushInterval ? parseInt(bufferFlushInterval, 10) : null,
          buffer_size: bufferSize ? parseInt(bufferSize, 10) : null,
        },
        log: {
          debug_level: debugLevel || null,
          size: logSize ? parseInt(logSize, 10) : null,
          remote_commands: remoteCommands,
        },
      });
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{original ? t("zabbix.editTitle") : t("zabbix.configureTitle")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-6 py-1">
          {/* Identity */}
          <div className="space-y-3">
            <p className="text-sm font-semibold">{t("zabbix.identity")}</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="z-hostname">{t("zabbix.hostName")}</Label>
                <Input id="z-hostname" value={hostName} onChange={(e) => setHostName(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="z-port">{t("common.port")}</Label>
                <Input
                  id="z-port"
                  type="number"
                  min={MONITORING_PORT_RANGE.min}
                  max={MONITORING_PORT_RANGE.max}
                  placeholder={String(caps.features.zabbix_agent.default_port)}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="z-dir">{t("zabbix.directory")}</Label>
              <Input id="z-dir" placeholder="/etc/zabbix" value={directory} onChange={(e) => setDirectory(e.target.value)} />
            </div>
            {caps.features.zabbix_agent.vrf.supported && (
              <div className="space-y-2">
                <Label htmlFor="z-vrf">{tc("vrf")}</Label>
                <VrfSelect id="z-vrf" value={vrf} onValueChange={setVrf} />
              </div>
            )}
          </div>

          <Separator />

          {/* Timeout */}
          <div className="space-y-2">
            <Label htmlFor="z-timeout" className="text-sm font-semibold">{t("prometheus.timeout")}</Label>
            <div className="flex items-center gap-3">
              <Input
                id="z-timeout"
                type="number"
                placeholder={String(timeoutRange.default)}
                min={timeoutRange.min}
                max={timeoutRange.max}
                value={timeout}
                onChange={(e) => setTimeout(e.target.value)}
                className="max-w-[120px]"
              />
              <span className="text-sm text-muted-foreground">
                {t("zabbix.secondsRange", {
                  min: String(timeoutRange.min),
                  max: String(timeoutRange.max),
                })}
              </span>
            </div>
          </div>

          <Separator />

          <MultiValueInput
            id="z-listen-addresses"
            label={t("common.listenAddresses")}
            values={listenAddresses}
            placeholder={t("exporter.listenPlaceholder")}
            onChange={setListenAddresses}
            draft={pendingListen}
            onDraftChange={setPendingListen}
          />

          <Separator />

          <MultiValueInput
            id="z-passive-servers"
            label={t("zabbix.passiveServers")}
            values={servers}
            placeholder={t("zabbix.serverPlaceholder")}
            onChange={setServers}
            draft={pendingServer}
            onDraftChange={setPendingServer}
          />

          <Separator />

          {/* Active Servers */}
          <div className="space-y-3">
            <p className="text-sm font-semibold">{t("zabbix.activeServers")}</p>
            <div className="flex gap-2">
              <Input
                aria-label={t("zabbix.address")}
                placeholder={t("zabbix.address")}
                value={activeAddrInput}
                onChange={(e) => setActiveAddrInput(e.target.value)}
                className="flex-1"
              />
              <Input
                aria-label={t("zabbix.portOptional")}
                placeholder={t("zabbix.portOptional")}
                type="number"
                min={MONITORING_PORT_RANGE.min}
                max={MONITORING_PORT_RANGE.max}
                value={activePortInput}
                onChange={(e) => setActivePortInput(e.target.value)}
                className="w-32"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={addActiveServer}
                disabled={!activeAddrInput.trim()}
                aria-label={tc("addValue", { label: t("zabbix.activeServers") })}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            {serversActive.length > 0 && (
              <div className="space-y-1">
                {serversActive.map((s) => (
                  <div key={s.address} className="flex items-center justify-between rounded-md border px-3 py-1.5 text-sm">
                    <span className="font-mono">{s.address}{s.port ? `:${s.port}` : ""}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-destructive"
                      onClick={() => removeActiveServer(s.address)}
                      aria-label={tc("removeValue", { value: s.address })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Separator />

          {/* Authentication: only on versions with a zabbix-agent authentication node */}
          {authModes.length > 0 && (
            <>
              <div className="space-y-3">
                <p className="text-sm font-semibold">{t("zabbix.authentication")}</p>
                <div className="space-y-2">
                  <Label htmlFor="z-auth-mode">{t("zabbix.mode")}</Label>
                  <NamedListSelect id="z-auth-mode" value={authMode} names={authModes} onValueChange={setAuthMode} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="z-psk-id">{t("zabbix.pskId")}</Label>
                    <Input id="z-psk-id" value={pskId} onChange={(e) => setPskId(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="z-psk-secret">{t("zabbix.pskSecret")}</Label>
                    <Input
                      id="z-psk-secret"
                      type="password"
                      autoComplete="new-password"
                      value={pskSecret}
                      onChange={(e) => setPskSecret(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <Separator />
            </>
          )}

          {/* Buffer Limits */}
          <div className="space-y-3">
            <p className="text-sm font-semibold">{t("zabbix.bufferLimits")}</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="z-flush">{t("zabbix.flushInterval")}</Label>
                <Input
                  id="z-flush"
                  type="number"
                  min={flushRange.min}
                  max={flushRange.max}
                  placeholder={String(flushRange.default)}
                  value={bufferFlushInterval}
                  onChange={(e) => setBufferFlushInterval(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="z-buf-size">{t("zabbix.bufferSize")}</Label>
                <Input
                  id="z-buf-size"
                  type="number"
                  min={bufferSizeRange.min}
                  max={bufferSizeRange.max}
                  placeholder={String(bufferSizeRange.default)}
                  value={bufferSize}
                  onChange={(e) => setBufferSize(e.target.value)}
                />
              </div>
            </div>
          </div>

          <Separator />

          {/* Logging */}
          <div className="space-y-3">
            <p className="text-sm font-semibold">{t("zabbix.logging")}</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="z-debug-level">{t("zabbix.debugLevel")}</Label>
                <NamedListSelect
                  id="z-debug-level"
                  value={debugLevel}
                  names={debugLevels}
                  onValueChange={setDebugLevel}
                  noneLabel={tc("default")}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="z-log-size">{t("zabbix.logSizeMb")}</Label>
                <Input
                  id="z-log-size"
                  type="number"
                  min={ZABBIX_LOG_SIZE_RANGE.min}
                  max={ZABBIX_LOG_SIZE_RANGE.max}
                  value={logSize}
                  onChange={(e) => setLogSize(e.target.value)}
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="z-remote-commands"
                checked={remoteCommands}
                onCheckedChange={(c) => setRemoteCommands(!!c)}
              />
              <Label htmlFor="z-remote-commands" className="cursor-pointer">
                {t("zabbix.allowRemoteCommands")}
              </Label>
            </div>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">{error}</span>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
