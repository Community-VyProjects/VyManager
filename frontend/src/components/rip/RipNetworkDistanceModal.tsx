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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import type { RipNetworkDistance, RipRanges } from "@/lib/api/rip";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { ripNetworkDistanceProblem } from "@/lib/api/rip-save-ops";
import { OptionalText } from "@/components/ui/optional-text";

interface RipNetworkDistanceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (entry: RipNetworkDistance) => Promise<void>;
  existingEntry?: RipNetworkDistance | null;
  /** Numeric bounds, from capabilities. */
  ranges: RipRanges;
  existingPrefixes: string[];
  accessListNames: string[];
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function RipNetworkDistanceModal({
  open,
  onOpenChange,
  onSubmit,
  existingEntry,
  ranges,
  existingPrefixes,
  accessListNames,
}: RipNetworkDistanceModalProps) {
  const t = useTranslations("rip");
  const tc = useTranslations("common");
  const isEditMode = !!existingEntry;

  const [prefix, setPrefix] = useState(existingEntry?.prefix ?? "");
  const [distance, setDistance] = useState(existingEntry?.distance != null ? String(existingEntry.distance) : "");
  const [accessList, setAccessList] = useState(existingEntry?.access_list ?? "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const entry: RipNetworkDistance = {
      prefix: prefix.trim(),
      distance,
      access_list: accessList || null,
    };
    const issue = ripNetworkDistanceProblem(existingEntry ?? null, entry, ranges, existingPrefixes);
    if (issue) {
      setError(issue.problem === "distanceRange"
        ? tc("rangeError", { field: t("filters.distance"), ...issue.params })
        : t(`validation.${issue.problem}`));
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
            {isEditMode ? t("ndModal.editTitle") : t("ndModal.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {t("ndModal.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Prefix */}
          <div className="space-y-2">
            <Label htmlFor="rip-nd-prefix">{t("filters.networkPrefix")}</Label>
            <Input
              id="rip-nd-prefix"
              placeholder={t("example", { value: "10.0.0.0/8" })}
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              disabled={isEditMode || loading}
              className={isEditMode ? "bg-muted font-mono" : "font-mono"}
            />
          </div>

          {/* Distance */}
          <NumberField
            id="rip-nd-distance"
            label={t("filters.distance")}
            value={distance}
            onChange={setDistance}
            range={ranges.distance}
            disabled={loading}
          />

          {/* Access List */}
          <div className="space-y-2">
            <Label htmlFor="rip-nd-acl"><OptionalText label={t("filters.accessList")} /></Label>
            <NamedListSelect
              id="rip-nd-acl"
              value={accessList}
              names={accessListNames}
              onValueChange={setAccessList}
              disabled={loading}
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
                {isEditMode ? tc("saving") : t("modal.adding")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              tc("add")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
