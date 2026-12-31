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
import { Checkbox } from "@/components/ui/checkbox";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { NumberField } from "@/components/ui/number-field";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { BroadcastRelayInstance, BroadcastRelayRanges } from "@/lib/api/broadcast-relay";
import {
  broadcastRelayProblem,
  draftFromInstance,
  normalizeBroadcastRelayDraft,
  type BroadcastRelayDraft,
} from "@/lib/api/broadcast-relay-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";
import { isFieldRange } from "@/lib/save-issue";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored instance to edit, or null to add one. */
  instance: BroadcastRelayInstance | null;
  ranges: BroadcastRelayRanges;
  /** Configured instance ids; a new instance may not reuse one. */
  existingIds: string[];
  onSubmit: (instance: BroadcastRelayInstance) => Promise<void>;
}

/** Seeded from props on mount; the page remounts it with a new `key` on every open. */
export function BroadcastRelayInstanceModal({
  open,
  onOpenChange,
  instance,
  ranges,
  existingIds,
  onSubmit,
}: Props) {
  const t = useTranslations("broadcastRelay");
  const tc = useTranslations("common");
  const rangeLabels = {
    idRange: t("modal.instanceId"),
    portRange: t("modal.udpPort"),
  };
  const isEditMode = !!instance;

  const [draft, setDraft] = useState<BroadcastRelayDraft>(() => draftFromInstance(instance));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<BroadcastRelayDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = broadcastRelayProblem(draft, ranges, isEditMode ? [] : existingIds);
    if (issue) {
      setError(
        isDescriptionProblem(issue.problem) ? tc(issue.problem, issue.params)
          : isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
          : t(`modal.${issue.problem}`, issue.params),
      );
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await onSubmit(normalizeBroadcastRelayDraft(draft));
      onOpenChange(false);
    } catch (err: unknown) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditMode ? t("modal.editTitle") : t("modal.addTitle")}</DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("modal.editDescription", { id: instance.id })
              : t("modal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 pb-2">
          <NumberField
            id="br-instance-id"
            label={t("modal.instanceId")}
            value={draft.id}
            onChange={(id) => update({ id })}
            range={ranges.instance_id}
            disabled={isEditMode || loading}
            inputClassName={isEditMode ? "bg-muted" : undefined}
            mono
          />

          <NumberField
            id="br-port"
            label={t("modal.udpPort")}
            value={draft.port}
            onChange={(port) => update({ port })}
            range={ranges.port}
            placeholder={t("modal.udpPortPlaceholder")}
            disabled={loading}
            mono
          />

          <div className="space-y-2">
            <Label htmlFor="br-interfaces">{t("modal.interfaces")}</Label>
            <InterfaceMultiSelect
              id="br-interfaces"
              values={draft.interfaces}
              onChange={(interfaces) => update({ interfaces })}
              placeholder={t("modal.selectInterface")}
              disabled={loading}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="br-address">{tc("sourceAddress")}</Label>
            <Input
              id="br-address"
              value={draft.address}
              onChange={(e) => update({ address: e.target.value })}
              disabled={loading}
              placeholder={t("modal.sourceAddressPlaceholder")}
              className="font-mono"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="br-description">{tc("description")}</Label>
            <Input
              id="br-description"
              value={draft.description}
              onChange={(e) => update({ description: e.target.value })}
              disabled={loading}
              placeholder={tc("optionalDescription")}
              maxLength={DESCRIPTION_MAX_BYTES}
            />
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="br-disabled"
              checked={draft.disabled}
              onCheckedChange={(checked) => update({ disabled: checked === true })}
              disabled={loading}
            />
            <Label htmlFor="br-disabled" className="cursor-pointer">
              {t("modal.disableInstance")}
            </Label>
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
              t("content.addInstance")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
