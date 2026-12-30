"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Plus, X } from "lucide-react";
import {
  dhcpServerService,
  type DdnsCapabilities,
  type DdnsWriteService,
  type DHCPDdnsConfig,
  type DHCPDdnsDomain,
  type DdnsForm,
  type DdnsTsigKeyForm,
  type DdnsProblem,
} from "@/lib/api/dhcp-server";
import type { SaveIssue } from "@/lib/save-issue";
import { caughtMessage } from "@/lib/api-error";
import { hasLoadedKey, isSecretMaskProblem } from "@/lib/save-ops";
import { firstFreeId } from "@/lib/validators/number-range";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { ddnsValueProblem, type DdnsValueProblem } from "./dhcp-ddns";
import { useCatalogProblemText } from "./useCatalogProblemText";

interface DHCPDdnsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  ddns: DHCPDdnsConfig;
  capabilities: DdnsCapabilities;
  /** The global DHCP server unless a VRF passes its own, with its title. */
  service?: DdnsWriteService;
  title?: string;
}

/** The form for the stored config; secrets load blank, which keeps the configured one. */
const ddnsForm = (ddns: DHCPDdnsConfig): DdnsForm => ({
  present: ddns.present,
  send_updates: ddns.send_updates ?? "",
  conflict_resolution: ddns.conflict_resolution ?? "",
  override_client_update: ddns.override_client_update ?? "",
  override_no_update: ddns.override_no_update ?? "",
  update_on_renew: ddns.update_on_renew ?? "",
  replace_client_name: ddns.replace_client_name ?? "",
  ttl_percent: ddns.ttl_percent ?? "",
  generated_prefix: ddns.generated_prefix ?? "",
  qualifying_suffix: ddns.qualifying_suffix ?? "",
  hostname_char_replacement: ddns.hostname_char_replacement ?? "",
  hostname_char_set: ddns.hostname_char_set ?? "",
  tsig_keys: ddns.tsig_keys.map((k) => ({ ...k, secret: "", loaded_name: k.name })),
  forward_domains: ddns.forward_domains.map((d) => ({
    ...d,
    dns_servers: d.dns_servers.map((s) => ({ ...s })),
  })),
  reverse_domains: ddns.reverse_domains.map((d) => ({
    ...d,
    dns_servers: d.dns_servers.map((s) => ({ ...s })),
  })),
});

export function DHCPDdnsModal({
  open,
  onOpenChange,
  onSuccess,
  ddns: current,
  capabilities,
  service = dhcpServerService,
  title,
}: DHCPDdnsModalProps) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  const optionText = useCatalogProblemText();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The page remounts this dialog on every open, so the form starts from the stored config. The save
  // is a diff against that: a reload that lands meanwhile does not turn its changes into this form's.
  const [ddns] = useState(current);
  const [form, setForm] = useState<DdnsForm>(() => ddnsForm(ddns));
  const leaf = capabilities.fields.dynamic_dns_update_leaf?.supported ?? false;
  const keaCaps = capabilities.fields.dynamic_dns_update_kea;
  const kea = keaCaps?.supported ?? false;
  const toggleValues = keaCaps?.toggle_values || [];
  const replaceClientNameValues = keaCaps?.replace_client_name_values || [];
  const problemText = ({ problem, params }: SaveIssue<DdnsProblem>) => {
    if (isSecretMaskProblem(problem)) {
      return tc("rowError", { name: params.name, error: tc(problem, { field: t("ddns.tsigSecret") }) });
    }
    const rangeError = (field: string) => tc("rangeError", { field, min: params.min, max: params.max });
    const serverError = (field: string) => {
      const error = rangeError(field);
      const row = params.server === undefined ? error : tc("rowError", { name: `${t("ddns.dnsServerId")} ${params.server}`, error });
      return tc("rowError", { name: params.name, error: row });
    };
    switch (problem) {
      case "ttlPercentRange":
        return rangeError(t("catalog.labels.ttl-percent"));
      case "dnsServerIdRange":
        return serverError(t("ddns.dnsServerId"));
      case "dnsServerPortRange":
        return serverError(tc("port"));
      default:
        return t(`ddns.errors.${problem}`);
    }
  };
  const algorithms = keaCaps?.tsig_algorithms || [];
  const keyNames = Array.from(new Set(form.tsig_keys.map((k) => k.name.trim()).filter(Boolean)));

  const addKey = () => {
    setForm((prev) => ({
      ...prev,
      present: true,
      tsig_keys: [...prev.tsig_keys, { name: "", algorithm: "", secret: "", loaded_name: null }],
    }));
  };

  const updateKey = (index: number, patch: Partial<DdnsTsigKeyForm>) => {
    setForm((prev) => ({
      ...prev,
      tsig_keys: prev.tsig_keys.map((k, i) => (i === index ? { ...k, ...patch } : k)),
    }));
  };

  const addDomain = (kind: "forward_domains" | "reverse_domains") => {
    setForm((prev) => ({
      ...prev,
      present: true,
      [kind]: [...prev[kind], { name: "", key_name: "", dns_servers: [] }],
    }));
  };

  const updateDomain = (
    kind: "forward_domains" | "reverse_domains",
    index: number,
    patch: Partial<DHCPDdnsDomain>
  ) => {
    setForm((prev) => ({
      ...prev,
      [kind]: prev[kind].map((d, i) => (i === index ? { ...d, ...patch } : d)),
    }));
  };

  const addServer = (kind: "forward_domains" | "reverse_domains", index: number) => {
    const idRange = capabilities.ranges.ddns_dns_server_id;
    if (!idRange) return;
    setForm((prev) => ({
      ...prev,
      [kind]: prev[kind].map((d, i) => {
        if (i !== index) return d;
        const nextId = firstFreeId(d.dns_servers.map((s) => s.id), idRange.min, idRange);
        return {
          ...d,
          dns_servers: [...d.dns_servers, { id: nextId, address: "", port: "" }],
        };
      }),
    }));
  };

  const valueText = (found: DdnsValueProblem) => {
    if (found.problem === "ddns.errors.secretInvalid") return t(found.problem, { name: found.params.name });
    return "label" in found ? t(found.problem, { field: t(found.label), value: found.params.value }) : optionText(found);
  };

  const handleSubmit = async () => {
    const badValue = ddnsValueProblem(form);
    if (badValue) {
      setError(valueText(badValue));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await service.saveDdns(ddns, form, leaf, kea, capabilities.ranges, problemText);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("ddns.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  const domainEditor = (title: string, kind: "forward_domains" | "reverse_domains") => (
    <div role="group" aria-labelledby={`ddns-${kind}-label`} className="space-y-2">
      <div className="flex items-center justify-between">
        <Label id={`ddns-${kind}-label`}>{title}</Label>
        <Button type="button" variant="outline" size="sm" onClick={() => addDomain(kind)} disabled={loading}>
          <Plus className="h-3 w-3 mr-1" />
          {tc("add")}
        </Button>
      </div>
      {form[kind].map((domain, index) => (
        <div key={`${kind}-${index}`} className="border rounded-md p-3 space-y-2">
          <div className="flex gap-2">
            <Input
              className="font-mono"
              placeholder={t("examplePlaceholder", { example: "example.com" })}
              value={domain.name}
              onChange={(e) => updateDomain(kind, index, { name: e.target.value })}
              aria-label={title}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  [kind]: prev[kind].filter((_, i) => i !== index),
                }))
              }
              disabled={loading}
              aria-label={tc("removeValue", { value: domain.name || title })}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`ddns-${kind}-${index}-key`}>{t("ddns.tsigKeyName")}</Label>
            <NamedListSelect
              id={`ddns-${kind}-${index}-key`}
              value={domain.key_name ?? ""}
              names={keyNames}
              onValueChange={(key_name) => updateDomain(kind, index, { key_name })}
              disabled={loading}
            />
          </div>
          {domain.dns_servers.map((server, sidx) => (
            <div key={sidx} className="flex gap-2">
              <Input
                className="w-16 font-mono"
                inputMode="numeric"
                aria-label={t("ddns.dnsServerId")}
                value={server.id}
                onChange={(e) => {
                  const dns_servers = domain.dns_servers.map((s, i) =>
                    i === sidx ? { ...s, id: e.target.value } : s
                  );
                  updateDomain(kind, index, { dns_servers });
                }}
              />
              <Input
                className="font-mono"
                placeholder={t("examplePlaceholder", { example: "192.0.2.53" })}
                aria-label={t("ddns.dnsServerAddress")}
                value={server.address ?? ""}
                onChange={(e) => {
                  const dns_servers = domain.dns_servers.map((s, i) =>
                    i === sidx ? { ...s, address: e.target.value } : s
                  );
                  updateDomain(kind, index, { dns_servers });
                }}
              />
              <Input
                className="w-20 font-mono"
                inputMode="numeric"
                placeholder={t("examplePlaceholder", { example: "53" })}
                aria-label={tc("port")}
                value={server.port ?? ""}
                onChange={(e) => {
                  const dns_servers = domain.dns_servers.map((s, i) =>
                    i === sidx ? { ...s, port: e.target.value } : s
                  );
                  updateDomain(kind, index, { dns_servers });
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() =>
                  updateDomain(kind, index, {
                    dns_servers: domain.dns_servers.filter((_, i) => i !== sidx),
                  })
                }
                disabled={loading}
                aria-label={tc("removeValue", { value: server.address || server.id || t("ddns.dnsServerAddress") })}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="ghost" size="sm" onClick={() => addServer(kind, index)} disabled={loading}>
            {t("ddns.addDnsServer")}
          </Button>
        </div>
      ))}
    </div>
  );

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[560px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title ?? t("ddns.title")}</DialogTitle>
          <DialogDescription>{t("ddns.description")}</DialogDescription>
        </DialogHeader>
        <fieldset disabled={loading} className="space-y-4 py-2 min-w-0">
          {leaf && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="ddns-leaf"
                checked={form.present}
                onCheckedChange={(v) => setForm((prev) => ({ ...prev, present: Boolean(v) }))}
              />
              <Label htmlFor="ddns-leaf" className="cursor-pointer">
                {t("ddns.enableUpdates")}
              </Label>
            </div>
          )}
          {kea && (
            <>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="ddns-present"
                  checked={form.present}
                  onCheckedChange={(v) => setForm((prev) => ({ ...prev, present: Boolean(v) }))}
                />
                <Label htmlFor="ddns-present" className="cursor-pointer">
                  {t("ddns.configure")}
                </Label>
              </div>
              {form.present && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        ["send_updates", t("catalog.labels.send-updates"), toggleValues],
                        ["conflict_resolution", t("catalog.labels.conflict-resolution"), toggleValues],
                        ["override_client_update", t("catalog.labels.override-client-update"), toggleValues],
                        ["override_no_update", t("catalog.labels.override-no-update"), toggleValues],
                        ["update_on_renew", t("catalog.labels.update-on-renew"), toggleValues],
                        ["replace_client_name", t("catalog.labels.replace-client-name"), replaceClientNameValues],
                      ] as Array<["send_updates" | "conflict_resolution" | "override_client_update" | "override_no_update" | "update_on_renew" | "replace_client_name", string, string[]]>
                    ).map(([field, label, options]) => (
                      <div className="space-y-1" key={field}>
                        <Label htmlFor={`ddns-${field}`}>{label}</Label>
                        <NamedListSelect
                          id={`ddns-${field}`}
                          value={form[field] ?? ""}
                          names={options}
                          noneLabel={tc("notSet")}
                          onValueChange={(v) => setForm((prev) => ({ ...prev, [field]: v }))}
                          disabled={loading}
                        />
                      </div>
                    ))}
                    <NumberField
                      className="space-y-1"
                      id="ddns-ttl-percent"
                      label={t("catalog.labels.ttl-percent")}
                      value={form.ttl_percent ?? ""}
                      onChange={(ttl_percent) => setForm((prev) => ({ ...prev, ttl_percent }))}
                      range={capabilities.ranges.ddns_ttl_percent}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        ["generated_prefix", t("catalog.labels.generated-prefix"), "myhost"],
                        ["qualifying_suffix", t("catalog.labels.qualifying-suffix"), "example.com"],
                        ["hostname_char_set", t("catalog.labels.hostname-char-set"), "[^A-Za-z0-9.-]"],
                        ["hostname_char_replacement", t("catalog.labels.hostname-char-replacement"), "-"],
                      ] as Array<["generated_prefix" | "qualifying_suffix" | "hostname_char_set" | "hostname_char_replacement", string, string]>
                    ).map(([field, label, ph]) => (
                      <div className="space-y-1" key={field}>
                        <Label htmlFor={`ddns-${field}`}>{label}</Label>
                        <Input
                          id={`ddns-${field}`}
                          className="font-mono"
                          placeholder={t("examplePlaceholder", { example: ph })}
                          value={form[field] ?? ""}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, [field]: e.target.value }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                  <div role="group" aria-labelledby="ddns-tsig-keys-label" className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label id="ddns-tsig-keys-label">{t("ddns.tsigKeys")}</Label>
                      <Button type="button" variant="outline" size="sm" onClick={addKey} disabled={loading}>
                        <Plus className="h-3 w-3 mr-1" />
                        {tc("add")}
                      </Button>
                    </div>
                    {form.tsig_keys.map((key, index) => (
                      <div key={index} className="border rounded-md p-3 space-y-2">
                        <div className="flex gap-2">
                          <Input
                            placeholder={t("ddns.keyName")}
                            aria-label={t("ddns.tsigKeyName")}
                            value={key.name}
                            onChange={(e) => updateKey(index, { name: e.target.value })}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                tsig_keys: prev.tsig_keys.filter((_, i) => i !== index),
                              }))
                            }
                            disabled={loading}
                            aria-label={tc("removeValue", { value: key.name || t("ddns.tsigKeyName") })}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`ddns-key-${index}-algorithm`}>{t("ddns.tsigAlgorithm")}</Label>
                          <NamedListSelect
                            id={`ddns-key-${index}-algorithm`}
                            value={key.algorithm ?? ""}
                            names={algorithms}
                            noneLabel={t("ddns.selectAlgorithm")}
                            onValueChange={(algorithm) => updateKey(index, { algorithm })}
                            disabled={loading}
                          />
                        </div>
                        <SecretInput
                          className="font-mono"
                          placeholder={t(hasLoadedKey(key.name.trim(), key.loaded_name) ? "ddns.secretKeep" : "ddns.base64Secret")}
                          aria-label={t("ddns.tsigSecret")}
                          value={key.secret ?? ""}
                          onChange={(e) => updateKey(index, { secret: e.target.value })}
                        />
                      </div>
                    ))}
                  </div>
                  {domainEditor(t("ddns.forwardDomains"), "forward_domains")}
                  {domainEditor(t("ddns.reverseDomains"), "reverse_domains")}
                </>
              )}
            </>
          )}
          <FormErrorLine message={error} />
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
