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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Network } from "lucide-react";
import { pppoeServerService, PPPoEIPv4Pool } from "@/lib/api/pppoe-server";
import { ipPoolProblem, type PPPoEIPPoolDraft } from "@/lib/api/pppoe-server-save-ops";
import { listEditor, withDraftValue } from "@/lib/multi-value-drafts";
import { caughtMessage } from "@/lib/api-error";
import { OptionalText } from "@/components/ui/optional-text";

interface IPPoolModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingPool: PPPoEIPv4Pool | null;
  /** Configured IPv4 pool names: Add rejects them, next-pool picks from them. */
  poolNames: string[];
}

/** Mounted with a fresh key on every open, so the fields start from the pool on screen. */
export function IPPoolModal({ open, onOpenChange, onSuccess, existingPool, poolNames }: IPPoolModalProps) {
  const t = useTranslations("pppoeServerSettings");
  const tc = useTranslations("common");
  const isEdit = !!existingPool;
  const [draft, setDraft] = useState<PPPoEIPPoolDraft>(() => ({
    name: existingPool?.name || "",
    ranges: existingPool?.ranges || [],
    next_pool: existingPool?.next_pool || "",
  }));
  // Text still in the range add box; saved with the list so a typed range is not lost.
  const [rangeDraft, setRangeDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const update = (patch: Partial<PPPoEIPPoolDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved: PPPoEIPPoolDraft = { ...draft, ranges: withDraftValue(draft.ranges, rangeDraft) };
    const issue = ipPoolProblem(existingPool, saved, poolNames);
    if (issue) {
      const { problem, params } = issue;
      setError(problem === "poolNameRequired" || problem === "poolExists" || problem === "poolNameInvalid"
        ? t(problem, params)
        : t(`ipPool.${problem}`, params));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await pppoeServerService.saveIPPool(existingPool, saved);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("ipPool.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Network className="h-5 w-5 text-primary" />
            {isEdit ? t("ipPool.editTitle") : t("ipPool.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("ipPool.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="pppoe-pool-name">{t("poolName")}</Label>
            <Input
              id="pppoe-pool-name"
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "pool1" })}
              disabled={isEdit}
            />
          </div>

          <MultiValueInput
            id="pppoe-pool-ranges"
            label={t("ipPool.ranges")}
            values={draft.ranges}
            placeholder={t("ipPool.rangePlaceholder")}
            onChange={editList((ranges: string[]) => update({ ranges }))}
            draft={rangeDraft}
            onDraftChange={editList(setRangeDraft)}
            disabled={loading}
          />

          <div className="space-y-2">
            <Label htmlFor="pppoe-pool-next"><OptionalText label={t("ipPool.nextPool")} /></Label>
            <NamedListSelect
              id="pppoe-pool-next"
              value={draft.next_pool}
              names={poolNames.filter((name) => name !== (existingPool?.name ?? draft.name.trim()))}
              onValueChange={(next_pool) => update({ next_pool })}
              disabled={loading}
            />
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : t("createPool")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
