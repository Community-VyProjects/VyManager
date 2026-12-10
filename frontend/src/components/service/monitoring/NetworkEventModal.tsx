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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { AlertCircle, Loader2 } from "lucide-react";
import {
  NetworkEventConfig,
  ServiceMonitoringCapabilities,
  serviceMonitoringService,
} from "@/lib/api/service-monitoring";
import type { ApiError } from "@/lib/types/api";
import { firstRangeProblem } from "@/lib/validators/number-range";

interface NetworkEventModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  original: NetworkEventConfig | null;
  caps: ServiceMonitoringCapabilities;
  onSuccess: () => void;
}

const EVENT_LABELS: Record<string, "networkEvent.events.addr" | "networkEvent.events.link" | "networkEvent.events.neigh" | "networkEvent.events.route" | "networkEvent.events.rule"> = {
  addr: "networkEvent.events.addr",
  link: "networkEvent.events.link",
  neigh: "networkEvent.events.neigh",
  route: "networkEvent.events.route",
  rule: "networkEvent.events.rule",
};

export function NetworkEventModal({ open, onOpenChange, original, caps, onSuccess }: NetworkEventModalProps) {
  const t = useTranslations("serviceMonitoring");
  const tc = useTranslations("common");
  const [logLevel, setLogLevel] = useState(original?.log_level ?? "");
  const [queueSize, setQueueSize] = useState(original?.queue_size ? String(original.queue_size) : "");
  const [events, setEvents] = useState<string[]>(original?.events ?? []);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const logLevelValues = caps.features.network_event.log_level_values;
  const eventTypes = caps.features.network_event.event_types;
  const queueSizeRange = caps.features.network_event.queue_size;

  const toggleEvent = (event: string) => {
    setEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event]
    );
  };

  const handleSubmit = async () => {
    const bad = firstRangeProblem({ queueSize }, { queueSize: queueSizeRange });
    if (bad) {
      setError(t("common.fieldRange", { field: t("networkEvent.queueSize"), min: bad.range.min, max: bad.range.max }));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await serviceMonitoringService.saveNetworkEvent(original, {
        log_level: logLevel || null,
        queue_size: queueSize ? parseInt(queueSize, 10) : null,
        events,
      });
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!submitting) onOpenChange(next); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {original ? t("networkEvent.editTitle") : t("networkEvent.configureTitle")}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="space-y-2">
            <Label htmlFor="ne-log-level">{t("networkEvent.logLevel")}</Label>
            <NamedListSelect
              id="ne-log-level"
              value={logLevel}
              names={logLevelValues}
              onValueChange={setLogLevel}
              noneLabel={tc("default")}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="ne-queue">{t("networkEvent.queueSize")}</Label>
            <Input
              id="ne-queue"
              type="number"
              placeholder={String(queueSizeRange.min)}
              min={queueSizeRange.min}
              max={queueSizeRange.max}
              value={queueSize}
              onChange={(e) => setQueueSize(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("networkEvent.minimum", { min: String(queueSizeRange.min) })}</p>
          </div>

          <div className="space-y-3">
            <Label className="text-sm font-medium">{t("networkEvent.eventTypes")}</Label>
            <div className="grid grid-cols-2 gap-2">
              {eventTypes.map((event) => (
                <div key={event} className="flex items-center gap-2">
                  <Checkbox
                    id={`event-${event}`}
                    checked={events.includes(event)}
                    onCheckedChange={() => toggleEvent(event)}
                  />
                  <Label htmlFor={`event-${event}`} className="cursor-pointer text-sm">
                    {EVENT_LABELS[event] ? t(EVENT_LABELS[event]) : event}
                  </Label>
                </div>
              ))}
            </div>
          </div>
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
