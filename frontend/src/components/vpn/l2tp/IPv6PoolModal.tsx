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
import { AlertCircle, Loader2, Network, Plus, Trash2 } from "lucide-react";
import { l2tpService, L2TPClientIPv6Pool } from "@/lib/api/l2tp";
import {
  ipv6PoolProblem,
  type L2TPIPv6DelegateRow,
  type L2TPIPv6PrefixRow,
} from "@/lib/api/l2tp-pool-save-ops";
import { ApiError } from "@/lib/types/api";

interface IPv6PoolModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingPool: L2TPClientIPv6Pool | null;
  /** Configured IPv6 pool names; Add rejects them. */
  poolNames: string[];
}

export function IPv6PoolModal({ open, onOpenChange, onSuccess, existingPool, poolNames }: IPv6PoolModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const isEdit = !!existingPool;

  const [name, setName] = useState("");
  const [prefixes, setPrefixes] = useState<L2TPIPv6PrefixRow[]>([]);
  const [delegates, setDelegates] = useState<L2TPIPv6DelegateRow[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      if (existingPool) {
        setName(existingPool.name);
        setPrefixes((existingPool.prefixes || []).map((p) => ({ prefix: p.prefix, mask: p.mask || "" })));
        setDelegates((existingPool.delegates || []).map((d) => ({ prefix: d.prefix, delegation_prefix: d.delegation_prefix || "" })));
      } else {
        setName("");
        setPrefixes([{ prefix: "", mask: "" }]);
        setDelegates([]);
      }
      setError(null);
    }
  }, [open, existingPool]);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const updatePrefix = (index: number, patch: Partial<L2TPIPv6PrefixRow>) => {
    setPrefixes(prefixes.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const updateDelegate = (index: number, patch: Partial<L2TPIPv6DelegateRow>) => {
    setDelegates(delegates.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const handleSubmit = async () => {
    const draft = { name, prefixes, delegates };
    const issue = ipv6PoolProblem(existingPool, draft, poolNames);
    if (issue) {
      const { problem, prefix } = issue;
      setError(problem === "poolNameRequired" || problem === "poolExists"
        ? t(`shared.${problem}`)
        : t(`ipv6Pool.${problem}`, { prefix }));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await l2tpService.saveIPv6Pool(existingPool, draft);
      if (result.success) {
        onOpenChange(false);
        onSuccess();
      } else {
        setError(result.error || t("ipv6Pool.saveFailed"));
      }
    } catch (err) {
      setError((err as ApiError).message || t("ipv6Pool.saveFailed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Network className="h-5 w-5 text-primary" />
            {isEdit ? t("ipv6Pool.titleEdit") : t("ipv6Pool.titleCreate")}
          </DialogTitle>
          <DialogDescription>{t("ipv6Pool.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("shared.poolName")}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="ipv6-pool1" disabled={isEdit} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>{t("ipv6Pool.prefixes")}</Label>
              <Button type="button" variant="ghost" size="sm" onClick={() => setPrefixes([...prefixes, { prefix: "", mask: "" }])}>
                <Plus className="h-3 w-3 mr-1" /> {tc("add")}
              </Button>
            </div>
            {prefixes.map((p, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  value={p.prefix}
                  onChange={(e) => updatePrefix(i, { prefix: e.target.value })}
                  placeholder="2001:db8::/48"
                  className="flex-1"
                />
                <Input
                  value={p.mask}
                  onChange={(e) => updatePrefix(i, { mask: e.target.value })}
                  placeholder={t("ipv6Pool.maskPlaceholder")}
                  className="w-32"
                />
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => setPrefixes(prefixes.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>{t("ipv6Pool.delegatePrefixes")}</Label>
              <Button type="button" variant="ghost" size="sm" onClick={() => setDelegates([...delegates, { prefix: "", delegation_prefix: "" }])}>
                <Plus className="h-3 w-3 mr-1" /> {tc("add")}
              </Button>
            </div>
            {delegates.map((d, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  value={d.prefix}
                  onChange={(e) => updateDelegate(i, { prefix: e.target.value })}
                  placeholder="2001:db8:1::/48"
                  className="flex-1"
                />
                <Input
                  value={d.delegation_prefix}
                  onChange={(e) => updateDelegate(i, { delegation_prefix: e.target.value })}
                  placeholder={t("ipv6Pool.delegationPlaceholder")}
                  className="w-36"
                />
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => setDelegates(delegates.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))}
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
