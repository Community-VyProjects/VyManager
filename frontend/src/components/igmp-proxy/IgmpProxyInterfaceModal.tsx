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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import type { IgmpProxyInterface } from "@/lib/api/igmp-proxy";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { ApiError } from "@/lib/types/api";
import { isIPv4Prefix } from "@/lib/validators/ipv4-prefix";
import { IGMP_DEFAULT_ROLE } from "./igmp-proxy-form";
import { IGMP_THRESHOLD, igmpThreshold } from "@/lib/api/igmp-proxy-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { NONE_SENTINEL } from "@/lib/named-list-select-options";

interface IgmpProxyInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (iface: IgmpProxyInterface) => Promise<void>;
  existingInterface?: IgmpProxyInterface | null;
  /** Interfaces already under the IGMP proxy: the add picker leaves them out, and only one may be upstream. */
  configuredInterfaces: IgmpProxyInterface[];
}

/** The parent remounts this modal (new `key`) on every open, so the fields start from the props. */
export function IgmpProxyInterfaceModal({
  open,
  onOpenChange,
  onSubmit,
  existingInterface,
  configuredInterfaces,
}: IgmpProxyInterfaceModalProps) {
  const t = useTranslations("igmpProxy");
  const tc = useTranslations("common");
  const isEditMode = !!existingInterface;

  // Form state
  const [name, setName] = useState(existingInterface?.name ?? "");
  // NONE_SENTINEL keeps the role leaf unset (the router then uses downstream).
  const [role, setRole] = useState(existingInterface?.role || NONE_SENTINEL);
  const [threshold, setThreshold] = useState(
    existingInterface?.threshold != null ? String(existingInterface.threshold) : ""
  );
  const [altSubnets, setAltSubnets] = useState<string[]>(existingInterface?.alt_subnets ?? []);
  const [pendingAltSubnet, setPendingAltSubnet] = useState("");
  const [whitelists, setWhitelists] = useState<string[]>(existingInterface?.whitelists ?? []);
  const [pendingWhitelist, setPendingWhitelist] = useState("");

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const configuredNames = configuredInterfaces.map((i) => i.name);
  // VyOS allows one upstream interface.
  const upstreamTaken = configuredInterfaces.some(
    (i) => i.role === "upstream" && i.name !== existingInterface?.name
  );

  const handleClose = () => {
    onOpenChange(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (next) {
      onOpenChange(true);
      return;
    }
    if (loading) return;
    handleClose();
  };

  /** A list edit (chip added or removed, add-box text typed) clears the last save-check error. */
  const editList = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setError(null);
  };

  const validateForm = (alt: string[], wl: string[]): string | null => {
    if (!name) {
      return t("interfaceModal.interfaceRequired");
    }

    if (threshold.trim() && igmpThreshold(threshold) === null) {
      return t("interfaceModal.thresholdRange", IGMP_THRESHOLD);
    }

    for (const subnet of alt) {
      if (!isIPv4Prefix(subnet)) {
        return t("interfaceModal.invalidAltSubnet", { value: subnet });
      }
    }

    for (const entry of wl) {
      if (!isIPv4Prefix(entry)) {
        return t("interfaceModal.invalidWhitelist", { value: entry });
      }
    }

    return null;
  };

  const handleSubmit = async () => {
    // An entry typed but not added with + is saved too, not dropped.
    const alt = withPendingValue(altSubnets, pendingAltSubnet);
    const wl = withPendingValue(whitelists, pendingWhitelist);
    const validationError = validateForm(alt, wl);
    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const iface: IgmpProxyInterface = {
        name,
        role: role === NONE_SENTINEL ? null : role,
        threshold: threshold.trim() ? igmpThreshold(threshold) : null,
        alt_subnets: alt,
        whitelists: wl,
      };

      await onSubmit(iface);
      handleClose();
    } catch (err: unknown) {
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("interfaceModal.editTitle") : tc("addInterface")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("interfaceModal.editDescription", { name: String(existingInterface?.name) })
              : t("interfaceModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pb-2">
          {/* Interface Name */}
          <div className="space-y-2">
            <Label htmlFor="igmp-iface-name">{t("interface")}</Label>
            {isEditMode ? (
              <Input
                id="igmp-iface-name"
                value={name}
                disabled
                className="bg-muted font-mono"
              />
            ) : (
              <InterfaceSelect
                id="igmp-iface-name"
                value={name}
                onValueChange={setName}
                filter={(iface) => !configuredNames.includes(iface.name)}
                placeholder={tc("selectInterface")}
                disabled={loading}
              />
            )}
          </div>

          {/* Role */}
          <div className="space-y-2">
            <Label htmlFor="igmp-iface-role">{t("interfaceModal.role")}</Label>
            <Select value={role} onValueChange={setRole} disabled={loading}>
              <SelectTrigger id="igmp-iface-role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE_SENTINEL}>
                  {t("interfaceModal.roleDefault", { role: t(IGMP_DEFAULT_ROLE) })}
                </SelectItem>
                {!upstreamTaken && <SelectItem value="upstream">{t("upstream")}</SelectItem>}
                <SelectItem value="downstream">{t("downstream")}</SelectItem>
                <SelectItem value="disabled">{tc("disabled")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Threshold */}
          <div className="space-y-2">
            <Label htmlFor="igmp-iface-threshold">{t("ttlThreshold")}</Label>
            <Input
              id="igmp-iface-threshold"
              type="number"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              placeholder={t("thresholdPlaceholder")}
              min={IGMP_THRESHOLD.min}
              max={IGMP_THRESHOLD.max}
              disabled={loading}
            />
          </div>

          <MultiValueInput
            label={t("alternateSubnets")}
            values={altSubnets}
            onChange={editList(setAltSubnets)}
            draft={pendingAltSubnet}
            onDraftChange={editList(setPendingAltSubnet)}
            placeholder={t("altSubnetPlaceholder")}
            disabled={loading}
          />

          <MultiValueInput
            label={t("whitelist")}
            values={whitelists}
            onChange={editList(setWhitelists)}
            draft={pendingWhitelist}
            onDraftChange={editList(setPendingWhitelist)}
            placeholder={t("whitelistPlaceholder")}
            disabled={loading}
          />
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditMode ? tc("saving") : t("adding")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              tc("addInterface")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
