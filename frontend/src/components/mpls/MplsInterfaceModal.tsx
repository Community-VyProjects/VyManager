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
import { Loader2 } from "lucide-react";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { mplsService } from "@/lib/api/mpls";
import type { InterfaceName } from "@/lib/api/show";
import { thrownMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { interfaceListEmptyText } from "./MplsFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The router's interfaces, loaded by the page. */
  interfaces: InterfaceName[];
  /** The page is still loading the interface list. */
  interfacesLoading: boolean;
  /** Why the interface list failed to load, or null. */
  interfacesError: string | null;
  /** Names already under `protocols mpls interface` (not offered). */
  configured: string[];
  onSuccess: () => void;
}

/** Adds one name to the global `protocols mpls interface` list. */
export function MplsInterfaceModal({
  open,
  onOpenChange,
  interfaces,
  interfacesLoading,
  interfacesError,
  configured,
  onSuccess,
}: Props) {
  const t = useTranslations("mpls");
  const tc = useTranslations("common");
  const tl = useTranslations("sharedUi");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (!name) return;
    setSaving(true);
    setError(null);
    try {
      await mplsService.addInterface(name);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("errors.addInterface")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("interfaceModal.title")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-1.5 py-2">
          <Label htmlFor="mpls-interface-name">{t("interface")}</Label>
          <InterfaceSelect
            id="mpls-interface-name"
            value={name}
            onValueChange={(value) => {
              setName(value);
              setError(null);
            }}
            interfaces={interfaces}
            filter={(iface) => !configured.includes(iface.name)}
            emptyText={interfaceListEmptyText(
              interfacesLoading,
              interfacesError,
              t("interfaceModal.allInterfacesEnabled"),
              tl("interfaceSelect.loading"),
            )}
            disabled={saving}
          />
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !name}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
