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
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Database, Loader2 } from "lucide-react";
import { ipsecService, RAPool, IPSecCapabilities } from "@/lib/api/ipsec";
import { raPoolProblem, type RAPoolDraft } from "@/lib/api/ipsec-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { caughtMessage } from "@/lib/api-error";

interface PoolModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPSecCapabilities | null;
  existingPool: RAPool | null;
  /** Configured pool names; Add rejects them. */
  poolNames: string[];
}

/** Mounted with a fresh key on every open, so the fields start from the pool on screen. */
export function PoolModal({ open, onOpenChange, onSuccess, capabilities, existingPool, poolNames }: PoolModalProps) {
  const t = useTranslations("ipsecSettings");
  const tm = useTranslations("ipsec");
  const tc = useTranslations("common");
  const isEdit = !!existingPool;
  const rangeSupported = !!capabilities?.features.pool_range.supported;
  const [draft, setDraft] = useState<RAPoolDraft>(() => ({
    name: existingPool?.name || "",
    prefix: existingPool?.prefix || "",
    name_servers: existingPool?.name_servers || [],
    exclude: existingPool?.exclude || [],
    range_start: existingPool?.range_start || "",
    range_stop: existingPool?.range_stop || "",
  }));
  const [pendingNameServer, setPendingNameServer] = useState("");
  const [pendingExclude, setPendingExclude] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<RAPoolDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved: RAPoolDraft = {
      ...draft,
      name_servers: withPendingValue(draft.name_servers, pendingNameServer),
      exclude: withPendingValue(draft.exclude, pendingExclude),
    };
    const issue = raPoolProblem(existingPool, saved, poolNames, rangeSupported);
    if (issue) {
      const { problem, params } = issue;
      setError(problem === "nameRequired" ? t("pool.nameRequired")
        : problem === "nameExists" ? tc("alreadyConfigured", { name: params.name })
          : problem === "prefixInvalid" || problem === "excludeInvalid" ? tm("modal.prefixInvalid", params)
            : problem === "rangeAddressInvalid" || problem === "nameServerInvalid" ? tm("modal.addressInvalid", params)
          : t(`pool.${problem}`, params));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await ipsecService.saveRAPool(existingPool, saved, rangeSupported);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("pool.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Database className="h-5 w-5 text-primary" />
            {isEdit ? t("pool.titleEdit") : t("pool.titleCreate")}
          </DialogTitle>
          <DialogDescription>{t("pool.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={(e) => e.preventDefault()}>
          <fieldset disabled={loading} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="pool-name">{tc("name")}</Label>
              <Input
                id="pool-name"
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
                placeholder={tm("modal.examplePlaceholder", { example: "ra-pool" })}
                disabled={isEdit}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pool-prefix">{tm("page.pool.prefix")}</Label>
              <Input
                id="pool-prefix"
                value={draft.prefix}
                onChange={(e) => update({ prefix: e.target.value })}
                placeholder={tm("modal.examplePlaceholder", { example: "10.10.0.0/24" })}
                className="font-mono"
              />
            </div>
            {rangeSupported && (
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="pool-range-start">{t("pool.rangeStart")}</Label>
                  <Input
                    id="pool-range-start"
                    value={draft.range_start}
                    onChange={(e) => update({ range_start: e.target.value })}
                    placeholder={tm("modal.examplePlaceholder", { example: "10.10.0.10" })}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pool-range-stop">{t("pool.rangeStop")}</Label>
                  <Input
                    id="pool-range-stop"
                    value={draft.range_stop}
                    onChange={(e) => update({ range_stop: e.target.value })}
                    placeholder={tm("modal.examplePlaceholder", { example: "10.10.0.250" })}
                    className="font-mono"
                  />
                </div>
              </div>
            )}
            <MultiValueInput
              id="pool-name-servers"
              label={tm("page.pool.dnsServers")}
              values={draft.name_servers}
              onChange={(name_servers) => update({ name_servers })}
              draft={pendingNameServer}
              onDraftChange={setPendingNameServer}
              placeholder={tm("modal.examplePlaceholder", { example: "10.10.0.1" })}
              disabled={loading}
            />
            <MultiValueInput
              id="pool-exclude"
              label={tm("page.pool.exclude")}
              values={draft.exclude}
              onChange={(exclude) => update({ exclude })}
              draft={pendingExclude}
              onDraftChange={setPendingExclude}
              placeholder={tm("modal.examplePlaceholder", { example: "10.10.0.1/32" })}
              disabled={loading}
            />
          </fieldset>
        </form>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : t("pool.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
