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
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Network } from "lucide-react";
import { pppoeServerService, PPPoECapabilities, PPPoEInterface } from "@/lib/api/pppoe-server";
import { interfaceProblem, type PPPoEInterfaceDraft } from "@/lib/api/pppoe-server-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { caughtMessage } from "@/lib/api-error";

interface InterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingInterface: PPPoEInterface | null;
  capabilities: PPPoECapabilities | null;
  /** Interfaces already under the server; Add does not offer them. */
  configuredInterfaces: string[];
}

/** Mounted with a fresh key on every open, so the fields start from the interface on screen. */
export function InterfaceModal({
  open,
  onOpenChange,
  onSuccess,
  existingInterface,
  capabilities,
  configuredInterfaces,
}: InterfaceModalProps) {
  const t = useTranslations("pppoeServer");
  const ts = useTranslations("pppoeServerSettings");
  const tc = useTranslations("common");
  const isEdit = !!existingInterface;
  const [draft, setDraft] = useState<PPPoEInterfaceDraft>(() => ({
    interface: existingInterface?.interface || "",
    vlans: existingInterface?.vlans || [],
    vlan_mon: existingInterface?.vlan_mon || false,
    combined: existingInterface?.combined || false,
  }));
  // Text still in the VLAN add box; saved with the list so a typed VLAN is not lost.
  const [pendingVlan, setPendingVlan] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const vlanMonSupported = capabilities?.features.vlan_mon ?? false;
  const update = (patch: Partial<PPPoEInterfaceDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved: PPPoEInterfaceDraft = { ...draft, vlans: withPendingValue(draft.vlans, pendingVlan) };
    const issue = interfaceProblem(existingInterface, saved, vlanMonSupported);
    if (issue) {
      // "Interface name is required" is the shared common text.
      setError(issue.problem === "interfaceRequired"
        ? tc("interfaceNameRequired")
        : t(`interfaceModal.${issue.problem}`, issue.params));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await pppoeServerService.saveInterface(existingInterface, saved, vlanMonSupported);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("interfaceModal.saveFailed")));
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
            {isEdit ? t("interfaceModal.editTitle") : tc("addInterface")}
          </DialogTitle>
          <DialogDescription>{t("interfaceModal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="pppoe-iface">{t("interfaceModal.interface")}</Label>
            {isEdit ? (
              <Input id="pppoe-iface" value={draft.interface} disabled className="font-mono" />
            ) : (
              <InterfaceSelect
                id="pppoe-iface"
                value={draft.interface}
                onValueChange={(name) => update({ interface: name })}
                filter={(iface) => !configuredInterfaces.includes(iface.name)}
                placeholder={t("interfaceModal.selectInterface")}
                disabled={loading}
              />
            )}
          </div>

          <MultiValueInput
            id="pppoe-iface-vlans"
            label={tc("shown.vlans")}
            values={draft.vlans}
            placeholder={t("interfaceModal.vlanPlaceholder")}
            onChange={(vlans) => {
              update({ vlans });
              setError(null);
            }}
            draft={pendingVlan}
            onDraftChange={(text) => {
              setPendingVlan(text);
              setError(null);
            }}
            disabled={loading}
          />

          {vlanMonSupported && (
            <div className="flex items-center gap-2">
              <Checkbox id="vlan-mon" checked={draft.vlan_mon} onCheckedChange={(v) => update({ vlan_mon: !!v })} />
              <Label htmlFor="vlan-mon" className="cursor-pointer">{t("interfaceModal.vlanMonitoring")}</Label>
            </div>
          )}

          <div className="flex items-center gap-2">
            <Checkbox id="pppoe-iface-combined" checked={draft.combined} onCheckedChange={(v) => update({ combined: !!v })} />
            <Label htmlFor="pppoe-iface-combined" className="cursor-pointer">{t("interfaces.combined")}</Label>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : ts("adding")}</> : isEdit ? tc("saveChanges") : tc("addInterface")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
