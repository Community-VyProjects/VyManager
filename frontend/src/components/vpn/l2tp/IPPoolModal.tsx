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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Loader2, Network } from "lucide-react";
import { l2tpService, L2TPClientIPPool } from "@/lib/api/l2tp";
import { ipPoolProblem, type L2TPIPPoolDraft } from "@/lib/api/l2tp-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { caughtMessage } from "@/lib/api-error";

interface IPPoolModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingPool: L2TPClientIPPool | null;
  /** Every configured IPv4 pool: next-pool picks one, Add rejects their names, the loop check walks them. */
  pools: L2TPClientIPPool[];
}

/** Mounted with a fresh key on every open, so the fields start from the pool on screen. */
export function IPPoolModal({ open, onOpenChange, onSuccess, existingPool, pools }: IPPoolModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const isEdit = !!existingPool;
  const [draft, setDraft] = useState<L2TPIPPoolDraft>(() => ({
    name: existingPool?.name || "",
    ranges: existingPool?.ranges || [],
    next_pool: existingPool?.next_pool || "",
  }));
  // Text still in the range add box; saved with the list so a typed range is not lost.
  const [pendingRange, setPendingRange] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<L2TPIPPoolDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved: L2TPIPPoolDraft = { ...draft, ranges: withPendingValue(draft.ranges, pendingRange) };
    const issue = ipPoolProblem(existingPool, saved, pools);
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
      await l2tpService.saveIPPool(existingPool, saved);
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
            {isEdit ? t("ipPool.titleEdit") : t("ipPool.titleCreate")}
          </DialogTitle>
          <DialogDescription>{t("ipPool.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="l2tp-pool-name">{t("poolName")}</Label>
            <Input
              id="l2tp-pool-name"
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "pool1" })}
              disabled={isEdit}
            />
          </div>

          <MultiValueInput
            id="l2tp-pool-range"
            label={t("ipPool.ranges")}
            values={draft.ranges}
            placeholder={t("ipPool.rangePlaceholder")}
            onChange={(ranges) => {
              update({ ranges });
              setError(null);
            }}
            draft={pendingRange}
            onDraftChange={(text) => {
              setPendingRange(text);
              setError(null);
            }}
            disabled={loading}
          />

          <div className="space-y-2">
            <Label htmlFor="l2tp-pool-next">{t("ipPool.nextPool")}</Label>
            <NamedListSelect
              id="l2tp-pool-next"
              value={draft.next_pool}
              names={pools.map((pool) => pool.name).filter((name) => name !== (existingPool?.name ?? draft.name.trim()))}
              onValueChange={(next_pool) => update({ next_pool })}
              disabled={loading}
            />
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : t("createPool")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
