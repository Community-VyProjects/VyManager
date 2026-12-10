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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { AlertCircle, Loader2, Network } from "lucide-react";
import { ipoeServerService, IPoEClientIPPool } from "@/lib/api/ipoe-server";
import { ipPoolProblem, type IPoEIPPoolDraft } from "@/lib/api/ipoe-server-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { ApiError } from "@/lib/types/api";

interface IPPoolModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingPool: IPoEClientIPPool | null;
  /** Every configured IPv4 pool name: next-pool picks one, Add rejects them. */
  poolNames: string[];
}

export function IPPoolModal({ open, onOpenChange, onSuccess, existingPool, poolNames }: IPPoolModalProps) {
  const t = useTranslations("ipoeServer");
  const tc = useTranslations("common");
  const isEdit = !!existingPool;

  const [name, setName] = useState("");
  const [ranges, setRanges] = useState<string[]>([]);
  // Text still in the range add box; saved with the list so a typed range is not lost.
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

  const handleSubmit = async () => {
    const draft: IPoEIPPoolDraft = { name, ranges: withPendingValue(ranges, pendingRange), next_pool: nextPool };
    const problem = ipPoolProblem(existingPool, draft, poolNames);
    if (problem) {
      setError(problem === "nextPoolSelf" || problem === "nextPoolWithoutRange" ? t(`ipPoolModal.${problem}`) : t(problem));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await ipoeServerService.saveIPPool(existingPool, draft);
      if (result.success) {
        onOpenChange(false);
        onSuccess();
      } else {
        setError(result.error || t("ipPoolModal.saveFailed"));
      }
    } catch (err) {
      setError((err as ApiError).message || t("ipPoolModal.saveFailed"));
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
            {isEdit ? t("ipPoolModal.editTitle") : t("ipPoolModal.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("ipPoolModal.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ipoe-pool-name">{t("poolName")}</Label>
            <Input id="ipoe-pool-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="pool1" disabled={isEdit} />
          </div>

          <MultiValueInput
            id="ipoe-pool-ranges"
            label={t("ipPoolModal.ranges")}
            values={ranges}
            placeholder={t("ipPoolModal.rangePlaceholder")}
            onChange={setRanges}
            draft={pendingRange}
            onDraftChange={setPendingRange}
          />

          <div className="space-y-2">
            <Label htmlFor="ipoe-next-pool">{t("ipPoolModal.nextPool")}</Label>
            <NamedListSelect
              id="ipoe-next-pool"
              value={nextPool}
              names={poolNames.filter((pool) => pool !== (existingPool?.name ?? name.trim()))}
              onValueChange={setNextPool}
            />
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive whitespace-pre-wrap">{error}</p>
          </div>
        )}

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
