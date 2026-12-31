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
import { l2tpService, L2TPCapabilities, L2TPRadiusServer } from "@/lib/api/l2tp";
import { radiusServerProblem, type L2TPRadiusServerDraft } from "@/lib/api/l2tp-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

interface RadiusServerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: L2TPCapabilities;
  existingServer: L2TPRadiusServer | null;
  /** Configured server addresses; Add rejects them. */
  configuredServers: string[];
}

/** Mounted with a fresh key on every open, so the fields start from the server on screen. */
export function RadiusServerModal({ open, onOpenChange, onSuccess, capabilities, existingServer, configuredServers }: RadiusServerModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const rangeLabels = {
    portRange: t("radiusServer.authPort"),
    acctPortRange: t("radiusServer.acctPort"),
    priorityRange: t("priority"),
    failTimeRange: t("radiusServer.failTime"),
  };
  const isEdit = !!existingServer;
  // The key is required, so it loads blank: blank keeps the stored one.
  const [draft, setDraft] = useState<L2TPRadiusServerDraft>(() => ({
    address: existingServer?.address || "",
    key: "",
    port: existingServer?.port || "",
    acct_port: existingServer?.acct_port || "",
    priority: existingServer?.priority || "",
    fail_time: existingServer?.fail_time || "",
    disabled: existingServer?.disabled || false,
    backup: existingServer?.backup || false,
    disable_accounting: existingServer?.disable_accounting || false,
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<L2TPRadiusServerDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = radiusServerProblem(existingServer, draft, capabilities.ranges, configuredServers);
    if (issue) {
      const { problem, params } = issue;
      setError(
        isSecretMaskProblem(problem) ? tc(problem, { field: t("radiusServer.sharedKey") })
          : isFieldRange(rangeLabels, problem) ? tc("rangeError", { field: rangeLabels[problem], ...params })
          : t(`radiusServer.${problem}`, params),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await l2tpService.saveRadiusServer(existingServer, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("radiusServer.saveFailed")));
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
            {isEdit ? t("radiusServer.titleEdit") : t("radiusServer.titleAdd")}
          </DialogTitle>
          <DialogDescription>{t("radiusServer.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="l2tp-srv-address">{t("radiusServer.serverAddress")}</Label>
            <Input
              id="l2tp-srv-address"
              value={draft.address}
              onChange={(e) => update({ address: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "10.0.0.100" })}
              disabled={isEdit}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="l2tp-srv-key">{t("radiusServer.sharedKey")}</Label>
            <SecretInput
              id="l2tp-srv-key"
              value={draft.key}
              onChange={(e) => update({ key: e.target.value })}
              placeholder={existingServer?.key ? t("leaveBlankToKeep") : t("radiusServer.enterSharedKey")}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="l2tp-srv-port"
              label={t("radiusServer.authPort")}
              value={draft.port}
              onChange={(port) => update({ port })}
              range={capabilities.ranges.port}
              placeholder={tc("defaultPlaceholder", { value: "1812" })}
            />
            <NumberField
              id="l2tp-srv-acct-port"
              label={t("radiusServer.acctPort")}
              value={draft.acct_port}
              onChange={(acct_port) => update({ acct_port })}
              range={capabilities.ranges.port}
              placeholder={tc("defaultPlaceholder", { value: "1813" })}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="l2tp-srv-priority"
              label={t("priority")}
              value={draft.priority}
              onChange={(priority) => update({ priority })}
              range={capabilities.ranges.radius_priority}
            />
            <NumberField
              id="l2tp-srv-fail-time"
              label={t("radiusServer.failTime")}
              value={draft.fail_time}
              onChange={(fail_time) => update({ fail_time })}
              range={capabilities.ranges.radius_fail_time}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox id="l2tp-srv-disabled" checked={draft.disabled} onCheckedChange={(v) => update({ disabled: !!v })} />
              <Label htmlFor="l2tp-srv-disabled" className="cursor-pointer">{tc("disabled")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="l2tp-srv-backup" checked={draft.backup} onCheckedChange={(v) => update({ backup: !!v })} />
              <Label htmlFor="l2tp-srv-backup" className="cursor-pointer">{t("radiusServer.backupServer")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="l2tp-srv-no-acct"
                checked={draft.disable_accounting}
                onCheckedChange={(v) => update({ disable_accounting: !!v })}
              />
              <Label htmlFor="l2tp-srv-no-acct" className="cursor-pointer">{t("radiusServer.disableAccounting")}</Label>
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : t("adding")}</> : isEdit ? tc("saveChanges") : tc("addServer")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
