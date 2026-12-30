"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import type { RipRanges, RipRedistribute } from "@/lib/api/rip";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { ripRedistributeProblem } from "@/lib/api/rip-save-ops";

interface RipRedistributeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (entry: RipRedistribute) => Promise<void>;
  existingEntry?: RipRedistribute | null;
  existingProtocols: string[];
  routeMapNames: string[];
  /** Redistribute sources the device offers, from capabilities. */
  protocols: string[];
  /** Numeric bounds, from capabilities. */
  ranges: RipRanges;
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function RipRedistributeModal({
  open,
  onOpenChange,
  onSubmit,
  existingEntry,
  existingProtocols,
  routeMapNames,
  protocols,
  ranges,
}: RipRedistributeModalProps) {
  const t = useTranslations("rip");
  const tc = useTranslations("common");
  const isEditMode = !!existingEntry;

  const [protocol, setProtocol] = useState(existingEntry?.protocol ?? "");
  const [metric, setMetric] = useState(existingEntry?.metric != null ? String(existingEntry.metric) : "");
  const [routeMap, setRouteMap] = useState(existingEntry?.route_map ?? "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const availableProtocols = isEditMode
    ? protocols
    : protocols.filter((p) => !existingProtocols.includes(p));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const entry: RipRedistribute = {
      protocol,
      metric,
      route_map: routeMap || null,
    };
    const issue = ripRedistributeProblem(entry, ranges);
    if (issue) {
      setError(issue.problem === "metricRange"
        ? tc("rangeError", { field: t("redistribute.metric"), ...issue.params })
        : t(`validation.${issue.problem}`));
      return;
    }

    try {
      setLoading(true);
      setError(null);
      await onSubmit(entry);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("redistModal.editTitle") : t("redistModal.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("redistModal.editDescription", { protocol: existingEntry?.protocol ?? "" })
              : t("redistModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Protocol */}
          <div className="space-y-2">
            <Label htmlFor="rip-redist-protocol">{t("redistribute.protocol")}</Label>
            <Select value={protocol} onValueChange={setProtocol} disabled={isEditMode || loading}>
              <SelectTrigger id="rip-redist-protocol" className={isEditMode ? "bg-muted" : ""}>
                <SelectValue placeholder={t("redistModal.selectProtocol")} />
              </SelectTrigger>
              <SelectContent>
                {availableProtocols.map((p) => (
                  <SelectItem key={p} value={p} className="font-mono">{p}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Metric */}
          <NumberField
            id="rip-redist-metric"
            label={`${t("redistribute.metric")} ${t("redistModal.metricHint", { min: ranges.metric.min, max: ranges.metric.max })}`}
            value={metric}
            onChange={setMetric}
            range={ranges.metric}
            placeholder={tc("default")}
            disabled={loading}
          />

          {/* Route Map */}
          <div className="space-y-2">
            <Label htmlFor="rip-redist-route-map">{t("redistribute.routeMap")} <span className="text-muted-foreground text-xs">{t("modal.optionalHint")}</span></Label>
            <NamedListSelect id="rip-redist-route-map" value={routeMap} names={routeMapNames} onValueChange={setRouteMap} disabled={loading} />
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditMode ? tc("saving") : t("modal.adding")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              tc("add")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
