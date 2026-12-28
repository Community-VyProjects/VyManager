"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { caughtMessage } from "@/lib/api-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronDown, Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { cn } from "@/lib/utils";
import { lbService, LBService, LBBackend, LBCapabilities } from "@/lib/api/load-balancing";
import { inRange, wholeText } from "@/lib/validators/number-range";
import { PORT_RANGE } from "@/lib/validators/port-multi";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";

interface FormState {
  name: string;
  description: string;
  mode: string;
  port: string;
  listen_addresses: string[];
  backends: string[];
  redirect_http_to_https: boolean;
  ssl_certificates: string[];
  http_compression_algorithm: string;
  http_compression_mime_types: string[];
}

/** Text in each chip list's add box; a save merges it into its list. */
interface PendingValues {
  address: string;
  cert: string;
  mime: string;
}

const NO_PENDING: PendingValues = { address: "", cert: "", mime: "" };

const emptyForm = (): FormState => ({
  name: "", description: "", mode: "http", port: "", listen_addresses: [],
  backends: [], redirect_http_to_https: false, ssl_certificates: [],
  http_compression_algorithm: "", http_compression_mime_types: [],
});

function serviceToForm(s: LBService): FormState {
  return {
    name: s.name,
    description: s.description ?? "",
    mode: s.mode ?? "http",
    port: s.port ?? "",
    listen_addresses: s.listen_addresses.map((la) => la.address),
    backends: [...s.backends],
    redirect_http_to_https: s.redirect_http_to_https,
    ssl_certificates: s.ssl?.certificates ?? [],
    http_compression_algorithm: s.http_compression?.algorithm ?? "",
    http_compression_mime_types: s.http_compression?.mime_types ?? [],
  };
}

function formToService(f: FormState, existingRules: LBService["rules"]): LBService {
  const hasSsl = f.ssl_certificates.length > 0;
  const hasCompression = !!(f.http_compression_algorithm || f.http_compression_mime_types.length);
  return {
    name: f.name.trim(),
    description: f.description || null,
    mode: f.mode || null,
    port: f.port || null,
    listen_addresses: f.listen_addresses.map((a) => ({ address: a, accept_proxy: false })),
    backends: [...f.backends],
    redirect_http_to_https: f.redirect_http_to_https,
    ssl: hasSsl ? { certificates: f.ssl_certificates } : null,
    http_compression: hasCompression ? {
      algorithm: f.http_compression_algorithm || null,
      mime_types: f.http_compression_mime_types,
    } : null,
    http_response_headers: {},
    logging: {},
    tcp_request: null,
    timeout: { client: null },
    rules: existingRules,
  };
}

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  service?: LBService | null;
  backends: LBBackend[];
  capabilities: LBCapabilities | null;
  onSuccess: () => void;
}

export function HAProxyServiceModal({ open, onOpenChange, service, backends, capabilities, onSuccess }: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const isEdit = !!service;
  const isV15 = capabilities?.features.http_compression.supported ?? false;

  const [form, setForm] = useState<FormState>(emptyForm);
  const [pending, setPending] = useState<PendingValues>(NO_PENDING);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sslOpen, setSslOpen] = useState(false);
  const [compressionOpen, setCompressionOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(service ? serviceToForm(service) : emptyForm());
      setPending(NO_PENDING);
      setError(null);
      setSslOpen(false);
      setCompressionOpen(false);
    }
  }, [open, service]);

  const set = <K extends keyof FormState>(key: K, val: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: val }));

  /** A list edit (chip added or removed, add-box text typed) clears the last save error. */
  const editList = listEditor(() => setError(null));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const toggleBackend = (name: string) =>
    setForm((f) => ({
      ...f,
      backends: f.backends.includes(name)
        ? f.backends.filter((b) => b !== name)
        : [...f.backends, name],
    }));

  const handleSubmit = async () => {
    if (!form.name.trim()) { setError(t("serviceModal.nameRequired")); return; }
    if (!form.port.trim()) { setError(t("portRequired")); return; }
    if (!inRange(wholeText(form.port), PORT_RANGE)) {
      setError(tc("rangeError", { field: t("port"), ...PORT_RANGE }));
      return;
    }

    // A value typed but not added with + is saved too, not dropped.
    const saved: FormState = {
      ...form,
      listen_addresses: withPendingValue(form.listen_addresses, pending.address),
      ssl_certificates: withPendingValue(form.ssl_certificates, pending.cert),
      http_compression_mime_types: withPendingValue(form.http_compression_mime_types, pending.mime),
    };
    setLoading(true);
    setError(null);
    setForm(saved);
    setPending(NO_PENDING);
    try {
      const data = formToService(saved, service?.rules ?? []);
      if (isEdit && service) {
        await lbService.updateService(service, data);
      } else {
        await lbService.createService(data);
      }
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("serviceModal.editTitle") : t("serviceModal.addTitle")}</DialogTitle>
          <DialogDescription>
            {t("serviceModal.description")}
            {isEdit && t("serviceModal.descriptionEdit")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="haproxy-service-name">{tc("name")} <span className="text-destructive">*</span></Label>
              <Input
                id="haproxy-service-name"
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="https-frontend"
                disabled={isEdit || loading}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="haproxy-service-description">{tc("description")}</Label>
              <Input
                id="haproxy-service-description"
                disabled={loading}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder={tc("optionalDescription")}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="haproxy-service-mode">{t("mode")}</Label>
              <Select value={form.mode} onValueChange={(v) => set("mode", v)} disabled={loading}>
                <SelectTrigger id="haproxy-service-mode"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="http">HTTP</SelectItem>
                  <SelectItem value="tcp">TCP</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <NumberField
              id="haproxy-service-port"
              className="space-y-1.5"
              disabled={loading}
              label={t("port")}
              required
              value={form.port}
              onChange={(value) => set("port", value)}
              range={PORT_RANGE}
              placeholder="443"
            />
          </div>

          <MultiValueInput
            id="haproxy-service-listen-address"
            label={t("serviceDetail.listenAddresses")}
            values={form.listen_addresses}
            onChange={editList((values: string[]) => set("listen_addresses", values))}
            draft={pending.address}
            onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, address: text })))}
            placeholder={t("serviceModal.listenAddressPlaceholder")}
            disabled={loading}
          />

          <div className="space-y-2" role="group" aria-labelledby="haproxy-service-backends">
            <p id="haproxy-service-backends" className="text-sm font-medium leading-none">{t("backends")}</p>
            {backends.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("serviceModal.noBackendsYet")}</p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {backends.map((be) => (
                  <label key={be.name} className="flex items-center gap-2 text-sm cursor-pointer rounded-md border border-border p-2 hover:bg-accent/50">
                    <Checkbox
                      checked={form.backends.includes(be.name)}
                      disabled={loading}
                      onCheckedChange={() => toggleBackend(be.name)}
                    />
                    <span>{be.name}</span>
                    {be.mode && <Badge variant="outline" className="text-xs ml-auto">{be.mode}</Badge>}
                  </label>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox
              checked={form.redirect_http_to_https}
              disabled={loading}
              onCheckedChange={(c) => set("redirect_http_to_https", !!c)}
            />
            {t("redirectHttpToHttps")}
          </label>

          <Separator />

          <Collapsible open={sslOpen} onOpenChange={setSslOpen}>
            <CollapsibleTrigger className="flex w-full items-center justify-between py-1 text-sm font-semibold hover:text-foreground text-muted-foreground transition-colors">
              {t("serviceModal.sslTlsSettings")}
              <ChevronDown className={cn("h-4 w-4 transition-transform", sslOpen && "rotate-180")} />
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-3 pt-3">
              <MultiValueInput
                id="haproxy-service-certificate"
                label={t("serviceDetail.sslCertificates")}
                values={form.ssl_certificates}
                onChange={editList((values: string[]) => set("ssl_certificates", values))}
                draft={pending.cert}
                onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, cert: text })))}
                placeholder={t("certNamePlaceholder")}
                disabled={loading}
              />
            </CollapsibleContent>
          </Collapsible>

          {isV15 && (
            <Collapsible open={compressionOpen} onOpenChange={setCompressionOpen}>
              <CollapsibleTrigger className="flex w-full items-center justify-between py-1 text-sm font-semibold hover:text-foreground text-muted-foreground transition-colors">
                {t("serviceModal.httpCompression")}
                <div className="flex items-center gap-2">
                  <ChevronDown className={cn("h-4 w-4 transition-transform", compressionOpen && "rotate-180")} />
                </div>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-3 pt-3">
                <div className="space-y-1.5">
                  <Label htmlFor="haproxy-service-compression" className="text-sm">{t("serviceModal.algorithm")}</Label>
                  <Select
                    value={form.http_compression_algorithm || "_none"}
                    onValueChange={(v) => set("http_compression_algorithm", v === "_none" ? "" : v)}
                    disabled={loading}
                  >
                    <SelectTrigger id="haproxy-service-compression"><SelectValue placeholder={tc("none")} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="_none">{tc("none")}</SelectItem>
                      <SelectItem value="gzip">gzip</SelectItem>
                      <SelectItem value="deflate">deflate</SelectItem>
                      <SelectItem value="raw-deflate">raw-deflate</SelectItem>
                      {/* eslint-disable-next-line vymanager/no-untranslated-text -- compression algorithm token, same in every locale */}
                      <SelectItem value="identity">identity</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <MultiValueInput
                  id="haproxy-service-mime-type"
                  label={t("serviceModal.mimeTypes")}
                  values={form.http_compression_mime_types}
                  onChange={editList((values: string[]) => set("http_compression_mime_types", values))}
                  draft={pending.mime}
                  onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, mime: text })))}
                  placeholder="text/html"
                  disabled={loading}
                />
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEdit ? tc("saveChanges") : t("serviceModal.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
