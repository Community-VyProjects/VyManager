"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2 } from "lucide-react";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { mplsService, type MplsLdpInterface } from "@/lib/api/mpls";
import { mplsLdpInterfaceSaveOps } from "@/lib/api/mpls-save-ops";
import type { InterfaceName } from "@/lib/api/show";
import { thrownMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { interfaceListEmptyText, MplsReadOnlyValue } from "./MplsFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  entry: MplsLdpInterface | null;
  /** The router's interfaces, loaded by the page. */
  interfaces: InterfaceName[];
  /** The page is still loading the interface list. */
  interfacesLoading: boolean;
  /** Why the interface list failed to load, or null. */
  interfacesError: string | null;
  /** Names already under `ldp interface` (not offered on Add). */
  configured: string[];
  onSuccess: () => void;
}

export function MplsLdpInterfaceModal({
  open,
  onOpenChange,
  entry,
  interfaces,
  interfacesLoading,
  interfacesError,
  configured,
  onSuccess,
}: Props) {
  const t = useTranslations("mpls");
  const tc = useTranslations("common");
  const tl = useTranslations("sharedUi");
  const isEdit = entry !== null;
  const [draft, setDraft] = useState<MplsLdpInterface>(() => ({
    name: entry?.name ?? "",
    disable_establish_hello: entry?.disable_establish_hello ?? false,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasChanges = mplsLdpInterfaceSaveOps(entry, draft).length > 0;

  const update = (patch: Partial<MplsLdpInterface>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (!hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await mplsService.saveLdpInterface(entry, draft);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("errors.saveLdpInterface")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("ldpInterfaceModal.editTitle") : t("ldpInterfaceModal.addTitle")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {isEdit ? (
            <MplsReadOnlyValue label={t("interface")} value={entry.name} />
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="ldp-iface-name">{t("interface")}</Label>
              <InterfaceSelect
                id="ldp-iface-name"
                value={draft.name}
                onValueChange={(name) => update({ name })}
                interfaces={interfaces}
                filter={(iface) => !configured.includes(iface.name)}
                emptyText={interfaceListEmptyText(
                  interfacesLoading,
                  interfacesError,
                  t("ldpInterfaceModal.allInterfacesAdded"),
                  tl("interfaceSelect.loading"),
                )}
                disabled={saving}
              />
            </div>
          )}

          <div className="flex items-center gap-3">
            <Checkbox
              id="ldp-iface-disable-hello"
              checked={draft.disable_establish_hello}
              onCheckedChange={(checked) => update({ disable_establish_hello: checked === true })}
              disabled={saving}
            />
            <Label htmlFor="ldp-iface-disable-hello" className="cursor-pointer">
              {t("ldpInterfaceModal.disableHello")}
            </Label>
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !hasChanges}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isEdit ? tc("save") : tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
