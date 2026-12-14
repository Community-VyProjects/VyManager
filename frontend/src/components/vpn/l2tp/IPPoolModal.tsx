"use client";

import { useState, useEffect } from "react";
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
import { ipPoolProblem, type L2TPIPPoolDraft } from "@/lib/api/l2tp-pool-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import type { ApiError } from "@/lib/types/api";

interface IPPoolModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingPool: L2TPClientIPPool | null;
  /** Every configured IPv4 pool name: next-pool picks one, Add rejects them. */
  poolNames: string[];
}

export function IPPoolModal({ open, onOpenChange, onSuccess, existingPool, poolNames }: IPPoolModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const isEdit = !!existingPool;

  const [name, setName] = useState("");
  const [ranges, setRanges] = useState<string[]>([]);
  const [pendingRange, setPendingRange] = useState("");
  const [nextPool, setNextPool] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(existingPool?.name || "");
      setRanges(existingPool?.ranges || []);
      setNextPool(existingPool?.next_pool || "");
      setPendingRange("");
      setError(null);
    }
  }, [open, existingPool]);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  /** A list edit (chip added or removed, add-box text typed) clears the last save-check error. */
  const editList = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setError(null);
  };

  const handleSubmit = async () => {
    // A range typed but not added with + is saved too, not dropped.
    const draft: L2TPIPPoolDraft = { name, ranges: withPendingValue(ranges, pendingRange), next_pool: nextPool };
    const problem = ipPoolProblem(existingPool, draft, poolNames);
    if (problem) {
      setError(problem === "nextPoolSelf" || problem === "nextPoolWithoutRange" ? t(`ipPool.${problem}`) : t(`shared.${problem}`));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await l2tpService.saveIPPool(existingPool, draft);
      if (result.success) {
        onOpenChange(false);
        onSuccess();
      } else {
        setError(result.error || t("shared.saveFailedPool"));
      }
    } catch (err) {
      setError((err as ApiError).message || t("shared.saveFailedPool"));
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

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="l2tp-pool-name">{t("shared.poolName")}</Label>
            <Input
              id="l2tp-pool-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="pool1"
              disabled={isEdit || loading}
            />
          </div>

          <MultiValueInput
            id="l2tp-pool-range"
            label={t("ipPool.ranges")}
            values={ranges}
            onChange={editList(setRanges)}
            draft={pendingRange}
            onDraftChange={editList(setPendingRange)}
            placeholder={t("ipPool.rangePlaceholder")}
            disabled={loading}
          />

          <div className="space-y-2">
            <Label htmlFor="l2tp-pool-next">{t("ipPool.nextPool")}</Label>
            <NamedListSelect
              id="l2tp-pool-next"
              value={nextPool}
              names={poolNames.filter((pool) => pool !== (existingPool?.name ?? name.trim()))}
              disabled={loading}
              onValueChange={setNextPool}
            />
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : t("shared.createPool")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
