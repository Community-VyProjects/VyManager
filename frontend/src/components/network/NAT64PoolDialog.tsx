"use client";

import { useState, type FormEvent } from "react";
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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { nat64Service, type NAT64Ranges, type NAT64TranslationPool } from "@/lib/api/nat64";
import {
  NAT64_DESCRIPTION_MAX,
  NAT64_FIRST_POOL,
  nat64PoolProblem,
  type NAT64PoolFields,
} from "@/lib/api/nat64-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface NAT64PoolDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ruleNumber: number;
  pool: NAT64TranslationPool | null;
  /** First free pool number of the rule; null when every number is in use. */
  nextPoolNumber: number | null;
  /** Numeric bounds, from capabilities. */
  ranges: NAT64Ranges;
  onSuccess: () => void;
}

const PROTOCOLS = ["tcp", "udp", "icmp"] as const;

/** Add or edit a NAT64 translation pool; the page remounts it with a new key on every open. */
export function NAT64PoolDialog({
  open,
  onOpenChange,
  ruleNumber,
  pool,
  nextPoolNumber,
  ranges,
  onSuccess,
}: NAT64PoolDialogProps) {
  const t = useTranslations("nat64");
  const tc = useTranslations("common");
  const [fields, setFields] = useState<NAT64PoolFields>(() => ({
    address: pool?.address ?? "",
    description: pool?.description ?? "",
    port: pool?.port ?? "",
    protocol: {
      tcp: pool?.protocol?.tcp ?? false,
      udp: pool?.protocol?.udp ?? false,
      icmp: pool?.protocol?.icmp ?? false,
    },
    disable: pool?.disable ?? false,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<NAT64PoolFields>) => setFields((current) => ({ ...current, ...patch }));

  /** Esc or an overlay click does not close the dialog while a save is still running. */
  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    const target = pool ? pool.pool_number : nextPoolNumber;
    if (target === null) {
      setError(t("page.poolNumbersExhausted", { min: NAT64_FIRST_POOL, max: ranges.pool_number.max }));
      return;
    }
    const problem = nat64PoolProblem(fields, pool);
    if (problem) {
      setError(
        problem === "descriptionTooLong"
          ? t("descriptionTooLong", { max: NAT64_DESCRIPTION_MAX })
          : t(`poolDialog.${problem}`),
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (pool) {
        await nat64Service.updatePool(ruleNumber, pool, fields);
      } else {
        await nat64Service.createPool(ruleNumber, target, fields);
      }
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            {pool
              ? t("poolDialog.editTitle", { pool: String(pool.pool_number), rule: String(ruleNumber) })
              : t("poolDialog.addTitle", { rule: String(ruleNumber) })}
          </DialogTitle>
          <DialogDescription>{t("poolDialog.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSave} className="flex flex-col flex-1 min-h-0 gap-4">
          <div className="flex-1 min-h-0 overflow-y-auto pr-4">
            <fieldset disabled={saving} className="space-y-4">
              <div className="space-y-2">
                <p className="text-sm font-medium">{t("poolDialog.poolNumber")}</p>
                <div className="flex items-center h-10 px-3 rounded-md border bg-muted/50 font-mono text-sm">
                  {pool ? pool.pool_number : nextPoolNumber ?? "—"}
                  {!pool && <span className="ml-2 text-muted-foreground text-xs">{t("ruleDialog.autoAssigned")}</span>}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="nat64-pool-addr">{t("page.address")}</Label>
                <Input
                  id="nat64-pool-addr"
                  value={fields.address}
                  onChange={(e) => update({ address: e.target.value })}
                  placeholder="203.0.113.0/24"
                  className="font-mono"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="nat64-pool-desc">{tc("description")}</Label>
                <Input
                  id="nat64-pool-desc"
                  value={fields.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={t("poolDialog.descriptionPlaceholder")}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="nat64-pool-port">{tc("port")}</Label>
                <Input
                  id="nat64-pool-port"
                  value={fields.port}
                  onChange={(e) => update({ port: e.target.value })}
                  placeholder="10000-20000"
                  className="font-mono"
                />
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium" id="nat64-pool-protocol">{t("page.protocol")}</p>
                <div className="flex items-center gap-4" role="group" aria-labelledby="nat64-pool-protocol">
                  {PROTOCOLS.map((protocol) => (
                    <div key={protocol} className="flex items-center gap-2">
                      <Checkbox
                        id={`nat64-pool-${protocol}`}
                        checked={fields.protocol[protocol]}
                        onCheckedChange={(checked) =>
                          update({ protocol: { ...fields.protocol, [protocol]: checked === true } })
                        }
                      />
                      <Label htmlFor={`nat64-pool-${protocol}`} className="cursor-pointer text-sm font-mono">
                        {protocol}
                      </Label>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="nat64-pool-disable"
                  checked={fields.disable}
                  onCheckedChange={(checked) => update({ disable: checked === true })}
                />
                <Label htmlFor="nat64-pool-disable" className="cursor-pointer">
                  {t("poolDialog.disablePool")}
                </Label>
              </div>
            </fieldset>
          </div>

          <FormErrorLine message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("saving") : tc("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
