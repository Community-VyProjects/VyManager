"use client";

/**
 * HAProxy Quick Setup Modal
 *
 * VyOS requires BOTH a backend and a service to exist before it will commit
 * the haproxy configuration. This modal creates them together in a single
 * atomic batch request to avoid the error:
 *   "Both 'service' and 'backend' must be configured!"
 */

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
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Database, Globe, Info, Loader2, Plus, Trash2 } from "lucide-react";
import { lbService, LBCapabilities } from "@/lib/api/load-balancing";
import {
  backendRangeProblem, emptyQuickSetupForm, emptyQuickSetupServer, quickSetupObjects, servicePortProblem,
  type QuickSetupForm, type QuickSetupServerForm,
  unnamedServerRow,
} from "./haproxy-form";

// ============================================================================
// Props
// ============================================================================

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  capabilities: LBCapabilities | null;
  onSuccess: () => void;
}

// ============================================================================
// Component
// ============================================================================

export function HAProxyQuickSetupModal({ open, onOpenChange, capabilities, onSuccess }: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const [form, setForm] = useState<QuickSetupForm>(emptyQuickSetupForm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(emptyQuickSetupForm());
      setError(null);
    }
  }, [open]);

  const set = <K extends keyof QuickSetupForm>(key: K, val: QuickSetupForm[K]) =>
    setForm((f) => ({ ...f, [key]: val }));

  const setServer = <K extends keyof QuickSetupServerForm>(idx: number, key: K, val: QuickSetupServerForm[K]) =>
    setForm((f) => {
      const servers = [...f.servers];
      servers[idx] = { ...servers[idx], [key]: val };
      return { ...f, servers };
    });

  const addServer = () => setForm((f) => ({ ...f, servers: [...f.servers, emptyQuickSetupServer()] }));
  const removeServer = (idx: number) =>
    setForm((f) => ({ ...f, servers: f.servers.filter((_, i) => i !== idx) }));

  const handleSubmit = async () => {
    if (!form.backendName.trim()) { setError(t("backendModal.nameRequired")); return; }
    if (!form.serviceName.trim()) { setError(t("serviceModal.nameRequired")); return; }
    if (!form.servicePort.trim()) { setError(t("quickSetupModal.servicePortRequired")); return; }
    const unnamed = unnamedServerRow(form.servers);
    if (unnamed) {
      setError(tc("rowError", { name: t("serverN", { n: unnamed }), error: t("serverNameRequired") }));
      return;
    }
    const { backend, service } = quickSetupObjects(form);
    const problem = servicePortProblem(form.servicePort, capabilities?.ranges) ?? backendRangeProblem(backend, capabilities?.ranges);
    if (problem?.problem === "capabilitiesMissing") {
      setError(tc("capabilitiesMissing"));
      return;
    }
    if (problem) {
      setError(tc("rangeError", { field: problem.server ? `${problem.server}: ${tc("port")}` : tc("port"), ...problem.params }));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await lbService.quickSetup(backend, service);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("quickSetupModal.setupFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next || !loading) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("quickSetupModal.title")}</DialogTitle>
          <DialogDescription>
            {t("quickSetupModal.description")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="min-w-0">
          {/* VyOS constraint notice */}
          <div className="flex gap-2.5 rounded-md bg-blue-500/10 border border-blue-500/20 p-3 text-sm text-blue-700 dark:text-blue-400">
            <Info className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              {t.rich("quickSetupModal.notice", { strong: (chunks) => <strong>{chunks}</strong> })}
            </span>
          </div>

          <div className="space-y-5 py-1">
            {/* ---------------------------------------------------------------- */}
            {/* Backend section */}
            {/* ---------------------------------------------------------------- */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500/10">
                  <Database className="h-3.5 w-3.5 text-blue-500" />
                </div>
                <h3 className="text-sm font-semibold">{t("quickSetupModal.backendSection")}</h3>
              </div>

              <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("quickSetupModal.backendName")} <span className="text-destructive">*</span></Label>
                    <Input
                      value={form.backendName}
                      onChange={(e) => set("backendName", e.target.value)}
                      placeholder="backend1"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("mode")}</Label>
                    <Select disabled={loading} value={form.backendMode} onValueChange={(v) => set("backendMode", v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="http">HTTP</SelectItem>
                        <SelectItem value="tcp">TCP</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("balance")}</Label>
                    <Select disabled={loading} value={form.backendBalance} onValueChange={(v) => set("backendBalance", v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="round-robin">{t("balanceRoundRobin")}</SelectItem>
                        <SelectItem value="least-conn">{t("balanceLeastConn")}</SelectItem>
                        <SelectItem value="source-hash">{t("balanceSourceHash")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Servers */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide">{t("servers")}</Label>
                    <Button type="button" variant="ghost" size="sm" className="h-6 text-xs" onClick={addServer}>
                      <Plus className="h-3 w-3 mr-1" /> {tc("addServer")}
                    </Button>
                  </div>
                  {form.servers.map((srv, idx) => (
                    <div key={idx} className="grid grid-cols-[1fr_1fr_80px_auto_auto] gap-2 items-end">
                      <div className="space-y-1">
                        {idx === 0 && <Label className="text-xs">{tc("name")}</Label>}
                        <Input
                          className="h-8 text-sm"
                          value={srv.name}
                          onChange={(e) => setServer(idx, "name", e.target.value)}
                          placeholder="web1"
                        />
                      </div>
                      <div className="space-y-1">
                        {idx === 0 && <Label className="text-xs">{t("address")}</Label>}
                        <Input
                          className="h-8 text-sm"
                          value={srv.address}
                          onChange={(e) => setServer(idx, "address", e.target.value)}
                          placeholder="10.0.0.10"
                        />
                      </div>
                      <div className="space-y-1">
                        {idx === 0 && <Label className="text-xs">{tc("port")}</Label>}
                        <Input
                          className="h-8 text-sm"
                          inputMode="numeric"
                          aria-label={tc("port")}
                          value={srv.port}
                          onChange={(e) => setServer(idx, "port", e.target.value)}
                          placeholder="8080"
                        />
                      </div>
                      <div className="space-y-1">
                        {idx === 0 && <Label className="text-xs">{t("quickSetupModal.check")}</Label>}
                        <div className="h-8 flex items-center">
                          <Checkbox
                            checked={srv.check}
                            onCheckedChange={(c) => setServer(idx, "check", !!c)}
                          />
                        </div>
                      </div>
                      <div className={idx === 0 ? "pt-5" : ""}>
                        {form.servers.length > 1 && (
                          <Button
                            type="button" variant="ghost" size="sm"
                            className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                            onClick={() => removeServer(idx)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <Separator />

            {/* ---------------------------------------------------------------- */}
            {/* Service section */}
            {/* ---------------------------------------------------------------- */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-green-500/10">
                  <Globe className="h-3.5 w-3.5 text-green-500" />
                </div>
                <h3 className="text-sm font-semibold">{t("quickSetupModal.serviceSection")}</h3>
              </div>

              <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("quickSetupModal.serviceName")} <span className="text-destructive">*</span></Label>
                    <Input
                      value={form.serviceName}
                      onChange={(e) => set("serviceName", e.target.value)}
                      placeholder="frontend1"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("mode")}</Label>
                    <Select disabled={loading} value={form.serviceMode} onValueChange={(v) => set("serviceMode", v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="http">HTTP</SelectItem>
                        <SelectItem value="tcp">TCP</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <NumberField
                    id="haproxy-setup-service-port"
                    className="space-y-1.5"
                    label={tc("port")}
                    required
                    value={form.servicePort}
                    onChange={(value) => set("servicePort", value)}
                    range={capabilities?.ranges.rp_service_port}
                    placeholder="80"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>
                      {t("quickSetupModal.listenAddress")}
                      <span className="ml-1 text-xs text-muted-foreground">{t("quickSetupModal.listenAddressHint")}</span>
                    </Label>
                    <Input
                      value={form.listenAddress}
                      onChange={(e) => set("listenAddress", e.target.value)}
                      placeholder="0.0.0.0"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>
                      {t("quickSetupModal.sslCertificate")}
                      <span className="ml-1 text-xs text-muted-foreground">{t("quickSetupModal.optionalHint")}</span>
                    </Label>
                    <Input
                      value={form.sslCert}
                      onChange={(e) => set("sslCert", e.target.value)}
                      placeholder={t("quickSetupModal.sslCertPlaceholder")}
                    />
                  </div>
                </div>

                <div className="rounded-md bg-muted/50 p-2.5 text-xs text-muted-foreground flex items-center gap-2">
                  <Info className="h-3.5 w-3.5 shrink-0" />
                  {t.rich("quickSetupModal.autoRoute", {
                    name: form.backendName || t("quickSetupModal.backendFallback"),
                    badge: (chunks) => <Badge variant="outline" className="text-xs mx-0.5">{chunks}</Badge>,
                  })}
                </div>
              </div>
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t("quickSetupModal.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
