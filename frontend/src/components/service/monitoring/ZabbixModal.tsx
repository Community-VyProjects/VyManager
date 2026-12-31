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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Loader2, Plus, Trash2 } from "lucide-react";
import {
  ZabbixConfig,
  ZabbixServerActive,
  ServiceMonitoringCapabilities,
  serviceMonitoringService,
  activeServersWithDraft,
} from "@/lib/api/service-monitoring";
import { caughtMessage } from "@/lib/api-error";
import { firstRangeIssue, rangeIssue } from "@/lib/save-issue";
import { parseWhole } from "@/lib/validators/number-range";
import { withDraftValue } from "@/lib/multi-value-drafts";
import { secretMaskProblem, secretText } from "@/lib/save-ops";
import { useOptionalText } from "@/components/ui/optional-text";

interface ZabbixModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  original: ZabbixConfig | null;
  caps: ServiceMonitoringCapabilities;
  onSuccess: () => void;
}

export function ZabbixModal({ open, onOpenChange, original, caps, onSuccess }: ZabbixModalProps) {
  const t = useTranslations("serviceMonitoring");
  const tc = useTranslations("common");
  const optionalText = useOptionalText();
  const portLabel = optionalText(tc("port"));
  const [hostName, setHostName] = useState(original?.host_name ?? "");
  const [port, setPort] = useState(original?.port ? String(original.port) : "");
  const [directory, setDirectory] = useState(original?.directory ?? "");
  const [timeout, setTimeout] = useState(original?.timeout ? String(original.timeout) : "");

  const [listenAddresses, setListenAddresses] = useState<string[]>(original?.listen_addresses ?? []);
  // Text still in the add boxes; saved with the lists so a typed value is not lost.
  const [listenDraft, setListenDraft] = useState("");

  const [servers, setServers] = useState<string[]>(original?.servers ?? []);
  const [serverDraft, setServerDraft] = useState("");

  const [serversActive, setServersActive] = useState<ZabbixServerActive[]>(
    original?.servers_active ?? []
  );
  const [activeAddressDraft, setActiveAddressDraft] = useState("");
  const [activePortDraft, setActivePortDraft] = useState("");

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
  const defaults = caps.features.zabbix_agent.defaults;

  /** The active-server port typed in the add row, when it is outside its range. */
  const activePortProblem = () =>
    rangeIssue("rangeError", activePortDraft, caps.ranges.zabbix_server_active_port);

  const addActiveServer = () => {
    const bad = activePortProblem();
    if (bad) {
      setError(tc("rangeError", { field: t("zabbix.activeServerPort"), ...bad.params }));
      return;
    }
    setError(null);
    setServersActive((prev) => activeServersWithDraft(prev, activeAddressDraft, activePortDraft));
    setActiveAddressDraft("");
    setActivePortDraft("");
  };

  const removeActiveServer = (addr: string) => {
    setServersActive((prev) => prev.filter((s) => s.address !== addr));
  };

  const handleOpenChange = (next: boolean) => {
    if (!submitting) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const secret = secretText(pskSecret);
    const savedServers = withDraftValue(servers, serverDraft);
    // The lab's verify requires at least one server.
    if (savedServers.length === 0) {
      setError(t("common.fieldRequired", { field: t("zabbix.passiveServers") }));
      return;
    }
    const bad = firstRangeIssue(
      { port, timeout, bufferFlushInterval, bufferSize, logSize },
      {
        port: caps.ranges.zabbix_port,
        timeout: caps.ranges.zabbix_timeout,
        bufferFlushInterval: caps.ranges.zabbix_buffer_flush_interval,
        bufferSize: caps.ranges.zabbix_buffer_size,
        logSize: caps.ranges.zabbix_log_size,
      }
    );
    if (bad) {
      const labels = {
        port: tc("port"),
        timeout: t("blackbox.timeoutSeconds"),
        bufferFlushInterval: t("zabbix.flushInterval"),
        bufferSize: t("zabbix.bufferSize"),
        logSize: t("zabbix.logSizeMb"),
      };
      setError(tc("rangeError", { field: labels[bad.field], ...bad.params }));
      return;
    }
    // A port typed with no address belongs to no server, so it is refused rather than dropped.
    if (activePortDraft.trim() && !activeAddressDraft.trim()) {
      setError(t("common.fieldRequired", { field: t("zabbix.address") }));
      return;
    }
    const badActive = activePortProblem();
    if (badActive) {
      setError(tc("rangeError", { field: t("zabbix.activeServerPort"), ...badActive.params }));
      return;
    }
    const id = pskId.trim();
    if (authMode === "pre-shared-secret" && !id) {
      setError(t("common.fieldRequired", { field: t("zabbix.pskId") }));
      return;
    }
    if (authMode === "pre-shared-secret" && !secret) {
      setError(t("common.fieldRequired", { field: t("zabbix.pskSecret") }));
      return;
    }
    const mask = secretMaskProblem(original?.authentication?.psk_secret, secret);
    if (mask) {
      setError(tc(mask, { field: t("zabbix.pskSecret") }));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await serviceMonitoringService.saveZabbix(original, {
        host_name: hostName || null,
        port: parseWhole(port),
        vrf: vrf || null,
        listen_addresses: withDraftValue(listenAddresses, listenDraft),
        directory: directory || null,
        timeout: parseWhole(timeout),
        servers: savedServers,
        servers_active: activeServersWithDraft(serversActive, activeAddressDraft, activePortDraft),
        authentication: {
          mode: authMode || null,
          psk_id: id || null,
          psk_secret: secret || null,
        },
        limits: {
          buffer_flush_interval: parseWhole(bufferFlushInterval),
          buffer_size: parseWhole(bufferSize),
        },
        log: {
          debug_level: debugLevel || null,
          size: parseWhole(logSize),
          remote_commands: remoteCommands,
        },
      });
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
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

        <fieldset disabled={submitting} className="space-y-6 py-1 min-w-0">
          {/* Identity */}
          <div className="space-y-3">
            <p className="text-sm font-semibold">{t("zabbix.identity")}</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="z-hostname">{t("zabbix.hostName")}</Label>
                <Input id="z-hostname" value={hostName} onChange={(e) => setHostName(e.target.value)} />
              </div>
              <NumberField
                id="z-port"
                label={tc("port")}
                value={port}
                onChange={setPort}
                range={caps.ranges.zabbix_port}
                placeholder={String(caps.features.zabbix_agent.default_port)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="z-dir">{t("zabbix.directory")}</Label>
              <Input id="z-dir" placeholder="/etc/zabbix" value={directory} onChange={(e) => setDirectory(e.target.value)} />
            </div>
            {caps.features.zabbix_agent.vrf.supported && (
              <div className="space-y-2">
                <Label htmlFor="z-vrf">{tc("vrf")}</Label>
                <VrfSelect id="z-vrf" value={vrf} onValueChange={setVrf} disabled={submitting} />
              </div>
            )}
          </div>

          <Separator />

          {/* Timeout */}
          <NumberField
            id="z-timeout"
            label={t("blackbox.timeoutSeconds")}
            labelClassName="text-sm font-semibold"
            inputClassName="max-w-[120px]"
            value={timeout}
            onChange={setTimeout}
            range={caps.ranges.zabbix_timeout}
            placeholder={String(defaults.timeout)}
          />

          <Separator />

          <MultiValueInput
            id="z-listen-addresses"
            label={t("common.listenAddresses")}
            values={listenAddresses}
            placeholder={t("exporter.listenPlaceholder")}
            onChange={setListenAddresses}
            draft={listenDraft}
            onDraftChange={setListenDraft}
          />

          <Separator />

          <MultiValueInput
            id="z-passive-servers"
            label={t("zabbix.passiveServers")}
            values={servers}
            placeholder={t("zabbix.serverPlaceholder")}
            onChange={setServers}
            draft={serverDraft}
            onDraftChange={setServerDraft}
          />

          <Separator />

          {/* Active Servers */}
          <div className="space-y-3">
            <p className="text-sm font-semibold">{t("zabbix.activeServers")}</p>
            <div className="flex gap-2">
              <Input
                aria-label={t("zabbix.address")}
                placeholder={t("zabbix.address")}
                value={activeAddressDraft}
                onChange={(e) => setActiveAddressDraft(e.target.value)}
                className="flex-1"
              />
              <Input
                aria-label={portLabel}
                placeholder={portLabel}
                inputMode="numeric"
                value={activePortDraft}
                onChange={(e) => setActivePortDraft(e.target.value)}
                className="w-32"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={addActiveServer}
                disabled={!activeAddressDraft.trim()}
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
                  <NamedListSelect id="z-auth-mode" value={authMode} names={authModes} onValueChange={setAuthMode} disabled={submitting} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="z-psk-id">{t("zabbix.pskId")}</Label>
                    <Input id="z-psk-id" value={pskId} onChange={(e) => setPskId(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="z-psk-secret">{t("zabbix.pskSecret")}</Label>
                    <SecretInput
                      id="z-psk-secret"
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
              <NumberField
                id="z-flush"
                label={t("zabbix.flushInterval")}
                value={bufferFlushInterval}
                onChange={setBufferFlushInterval}
                range={caps.ranges.zabbix_buffer_flush_interval}
                placeholder={String(defaults.buffer_flush_interval)}
              />
              <NumberField
                id="z-buf-size"
                label={t("zabbix.bufferSize")}
                value={bufferSize}
                onChange={setBufferSize}
                range={caps.ranges.zabbix_buffer_size}
                placeholder={String(defaults.buffer_size)}
              />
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
                  disabled={submitting}
                  id="z-debug-level"
                  value={debugLevel}
                  names={debugLevels}
                  onValueChange={setDebugLevel}
                  noneLabel={tc("default")}
                />
              </div>
              <NumberField
                id="z-log-size"
                label={t("zabbix.logSizeMb")}
                value={logSize}
                onChange={setLogSize}
                range={caps.ranges.zabbix_log_size}
              />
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
        </fieldset>

        <FormErrorLine message={error} />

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
