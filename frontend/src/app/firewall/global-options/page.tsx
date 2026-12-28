"use client";

export const dynamic = 'force-dynamic';

import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { VrfSelect } from "@/components/ui/vrf-select";
import {
  RefreshCw,
  AlertCircle,
  Save,
  Info,
  CheckCircle2,
  Settings,
} from "lucide-react";
import { useState, useEffect, useCallback, Suspense, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  firewallGlobalOptionsService,
  type FirewallGlobalOptionsCapabilities,
} from "@/lib/api/firewall-global-options";
import {
  draftFromConfig,
  globalOptionsProblem,
  globalOptionsSaveOps,
  STATES,
  TCP_TIMEOUT_KEYS,
  UDP_TIMEOUT_KEYS,
  type GlobalOptionsDraft,
  type GlobalOptionsProblemKey,
  type StateKey,
  type TimeoutKey,
  type ToggleKey,
} from "@/lib/api/firewall-global-options-save-ops";
import { flowtablesService } from "@/lib/api/firewall-flowtables";
import { firewallFeatureSupported } from "@/lib/api/firewall-capability-gates";
import { caughtMessage } from "@/lib/api-error";
import { FeatureGroup } from "@/lib/api/user-management";
import { isRefused } from "@/lib/refused-reads";
import type { SaveIssue } from "@/lib/save-issue";
import { cn } from "@/lib/utils";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { PageLoading } from "@/components/layout/PageStates";

const TIMEOUT_LABEL_KEYS = {
  icmp: "timeouts.icmp",
  other: "timeouts.other",
  tcp_established: "statePolicies.established",
  tcp_close: "timeouts.close",
  tcp_close_wait: "timeouts.closeWait",
  tcp_fin_wait: "timeouts.finWait",
  tcp_last_ack: "timeouts.lastAck",
  tcp_syn_recv: "timeouts.synRecv",
  tcp_syn_sent: "timeouts.synSent",
  tcp_time_wait: "timeouts.timeWait",
  udp_stream: "timeouts.stream",
  udp_other: "timeouts.udpOther",
} as const satisfies Record<TimeoutKey, string>;

/** `fieldId` is the search anchor; the control inside takes the id the label points at. */
function SettingRow({ fieldId, label, children }: { fieldId: string; label: string; children: (controlId: string) => ReactNode }) {
  const controlId = `${fieldId}-control`;
  return (
    <div
      id={fieldId}
      className="flex items-center justify-between py-2 border-b border-border/50 last:border-0 scroll-mt-24"
    >
      <Label htmlFor={controlId} className="flex-1 min-w-0 pr-4">
        {label}
      </Label>
      <div className="w-[200px]">{children(controlId)}</div>
    </div>
  );
}

function FirewallGlobalOptionsScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("firewallGlobalOptions");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();
  const [capabilities, setCapabilities] = useState<FirewallGlobalOptionsCapabilities | null>(null);
  const [original, setOriginal] = useState<GlobalOptionsDraft | null>(null);
  const [draft, setDraft] = useState<GlobalOptionsDraft | null>(null);
  const [flowtableNames, setFlowtableNames] = useState<string[]>([]);
  const [flowtablesError, setFlowtablesError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      setLoading(true);
      const [config, caps] = await Promise.all([
        firewallGlobalOptionsService.getConfig(true),
        firewallGlobalOptionsService.getCapabilities(),
      ]);
      setCapabilities(caps);
      const loaded = draftFromConfig(config);
      setOriginal(loaded);
      setDraft(structuredClone(loaded));
      if (firewallFeatureSupported(caps, "state_policy_offload")) {
        try {
          const flowtables = await flowtablesService.getConfig();
          setFlowtableNames(flowtables.flowtables.map((flowtable) => flowtable.name));
          setFlowtablesError(null);
        } catch (err) {
          // Without flowtable read access the picker keeps the loaded target; only another failure is shown.
          setFlowtablesError(isRefused(err) ? null : caughtMessage(err, t("flowtablesLoadFailed")));
          setFlowtableNames([]);
        }
      }
    } catch (err) {
      setError(caughtMessage(err, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loaded = draft !== null;
  useEffect(() => {
    // The cards render only after the first load; a field id the page does
    // not have falls back to its section.
    if (!loaded) return;
    const ids = [searchParams.get("field"), searchParams.get("section")].filter((id): id is string => !!id);
    if (ids.length === 0) return;
    requestAnimationFrame(() => {
      const target = ids.map((id) => document.getElementById(id)).find((element) => element !== null);
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [searchParams, loaded]);

  const features = capabilities?.features;
  const problem = original && draft && features ? globalOptionsProblem(original, draft, features) : null;
  // A draft the save check rejects (the mask typed as a new key) emits no op
  // but must still reach Save so the check can report it.
  const hasChanges =
    original !== null && draft !== null && (globalOptionsSaveOps(original, draft).length > 0 || problem !== null);

  const timeoutName = (key: TimeoutKey) => {
    const label = t(TIMEOUT_LABEL_KEYS[key]);
    if (key.startsWith("tcp_")) return t("timeouts.tcpName", { label });
    return key.startsWith("udp_") ? t("timeouts.udpName", { label }) : label;
  };
  const problemText = ({ problem: key, params }: SaveIssue<GlobalOptionsProblemKey>) =>
    isSecretMaskProblem(key) ? tc(key, { field: t("geoip.licenseKey") }) :
    t(`errors.${key}`, key === "timeoutRange" ? { ...params, name: timeoutName(params.timeout as TimeoutKey) } : params);

  const handleSave = async () => {
    if (!hasWrite || !original || !draft) return;
    setError(null);
    setSuccessMessage(null);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    try {
      setSaving(true);
      await firewallGlobalOptionsService.save(original, draft);
      setSuccessMessage(t("saveSuccess"));
      setTimeout(() => setSuccessMessage(null), 3000);
      await loadData();
    } catch (err) {
      setError(caughtMessage(err, t("saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (original) setDraft(structuredClone(original));
  };

  const update = (change: (next: GlobalOptionsDraft) => void) => {
    setDraft((current) => {
      if (!current) return current;
      const next = structuredClone(current);
      change(next);
      return next;
    });
  };

  if (!draft && loading) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  // The first load failed: there is no form to show, only the reason and a retry.
  if (!draft || !features) {
    return (
      <AppLayout>
        <div className="flex h-full items-center justify-center">
          <div className="text-center space-y-4">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
            <h2 className="text-xl font-semibold text-foreground">{t("title")}</h2>
            <p className="text-muted-foreground max-w-md whitespace-pre-wrap">{error}</p>
            <Button onClick={() => void loadData()} variant="outline">
              <RefreshCw className="h-4 w-4 mr-2" />
              {tc("retry")}
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  // Lock the form while a load or save is in flight so a reload cannot
  // overwrite edits made mid-request; a reader sees the values only.
  const formLocked = loading || saving || !hasWrite;
  const showOffload = firewallFeatureSupported(capabilities, "state_policy_offload");
  const showBridgedTraffic = firewallFeatureSupported(capabilities, "bridged_traffic");
  const showGeoip = firewallFeatureSupported(capabilities, "geoip");
  const showTimeouts = firewallFeatureSupported(capabilities, "timeouts");

  const optionLabels: Record<string, string> = {
    enable: t("options.enable"),
    disable: t("options.disable"),
    strict: t("options.strict"),
    loose: t("options.loose"),
    accept: t("options.accept"),
    drop: t("options.drop"),
    reject: t("options.reject"),
    emerg: t("options.emerg"),
    alert: t("options.alert"),
    crit: t("options.crit"),
    err: t("options.err"),
    warn: t("options.warn"),
    notice: t("options.notice"),
    info: t("options.info"),
    debug: t("options.debug"),
  };

  const toggleRow = (key: ToggleKey, fieldId: string, label: string) => (
    <SettingRow key={key} fieldId={fieldId} label={label}>
      {(id) => (
        <NamedListSelect
          id={id}
          value={draft.toggles[key]}
          names={features[key].values}
          onValueChange={(value) => update((next) => (next.toggles[key] = value))}
          disabled={formLocked}
          noneLabel={t("options.notSetDefault")}
          labels={optionLabels}
        />
      )}
    </SettingRow>
  );

  const stateBlock = (state: StateKey, first: boolean) => {
    const value = draft.states[state];
    return (
      <div
        key={state}
        role="group"
        aria-labelledby={`${state}-label`}
        className={cn("space-y-2", !first && "pt-2 border-t border-border/50")}
      >
        <Badge id={`${state}-label`} variant="outline" className="text-xs font-medium">{t(`statePolicies.${state}`)}</Badge>
        <div className="grid grid-cols-3 gap-2">
          <div id={`${state}-action`} className="scroll-mt-24">
            <Label htmlFor={`${state}-action-control`} className="text-xs text-muted-foreground">{t("statePolicies.action")}</Label>
            <NamedListSelect
              id={`${state}-action-control`}
              value={value.action}
              names={features.state_policy.actions}
              onValueChange={(action) => update((next) => (next.states[state].action = action))}
              disabled={formLocked}
              noneLabel={tc("notSet")}
              labels={optionLabels}
            />
          </div>
          <div id={`${state}-log-level`} className="scroll-mt-24">
            <Label htmlFor={`${state}-log-level-control`} className="text-xs text-muted-foreground">{t("statePolicies.logLevel")}</Label>
            <NamedListSelect
              id={`${state}-log-level-control`}
              value={value.log_level}
              names={features.state_policy.log_levels}
              onValueChange={(level) => update((next) => (next.states[state].log_level = level))}
              disabled={formLocked}
              noneLabel={tc("notSet")}
              labels={optionLabels}
            />
          </div>
          <div id={`${state}-log`} className="flex items-end pb-2 scroll-mt-24">
            <div className="flex items-center gap-1.5">
              <Checkbox
                disabled={formLocked}
                id={`${state}-log-flag`}
                checked={value.log}
                onCheckedChange={(checked) => update((next) => (next.states[state].log = checked === true))}
              />
              <Label htmlFor={`${state}-log-flag`} className="text-xs">{t("statePolicies.log")}</Label>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const timeoutInput = (key: TimeoutKey) => {
    const anchor = `timeout-${key.replace(/_/g, "-")}`;
    return (
      <div key={key} id={anchor} className="scroll-mt-24">
        <NumberField
          id={`${anchor}-control`}
          label={t(TIMEOUT_LABEL_KEYS[key])}
          value={draft.timeouts[key]}
          onChange={(value) => update((next) => (next.timeouts[key] = value))}
          range={features.timeouts}
          disabled={formLocked}
          className="space-y-1"
          labelClassName="text-xs text-muted-foreground"
          inputClassName="h-8 text-xs"
        />
      </div>
    );
  };

  const ethernetTypes = features.bridged_traffic.ethernet_types;
  const selectedTypes = draft.bridged_ethernet_types;
  const listedTypes = [...ethernetTypes, ...selectedTypes.filter((type) => !ethernetTypes.includes(type))];

  return (
    <AppLayout>
      <div className="space-y-4 p-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
              <Settings className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-foreground">{t("title")}</h1>
              <p className="text-sm text-muted-foreground">
                {t("subtitle")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading || saving || hasChanges}>
              <RefreshCw className={cn("h-4 w-4 mr-1.5", loading && "animate-spin")} />
              {tc("refresh")}
            </Button>
            {hasWrite && hasChanges && (
              <Button variant="outline" size="sm" onClick={handleReset} disabled={formLocked}>
                {t("reset")}
              </Button>
            )}
            {hasWrite && (
              <Button size="sm" onClick={handleSave} disabled={formLocked || !hasChanges}>
                {saving ? (
                  <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />
                ) : (
                  <Save className="h-4 w-4 mr-1.5" />
                )}
                {saving ? tc("saving") : tc("saveChanges")}
              </Button>
            )}
          </div>
        </div>

        {/* Alerts */}
        {successMessage && (
          <div className="bg-green-500/10 border border-green-500/20 rounded-md px-3 py-2 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-green-500" />
            <p className="text-sm text-green-600 dark:text-green-400">{successMessage}</p>
          </div>
        )}
        <FormErrorLine message={error} />
        {hasChanges && (
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-md px-3 py-2 flex items-center gap-2">
            <Info className="h-4 w-4 text-amber-500" />
            <p className="text-sm text-amber-600 dark:text-amber-400">
              {t("unsavedChanges")}
            </p>
          </div>
        )}

        {/* Main Content - 2 Column Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Left Column */}
          <div className="space-y-4">
            <Card id="icmp-settings">
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm font-semibold">{t("icmp.title")}</CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-3 pt-0">
                {toggleRow("all_ping", "all-ping", t("icmp.allPing"))}
                {toggleRow("broadcast_ping", "broadcast-ping", t("icmp.broadcastPing"))}
                {toggleRow("directed_broadcast", "directed-broadcast", t("icmp.directedBroadcast"))}
              </CardContent>
            </Card>

            <Card id="source-routing">
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm font-semibold">{t("sourceRouting.title")}</CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-3 pt-0">
                {toggleRow("ip_src_route", "ipv4-source-routing", t("sourceRouting.ipv4"))}
                {toggleRow("ipv6_src_route", "ipv6-source-routing", t("sourceRouting.ipv6"))}
              </CardContent>
            </Card>

            <Card id="icmp-redirects">
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm font-semibold">{t("redirects.title")}</CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-3 pt-0">
                {toggleRow("receive_redirects", "receive-redirects-ipv4", t("redirects.receiveIpv4"))}
                {toggleRow("ipv6_receive_redirects", "receive-redirects-ipv6", t("redirects.receiveIpv6"))}
                {toggleRow("send_redirects", "send-redirects", t("redirects.send"))}
              </CardContent>
            </Card>

            <Card id="security-options">
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm font-semibold">{t("security.title")}</CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-3 pt-0">
                {toggleRow("log_martians", "log-martians", t("security.logMartians"))}
                {toggleRow("source_validation", "source-validation", t("security.sourceValidation"))}
                {toggleRow("ipv6_source_validation", "ipv6-source-validation", t("security.ipv6SourceValidation"))}
                {toggleRow("syn_cookies", "syn-cookies", t("security.synCookies"))}
                {toggleRow("twa_hazards_protection", "twa-hazards", t("security.twaHazards"))}
              </CardContent>
            </Card>

            <Card id="dns-resolver">
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm font-semibold">{t("dns.title")}</CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-3 pt-0">
                <SettingRow fieldId="resolver-cache" label={t("dns.resolverCache")}>
                  {(id) => (
                    <Checkbox
                      id={id}
                      disabled={formLocked}
                      checked={draft.resolver_cache}
                      onCheckedChange={(checked) => update((next) => (next.resolver_cache = checked === true))}
                    />
                  )}
                </SettingRow>
                <SettingRow fieldId="resolver-interval" label={t("dns.resolverInterval")}>
                  {(id) => (
                    <Input
                      id={id}
                      disabled={formLocked}
                      inputMode="numeric"
                      placeholder={tc("rangePlaceholder", { min: features.resolver_interval.min, max: features.resolver_interval.max })}
                      value={draft.resolver_interval}
                      onChange={(e) => update((next) => (next.resolver_interval = e.target.value))}
                      className="h-8 text-xs"
                    />
                  )}
                </SettingRow>
              </CardContent>
            </Card>
          </div>

          {/* Right Column */}
          <div className="space-y-4">
            <Card id="state-policies">
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm font-semibold">{t("statePolicies.title")}</CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-3 pt-0 space-y-4">
                {STATES.map((state, index) => stateBlock(state, index === 0))}
                {showOffload && (
                  <div id="offload-target" className="pt-2 border-t border-border/50 scroll-mt-24">
                    <Label htmlFor="offload-target-control" className="text-xs text-muted-foreground">{t("statePolicies.offloadTarget")}</Label>
                    <NamedListSelect
                      id="offload-target-control"
                      value={draft.offload_target}
                      names={flowtableNames}
                      onValueChange={(name) => update((next) => (next.offload_target = name))}
                      disabled={formLocked}
                      noneLabel={tc("notSet")}
                    />
                    <FormErrorLine message={flowtablesError} />
                  </div>
                )}
              </CardContent>
            </Card>

            {showBridgedTraffic && (
              <Card id="bridged-traffic">
                <CardHeader className="py-3 px-4">
                  <CardTitle className="text-sm font-semibold">{t("bridged.title")}</CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-3 pt-0">
                  <SettingRow fieldId="bridged-ipv4" label={t("bridged.ipv4")}>
                    {(id) => (
                      <Checkbox
                        id={id}
                        disabled={formLocked}
                        checked={draft.bridged_ipv4}
                        onCheckedChange={(checked) => update((next) => (next.bridged_ipv4 = checked === true))}
                      />
                    )}
                  </SettingRow>
                  <SettingRow fieldId="bridged-ipv6" label={t("bridged.ipv6")}>
                    {(id) => (
                      <Checkbox
                        id={id}
                        disabled={formLocked}
                        checked={draft.bridged_ipv6}
                        onCheckedChange={(checked) => update((next) => (next.bridged_ipv6 = checked === true))}
                      />
                    )}
                  </SettingRow>
                  <div id="bridged-accept-invalid" className="py-2 scroll-mt-24">
                    <p id="bridged-accept-invalid-label" className="text-sm font-medium">{t("bridged.acceptInvalid")}</p>
                    <div role="group" aria-labelledby="bridged-accept-invalid-label" className="grid grid-cols-3 gap-2 mt-2">
                      {listedTypes.map((type) => (
                        <div key={type} className="flex items-center gap-1.5">
                          <Checkbox
                            disabled={formLocked}
                            id={`ethernet-type-${type}`}
                            checked={selectedTypes.includes(type)}
                            onCheckedChange={(checked) =>
                              update((next) => {
                                const rest = next.bridged_ethernet_types.filter((item) => item !== type);
                                next.bridged_ethernet_types = checked === true ? [...rest, type] : rest;
                              })
                            }
                          />
                          <Label htmlFor={`ethernet-type-${type}`} className="text-xs font-mono">{type}</Label>
                        </div>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {showGeoip && (
              <Card id="geoip">
                <CardHeader className="py-3 px-4">
                  <CardTitle className="text-sm font-semibold">{t("geoip.title")}</CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-3 pt-0">
                  <SettingRow fieldId="geoip-provider" label={t("geoip.provider")}>
                    {(id) => (
                      <NamedListSelect
                        id={id}
                        value={draft.geoip.provider}
                        names={features.geoip.providers}
                        onValueChange={(provider) => update((next) => (next.geoip.provider = provider))}
                        disabled={formLocked}
                        noneLabel={t("options.notSetDefault")}
                      />
                    )}
                  </SettingRow>
                  <SettingRow fieldId="geoip-account-id" label={t("geoip.accountId")}>
                    {(id) => (
                      <Input
                        id={id}
                        disabled={formLocked}
                        value={draft.geoip.maxmind_account_id}
                        onChange={(e) => update((next) => (next.geoip.maxmind_account_id = e.target.value))}
                        className="h-8 text-xs"
                      />
                    )}
                  </SettingRow>
                  <SettingRow fieldId="geoip-license-key" label={t("geoip.licenseKey")}>
                    {(id) => (
                      <SecretInput
                        id={id}
                        disabled={formLocked}
                        value={draft.geoip.maxmind_license_key}
                        onChange={(e) => update((next) => (next.geoip.maxmind_license_key = e.target.value))}
                        className="h-8 text-xs"
                      />
                    )}
                  </SettingRow>
                  <SettingRow fieldId="geoip-lite" label={t("geoip.lite")}>
                    {(id) => (
                      <Checkbox
                        id={id}
                        disabled={formLocked}
                        checked={draft.geoip.maxmind_lite}
                        onCheckedChange={(checked) => update((next) => (next.geoip.maxmind_lite = checked === true))}
                      />
                    )}
                  </SettingRow>
                  <SettingRow fieldId="geoip-source-address" label={tc("sourceAddress")}>
                    {(id) => (
                      <Input
                        id={id}
                        disabled={formLocked}
                        value={draft.geoip.source_address}
                        onChange={(e) => update((next) => (next.geoip.source_address = e.target.value))}
                        className="h-8 text-xs font-mono"
                      />
                    )}
                  </SettingRow>
                  <SettingRow fieldId="geoip-vrf" label={tc("vrf")}>
                    {(id) => (
                      <VrfSelect
                        id={id}
                        value={draft.geoip.vrf}
                        onValueChange={(vrf) => update((next) => (next.geoip.vrf = vrf))}
                        disabled={formLocked}
                        noneLabel={tc("none")}
                      />
                    )}
                  </SettingRow>
                </CardContent>
              </Card>
            )}

            {showTimeouts && (
              <Card id="connection-timeouts">
                <CardHeader className="py-3 px-4">
                  <CardTitle className="text-sm font-semibold">{t("timeouts.title")}</CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-3 pt-0 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    {timeoutInput("icmp")}
                    {timeoutInput("other")}
                  </div>
                  <div role="group" aria-labelledby="timeouts-tcp-label" className="pt-2 border-t border-border/50">
                    <p id="timeouts-tcp-label" className="text-xs font-medium text-muted-foreground mb-2">{t("timeouts.tcp")}</p>
                    <div className="grid grid-cols-4 gap-2">{TCP_TIMEOUT_KEYS.map(timeoutInput)}</div>
                  </div>
                  <div role="group" aria-labelledby="timeouts-udp-label" className="pt-2 border-t border-border/50">
                    <p id="timeouts-udp-label" className="text-xs font-medium text-muted-foreground mb-2">{t("timeouts.udp")}</p>
                    <div className="grid grid-cols-2 gap-2">{UDP_TIMEOUT_KEYS.map(timeoutInput)}</div>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}

function FirewallGlobalOptionsPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.FIREWALL_GLOBAL_OPTIONS} page={navTitle("Global Options")}>
      {({ hasWrite }) => <FirewallGlobalOptionsScreen hasWrite={hasWrite} />}
    </ReadGate>
  );
}

export default function FirewallGlobalOptionsPage() {
  return (
    <Suspense>
      <FirewallGlobalOptionsPageInner />
    </Suspense>
  );
}
