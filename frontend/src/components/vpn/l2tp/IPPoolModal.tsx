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
import { Badge } from "@/components/ui/badge";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { AlertCircle, Loader2, Network, X } from "lucide-react";
import { l2tpService, L2TPClientIPPool } from "@/lib/api/l2tp";
import { ipPoolProblem, type L2TPIPPoolDraft } from "@/lib/api/l2tp-pool-save-ops";
import { ApiError } from "@/lib/types/api";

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
  const [rangeInput, setRangeInput] = useState("");
  const [nextPool, setNextPool] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(existingPool?.name || "");
      setRanges(existingPool?.ranges || []);
      setNextPool(existingPool?.next_pool || "");
      setRangeInput("");
      setError(null);
    }
  }, [open, existingPool]);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const addRange = () => {
    const val = rangeInput.trim();
    if (val && !ranges.includes(val)) {
      setRanges([...ranges, val]);
      setRangeInput("");
    }
  };

  const handleSubmit = async () => {
    // A range typed but not added yet is saved too.
    const typed = rangeInput.trim();
    const draft: L2TPIPPoolDraft = {
      name,
      ranges: typed && !ranges.includes(typed) ? [...ranges, typed] : ranges,
      next_pool: nextPool,
    };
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
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Network className="h-5 w-5 text-primary" />
            {isEdit ? t("ipPool.titleEdit") : t("ipPool.titleCreate")}
          </DialogTitle>
          <DialogDescription>{t("ipPool.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("shared.poolName")}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="pool1" disabled={isEdit} />
          </div>

          <div className="space-y-2">
            <Label>{t("ipPool.ranges")}</Label>
            <div className="flex gap-2">
              <Input
                value={rangeInput}
                onChange={(e) => setRangeInput(e.target.value)}
                placeholder={t("ipPool.rangePlaceholder")}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addRange(); } }}
                className="flex-1"
              />
              <Button type="button" variant="outline" size="sm" onClick={addRange}>{tc("add")}</Button>
            </div>
            <div className="flex flex-wrap gap-1">
              {ranges.map((r) => (
                <Badge key={r} variant="secondary" className="gap-1 font-mono text-xs">
                  {r}
                  <button type="button" onClick={() => setRanges(ranges.filter((x) => x !== r))}>
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t("ipPool.nextPool")}</Label>
            <NamedListSelect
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
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : t("shared.createPool")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
