"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import type { RipNgDistributeListInterface } from "@/lib/api/ripng";
import { ripngDistributeListInterfaceProblem, ripngProblemArgs } from "@/lib/api/ripng-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";

interface RipngDistributeListInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (entry: RipNgDistributeListInterface) => Promise<void>;
  existingEntry?: RipNgDistributeListInterface | null;
  existingInterfaces: string[];
  accessListNames: string[];
  prefixListNames: string[];
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function RipngDistributeListInterfaceModal({
  open,
  onOpenChange,
  onSubmit,
  existingEntry,
  existingInterfaces,
  accessListNames,
  prefixListNames,
}: RipngDistributeListInterfaceModalProps) {
  const t = useTranslations("ripng");
  const tc = useTranslations("common");
  const isEditMode = !!existingEntry;

  const [iface, setIface] = useState(existingEntry?.interface ?? "");
  const [aclIn, setAclIn] = useState(existingEntry?.access_list_in ?? "");
  const [aclOut, setAclOut] = useState(existingEntry?.access_list_out ?? "");
  const [plIn, setPlIn] = useState(existingEntry?.prefix_list_in ?? "");
  const [plOut, setPlOut] = useState(existingEntry?.prefix_list_out ?? "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const entry: RipNgDistributeListInterface = {
      interface: iface,
      access_list_in: aclIn || null,
      access_list_out: aclOut || null,
      prefix_list_in: plIn || null,
      prefix_list_out: plOut || null,
    };
    const problem = ripngDistributeListInterfaceProblem(existingEntry ?? null, entry, existingInterfaces);
    if (problem) {
      setError(t(`validation.${problem.key}`, ripngProblemArgs(problem)));
      return;
    }
    try {
      setLoading(true);
      setError(null);
      await onSubmit(entry);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("dlModal.editTitle") : t("dlModal.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {t("dlModal.description")}
          </DialogDescription>
        </DialogHeader>

        <div>
          <div className="space-y-4">
            {/* Interface */}
            <div className="space-y-2">
              <Label htmlFor="ripng-dl-iface">{t("interfaces.interface")}</Label>
              <InterfaceSelect
                id="ripng-dl-iface"
                value={iface}
                onValueChange={setIface}
                disabled={isEditMode || loading}
                className={isEditMode ? "bg-muted" : ""}
                placeholder={tc("selectInterface")}
                filter={(item) => isEditMode || !existingInterfaces.includes(item.name)}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ripng-dl-acl-in">{t("filters.accessListIn")}</Label>
                <NamedListSelect id="ripng-dl-acl-in" value={aclIn} names={accessListNames} disabled={loading} onValueChange={setAclIn} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ripng-dl-acl-out">{t("filters.accessListOut")}</Label>
                <NamedListSelect id="ripng-dl-acl-out" value={aclOut} names={accessListNames} disabled={loading} onValueChange={setAclOut} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ripng-dl-pl-in">{t("filters.prefixListIn")}</Label>
                <NamedListSelect id="ripng-dl-pl-in" value={plIn} names={prefixListNames} disabled={loading} onValueChange={setPlIn} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ripng-dl-pl-out">{t("filters.prefixListOut")}</Label>
                <NamedListSelect id="ripng-dl-pl-out" value={plOut} names={prefixListNames} disabled={loading} onValueChange={setPlOut} />
              </div>
            </div>
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditMode ? tc("saving") : t("modal.adding")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              t("dlModal.addFilter")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
