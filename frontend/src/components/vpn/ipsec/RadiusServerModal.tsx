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
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Server } from "lucide-react";
import { ipsecService, IPSecCapabilities, RARadiusServer } from "@/lib/api/ipsec";
import { radiusServerProblem, type RadiusServerDraft } from "@/lib/api/ipsec-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface RadiusServerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPSecCapabilities;
  existingServer: RARadiusServer | null;
  /** Configured server addresses; Add rejects them. */
  configuredServers: string[];
}

/** Mounted with a fresh key on every open, so the fields start from the server on screen. */
export function RadiusServerModal({ open, onOpenChange, onSuccess, capabilities, existingServer, configuredServers }: RadiusServerModalProps) {
  const t = useTranslations("ipsec");
  const tc = useTranslations("common");
  const isEdit = !!existingServer;
  // The key is required, so it loads blank: blank keeps the stored one.
  const [draft, setDraft] = useState<RadiusServerDraft>(() => ({
    address: existingServer?.address || "",
    key: "",
    port: existingServer?.port || "",
    disabled: !!existingServer?.disabled,
    disable_accounting: !!existingServer?.disable_accounting,
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<RadiusServerDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = radiusServerProblem(existingServer, draft, capabilities.ranges, configuredServers);
    if (issue) {
      const { problem, params } = issue;
      switch (problem) {
        case "addressExists": setError(tc("alreadyConfigured", { name: params.name })); break;
        case "addressInvalid": setError(t("modal.ipv4Invalid", params)); break;
        case "secretIsMask":
        case "secretContainsMask": setError(tc(problem, { field: t("radiusModal.key") })); break;
        case "portRange": setError(tc("rangeError", { field: tc("port"), ...params })); break;
        default: setError(t(`radiusModal.${problem}`, params));
      }
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await ipsecService.saveRadiusServer(existingServer, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("radiusModal.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Server className="h-5 w-5 text-primary" />
            {isEdit ? t("radiusModal.titleEdit") : t("radiusModal.titleCreate")}
          </DialogTitle>
          <DialogDescription>{t("radiusModal.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={(e) => e.preventDefault()}>
          <fieldset disabled={loading} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ipsec-radius-address">{t("radiusModal.address")}</Label>
              <Input
                id="ipsec-radius-address"
                value={draft.address}
                onChange={(e) => update({ address: e.target.value })}
                placeholder={t("modal.examplePlaceholder", { example: "192.0.2.10" })}
                className="font-mono"
                disabled={isEdit}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipsec-radius-key">{t("radiusModal.key")}</Label>
              <SecretInput
                id="ipsec-radius-key"
                value={draft.key}
                onChange={(e) => update({ key: e.target.value })}
                placeholder={existingServer?.key ? t("modal.leaveBlankToKeep") : undefined}
              />
            </div>
            <NumberField
              id="ipsec-radius-port"
              label={tc("port")}
              value={draft.port}
              onChange={(port) => update({ port })}
              range={capabilities.ranges.port}
              placeholder={tc("defaultPlaceholder", { value: "1812" })}
            />
            <div className="flex items-center gap-2">
              <Checkbox id="ipsec-radius-disable" checked={draft.disabled} onCheckedChange={(c) => update({ disabled: c === true })} />
              <Label htmlFor="ipsec-radius-disable" className="cursor-pointer text-sm">{tc("disabled")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="ipsec-radius-disable-accounting"
                checked={draft.disable_accounting}
                onCheckedChange={(c) => update({ disable_accounting: c === true })}
              />
              <Label htmlFor="ipsec-radius-disable-accounting" className="cursor-pointer text-sm">
                {t("radiusModal.disableAccounting")}
              </Label>
            </div>
          </fieldset>
        </form>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : tc("addServer")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
