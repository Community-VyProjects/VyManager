"use client";

import { NONE_SENTINEL } from "@/lib/named-list-select-options";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { OspfRedistribute, OspfCapabilities } from "@/lib/api/ospf";
import { ospfRange, ospfRedistributeProblem } from "@/lib/api/ospf-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { useOspfProblemText } from "./useOspfProblemText";
import { useTranslations } from "next-intl";

interface OspfRedistributeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (entry: OspfRedistribute) => Promise<void>;
  capabilities?: OspfCapabilities | null;
  existingProtocols: string[];
  existingEntry?: OspfRedistribute | null;
  routeMapNames?: string[];
  /** Static routing table IDs (protocols static table) not yet redistributed. */
  tableIds: string[];
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function OspfRedistributeModal({
  open,
  onOpenChange,
  onSubmit,
  capabilities,
  existingProtocols,
  existingEntry,
  routeMapNames = [],
  tableIds,
}: OspfRedistributeModalProps) {
  const t = useTranslations("ospf");
  const tc = useTranslations("common");
  const problemText = useOspfProblemText();
  const isEditMode = !!existingEntry;
  const [protocol, setProtocol] = useState(existingEntry?.protocol ?? "");
  const [metric, setMetric] = useState(existingEntry?.metric ?? "");
  const [metricType, setMetricType] = useState(existingEntry?.metric_type ?? "");
  const [routeMap, setRouteMap] = useState(existingEntry?.route_map ?? "");
  const [tableId, setTableId] = useState(existingEntry?.table ?? "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allProtocols = capabilities?.features?.redistribute?.protocols || [];
  const metricTypes = capabilities?.features?.redistribute?.metric_types || [];
  const availableProtocols = allProtocols.filter((p) => !existingProtocols.includes(p));

  const handleClose = () => onOpenChange(false);

  // Closing mid-save would drop the commit result; wait for it.
  const handleOpenChange = (next: boolean) => {
    if (!next && !loading) handleClose();
  };

  const validateForm = (): string | null => {
    if (!protocol) return t("redistributeModal.selectProtocolError");
    if (protocol === "table" && !tableId.trim()) return t("redistributeModal.tableIdRequired");
    return null;
  };

  const handleSubmit = async () => {
    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }
    const entry: OspfRedistribute = {
      protocol,
      metric: metric.trim() || null,
      metric_type: metricType || null,
      route_map: routeMap || null,
      table: protocol === "table" ? tableId.trim() : null,
    };
    const problem = ospfRedistributeProblem(entry, capabilities);
    if (problem) {
      setError(problemText(problem));
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await onSubmit(entry);
      handleClose();
    } catch (err: unknown) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditMode ? t("redistributeModal.titleEdit") : t("redistributeModal.title")}</DialogTitle>
          <DialogDescription>
            {t("redistributeModal.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ospf-redist-proto">{t("fields.protocol")}</Label>
            <Select value={protocol} onValueChange={setProtocol} disabled={isEditMode}>
              <SelectTrigger id="ospf-redist-proto">
                <SelectValue placeholder={t("redistributeModal.selectProtocol")} />
              </SelectTrigger>
              <SelectContent>
                {isEditMode && protocol !== "table" && (
                  <SelectItem value={protocol}>{protocol}</SelectItem>
                )}
                {!isEditMode && availableProtocols.map((p) => (
                  <SelectItem key={p} value={p}>{p}</SelectItem>
                ))}
                <SelectItem value="table">{tc("shown.table")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {protocol === "table" && (
            <div className="space-y-2">
              <Label htmlFor="ospf-redist-table">{t("fields.tableId")}</Label>
              <NamedListSelect
                id="ospf-redist-table"
                value={tableId}
                names={tableIds}
                onValueChange={setTableId}
                disabled={isEditMode}
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="ospf-redist-metric"
              label={t("fields.metric")}
              value={metric}
              onChange={setMetric}
              range={ospfRange(capabilities, "metric")}
              placeholder={t("redistributeModal.metricPlaceholder")}
            />
            <div className="space-y-2">
              <Label htmlFor="ospf-redist-metric-type">{t("fields.metricType")}</Label>
              <Select value={metricType || NONE_SENTINEL} onValueChange={(v) => setMetricType(v === NONE_SENTINEL ? "" : v)}>
                <SelectTrigger id="ospf-redist-metric-type">
                  <SelectValue placeholder={tc("default")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>{tc("default")}</SelectItem>
                  {metricTypes.map((mt) => (
                    <SelectItem key={mt} value={mt}>{t("values.type", { type: mt })}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ospf-redist-route-map">{t("fields.routeMap")}</Label>
            <NamedListSelect id="ospf-redist-route-map" value={routeMap} names={routeMapNames} onValueChange={setRouteMap} />
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditMode ? tc("saving") : t("fields.adding")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              t("fields.addRedistribute")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
