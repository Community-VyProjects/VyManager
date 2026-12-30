"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { SelectField } from "@/components/network/ValueFieldControls";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Separator } from "@/components/ui/separator";
import { Database, Globe, Plus, Trash2 } from "lucide-react";
import { usePickLists } from "@/hooks/usePickLists";
import { lbService, type LBCapabilities, type LBReverseProxy } from "@/lib/api/load-balancing";
import {
  emptyServerDraft, haproxyQuickSetupDraft, haproxyQuickSetupIssue,
  type HaproxyBackendDraft, type HaproxyQuickSetupDraft, type HaproxyServerDraft, type HaproxyServiceDraft,
} from "@/lib/api/load-balancing-save-ops";
import { useHaproxyIssueText } from "./HAProxyFields";
import { LoadBalancingDialog, useLoadBalancingSave, type LoadBalancingDialogProps } from "./LoadBalancingDialog";

const PICKS = ["pki"] as const;

interface Props extends LoadBalancingDialogProps {
  proxy: LBReverseProxy;
  capabilities: LBCapabilities;
}

/** A backend and the service that routes to it, in one commit: VyOS refuses either one without the other. */
export function HAProxyQuickSetupModal({ proxy, capabilities, ...dialog }: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const { ranges, values } = capabilities;
  const [form, setForm] = useState<HaproxyQuickSetupDraft>(() => haproxyQuickSetupDraft(proxy));
  const { loading, error, save, close } = useLoadBalancingSave(dialog, useHaproxyIssueText());
  const { lists, error: picksError } = usePickLists(PICKS);
  const { backend, service } = form;

  const setBackend = (change: Partial<HaproxyBackendDraft>) =>
    setForm((prev) => ({ ...prev, backend: { ...prev.backend, ...change } }));
  const setService = (change: Partial<HaproxyServiceDraft>) =>
    setForm((prev) => ({ ...prev, service: { ...prev.service, ...change } }));
  const setServer = (index: number, change: Partial<HaproxyServerDraft>) =>
    setBackend({ servers: backend.servers.map((server, i) => (i === index ? { ...server, ...change } : server)) });

  return (
    <LoadBalancingDialog
      title={t("quickSetupModal.title")}
      description={t("quickSetupModal.description")}
      saveLabel={t("quickSetupModal.create")}
      loading={loading}
      error={error}
      loadError={picksError}
      close={close}
      onSave={() => void save(haproxyQuickSetupIssue(form, proxy, capabilities), () => lbService.quickSetup(form, capabilities))}
    >
      <div className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Database className="h-4 w-4 text-blue-500" /> {t("quickSetupModal.backendSection")}
        </h3>
        <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-2">
              <Label htmlFor="haproxy-setup-backend-name">{t("quickSetupModal.backendName")} <span className="text-destructive">*</span></Label>
              <Input id="haproxy-setup-backend-name" value={backend.name} onChange={(e) => setBackend({ name: e.target.value })} />
            </div>
            <SelectField
              id="haproxy-setup-backend-mode"
              label={t("mode")}
              value={backend.mode}
              names={values.proxy_modes}
              onChange={(mode) => setBackend({ mode })}
              noneLabel={tc("default")}
              disabled={loading}
            />
            <SelectField
              id="haproxy-setup-backend-balance"
              label={t("balanceAlgorithm")}
              value={backend.balance}
              names={values.balance_algorithms}
              onChange={(balance) => setBackend({ balance })}
              noneLabel={tc("default")}
              disabled={loading}
            />
          </div>

          <div className="space-y-2" role="group" aria-labelledby="haproxy-setup-servers">
            <div className="flex items-center justify-between">
              <p id="haproxy-setup-servers" className="text-sm font-medium">{t("servers")}</p>
              <Button
                type="button" variant="outline" size="sm" disabled={loading}
                onClick={() => setBackend({ servers: [...backend.servers, emptyServerDraft()] })}
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> {tc("addServer")}
              </Button>
            </div>
            {backend.servers.map((server, index) => (
              <div key={index} className="grid grid-cols-[1fr_1fr_90px_auto_auto] gap-2 items-end">
                <div className="space-y-2">
                  <Label htmlFor={`haproxy-setup-server-name-${index}`}>{tc("name")}</Label>
                  <Input
                    id={`haproxy-setup-server-name-${index}`}
                    value={server.name}
                    onChange={(e) => setServer(index, { name: e.target.value })}
                    placeholder="web1"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`haproxy-setup-server-address-${index}`}>{t("address")}</Label>
                  <Input
                    id={`haproxy-setup-server-address-${index}`}
                    value={server.address}
                    onChange={(e) => setServer(index, { address: e.target.value })}
                    placeholder="10.0.0.10"
                  />
                </div>
                <NumberField
                  id={`haproxy-setup-server-port-${index}`}
                  label={tc("port")}
                  value={server.port}
                  onChange={(port) => setServer(index, { port })}
                  range={ranges.rp_server_port}
                />
                <div className="space-y-2">
                  <Label htmlFor={`haproxy-setup-server-check-${index}`}>{t("healthCheck")}</Label>
                  <div className="h-9 flex items-center">
                    <Checkbox
                      id={`haproxy-setup-server-check-${index}`}
                      checked={server.check}
                      disabled={loading}
                      onCheckedChange={(on) => setServer(index, { check: on === true })}
                    />
                  </div>
                </div>
                <Button
                  type="button" variant="ghost" size="icon"
                  className="text-destructive hover:text-destructive"
                  disabled={loading || backend.servers.length === 1}
                  onClick={() => setBackend({ servers: backend.servers.filter((_, i) => i !== index) })}
                  aria-label={tc("removeValue", { value: server.name || t("rows.server", { n: index + 1 }) })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Separator />

      <div className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Globe className="h-4 w-4 text-green-500" /> {t("quickSetupModal.serviceSection")}
        </h3>
        <div className="rounded-lg border border-border bg-muted/20 p-4 grid grid-cols-3 gap-3">
          <div className="space-y-2">
            <Label htmlFor="haproxy-setup-service-name">{t("quickSetupModal.serviceName")} <span className="text-destructive">*</span></Label>
            <Input id="haproxy-setup-service-name" value={service.name} onChange={(e) => setService({ name: e.target.value })} />
          </div>
          <SelectField
            id="haproxy-setup-service-mode"
            label={t("mode")}
            value={service.mode}
            names={values.proxy_modes}
            onChange={(mode) => setService({ mode })}
            noneLabel={tc("default")}
            disabled={loading}
          />
          <NumberField
            id="haproxy-setup-service-port"
            label={tc("port")}
            required
            value={service.port}
            onChange={(port) => setService({ port })}
            range={ranges.rp_service_port}
          />
          <div className="space-y-2">
            <Label htmlFor="haproxy-setup-listen-address">{t("quickSetupModal.listenAddress")}</Label>
            <Input
              id="haproxy-setup-listen-address"
              value={service.listen_addresses[0] ?? ""}
              onChange={(e) => setService({ listen_addresses: [e.target.value] })}
              placeholder={t("allAddresses")}
            />
          </div>
          <SelectField
            id="haproxy-setup-certificate"
            label={t("quickSetupModal.sslCertificate")}
            value={service.ssl_certificates[0] ?? ""}
            names={lists.pki.unlockedCertificates}
            onChange={(certificate) => setService({ ssl_certificates: certificate ? [certificate] : [] })}
            noneLabel={tc("none")}
            disabled={loading}
          />
        </div>
      </div>
    </LoadBalancingDialog>
  );
}
