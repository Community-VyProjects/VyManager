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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { canonicalPrefix } from "@/lib/validators/ip-address";
import type { Pim6RpAddress } from "@/lib/api/pim6";
import { pimProblemArgs } from "@/lib/api/pim-save-ops";
import { pim6RpProblem, type Pim6Problem } from "@/lib/api/pim6-save-ops";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import type { ApiError } from "@/lib/types/api";

interface Pim6RpAddressModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (rp: Pim6RpAddress) => Promise<void>;
  existingRp?: Pim6RpAddress | null;
  /** Every configured RP address; Add may not reuse one and a group may not be served twice. */
  configuredRps: Pim6RpAddress[];
  /** `policy prefix-list6` names for the prefix-list6 picker. */
  prefixListNames: string[];
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function Pim6RpAddressModal({
  open,
  onOpenChange,
  onSubmit,
  existingRp,
  configuredRps,
  prefixListNames,
}: Pim6RpAddressModalProps) {
  const t = useTranslations("pim6");
  const tc = useTranslations("common");
  const isEditMode = !!existingRp;

  const [address, setAddress] = useState(existingRp?.address ?? "");
  const [groups, setGroups] = useState<string[]>(existingRp ? [...existingRp.groups] : []);
  const [pendingGroup, setPendingGroup] = useState("");
  const [prefixList, setPrefixList] = useState(existingRp?.prefix_list6 ?? "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problemText = (problem: Pim6Problem) => t(`validation.${problem.key}`, pimProblemArgs(problem));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  /** A list edit (chip added or removed, add-box text typed) clears the last save-check error. */
  const editList = listEditor(() => setError(null));

  const handleSubmit = async () => {
    // A group typed but not added with + is saved too, not dropped.
    const saved = withPendingValue(groups, pendingGroup, canonicalPrefix);
    // Groups are required; the prefix-list6 is an optional extra next to them.
    const rp: Pim6RpAddress = {
      address: address.trim(),
      groups: saved,
      prefix_list6: prefixList.trim() || null,
    };
    const others = configuredRps.filter((r) => r.address !== existingRp?.address);
    const problem = pim6RpProblem(existingRp ?? null, rp, others);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    try {
      setLoading(true);
      setError(null);
      setGroups(saved);
      setPendingGroup("");
      await onSubmit(rp);
      onOpenChange(false);
    } catch (err) {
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
            {isEditMode ? t("rpModal.editTitle") : t("addRpAddress")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("rpModal.editDescription", { address: existingRp?.address ?? "" })
              : t("rpModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pb-2">
          <div className="space-y-2">
            <Label htmlFor="pim6-rp-address">{t("rpModal.rpAddress")}</Label>
            <Input
              id="pim6-rp-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              disabled={isEditMode || loading}
              placeholder={t("rpModal.addressPlaceholder")}
              className={isEditMode ? "bg-muted font-mono" : "font-mono"}
            />
          </div>

          <MultiValueInput
            id="pim6-rp-group"
            label={t("rpModal.multicastGroups")}
            values={groups}
            onChange={editList(setGroups)}
            draft={pendingGroup}
            onDraftChange={editList(setPendingGroup)}
            compareKey={canonicalPrefix}
            placeholder={t("rpModal.groupPlaceholder")}
            disabled={loading}
          />

          <div className="space-y-2">
            <Label htmlFor="pim6-rp-prefix-list6">{t("rpModal.prefixListName")}</Label>
            <NamedListSelect
              id="pim6-rp-prefix-list6"
              value={prefixList}
              names={prefixListNames}
              disabled={loading}
              onValueChange={(v) => { setPrefixList(v); setError(null); }}
            />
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
                {isEditMode ? tc("saving") : t("adding")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              t("addRpAddress")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
