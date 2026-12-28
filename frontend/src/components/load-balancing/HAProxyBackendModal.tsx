"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { caughtMessage } from "@/lib/api-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronDown, Loader2, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  lbService, LBBackend, LBCapabilities, RP_EXPECT_STATUS_RANGE, rpServerPortProblem,
} from "@/lib/api/load-balancing";
import { inRange, wholeText } from "@/lib/validators/number-range";
import { PORT_RANGE } from "@/lib/validators/port-multi";

interface ServerForm {
  name: string;
  address: string;
  port: string;
  backup: boolean;
  check: boolean;
  check_port: string;
  send_proxy: boolean;
}

interface FormState {
  name: string;
  description: string;
  mode: string;
  balance: string;
  health_check: string;
  http_check_method: string;
  http_check_uri: string;
  http_check_expect_status: string;
  http_check_expect_string: string;
  ssl_ca_certificate: string;
  ssl_no_verify: boolean;
  servers: ServerForm[];
}

const emptyServer = (): ServerForm => ({
  name: "", address: "", port: "", backup: false, check: false,
  check_port: "", send_proxy: false,
});

const emptyForm = (): FormState => ({
  name: "", description: "", mode: "http", balance: "round-robin",
  health_check: "", http_check_method: "", http_check_uri: "",
  http_check_expect_status: "", http_check_expect_string: "",
  ssl_ca_certificate: "", ssl_no_verify: false,
  servers: [emptyServer()],
});

function backendToForm(b: LBBackend): FormState {
  return {
    name: b.name,
    description: b.description ?? "",
    mode: b.mode ?? "http",
    balance: b.balance ?? "round-robin",
    health_check: b.health_check ?? "",
    http_check_method: b.http_check?.method ?? "",
    http_check_uri: b.http_check?.uri ?? "",
    http_check_expect_status: b.http_check?.expect?.status ?? "",
    http_check_expect_string: b.http_check?.expect?.string ?? "",
    ssl_ca_certificate: b.ssl?.ca_certificate ?? "",
    ssl_no_verify: b.ssl?.no_verify ?? false,
    servers: b.servers.length > 0
      ? b.servers.map((s) => ({
          name: s.name, address: s.address ?? "", port: s.port ?? "",
          backup: s.backup, check: s.check, check_port: s.check_port ?? "",
          send_proxy: s.send_proxy,
        }))
      : [emptyServer()],
  };
}

function formToBackend(f: FormState, existingRules: LBBackend["rules"]): LBBackend {
  // The expected status or text is a leaf of its own: both labs commit it with no method or URI.
  const hasHttpCheck = !!(
    f.http_check_method || f.http_check_uri || f.http_check_expect_status || f.http_check_expect_string
  );
  const hasSsl = !!(f.ssl_ca_certificate || f.ssl_no_verify);
  return {
    name: f.name.trim(),
    description: f.description || null,
    mode: f.mode || null,
    balance: f.balance || null,
    health_check: f.health_check || null,
    http_check: hasHttpCheck ? {
      method: f.http_check_method || null,
      uri: f.http_check_uri || null,
      expect: {
        status: f.http_check_expect_status || null,
        string: f.http_check_expect_string || null,
      },
    } : null,
    ssl: hasSsl ? { ca_certificate: f.ssl_ca_certificate || null, no_verify: f.ssl_no_verify } : null,
    timeout: { check: null, connect: null, server: null },
    servers: f.servers
      .filter((s) => s.name.trim())
      .map((s) => ({
        name: s.name.trim(),
        address: s.address || null,
        port: s.port || null,
        backup: s.backup,
        check: s.check,
        check_port: s.check_port || null,
        send_proxy: s.send_proxy,
        send_proxy_v2: false,
      })),
    rules: existingRules,
  };
}

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  backend?: LBBackend | null;
  capabilities: LBCapabilities | null;
  onSuccess: () => void;
}

export function HAProxyBackendModal({ open, onOpenChange, backend, capabilities, onSuccess }: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const isEdit = !!backend;
  const isV15 = capabilities?.features.server_check_port.supported ?? false;

  const [form, setForm] = useState<FormState>(emptyForm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(backend ? backendToForm(backend) : emptyForm());
      setError(null);
      setAdvancedOpen(false);
    }
  }, [open, backend]);

  const set = <K extends keyof FormState>(key: K, val: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: val }));

  const setServer = <K extends keyof ServerForm>(idx: number, key: K, val: ServerForm[K]) =>
    setForm((f) => {
      const servers = [...f.servers];
      servers[idx] = { ...servers[idx], [key]: val };
      return { ...f, servers };
    });

  const addServer = () => setForm((f) => ({ ...f, servers: [...f.servers, emptyServer()] }));
  const removeServer = (idx: number) =>
    setForm((f) => ({ ...f, servers: f.servers.filter((_, i) => i !== idx) }));

  const handleSubmit = async () => {
    if (!form.name.trim()) { setError(t("backendModal.nameRequired")); return; }
    const data = formToBackend(form, backend?.rules ?? []);
    const badPort = rpServerPortProblem(data.servers);
    if (badPort) {
      const label = badPort.field === "port" ? t("port") : t("checkPort");
      setError(tc("rangeError", { field: `${badPort.server}: ${label}`, ...PORT_RANGE }));
      return;
    }
    if (!inRange(wholeText(form.http_check_expect_status), RP_EXPECT_STATUS_RANGE)) {
      setError(tc("rangeError", { field: t("backendModal.expectStatus"), ...RP_EXPECT_STATUS_RANGE }));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (isEdit && backend) {
        await lbService.updateBackend(backend, data);
      } else {
        await lbService.createBackend(data);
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
    <Dialog open={open} onOpenChange={(next) => { if (next || !loading) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("backendModal.editTitle") : t("backendModal.addTitle")}</DialogTitle>
          <DialogDescription>
            {t("backendModal.description")}
            {isEdit && t("backendModal.descriptionEdit")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="min-w-0">
          <div className="space-y-5 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>{tc("name")} <span className="text-destructive">*</span></Label>
                <Input
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="web-backends"
                  disabled={isEdit}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{tc("description")}</Label>
                <Input
                  value={form.description}
                  onChange={(e) => set("description", e.target.value)}
                  placeholder={tc("optionalDescription")}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>{t("mode")}</Label>
                <Select disabled={loading} value={form.mode} onValueChange={(v) => set("mode", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="http">HTTP</SelectItem>
                    <SelectItem value="tcp">TCP</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("balanceAlgorithm")}</Label>
                <Select disabled={loading} value={form.balance} onValueChange={(v) => set("balance", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="round-robin">{t("balanceRoundRobin")}</SelectItem>
                    <SelectItem value="least-conn">{t("balanceLeastConn")}</SelectItem>
                    <SelectItem value="source-hash">{t("balanceSourceHash")}</SelectItem>
                    <SelectItem value="uri">URI</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>{t("healthCheck")}</Label>
              <Select
                disabled={loading}
                value={form.health_check || "_none"}
                onValueChange={(v) => set("health_check", v === "_none" ? "" : v)}
              >
                <SelectTrigger><SelectValue placeholder={tc("none")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="_none">{tc("none")}</SelectItem>
                  <SelectItem value="tcp">TCP</SelectItem>
                  <SelectItem value="http">HTTP</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Separator />

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold">{t("servers")}</Label>
                <Button type="button" variant="outline" size="sm" onClick={addServer}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> {t("addServer")}
                </Button>
              </div>

              {form.servers.map((srv, idx) => (
                <div key={idx} className="rounded-lg border border-border bg-muted/30 p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">{t("serverN", { n: idx + 1 })}</span>
                    {form.servers.length > 1 && (
                      <Button
                        type="button" variant="ghost" size="sm"
                        className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                        onClick={() => removeServer(idx)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs">{tc("name")}</Label>
                      <Input className="h-8 text-sm" value={srv.name}
                        onChange={(e) => setServer(idx, "name", e.target.value)} placeholder="web1" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">{t("address")}</Label>
                      <Input className="h-8 text-sm" value={srv.address}
                        onChange={(e) => setServer(idx, "address", e.target.value)} placeholder="10.0.0.10" />
                    </div>
                    <NumberField
                      id={`haproxy-server-port-${idx}`}
                      className="space-y-1"
                      labelClassName="text-xs"
                      inputClassName="h-8 text-sm"
                      label={t("port")}
                      value={srv.port}
                      onChange={(value) => setServer(idx, "port", value)}
                      range={PORT_RANGE}
                      placeholder="8080"
                    />
                  </div>

                  <div className="flex flex-wrap gap-4">
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox checked={srv.check} onCheckedChange={(c) => setServer(idx, "check", !!c)} />
                      {t("serverHealthCheck")}
                    </label>
                    {isV15 && srv.check && (
                      <NumberField
                        id={`haproxy-server-check-port-${idx}`}
                        className="flex items-center gap-2"
                        labelClassName="text-xs whitespace-nowrap"
                        inputClassName="h-7 w-20 text-xs"
                        label={t("checkPort")}
                        value={srv.check_port}
                        onChange={(value) => setServer(idx, "check_port", value)}
                        range={PORT_RANGE}
                        placeholder="80"
                      />
                    )}
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox checked={srv.backup} onCheckedChange={(c) => setServer(idx, "backup", !!c)} />
                      {t("backup")}
                    </label>
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox checked={srv.send_proxy} onCheckedChange={(c) => setServer(idx, "send_proxy", !!c)} />
                      {t("sendProxy")}
                    </label>
                  </div>
                </div>
              ))}
            </div>

            <Separator />

            <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
              <CollapsibleTrigger className="flex w-full items-center justify-between py-1 text-sm font-semibold hover:text-foreground text-muted-foreground transition-colors">
                {t("advancedOptions")}
                <ChevronDown className={cn("h-4 w-4 transition-transform", advancedOpen && "rotate-180")} />
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-4 pt-3">
                <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">{t("backendModal.httpHealthCheck")}</p>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label className="text-sm">{t("backendModal.method")}</Label>
                    <Select disabled={loading} value={form.http_check_method || "_none"}
                      onValueChange={(v) => set("http_check_method", v === "_none" ? "" : v)}>
                      <SelectTrigger><SelectValue placeholder={tc("none")} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="_none">{tc("none")}</SelectItem>
                        <SelectItem value="GET">GET</SelectItem>
                        <SelectItem value="HEAD">HEAD</SelectItem>
                        <SelectItem value="OPTIONS">OPTIONS</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-sm">URI</Label>
                    <Input value={form.http_check_uri}
                      onChange={(e) => set("http_check_uri", e.target.value)} placeholder="/health" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <NumberField
                    id="haproxy-expect-status"
                    className="space-y-1.5"
                    labelClassName="text-sm"
                    label={t("backendModal.expectStatus")}
                    value={form.http_check_expect_status}
                    onChange={(value) => set("http_check_expect_status", value)}
                    range={RP_EXPECT_STATUS_RANGE}
                    placeholder="200"
                  />
                  <div className="space-y-1.5">
                    <Label className="text-sm">{t("backendModal.expectString")}</Label>
                    <Input value={form.http_check_expect_string}
                      onChange={(e) => set("http_check_expect_string", e.target.value)}
                      // eslint-disable-next-line vymanager/no-untranslated-text -- response text the health check matches
                      placeholder="OK" />
                  </div>
                </div>

                <Separator />

                <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">{t("backendModal.sslTlsBackend")}</p>
                <div className="space-y-1.5">
                  <Label className="text-sm">{t("backendModal.caCertificate")}</Label>
                  <Input value={form.ssl_ca_certificate}
                    onChange={(e) => set("ssl_ca_certificate", e.target.value)} placeholder={t("backendModal.caCertPlaceholder")} />
                </div>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox checked={form.ssl_no_verify}
                    onCheckedChange={(c) => set("ssl_no_verify", !!c)} />
                  {t("backendModal.disableSslVerify")}
                </label>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEdit ? tc("saveChanges") : t("backendModal.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
