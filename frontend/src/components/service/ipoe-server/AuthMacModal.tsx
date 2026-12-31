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
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Shield } from "lucide-react";
import { ipoeServerService, IPoECapabilities, IPoEAuthMac, IPoEAuthInterface } from "@/lib/api/ipoe-server";
import { authMacProblem, type IPoEAuthMacDraft } from "@/lib/api/ipoe-server-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isFieldRange } from "@/lib/save-issue";
import { OptionalText } from "@/components/ui/optional-text";

interface AuthMacModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPoECapabilities;
  existingMac: IPoEAuthMac | null;
  preselectedInterface: string;
  authInterfaces: IPoEAuthInterface[];
}

/** Mounted with a fresh key on every open, so the fields start from the entry on screen. */
export function AuthMacModal({ open, onOpenChange, onSuccess, capabilities, existingMac, preselectedInterface, authInterfaces }: AuthMacModalProps) {
  const t = useTranslations("ipoeServer");
  const tc = useTranslations("common");
  const rangeLabels = {
    vlanRange: "VLAN",
    rateDownloadRange: t("authMacModal.rateDownload"),
    rateUploadRange: t("authMacModal.rateUpload"),
  };
  const isEdit = !!existingMac;

  const [selectedIface, setSelectedIface] = useState(preselectedInterface || authInterfaces[0]?.interface || "");
  const [mac, setMac] = useState(existingMac?.mac || "");
  const [ipAddress, setIpAddress] = useState(existingMac?.ip_address || "");
  const [vlan, setVlan] = useState(existingMac?.vlan || "");
  const [rateDown, setRateDown] = useState(existingMac?.rate_limit?.download || "");
  const [rateUp, setRateUp] = useState(existingMac?.rate_limit?.upload || "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const draft: IPoEAuthMacDraft = {
      interface: selectedIface,
      mac,
      ip_address: ipAddress,
      vlan,
      rate_download: rateDown,
      rate_upload: rateUp,
    };
    const configuredMacs = (authInterfaces.find((ai) => ai.interface === selectedIface.trim())?.macs ?? [])
      .map((entry) => entry.mac);
    const issue = authMacProblem(existingMac, draft, capabilities.ranges, configuredMacs);
    if (issue) {
      setError(
        isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
          : t(`authMacModal.${issue.problem}`, issue.params),
      );
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await ipoeServerService.saveAuthMac(existingMac, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("authMacModal.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            {isEdit ? t("authMacModal.editTitle") : t("authMacModal.addTitle")}
          </DialogTitle>
          <DialogDescription>{t("authMacModal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ipoe-auth-mac-interface">{t("authMacModal.interface")}</Label>
            {isEdit ? (
              <Input id="ipoe-auth-mac-interface" value={selectedIface} disabled />
            ) : (
              <InterfaceSelect
                id="ipoe-auth-mac-interface"
                value={selectedIface}
                onValueChange={setSelectedIface}
                disabled={loading}
              />
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="ipoe-auth-mac-address">{t("authMacModal.macAddress")}</Label>
            <Input
              id="ipoe-auth-mac-address"
              value={mac}
              onChange={(e) => setMac(e.target.value)}
              placeholder={t("examplePlaceholder", { example: "00:11:22:33:44:55" })}
              disabled={isEdit}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ipoe-auth-mac-ip"><OptionalText label={t("authMacModal.staticIp")} /></Label>
            <Input
              id="ipoe-auth-mac-ip"
              value={ipAddress}
              onChange={(e) => setIpAddress(e.target.value)}
              placeholder={t("examplePlaceholder", { example: "192.168.1.100" })}
            />
          </div>
          <NumberField
            id="ipoe-auth-mac-vlan"
            label={t("authMacModal.vlan")}
            optional
            value={vlan}
            onChange={setVlan}
            range={capabilities.ranges.vlan}
          />
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="ipoe-auth-mac-rate-download"
              label={t("authMacModal.rateDownload")}
              value={rateDown}
              onChange={setRateDown}
              range={capabilities.ranges.rate_limit}
            />
            <NumberField
              id="ipoe-auth-mac-rate-upload"
              label={t("authMacModal.rateUpload")}
              value={rateUp}
              onChange={setRateUp}
              range={capabilities.ranges.rate_limit}
            />
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : t("adding")}</> : isEdit ? tc("saveChanges") : t("authMacModal.addEntry")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
