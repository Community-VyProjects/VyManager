"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { SelectField, ValueChecks } from "@/components/network/ValueFieldControls";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Separator } from "@/components/ui/separator";
import { VrfSelect } from "@/components/ui/vrf-select";
import { lbService, type LBCapabilities, type LBReverseProxy } from "@/lib/api/load-balancing";
import {
  HAPROXY_TIMEOUTS, haproxyGlobalsDraft, haproxyGlobalsIssue, type HaproxyGlobalsDraft,
} from "@/lib/api/load-balancing-save-ops";
import { LoggingEditor, TimeoutField, useHaproxyIssueText } from "./HAProxyFields";

interface Props extends FormDialogHandlers {
  proxy: LBReverseProxy;
  capabilities: LBCapabilities;
}

export function HAProxyGlobalsModal({ proxy, capabilities, ...dialog }: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const { defaults, features, ranges, values } = capabilities;
  const [form, setForm] = useState<HaproxyGlobalsDraft>(() => haproxyGlobalsDraft(proxy));
  const { saving, error, save } = useFormSave(dialog, useHaproxyIssueText());

  const set = <K extends keyof HaproxyGlobalsDraft>(key: K, value: HaproxyGlobalsDraft[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <FormDialog
      className="sm:max-w-2xl"
      onOpenChange={dialog.onOpenChange}
      title={t("globals.title")}
      description={t("globals.description")}
      submitLabel={tc("saveChanges")}
      saving={saving}
      error={error}
      onSubmit={() => save(haproxyGlobalsIssue(proxy, form, capabilities), () => lbService.saveProxyGlobals(proxy, form, capabilities))}
    >
      <div className="grid grid-cols-2 gap-4">
        <NumberField
          id="haproxy-globals-max-connections"
          label={t("globals.maxConnections")}
          value={form.max_connections}
          onChange={(value) => set("max_connections", value)}
          range={ranges.rp_max_connections}
        />
        <div className="space-y-2">
          <Label htmlFor="haproxy-globals-vrf">{tc("vrf")}</Label>
          <VrfSelect
            id="haproxy-globals-vrf"
            value={form.vrf}
            onValueChange={(vrf) => set("vrf", vrf)}
            noneLabel={tc("default")}
            disabled={saving}
          />
        </div>
        <SelectField
          id="haproxy-globals-tls"
          label={t("globals.tlsVersionMin")}
          value={form.tls_version_min}
          names={values.tls_versions}
          onChange={(version) => set("tls_version_min", version)}
          noneLabel={tc("defaultPlaceholder", { value: defaults.rp_tls_version_min })}
          disabled={saving}
        />
      </div>

      <ValueChecks
        id="haproxy-globals-ciphers"
        label={t("globals.ciphers")}
        values={values.ssl_bind_ciphers}
        selected={form.ssl_bind_ciphers}
        onChange={(ciphers) => set("ssl_bind_ciphers", ciphers)}
        disabled={saving}
      />

      {features.global_timeout.supported && (
        <>
          <Separator />
          <div className="grid grid-cols-2 gap-4">
            {HAPROXY_TIMEOUTS.map((timeout) => (
              <TimeoutField
                key={timeout}
                id={`haproxy-globals-timeout-${timeout}`}
                timeout={timeout}
                value={form[`timeout_${timeout}`]}
                onChange={(value) => set(`timeout_${timeout}`, value)}
                capabilities={capabilities}
              />
            ))}
          </div>
        </>
      )}

      <Separator />

      <LoggingEditor
        id="haproxy-globals-logging"
        value={form.logging}
        onChange={(logging) => set("logging", logging)}
        capabilities={capabilities}
        disabled={saving}
      />
    </FormDialog>
  );
}
