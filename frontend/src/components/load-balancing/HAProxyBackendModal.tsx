"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CheckField } from "@/components/network/EthernetSubInterfaceFields";
import { SelectField } from "@/components/network/ValueFieldControls";
import { Button } from "@/components/ui/button";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Separator } from "@/components/ui/separator";
import { Plus, Trash2 } from "lucide-react";
import { usePickLists } from "@/hooks/usePickLists";
import { lbService, type LBBackend, type LBCapabilities, type LBReverseProxy } from "@/lib/api/load-balancing";
import {
  emptyServerDraft, HAPROXY_BACKEND_TIMEOUTS, HTTP_CHECK, haproxyBackendDraft, haproxyBackendIssue, healthCheckNames, isHttpMode, shownHealthCheck,
  type HaproxyBackendDraft, type HaproxyBackendSsl, type HaproxyExpect, type HaproxyProxyVersion, type HaproxyServerDraft,
} from "@/lib/api/load-balancing-save-ops";
import { replaceAt } from "@/lib/replace-at";
import { HeadersEditor, LoggingEditor, TimeoutField, useHaproxyIssueText } from "./HAProxyFields";
import { FoldedSection } from "./FoldedSection";

const PICKS = ["pki"] as const;
const PROXY_VERSIONS: HaproxyProxyVersion[] = ["v1", "v2"];
const EXPECT_KINDS: HaproxyExpect[] = ["status", "string"];
const SSL_KINDS: HaproxyBackendSsl[] = ["no-verify", "ca-certificate"];

interface Props extends FormDialogHandlers {
  /** Null adds one. */
  backend: LBBackend | null;
  proxy: LBReverseProxy;
  capabilities: LBCapabilities;
}

export function HAProxyBackendModal({ backend, proxy, capabilities, ...dialog }: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const isEdit = backend !== null;
  const { defaults, features, ranges, values } = capabilities;
  const [form, setForm] = useState<HaproxyBackendDraft>(() => haproxyBackendDraft(backend));
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const { saving, error, save } = useFormSave(dialog, useHaproxyIssueText());
  const { lists, error: picksError } = usePickLists(PICKS);

  const set = <K extends keyof HaproxyBackendDraft>(key: K, value: HaproxyBackendDraft[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const setServer = (index: number, change: Partial<HaproxyServerDraft>) =>
    setForm((prev) => ({ ...prev, servers: replaceAt(prev.servers, index, change) }));

  const http = isHttpMode(form.mode, capabilities);
  const healthCheck = shownHealthCheck(backend, form, capabilities);

  const handleSave = () => {
    const issue = haproxyBackendIssue(backend, form, proxy, capabilities);
    // The value at fault may be in the folded part.
    if (issue) setAdvancedOpen(true);
    return save(issue, () => lbService.saveBackend(backend, form, capabilities));
  };

  return (
    <FormDialog
      className="sm:max-w-2xl"
      onOpenChange={dialog.onOpenChange}
      title={isEdit ? t("backendModal.editTitle") : t("content.addBackend")}
      description={t("backendModal.description")}
      submitLabel={isEdit ? tc("saveChanges") : t("backendModal.create")}
      saving={saving}
      error={error}
      loadError={picksError}
      onSubmit={handleSave}
    >
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="haproxy-backend-name">{tc("name")} <span className="text-destructive">*</span></Label>
          <Input
            id="haproxy-backend-name"
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="web-backends"
            disabled={isEdit || saving}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="haproxy-backend-description">{tc("description")}</Label>
          <Input
            id="haproxy-backend-description"
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder={tc("optionalDescription")}
          />
        </div>
        <SelectField
          id="haproxy-backend-mode"
          label={t("mode")}
          value={form.mode}
          names={values.proxy_modes}
          onChange={(mode) => set("mode", mode)}
          noneLabel={tc("defaultPlaceholder", { value: defaults.rp_mode })}
          disabled={saving}
        />
        <SelectField
          id="haproxy-backend-balance"
          label={t("balanceAlgorithm")}
          value={form.balance}
          names={values.balance_algorithms}
          onChange={(balance) => set("balance", balance)}
          noneLabel={tc("defaultPlaceholder", { value: defaults.rp_balance })}
          disabled={saving}
        />
      </div>

      <Separator />

      <div className="space-y-3" role="group" aria-labelledby="haproxy-backend-servers">
        <div className="flex items-center justify-between">
          <p id="haproxy-backend-servers" className="text-sm font-semibold">{t("servers")}</p>
          <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => set("servers", [...form.servers, emptyServerDraft()])}>
            <Plus className="h-3.5 w-3.5 mr-1" /> {tc("addServer")}
          </Button>
        </div>

        {form.servers.map((server, index) => (
          <div key={index} className="rounded-lg border border-border bg-muted/30 p-3 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">{t("rows.server", { n: index + 1 })}</span>
              <Button
                type="button" variant="ghost" size="sm"
                className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                disabled={saving}
                onClick={() => set("servers", form.servers.filter((_, i) => i !== index))}
                aria-label={tc("removeValue", { value: server.name || t("rows.server", { n: index + 1 }) })}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-2">
                <Label htmlFor={`haproxy-server-name-${index}`}>{tc("name")} <span className="text-destructive">*</span></Label>
                <Input
                  id={`haproxy-server-name-${index}`}
                  value={server.name}
                  onChange={(e) => setServer(index, { name: e.target.value })}
                  placeholder="web1"
                  disabled={server.stored || saving}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`haproxy-server-address-${index}`}>{t("address")} <span className="text-destructive">*</span></Label>
                <Input
                  id={`haproxy-server-address-${index}`}
                  value={server.address}
                  onChange={(e) => setServer(index, { address: e.target.value })}
                  placeholder="10.0.0.10"
                />
              </div>
              <NumberField
                id={`haproxy-server-port-${index}`}
                label={tc("port")}
                required
                value={server.port}
                onChange={(port) => setServer(index, { port })}
                range={ranges.rp_server_port}
              />
              <SelectField
                id={`haproxy-server-proxy-${index}`}
                label={t("sendProxy")}
                value={server.proxy}
                names={PROXY_VERSIONS}
                onChange={(proxy) => setServer(index, { proxy: proxy as HaproxyProxyVersion })}
                noneLabel={tc("none")}
                disabled={saving}
              />
              {features.server_check_port.supported && server.check && (
                <NumberField
                  id={`haproxy-server-check-port-${index}`}
                  label={t("checkPort")}
                  value={server.check_port}
                  onChange={(check_port) => setServer(index, { check_port })}
                  range={ranges.rp_server_check_port}
                />
              )}
            </div>

            <div className="flex flex-wrap gap-4">
              <CheckField
                id={`haproxy-server-check-${index}`}
                label={t("healthCheck")}
                checked={server.check}
                onChange={(check) => setServer(index, { check })}
                disabled={saving}
              />
              <CheckField
                id={`haproxy-server-backup-${index}`}
                label={t("backup")}
                checked={server.backup}
                onChange={(backup) => setServer(index, { backup })}
                disabled={saving}
              />
            </div>
          </div>
        ))}
      </div>

      <Separator />

      <div className="grid grid-cols-2 gap-4">
        <SelectField
          id="haproxy-backend-health-check"
          label={t("backendModal.healthCheckType")}
          value={healthCheck}
          names={healthCheckNames(form.mode, capabilities)}
          labels={{ [HTTP_CHECK]: t("httpCheck") }}
          onChange={(check) => set("health_check", check)}
          noneLabel={tc("none")}
          disabled={saving}
        />
        {healthCheck === HTTP_CHECK && (
          <>
            <SelectField
              id="haproxy-backend-check-method"
              label={t("backendModal.method")}
              value={form.check_method}
              names={values.http_check_methods}
              onChange={(method) => set("check_method", method)}
              noneLabel={tc("default")}
              disabled={saving}
            />
            <div className="space-y-2">
              <Label htmlFor="haproxy-backend-check-uri">URI</Label>
              <Input
                id="haproxy-backend-check-uri"
                value={form.check_uri}
                onChange={(e) => set("check_uri", e.target.value)}
                placeholder="/health"
              />
            </div>
            <SelectField
              id="haproxy-backend-expect"
              label={t("backendModal.expect")}
              value={form.expect}
              names={EXPECT_KINDS}
              labels={{ status: t("backendModal.expectStatus"), string: t("backendModal.expectString") }}
              onChange={(expect) => set("expect", expect as HaproxyExpect)}
              noneLabel={tc("default")}
              disabled={saving}
            />
            {form.expect === "status" && (
              <NumberField
                id="haproxy-backend-expect-status"
                label={t("backendModal.expectStatus")}
                required
                value={form.expect_status}
                onChange={(status) => set("expect_status", status)}
                range={ranges.rp_expect_status}
              />
            )}
            {form.expect === "string" && (
              <div className="space-y-2">
                <Label htmlFor="haproxy-backend-expect-string">{t("backendModal.expectString")} <span className="text-destructive">*</span></Label>
                <Input
                  id="haproxy-backend-expect-string"
                  value={form.expect_string}
                  onChange={(e) => set("expect_string", e.target.value)}
                />
              </div>
            )}
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <SelectField
          id="haproxy-backend-ssl"
          label={t("backendModal.sslTlsBackend")}
          value={form.ssl}
          names={SSL_KINDS}
          labels={{ "no-verify": t("backendModal.sslNoVerify"), "ca-certificate": t("backendModal.sslVerifyCa") }}
          onChange={(ssl) => set("ssl", ssl as HaproxyBackendSsl)}
          noneLabel={tc("none")}
          disabled={saving}
        />
        {form.ssl === "ca-certificate" && (
          <SelectField
            id="haproxy-backend-ca"
            label={t("caCertificate")}
            required
            value={form.ca_certificate}
            names={lists.pki.cas}
            onChange={(ca) => set("ca_certificate", ca)}
            noneLabel={tc("notSet")}
            disabled={saving}
          />
        )}
      </div>

      <Separator />

      <FoldedSection title={t("advancedOptions")} open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <div className="grid grid-cols-2 gap-4">
          {HAPROXY_BACKEND_TIMEOUTS
            .filter((timeout) => timeout !== "tunnel" || features.backend_tunnel_timeout.supported)
            .map((timeout) => (
              <TimeoutField
                key={timeout}
                id={`haproxy-backend-timeout-${timeout}`}
                timeout={timeout}
                value={form[`timeout_${timeout}`]}
                onChange={(value) => set(`timeout_${timeout}`, value)}
                capabilities={capabilities}
                inherited={proxy.timeout}
              />
            ))}
        </div>
        {http && features.http_server_close.supported && (
          <CheckField
            id="haproxy-backend-server-close"
            label={t("backendModal.serverClose")}
            checked={form.http_server_close}
            onChange={(on) => set("http_server_close", on)}
            disabled={saving}
          />
        )}
        {http && (
          <HeadersEditor id="haproxy-backend-headers" value={form.headers} onChange={(headers) => set("headers", headers)} disabled={saving} />
        )}
        <LoggingEditor
          id="haproxy-backend-logging"
          value={form.logging}
          onChange={(logging) => set("logging", logging)}
          capabilities={capabilities}
          disabled={saving}
        />
      </FoldedSection>
    </FormDialog>
  );
}
