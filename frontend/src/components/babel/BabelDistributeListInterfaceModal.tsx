"use client";

import { useState, type FormEvent } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import type { BabelCapabilities, DistributeListInterfaceFilter } from "@/lib/api/babel";
import {
  babelDistributeListInterfaceProblem,
  type BabelAddressFamily,
} from "@/lib/api/babel-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useBabelProblemText } from "./useBabelProblemText";

export interface BabelDistributeListInterfaceDraft extends DistributeListInterfaceFilter {
  addressFamily: BabelAddressFamily;
}

interface BabelDistributeListInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (family: BabelAddressFamily, entry: DistributeListInterfaceFilter) => Promise<void>;
  existingEntry?: BabelDistributeListInterfaceDraft | null;
  /** Interfaces that already have a filter, per family; Add offers only the others. */
  configured: Record<BabelAddressFamily, string[]>;
  accessListNames: Record<BabelAddressFamily, string[]>;
  prefixListNames: Record<BabelAddressFamily, string[]>;
  capabilities?: BabelCapabilities | null;
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function BabelDistributeListInterfaceModal({
  open,
  onOpenChange,
  onSubmit,
  existingEntry,
  configured,
  accessListNames,
  prefixListNames,
  capabilities,
}: BabelDistributeListInterfaceModalProps) {
  const t = useTranslations("babel");
  const tc = useTranslations("common");
  const problemText = useBabelProblemText();
  const isEditMode = !!existingEntry;

  const [family, setFamily] = useState<BabelAddressFamily>(existingEntry?.addressFamily ?? "ipv4");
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

  // Lists are per family, so a switch clears the picks and an interface that family already filters.
  const handleFamilyChange = (next: BabelAddressFamily) => {
    setFamily(next);
    setAclIn("");
    setAclOut("");
    setPlIn("");
    setPlOut("");
    if (configured[next].includes(iface)) setIface("");
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const entry: DistributeListInterfaceFilter = {
      interface: iface,
      access_list_in: aclIn || null,
      access_list_out: aclOut || null,
      prefix_list_in: plIn || null,
      prefix_list_out: plOut || null,
    };
    const problem = babelDistributeListInterfaceProblem(family, existingEntry ?? null, entry, capabilities, configured[family]);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    try {
      setLoading(true);
      setError(null);
      await onSubmit(family, entry);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  const aclNames = accessListNames[family];
  const plNames = prefixListNames[family];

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

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="babel-dl-family">{t("distributeList.addressFamily")}</Label>
            <Select
              value={family}
              onValueChange={(next) => handleFamilyChange(next as BabelAddressFamily)}
              disabled={isEditMode || loading}
            >
              <SelectTrigger id="babel-dl-family" className={isEditMode ? "bg-muted" : ""}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ipv4">{t("dlModal.ipv4")}</SelectItem>
                <SelectItem value="ipv6">{t("dlModal.ipv6")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="babel-dl-iface">{t("fields.interface")}</Label>
            <InterfaceSelect
              id="babel-dl-iface"
              value={iface}
              onValueChange={setIface}
              disabled={isEditMode || loading}
              className={isEditMode ? "bg-muted" : ""}
              placeholder={tc("selectInterface")}
              filter={(item) => isEditMode || !configured[family].includes(item.name)}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="babel-dl-acl-in">{t("distributeList.accessListIn")}</Label>
              <NamedListSelect id="babel-dl-acl-in" value={aclIn} names={aclNames} disabled={loading} onValueChange={setAclIn} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="babel-dl-acl-out">{t("distributeList.accessListOut")}</Label>
              <NamedListSelect id="babel-dl-acl-out" value={aclOut} names={aclNames} disabled={loading} onValueChange={setAclOut} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="babel-dl-pl-in">{t("distributeList.prefixListIn")}</Label>
              <NamedListSelect id="babel-dl-pl-in" value={plIn} names={plNames} disabled={loading} onValueChange={setPlIn} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="babel-dl-pl-out">{t("distributeList.prefixListOut")}</Label>
              <NamedListSelect id="babel-dl-pl-out" value={plOut} names={plNames} disabled={loading} onValueChange={setPlOut} />
            </div>
          </div>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {isEditMode ? tc("saving") : tc("creating")}
                </>
              ) : isEditMode ? (
                tc("saveChanges")
              ) : (
                t("dlModal.addFilter")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
