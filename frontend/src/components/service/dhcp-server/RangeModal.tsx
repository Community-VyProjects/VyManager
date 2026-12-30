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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Network, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { dhcpServerService, type DHCPCapabilitiesResponse, type DHCPRange, type DHCPSharedNetwork } from "@/lib/api/dhcp-server";
import { lockedIdentity, modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { DhcpCatalogFields } from "./DhcpCatalogFields";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  catalogCreateOps,
  catalogDraftFrom,
  catalogOps,
  catalogProblem,
  type CatalogDraft,
} from "./dhcp-catalog";
import { useCatalogProblemText } from "./useCatalogProblemText";
import {
  emptyRangeDraft,
  nextRangeId,
  rangeDraftFrom,
  submitRangeCreate,
  submitRangeUpdate,
  validateRangeCreate,
  validateRangeShared,
  type RangeDraft,
} from "./dhcp-form";

const NO_LEAVES: never[] = [];

interface RangeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  network: DHCPSharedNetwork;
  capabilities: DHCPCapabilitiesResponse;
  existing?: { subnet: string; range: DHCPRange } | null;
  /** Names of the configured client classes, for the range's client-class pick. */
  clientClasses: string[];
}

export function RangeModal({
  open,
  onOpenChange,
  onSuccess,
  network,
  capabilities,
  existing,
  clientClasses,
}: RangeModalProps) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  const problemText = useCatalogProblemText();
  const isEdit = modalIsEdit(existing);
  const rangeLeaves = capabilities.catalog?.range ?? NO_LEAVES;
  // The page remounts this dialog on every open, so the drafts start from the stored range.
  const [draft, setDraft] = useState<RangeDraft>(() => {
    if (existing) return rangeDraftFrom(existing.subnet, existing.range);
    const next = emptyRangeDraft();
    if (network.subnets.length === 1) {
      next.subnet = network.subnets[0].subnet;
    }
    return next;
  });
  const [catalogOriginal] = useState<CatalogDraft>(() => catalogDraftFrom(rangeLeaves, existing?.range.catalog));
  const [catalogDraft, setCatalogDraft] = useState<CatalogDraft>(catalogOriginal);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (fields: Partial<RangeDraft>) =>
    setDraft((current) => ({ ...current, ...fields }));

  const lockedSubnet = lockedIdentity(existing, (record) => record.subnet, draft.subnet);

  const handleClose = () => {
    setError(null);
    onOpenChange(false);
  };

  const handleSubmit = async () => {
    const validationError = existing
      ? validateRangeShared(draft, network, existing.range.range_id)
      : validateRangeCreate(draft, network);
    if (validationError) {
      setError(typeof validationError === "string" ? t(validationError) : t(validationError.problem, validationError.params));
      return;
    }
    const badOption = catalogProblem(rangeLeaves, catalogDraft);
    if (badOption) {
      setError(problemText(badOption));
      return;
    }

    const write = modalWriteKind(existing ? { name: existing.range.range_id } : null);
    setLoading(true);
    setError(null);

    try {
      if (write.kind === "update" && existing) {
        const follow = catalogOps(
          "set_range_catalog",
          "delete_range_catalog",
          rangeLeaves,
          catalogOriginal,
          catalogDraft,
          existing.range.range_id,
        );
        await submitRangeUpdate(network.name, existing, draft, dhcpServerService, follow);
      } else {
        const rangeId = nextRangeId(network, draft.subnet);
        const follow = catalogCreateOps("set_range_catalog", rangeLeaves, catalogDraft, rangeId);
        await submitRangeCreate(network.name, draft, rangeId, dhcpServerService, follow);
      }
      handleClose();
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t("range.updateFailed") : t("range.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[450px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isEdit ? <Pencil className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
            {isEdit ? t("range.editTitle") : t("range.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("range.editDescription")
              : t("range.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4 py-4 min-w-0">
          <div className="flex items-center gap-2 text-sm text-muted-foreground bg-muted/50 rounded-lg p-3">
            <Network className="h-4 w-4" />
            <span>
              {tc("inlineLabel", { label: t("network") })}{" "}
              <span className="font-medium text-foreground">{network.name}</span>
            </span>
          </div>

          <div className="space-y-2">
            <Label htmlFor="subnet">{t("subnet")}</Label>
            <Select
              value={lockedSubnet.value}
              onValueChange={(value) => patch({ subnet: value })}
              disabled={lockedSubnet.disabled || loading}
            >
              <SelectTrigger id="subnet">
                <SelectValue placeholder={t("selectSubnet")} />
              </SelectTrigger>
              <SelectContent>
                {network.subnets.map((subnet) => (
                  <SelectItem key={subnet.subnet} value={subnet.subnet}>
                    {subnet.subnet}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {isEdit
                ? t("subnetLocked")
                : t("range.subnetHelp")}
            </p>
          </div>

          {isEdit && existing && (
            <div className="space-y-2">
              <Label htmlFor="range-id">{t("range.rangeId")}</Label>
              <output id="range-id" className="flex items-center gap-2">
                <Badge variant="secondary" className="font-mono">
                  {existing.range.range_id}
                </Badge>
              </output>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="start-ip">{t("range.startIp")}</Label>
            <Input
              id="start-ip"
              placeholder={t("examplePlaceholder", { example: "192.168.1.100" })}
              value={draft.startIp}
              onChange={(e) => patch({ startIp: e.target.value })}
              className="font-mono"
            />
            <p className="text-xs text-muted-foreground">
              {t("range.startIpHelp")}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="stop-ip">{t("range.stopIp")}</Label>
            <Input
              id="stop-ip"
              placeholder={t("examplePlaceholder", { example: "192.168.1.200" })}
              value={draft.stopIp}
              onChange={(e) => patch({ stopIp: e.target.value })}
              className="font-mono"
            />
            <p className="text-xs text-muted-foreground">
              {t("range.stopIpHelp")}
            </p>
          </div>

          <DhcpCatalogFields
            leaves={rangeLeaves}
            values={catalogDraft}
            onChange={(token, value) =>
              setCatalogDraft((current) => ({ ...current, [token]: value }))
            }
            idPrefix="range-dhcp"
            picks={{ "client-class": clientClasses }}
            disabled={loading}
          />

          <FormErrorLine message={error} />
        </fieldset>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading
              ? isEdit
                ? tc("saving")
                : tc("creating")
              : isEdit
                ? tc("saveChanges")
                : t("range.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
