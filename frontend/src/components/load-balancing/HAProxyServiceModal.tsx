"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CheckField } from "@/components/network/EthernetSubInterfaceFields";
import { SelectField, ValueChecks } from "@/components/network/ValueFieldControls";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NumberField } from "@/components/ui/number-field";
import { Separator } from "@/components/ui/separator";
import { usePickLists } from "@/hooks/usePickLists";
import { lbService, type LBCapabilities, type LBReverseProxy, type LBService } from "@/lib/api/load-balancing";
import {
  acceptingAddresses, haproxyServiceDraft, haproxyServiceIssue, isHttpMode, listenAddressChoices, withListenAddresses,
  type HaproxyServiceDraft,
} from "@/lib/api/load-balancing-save-ops";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import { canonicalAddress } from "@/lib/validators/ip-address";
import { HeadersEditor, LoggingEditor, TimeoutField, useHaproxyIssueText } from "./HAProxyFields";
import { FoldedSection } from "./FoldedSection";

const PICKS = ["pki"] as const;

/** Text in each chip list's add box; a save merges it into its list. */
interface PendingValues {
  address: string;
  mime: string;
}

const NO_PENDING: PendingValues = { address: "", mime: "" };

interface Props extends FormDialogHandlers {
  /** Null adds one. */
  service: LBService | null;
  proxy: LBReverseProxy;
  /** The router's own addresses (`config.local_addresses`), suggested as listen addresses. */
  localAddresses: string[];
  capabilities: LBCapabilities;
}

export function HAProxyServiceModal({ service, proxy, localAddresses, capabilities, ...dialog }: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const isEdit = service !== null;
  const { defaults, features, ranges, values } = capabilities;
  const [form, setForm] = useState<HaproxyServiceDraft>(() => haproxyServiceDraft(service));
  const [pending, setPending] = useState<PendingValues>(NO_PENDING);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const { saving, error, clearError, save } = useFormSave(dialog, useHaproxyIssueText());
  const { lists, error: picksError } = usePickLists(PICKS);

  const set = <K extends keyof HaproxyServiceDraft>(key: K, value: HaproxyServiceDraft[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  /** A list edit (chip added or removed, add-box text typed) clears the last save error. */
  const editList = listEditor(clearError);

  const http = isHttpMode(form.mode, capabilities);
  // A stored backend that is gone stays listed, so it can be unticked.
  const backends = [
    ...proxy.backends,
    ...(service?.backends ?? []).filter((name) => !proxy.backends.some((backend) => backend.name === name)).map((name) => ({ name, mode: null })),
  ];

  const handleSave = () => {
    // A value typed but not added with + is saved too, not dropped.
    const saved: HaproxyServiceDraft = {
      ...form,
      listen_addresses: withPendingValue(form.listen_addresses, pending.address, canonicalAddress),
      http_compression_mime_types: withPendingValue(form.http_compression_mime_types, pending.mime),
    };
    setForm(saved);
    setPending(NO_PENDING);
    const issue = haproxyServiceIssue(service, saved, proxy.backends, proxy.services, capabilities);
    // The value at fault may be in the folded part.
    if (issue) setAdvancedOpen(true);
    return save(issue, () => lbService.saveService(service, saved, capabilities));
  };

  return (
    <FormDialog
      className="sm:max-w-2xl"
      onOpenChange={dialog.onOpenChange}
      title={isEdit ? t("serviceModal.editTitle") : t("content.addService")}
      description={t("serviceModal.description")}
      submitLabel={isEdit ? tc("saveChanges") : t("serviceModal.create")}
      saving={saving}
      error={error}
      loadError={picksError}
      onSubmit={handleSave}
    >
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="haproxy-service-name">{tc("name")} <span className="text-destructive">*</span></Label>
          <Input
            id="haproxy-service-name"
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="https-frontend"
            disabled={isEdit || saving}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="haproxy-service-description">{tc("description")}</Label>
          <Input
            id="haproxy-service-description"
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder={tc("optionalDescription")}
          />
        </div>
        <SelectField
          id="haproxy-service-mode"
          label={t("mode")}
          value={form.mode}
          names={values.proxy_modes}
          onChange={(mode) => set("mode", mode)}
          noneLabel={tc("defaultPlaceholder", { value: defaults.rp_mode })}
          disabled={saving}
        />
        <NumberField
          id="haproxy-service-port"
          label={tc("port")}
          required
          value={form.port}
          onChange={(port) => set("port", port)}
          range={ranges.rp_service_port}
        />
      </div>

      <MultiValueInput
        id="haproxy-service-listen-address"
        label={t("listenAddresses")}
        values={form.listen_addresses}
        onChange={editList((addresses: string[]) => setForm((prev) => withListenAddresses(prev, addresses)))}
        draft={pending.address}
        onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, address: text })))}
        compareKey={canonicalAddress}
        suggestions={listenAddressChoices(localAddresses, form.listen_addresses)}
        placeholder={form.listen_addresses.length === 0 ? t("allAddresses") : undefined}
        disabled={saving}
      />
      {features.listen_address_accept_proxy.supported && form.listen_addresses.length > 0 && (
        <ValueChecks
          id="haproxy-service-accept-proxy"
          label={t("serviceModal.acceptProxy")}
          values={form.listen_addresses}
          selected={acceptingAddresses(form)}
          onChange={(addresses) => set("accept_proxy", addresses)}
          disabled={saving}
        />
      )}

      <div className="space-y-2" role="group" aria-labelledby="haproxy-service-backends">
        <p id="haproxy-service-backends" className="text-sm font-medium leading-none">{t("backends")}</p>
        {backends.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("content.noBackends")}</p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {backends.map((backend) => (
              <label key={backend.name} className="flex items-center gap-2 text-sm cursor-pointer rounded-md border border-border p-2 hover:bg-accent/50">
                <Checkbox
                  checked={form.backends.includes(backend.name)}
                  disabled={saving}
                  onCheckedChange={(on) =>
                    set("backends", on === true ? [...form.backends, backend.name] : form.backends.filter((name) => name !== backend.name))}
                />
                <span>{backend.name}</span>
                {backend.mode && <Badge variant="outline" className="text-xs ml-auto">{backend.mode}</Badge>}
              </label>
            ))}
          </div>
        )}
      </div>

      <Separator />

      <ValueChecks
        id="haproxy-service-certificates"
        label={t("sslCertificates")}
        values={lists.pki.unlockedCertificates}
        selected={form.ssl_certificates}
        onChange={(certificates) => set("ssl_certificates", certificates)}
        disabled={saving}
        emptyText={lists.pki.loaded ? t("noCertificates") : undefined}
      />
      <CheckField
        id="haproxy-service-redirect"
        label={t("redirectHttpToHttps")}
        checked={form.redirect_http_to_https}
        onChange={(on) => set("redirect_http_to_https", on)}
        disabled={saving}
      />

      <Separator />

      <FoldedSection title={t("advancedOptions")} open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <div className="grid grid-cols-2 gap-4">
          <NumberField
            id="haproxy-service-inspect-delay"
            label={t("serviceModal.inspectDelay")}
            value={form.inspect_delay}
            onChange={(delay) => set("inspect_delay", delay)}
            range={ranges.rp_inspect_delay}
          />
          {features.service_timeout.supported && (
            <TimeoutField
              id="haproxy-service-timeout-client"
              timeout="client"
              value={form.timeout_client}
              onChange={(value) => set("timeout_client", value)}
              capabilities={capabilities}
              inherited={proxy.timeout}
            />
          )}
        </div>
        {http && features.http_compression.supported && (
          <>
            <SelectField
              id="haproxy-service-compression"
              label={t("serviceModal.compressionAlgorithm")}
              value={form.http_compression_algorithm}
              names={values.compression_algorithms}
              onChange={(algorithm) => set("http_compression_algorithm", algorithm)}
              noneLabel={tc("none")}
              disabled={saving}
            />
            <MultiValueInput
              id="haproxy-service-mime-type"
              label={t("serviceModal.mimeTypes")}
              values={form.http_compression_mime_types}
              onChange={editList((types: string[]) => set("http_compression_mime_types", types))}
              draft={pending.mime}
              onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, mime: text })))}
              placeholder="text/html"
              disabled={saving}
            />
          </>
        )}
        {http && (
          <HeadersEditor id="haproxy-service-headers" value={form.headers} onChange={(headers) => set("headers", headers)} disabled={saving} />
        )}
        <LoggingEditor
          id="haproxy-service-logging"
          value={form.logging}
          onChange={(logging) => set("logging", logging)}
          capabilities={capabilities}
          disabled={saving}
        />
      </FoldedSection>
    </FormDialog>
  );
}
