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
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import type { ListenAddress, WebProxyCapabilities } from "@/lib/api/webproxy";
import {
  listenAddressDraft,
  listenAddressFromDraft,
  listenAddressProblem,
  type ListenAddressDraft,
  type ListenAddressField,
} from "@/lib/api/webproxy-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  listenAddress: ListenAddress | null;
  /** The configured listen addresses (Add refuses a taken one). */
  existingAddresses: string[];
  caps: WebProxyCapabilities;
  onSubmit: (addr: ListenAddress) => Promise<void>;
}

export function WebProxyListenAddressModal({ open, onOpenChange, listenAddress, existingAddresses, caps, onSubmit }: Props) {
  const t = useTranslations("webproxy");
  const tc = useTranslations("common");
  const isEdit = !!listenAddress;
  const [draft, setDraft] = useState<ListenAddressDraft>(() => listenAddressDraft(listenAddress));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<ListenAddressDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const fieldLabels: Record<ListenAddressField, string> = {
    address: t("listen.ipv4Address"),
    port: tc("port"),
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const problem = listenAddressProblem(draft, caps.ranges, existingAddresses, isEdit);
    if (problem) {
      setError(
        problem.key === "range"
          ? tc("rangeError", { ...problem.values, field: fieldLabels[problem.field] })
          : t(`errors.${problem.key}`, { ...problem.values, field: fieldLabels[problem.field] }),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(listenAddressFromDraft(draft));
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("listen.editTitle") : t("listen.addTitle")}</DialogTitle>
          <DialogDescription>{t("listen.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="la-address">{t("listen.ipv4Address")}</Label>
            <Input
              id="la-address"
              value={draft.address}
              onChange={(e) => update({ address: e.target.value })}
              placeholder="192.168.1.1"
              disabled={isEdit}
              className={isEdit ? "bg-muted font-mono" : "font-mono"}
            />
          </div>
          <NumberField
            id="la-port"
            label={tc("port")}
            range={caps.ranges.listen_port}
            value={draft.port}
            onChange={(port) => update({ port })}
            mono
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id="la-transparent"
              checked={draft.disableTransparent}
              onCheckedChange={(c) => update({ disableTransparent: c === true })}
            />
            <Label htmlFor="la-transparent" className="cursor-pointer">{t("listen.disableTransparent")}</Label>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : isEdit ? tc("saveChanges") : t("content.addAddress")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
