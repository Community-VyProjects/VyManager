"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { VrfSelect } from "@/components/ui/vrf-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { Loader2, Plus, Trash2, Globe, Network, Shield, Key, Code2 } from "lucide-react";
import { httpsService, HTTPSCapabilities, HTTPSConfig } from "@/lib/api/https";
import {
  EMPTY_HTTPS_CONFIG,
  NO_DRAFTS,
  httpsCorsIndependent,
  httpsDefault,
  httpsForm,
  httpsFormConfig,
  httpsGraphqlAuthTypes,
  httpsKeysWithTyped,
  httpsNewKeyProblem,
  httpsProblem,
  httpsRanges,
  httpsRestContainer,
  httpsTlsVersions,
  withDrafts,
  type HttpsDrafts,
  type HttpsForm,
  type HttpsNumberField,
} from "@/lib/api/https-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { pkiService } from "@/lib/api/pki";
import { isRefused } from "@/lib/refused-reads";

interface HTTPSModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  config: HTTPSConfig | null;
  capabilities: HTTPSCapabilities | null;
}

/** The PKI names the certificate pickers offer. */
interface PkiNames {
  certificates: string[];
  cas: string[];
  dh: string[];
}

const NO_PKI: PkiNames = { certificates: [], cas: [], dh: [] };

const CORS_ORIGIN_EXAMPLE = "https://app.example.com";

/** Seeded from props on mount; the page remounts it with a new `key` on every open. */
export function HTTPSModal({ open, onClose, onSuccess, config, capabilities }: HTTPSModalProps) {
  const t = useTranslations("https");
  const tc = useTranslations("common");
  const original = config ?? EMPTY_HTTPS_CONFIG;
  const corsIndependent = httpsCorsIndependent(capabilities);
  const restContainer = httpsRestContainer(capabilities);
  const tlsOptions = httpsTlsVersions(capabilities);
  const authTypes = httpsGraphqlAuthTypes(capabilities);
  const ranges = httpsRanges(capabilities);

  const [form, setForm] = useState<HttpsForm>(() => httpsForm(original));
  const [drafts, setDrafts] = useState<HttpsDrafts>(NO_DRAFTS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pki, setPki] = useState<PkiNames>(NO_PKI);
  const [pkiError, setPkiError] = useState<string | null>(null);

  // A refused PKI read (403) leaves each picker with its loaded value only and stays silent.
  useEffect(() => {
    if (!open) return;
    let active = true;
    pkiService.getConfig().then(
      (loaded) => {
        if (!active) return;
        setPki({
          certificates: loaded.certificates.map((item) => item.name),
          cas: loaded.ca.map((item) => item.name),
          dh: loaded.dh.map((item) => item.name),
        });
      },
      (err: unknown) => {
        if (active && !isRefused(err)) setPkiError(caughtMessage(err, t("modal.loadPkiFailed")));
      },
    );
    return () => {
      active = false;
    };
  }, [open, t]);

  const update = (patch: Partial<HttpsForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const setPending = (patch: Partial<HttpsDrafts>) => {
    setDrafts((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    if (!next) onClose();
  };

  const addKey = () => {
    const problem = httpsNewKeyProblem(form.keys, drafts.keyId, drafts.keySecret);
    if (problem) {
      setError(t(`modal.errors.${problem}`));
      return;
    }
    update({ keys: httpsKeysWithTyped(form.keys, drafts.keyId, drafts.keySecret) });
    setPending({ keyId: "", keySecret: "" });
  };

  const handleSubmit = async () => {
    if (!ranges) return;
    const issue = httpsProblem(form, drafts, ranges);
    if (issue) {
      setError(t(`modal.errors.${issue.problem}`, issue.params));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await httpsService.saveConfig(original, httpsFormConfig(withDrafts(form, drafts)), {
        capsReady: true,
        corsIndependent,
        restContainer,
      });
      onSuccess();
    } catch (err: unknown) {
      setError(caughtMessage(err, t("modal.errors.configurationFailed")));
    } finally {
      setLoading(false);
    }
  };

  const numberField = (field: HttpsNumberField, id: string, label: string) => {
    const preset = httpsDefault(capabilities, field);
    return (
      <NumberField
        id={id}
        label={label}
        value={form[field]}
        onChange={(value) => update({ [field]: value })}
        range={ranges?.[field]}
        placeholder={preset === null ? undefined : t("content.withDefault", { value: String(preset) })}
        disabled={loading}
      />
    );
  };

  const restOn = !restContainer || form.restEnabled;
  const corsOn = corsIndependent || form.graphqlEnabled;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("content.configureHttps")}</DialogTitle>
          <DialogDescription>
            {t("modal.description")}
          </DialogDescription>
        </DialogHeader>

        <FormErrorLine message={pkiError} />
        <FormErrorLine message={error} />

        <Tabs defaultValue="general">
          <TabsList className="grid w-full grid-cols-5">
            <TabsTrigger value="general" className="flex items-center gap-1.5">
              <Network className="h-3.5 w-3.5" />
              {t("modal.tabs.general")}
            </TabsTrigger>
            <TabsTrigger value="certificates" className="flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5" />
              {t("content.certificates")}
            </TabsTrigger>
            <TabsTrigger value="keys" className="flex items-center gap-1.5">
              <Key className="h-3.5 w-3.5" />
              {t("content.apiKeys")}
            </TabsTrigger>
            <TabsTrigger value="rest" className="flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5" />
              REST API
            </TabsTrigger>
            <TabsTrigger value="graphql" className="flex items-center gap-1.5">
              <Code2 className="h-3.5 w-3.5" />
              GraphQL
            </TabsTrigger>
          </TabsList>

          {/* ── Tab 1: General ── */}
          <TabsContent value="general" className="space-y-4 py-2">
            <MultiValueInput
              id="listen-addresses"
              label={t("content.listenAddresses")}
              values={form.listenAddresses}
              onChange={(listenAddresses) => update({ listenAddresses })}
              draft={drafts.listenAddresses}
              onDraftChange={(listenAddresses) => setPending({ listenAddresses })}
              placeholder={t("modal.listenPlaceholder")}
              disabled={loading}
            />

            <MultiValueInput
              id="allow-client-addresses"
              label={t("modal.allowedClientAddresses")}
              values={form.allowClientAddresses}
              onChange={(allowClientAddresses) => update({ allowClientAddresses })}
              draft={drafts.allowClientAddresses}
              onDraftChange={(allowClientAddresses) => setPending({ allowClientAddresses })}
              placeholder={t("modal.allowedClientPlaceholder")}
              disabled={loading}
            />

            {numberField("port", "port", t("content.port"))}
            {numberField("bodySize", "body-size", t("modal.bodySizeLimitMb"))}

            <div className="flex items-center gap-2">
              <Checkbox
                id="http-redirect"
                checked={form.httpRedirect}
                disabled={loading}
                onCheckedChange={(v) => update({ httpRedirect: v === true })}
              />
              <Label htmlFor="http-redirect">{t("modal.redirectHttp")}</Label>
            </div>

            <div role="group" aria-labelledby="tls-versions-label" className="space-y-2">
              <p id="tls-versions-label" className="text-sm font-medium">{t("content.tlsVersions")}</p>
              <div className="flex gap-4">
                {tlsOptions.map((version) => (
                  <div key={version} className="flex items-center gap-2">
                    <Checkbox
                      id={`tls-${version}`}
                      checked={form.tlsVersions.includes(version)}
                      disabled={loading}
                      onCheckedChange={(v) => {
                        const others = form.tlsVersions.filter((x) => x !== version);
                        update({ tlsVersions: v === true ? [...others, version] : others });
                      }}
                    />
                    <Label htmlFor={`tls-${version}`}>{version}</Label>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="vrf">{tc("vrf")}</Label>
              <VrfSelect
                id="vrf"
                value={form.vrf}
                onValueChange={(vrf) => update({ vrf })}
                disabled={loading}
              />
            </div>
          </TabsContent>

          {/* ── Tab 2: Certificates ── */}
          <TabsContent value="certificates" className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="cert">{t("content.certificate")}</Label>
              <NamedListSelect
                id="cert"
                value={form.certificate}
                names={pki.certificates}
                onValueChange={(certificate) => update({ certificate })}
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="ca-cert">{t("content.caCertificate")}</Label>
              <NamedListSelect
                id="ca-cert"
                value={form.caCertificate}
                names={pki.cas}
                onValueChange={(caCertificate) => update({ caCertificate })}
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="dh-params">{t("content.dhParameters")}</Label>
              <NamedListSelect
                id="dh-params"
                value={form.dhParams}
                names={pki.dh}
                onValueChange={(dhParams) => update({ dhParams })}
                disabled={loading}
              />
            </div>
          </TabsContent>

          {/* ── Tab 3: API Keys ── */}
          <TabsContent value="keys" className="space-y-4 py-2">
            {form.keys.length > 0 && (
              <div className="rounded-md border overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium text-xs text-muted-foreground">{t("modal.keyId")}</th>
                      <th className="text-left px-3 py-2 font-medium text-xs text-muted-foreground">{t("modal.secretKey")}</th>
                      <th className="px-3 py-2 w-16"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {form.keys.map((row, index) => (
                      <tr key={index} className="border-t">
                        <td className="px-3 py-2 font-mono text-xs">{row.id}</td>
                        <td className="px-3 py-2 font-mono text-xs">
                          {row.key ? "••••••••" : "—"}
                        </td>
                        <td className="px-3 py-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive hover:text-destructive"
                            aria-label={tc("removeValue", { value: row.id })}
                            disabled={loading}
                            onClick={() => update({ keys: form.keys.filter((_, i) => i !== index) })}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div role="group" aria-labelledby="new-key-label" className="space-y-2">
              <p id="new-key-label" className="text-xs text-muted-foreground">{t("modal.addNewKey")}</p>
              <div className="flex gap-2">
                <Input
                  aria-label={t("modal.keyId")}
                  placeholder={t("modal.keyId")}
                  value={drafts.keyId}
                  disabled={loading}
                  onChange={(e) => setPending({ keyId: e.target.value })}
                  className="font-mono text-sm"
                />
                <Input
                  type="password"
                  autoComplete="new-password"
                  aria-label={t("modal.secretKey")}
                  placeholder={t("modal.secretKey")}
                  value={drafts.keySecret}
                  disabled={loading}
                  onChange={(e) => setPending({ keySecret: e.target.value })}
                  className="font-mono text-sm"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label={tc("addValue", { label: t("content.apiKeys") })}
                  onClick={addKey}
                  disabled={loading || !drafts.keyId.trim() || !drafts.keySecret.trim()}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </TabsContent>

          {/* ── Tab 4: REST API ── */}
          <TabsContent value="rest" className="space-y-4 py-2">
            {restContainer && (
              <div className="flex items-center gap-3 p-3 rounded-md border">
                <Checkbox
                  id="rest-enabled"
                  checked={form.restEnabled}
                  disabled={loading}
                  onCheckedChange={(v) =>
                    update(v === true ? { restEnabled: true } : { restEnabled: false, restDebug: false, restStrict: false })
                  }
                />
                <Label htmlFor="rest-enabled" className="font-medium cursor-pointer">{t("modal.enableRest")}</Label>
              </div>
            )}

            <div className={`space-y-3 pl-3 border-l-2 ${restOn ? "border-primary/30" : "border-muted opacity-50"}`}>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="rest-debug"
                  checked={form.restDebug}
                  disabled={loading || !restOn}
                  onCheckedChange={(v) => update({ restDebug: v === true })}
                />
                <Label htmlFor="rest-debug" className={restOn ? "cursor-pointer" : "cursor-not-allowed"}>
                  {t("modal.debugLogging")}
                </Label>
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="rest-strict"
                  checked={form.restStrict}
                  disabled={loading || !restOn}
                  onCheckedChange={(v) => update({ restStrict: v === true })}
                />
                <Label htmlFor="rest-strict" className={restOn ? "cursor-pointer" : "cursor-not-allowed"}>
                  {t("modal.strictPath")}
                </Label>
              </div>
            </div>
          </TabsContent>

          {/* ── Tab 5: GraphQL ── */}
          <TabsContent value="graphql" className="space-y-4 py-2">
            <div className="flex items-center gap-3 p-3 rounded-md border">
              <Checkbox
                id="graphql-enabled"
                checked={form.graphqlEnabled}
                disabled={loading}
                onCheckedChange={(v) => {
                  if (v === true) {
                    update({ graphqlEnabled: true });
                    return;
                  }
                  update({
                    graphqlEnabled: false,
                    graphqlIntrospection: false,
                    expiration: "",
                    secretLength: "",
                    ...(corsIndependent ? {} : { corsOrigins: [] }),
                  });
                  // 1.5 CORS goes with the graphql node, so its add-box text goes too.
                  if (!corsIndependent) setPending({ corsOrigins: "" });
                }}
              />
              <Label htmlFor="graphql-enabled" className="font-medium cursor-pointer">{t("modal.enableGraphql")}</Label>
            </div>

            <div className={`space-y-4 pl-3 border-l-2 ${form.graphqlEnabled ? "border-primary/30" : "border-muted opacity-50"}`}>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="graphql-introspection"
                  checked={form.graphqlIntrospection}
                  disabled={loading || !form.graphqlEnabled}
                  onCheckedChange={(v) => update({ graphqlIntrospection: v === true })}
                />
                <Label htmlFor="graphql-introspection" className={form.graphqlEnabled ? "cursor-pointer" : "cursor-not-allowed"}>
                  {t("modal.schemaIntrospection")}
                </Label>
              </div>

              <div className="space-y-2">
                <Label htmlFor="graphql-auth-type">{t("modal.authType")}</Label>
                <NamedListSelect
                  id="graphql-auth-type"
                  value={form.graphqlAuthType}
                  names={authTypes}
                  onValueChange={(graphqlAuthType) => update({ graphqlAuthType })}
                  noneLabel={tc("default")}
                  disabled={loading || !form.graphqlEnabled}
                />
              </div>

              {form.graphqlEnabled && (
                <>
                  {numberField("expiration", "graphql-expiration", t("modal.tokenExpiration"))}
                  {numberField("secretLength", "graphql-secret-length", t("modal.secretLength"))}
                </>
              )}
            </div>

            <div className={`pl-3 border-l-2 ${corsOn ? "border-primary/30" : "border-muted opacity-50"}`}>
              <MultiValueInput
                id="cors-origins"
                label={t("modal.corsOrigins")}
                values={form.corsOrigins}
                onChange={(corsOrigins) => update({ corsOrigins })}
                draft={drafts.corsOrigins}
                onDraftChange={(corsOrigins) => setPending({ corsOrigins })}
                placeholder={CORS_ORIGIN_EXAMPLE}
                disabled={loading || !corsOn}
              />
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading || !ranges}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
