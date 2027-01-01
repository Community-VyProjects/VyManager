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
import { ipoeServerService, IPoEClientIPPool } from "@/lib/api/ipoe-server";
import { type AccelPppPoolDraft, ipPoolProblem } from "@/lib/api/accel-ppp-rules";
import { listEditor, withDraftValue } from "@/lib/multi-value-drafts";
import { caughtMessage } from "@/lib/api-error";
import { OptionalText } from "@/components/ui/optional-text";

interface IPPoolModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingPool: IPoEClientIPPool | null;
  /** Every configured IPv4 pool: next-pool picks one, Add rejects their names, the loop check walks them. */
  pools: IPoEClientIPPool[];
}

/** Mounted with a fresh key on every open, so the fields start from the pool on screen. */
export function IPPoolModal({ open, onOpenChange, onSuccess, existingPool, pools }: IPPoolModalProps) {
  const t = useTranslations("ipoeServer");
  const ta = useTranslations("accelPpp");
  const tc = useTranslations("common");
  const isEdit = !!existingPool;

  const [name, setName] = useState(existingPool?.name || "");
  const [ranges, setRanges] = useState<string[]>(existingPool?.ranges || []);
  // Text still in the range add box; saved with the list so a typed range is not lost.
  const [rangeDraft, setRangeDraft] = useState("");
  const [nextPool, setNextPool] = useState(existingPool?.next_pool || "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const draft: AccelPppPoolDraft = { name, ranges: withDraftValue(ranges, rangeDraft), next_pool: nextPool };
    const issue = ipPoolProblem(existingPool, draft, pools);
    if (issue) {
      setError(ta(issue.problem, issue.params));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await ipoeServerService.saveIPPool(existingPool, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("ipPoolModal.saveFailed")));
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

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ipoe-pool-name">{t("poolName")}</Label>
            <Input
              id="ipoe-pool-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("examplePlaceholder", { example: "pool1" })}
              disabled={isEdit}
            />
          </div>

          <MultiValueInput
            id="ipoe-pool-ranges"
            label={t("pools.ranges")}
            values={ranges}
            placeholder={t("ipPoolModal.rangePlaceholder")}
            onChange={editList(setRanges)}
            draft={rangeDraft}
            onDraftChange={editList(setRangeDraft)}
          />

          <div className="space-y-2">
            <Label htmlFor="ipoe-next-pool"><OptionalText label={t("pools.nextPool")} /></Label>
            <NamedListSelect
              id="ipoe-next-pool"
              value={nextPool}
              names={pools.map((pool) => pool.name).filter((pool) => pool !== (existingPool?.name ?? name.trim()))}
              onValueChange={setNextPool}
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
