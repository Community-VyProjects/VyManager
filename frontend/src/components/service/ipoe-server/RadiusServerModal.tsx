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
import { ipoeServerService, IPoECapabilities, IPoERadiusServer } from "@/lib/api/ipoe-server";
import { radiusServerProblem, type IPoERadiusServerDraft } from "@/lib/api/ipoe-server-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

interface RadiusServerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPoECapabilities;
  existingServer: IPoERadiusServer | null;
  /** Server addresses already configured; Add rejects them. */
  configuredServers: string[];
}

/** Mounted with a fresh key on every open, so the fields start from the server on screen. */
export function RadiusServerModal({ open, onOpenChange, onSuccess, capabilities, existingServer, configuredServers }: RadiusServerModalProps) {
  const t = useTranslations("ipoeServer");
  const tc = useTranslations("common");
  const rangeLabels = {
    portRange: t("radiusServerModal.authPort"),
    acctPortRange: t("radiusServerModal.acctPort"),
    priorityRange: t("radiusServerModal.priority"),
    failTimeRange: t("radiusServerModal.failTime"),
  };
  const isEdit = !!existingServer;

  const [address, setAddress] = useState(existingServer?.address || "");
  // Blank keeps the stored key; the loaded mask is never put in the field.
  const [key, setKey] = useState("");
  const [port, setPort] = useState(existingServer?.port || "");
  const [acctPort, setAcctPort] = useState(existingServer?.acct_port || "");
  const [priority, setPriority] = useState(existingServer?.priority || "");
  const [failTime, setFailTime] = useState(existingServer?.fail_time || "");
  const [disabled, setDisabled] = useState(existingServer?.disabled || false);
  const [backup, setBackup] = useState(existingServer?.backup || false);
  const [disableAccounting, setDisableAccounting] = useState(existingServer?.disable_accounting || false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const draft: IPoERadiusServerDraft = {
      address,
      key,
      port,
      acct_port: acctPort,
      priority,
      fail_time: failTime,
      disabled,
      backup,
      disable_accounting: disableAccounting,
    };
    const issue = radiusServerProblem(existingServer, draft, capabilities.ranges, configuredServers);
    if (issue) {
      setError(isSecretMaskProblem(issue.problem)
        ? tc(issue.problem, { field: t("radiusServerModal.sharedKey") })
        : isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
        : t(`radiusServerModal.${issue.problem}`, issue.params));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await ipoeServerService.saveRadiusServer(existingServer, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("radiusServerModal.saveFailed")));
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
            {isEdit ? t("radiusServerModal.editTitle") : t("radiusServerModal.addTitle")}
          </DialogTitle>
          <DialogDescription>{t("radiusServerModal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ipoe-radius-server-address">{t("radiusServerModal.address")}</Label>
            <Input
              id="ipoe-radius-server-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t("examplePlaceholder", { example: "10.0.0.100" })}
              disabled={isEdit}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ipoe-radius-server-key">{t("radiusServerModal.sharedKey")}</Label>
            <SecretInput
              id="ipoe-radius-server-key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={existingServer?.key ? t("leaveBlankToKeep") : t("radiusServerModal.enterSharedKey")}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="ipoe-radius-server-port"
              label={t("radiusServerModal.authPort")}
              value={port}
              onChange={setPort}
              range={capabilities.ranges.port}
              placeholder={tc("defaultPlaceholder", { value: "1812" })}
            />
            <NumberField
              id="ipoe-radius-server-acct-port"
              label={t("radiusServerModal.acctPort")}
              value={acctPort}
              onChange={setAcctPort}
              range={capabilities.ranges.port}
              placeholder={tc("defaultPlaceholder", { value: "1813" })}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="ipoe-radius-server-priority"
              label={t("radiusServerModal.priority")}
              value={priority}
              onChange={setPriority}
              range={capabilities.ranges.radius_priority}
            />
            <NumberField
              id="ipoe-radius-server-fail-time"
              label={t("radiusServerModal.failTime")}
              value={failTime}
              onChange={setFailTime}
              range={capabilities.ranges.radius_fail_time}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox id="ipoe-radius-server-disabled" checked={disabled} onCheckedChange={(v) => setDisabled(!!v)} />
              <Label htmlFor="ipoe-radius-server-disabled" className="cursor-pointer">{tc("disabled")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="ipoe-radius-server-backup" checked={backup} onCheckedChange={(v) => setBackup(!!v)} />
              <Label htmlFor="ipoe-radius-server-backup" className="cursor-pointer">{t("radiusServerModal.backup")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="ipoe-radius-server-no-acct"
                checked={disableAccounting}
                onCheckedChange={(v) => setDisableAccounting(!!v)}
              />
              <Label htmlFor="ipoe-radius-server-no-acct" className="cursor-pointer">{t("radiusServerModal.disableAccounting")}</Label>
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : t("adding")}</> : isEdit ? tc("saveChanges") : tc("addServer")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
