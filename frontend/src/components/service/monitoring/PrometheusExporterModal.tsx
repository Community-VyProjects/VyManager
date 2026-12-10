"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { VrfSelect } from "@/components/ui/vrf-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { AlertCircle, Loader2 } from "lucide-react";
import {
  PrometheusNodeExporter,
  PrometheusExporterBase,
  PrometheusFrrExporter,
  PrometheusBlackboxExporter,
  ServiceMonitoringCapabilities,
  TelegrafConfig,
  serviceMonitoringService,
} from "@/lib/api/service-monitoring";
import type { ApiError } from "@/lib/types/api";
import { withPendingValue } from "@/lib/multi-value-pending";
import { MONITORING_PORT_RANGE, OSPF_INSTANCE_RANGE, normalizeOspfInstance } from "@/lib/api/service-monitoring-ranges";
import { firstRangeProblem, inRange } from "@/lib/validators/number-range";

type ExporterType = "node" | "frr" | "blackbox";

interface PrometheusExporterModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: ExporterType;
  original: PrometheusNodeExporter | PrometheusFrrExporter | PrometheusBlackboxExporter | null;
  /** Telegraf, whose `frr-metrics` relay must run in the frr-exporter's VRF. */
  telegraf?: TelegrafConfig | null;
  caps: ServiceMonitoringCapabilities;
  onSuccess: () => void;
}

const TITLES: Record<ExporterType, string> = {
  node: "Node Exporter",
  frr: "FRR Exporter",
  blackbox: "Blackbox Exporter",
};

export function PrometheusExporterModal({
  open,
  onOpenChange,
  type,
  original,
  telegraf,
  caps,
  onSuccess,
}: PrometheusExporterModalProps) {
  const t = useTranslations("serviceMonitoring");
  const tc = useTranslations("common");
  const frrOriginal = type === "frr" ? (original as PrometheusFrrExporter | null) : null;
  const [port, setPort] = useState(original?.port ? String(original.port) : "");
  const [vrf, setVrf] = useState(original?.vrf ?? "");
  const [listenAddresses, setListenAddresses] = useState<string[]>(
    original?.listen_addresses ?? []
  );
  // Text still in the add boxes; saved with the lists so a typed value is not lost.
  const [pendingListen, setPendingListen] = useState("");
  const [textfileCollector, setTextfileCollector] = useState(
    type === "node" ? ((original as PrometheusNodeExporter)?.textfile_collector ?? false) : false
  );
  const [collectors, setCollectors] = useState<string[]>(frrOriginal?.collectors ?? []);
  const [bgpOptions, setBgpOptions] = useState<string[]>(frrOriginal?.bgp_options ?? []);
  const [peerDescription, setPeerDescription] = useState(frrOriginal?.bgp_peer_description ?? "");
  const [ospfInstances, setOspfInstances] = useState<string[]>(frrOriginal?.ospf_instances ?? []);
  const [pendingOspf, setPendingOspf] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const frrCaps = caps.features.prometheus.exporters.frr_exporter;

  const toggle = (setter: (fn: (prev: string[]) => string[]) => void, value: string) => {
    setter((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]));
  };

  const handleSubmit = async () => {
    // Verify refuses an frr-exporter VRF that differs from Telegraf's while frr-metrics relays it.
    if (type === "frr" && telegraf?.frr_metrics && (telegraf.vrf ?? "") !== vrf) {
      setError(t("telegraf.frrMetricsVrfMismatch"));
      return;
    }
    const badField = firstRangeProblem({ port }, { port: MONITORING_PORT_RANGE });
    if (badField) {
      setError(t("common.fieldRange", { field: t("common.port"), min: badField.range.min, max: badField.range.max }));
      return;
    }
    // A pending id is normalized like an added chip; each id must be a whole number in the lab range.
    const ospfIds = withPendingValue(ospfInstances, normalizeOspfInstance(pendingOspf));
    const badOspf = ospfIds.find((id) => !inRange(id, OSPF_INSTANCE_RANGE));
    if (type === "frr" && badOspf !== undefined) {
      setError(t("exporter.ospfInstanceRange", { id: badOspf, ...OSPF_INSTANCE_RANGE }));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const base: PrometheusExporterBase = {
        port: port ? parseInt(port, 10) : null,
        listen_addresses: withPendingValue(listenAddresses, pendingListen),
        vrf: vrf || null,
      };

      if (type === "node") {
        await serviceMonitoringService.savePrometheusNodeExporter(
          original as PrometheusNodeExporter | null,
          { ...base, textfile_collector: textfileCollector }
        );
      } else if (type === "frr") {
        await serviceMonitoringService.savePrometheusFrrExporter(frrOriginal, {
          ...base,
          collectors,
          bgp_options: bgpOptions,
          bgp_peer_description: peerDescription || null,
          ospf_instances: ospfIds,
        });
      } else {
        await serviceMonitoringService.savePrometheusBlackboxExporter(
          original as PrometheusBlackboxExporter | null,
          { ...base, icmp_modules: [], dns_modules: [] }
        );
      }
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  const defaultPort = type === "node"
    ? caps.features.prometheus.exporters.node_exporter.default_port
    : type === "frr"
    ? frrCaps.default_port
    : caps.features.prometheus.exporters.blackbox_exporter.default_port;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!submitting) onOpenChange(next); }}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{original ? t("common.editTitle", { name: TITLES[type] }) : t("common.configureTitle", { name: TITLES[type] })}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-2">
            <Label htmlFor="exp-port">{t("common.port")}</Label>
            <Input
              id="exp-port"
              type="number"
              min={MONITORING_PORT_RANGE.min}
              max={MONITORING_PORT_RANGE.max}
              placeholder={String(defaultPort)}
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          </div>

          <MultiValueInput
            id="exp-listen-addresses"
            label={t("common.listenAddresses")}
            values={listenAddresses}
            placeholder={t("exporter.listenPlaceholder")}
            onChange={setListenAddresses}
            draft={pendingListen}
            onDraftChange={setPendingListen}
          />

          <div className="space-y-2">
            <Label htmlFor="exp-vrf">{tc("vrf")}</Label>
            <VrfSelect
              id="exp-vrf"
              value={vrf}
              onValueChange={setVrf}
              extraOptions={[{ label: tc("default"), value: "default" }]}
            />
          </div>

          {type === "node" && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="textfile"
                checked={textfileCollector}
                onCheckedChange={(c) => setTextfileCollector(!!c)}
              />
              <Label htmlFor="textfile" className="cursor-pointer">
                {t("exporter.enableTextfileCollector")}
              </Label>
            </div>
          )}

          {type === "frr" && (
            <>
              <div className="space-y-2">
                <Label className="text-sm font-medium">{t("exporter.collectors")}</Label>
                <div className="grid grid-cols-2 gap-2">
                  {frrCaps.collectors.map((c) => (
                    <div key={c} className="flex items-center gap-2">
                      <Checkbox
                        id={`collector-${c}`}
                        checked={collectors.includes(c)}
                        onCheckedChange={() => toggle(setCollectors, c)}
                      />
                      <Label htmlFor={`collector-${c}`} className="cursor-pointer text-sm font-mono">{c}</Label>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium">{t("exporter.bgpOptions")}</Label>
                <div className="grid grid-cols-2 gap-2">
                  {frrCaps.bgp_options.map((o) => (
                    <div key={o} className="flex items-center gap-2">
                      <Checkbox
                        id={`bgp-${o}`}
                        checked={bgpOptions.includes(o)}
                        onCheckedChange={() => toggle(setBgpOptions, o)}
                      />
                      <Label htmlFor={`bgp-${o}`} className="cursor-pointer text-sm font-mono">{o}</Label>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="exp-peer-description">{t("exporter.peerDescription")}</Label>
                <NamedListSelect
                  id="exp-peer-description"
                  value={peerDescription}
                  names={frrCaps.peer_description_values}
                  onValueChange={setPeerDescription}
                  noneLabel={tc("default")}
                />
              </div>

              <MultiValueInput
                id="exp-ospf-instances"
                label={t("exporter.ospfInstances")}
                values={ospfInstances}
                type="number"
                min={OSPF_INSTANCE_RANGE.min}
                max={OSPF_INSTANCE_RANGE.max}
                normalize={normalizeOspfInstance}
                onChange={setOspfInstances}
                draft={pendingOspf}
                onDraftChange={setPendingOspf}
              />
            </>
          )}
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">{error}</span>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
