"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  nextFreeNumber,
  type IPSecProposalRow,
  type ProposalProblem,
} from "@/lib/api/ipsec-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";

type ProposalField = "encryption" | "hash" | "dh_group" | "prf" | "esn";

interface ProposalRowsProps {
  /** Prefix of the control ids (unique per dialog). */
  idPrefix: string;
  rows: IPSecProposalRow[];
  onChange: (rows: IPSecProposalRow[]) => void;
  /** The stored proposal numbers: a new row never reuses one. */
  storedNumbers: string[];
  /** The served bounds of a proposal number. */
  range: NumberRange;
  /** The served values of each shown field; a field with no values is not shown. */
  values: Partial<Record<ProposalField, string[]>>;
  disabled: boolean;
}

/** Proposal rows of an IKE or ESP group, keyed by their number (assigned, not editable); each field picks from the served values. */
export function ProposalRows({ idPrefix, rows, onChange, storedNumbers, range, values, disabled }: ProposalRowsProps) {
  const t = useTranslations("ipsecSettings");
  const tc = useTranslations("common");
  const labels: Record<ProposalField, string> = {
    encryption: t("shared.encryption"),
    hash: t("shared.hash"),
    dh_group: t("ike.dhGroup"),
    prf: t("shared.prf"),
    esn: t("shared.esn"),
  };
  const fields = (Object.keys(labels) as ProposalField[]).filter((field) => (values[field] ?? []).length > 0);

  const add = () => {
    const number = nextFreeNumber(rows.map((row) => row.number), storedNumbers, range);
    onChange([...rows, { number, encryption: "", hash: "", dh_group: "", prf: "", esn: "" }]);
  };
  const update = (number: string, field: ProposalField, value: string) =>
    onChange(rows.map((row) => (row.number === number ? { ...row, [field]: value } : row)));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">{t("shared.proposals")}</p>
        <Button type="button" variant="outline" size="sm" onClick={add} disabled={disabled}>
          <Plus className="h-4 w-4 mr-1" /> {tc("add")}
        </Button>
      </div>
      {rows.map((row) => (
        <div
          key={row.number}
          className={cn(
            "grid gap-2 items-end rounded-lg border p-3",
            fields.length === 5 ? "grid-cols-[auto_1fr_1fr_1fr_1fr_1fr_auto]"
              : fields.length === 4 ? "grid-cols-[auto_1fr_1fr_1fr_1fr_auto]"
                : fields.length === 3 ? "grid-cols-[auto_1fr_1fr_1fr_auto]" : "grid-cols-[auto_1fr_1fr_auto]",
          )}
        >
          <div className="text-xs text-muted-foreground whitespace-nowrap pb-2">
            {t("shared.proposalN", { number: row.number })}
          </div>
          {fields.map((field) => (
            <div key={field} className="space-y-1">
              <Label htmlFor={`${idPrefix}-${row.number}-${field}`} className="text-xs text-muted-foreground">
                {labels[field]}
              </Label>
              <NamedListSelect
                id={`${idPrefix}-${row.number}-${field}`}
                value={row[field]}
                names={values[field] ?? []}
                onValueChange={(value) => update(row.number, field, value)}
                noneLabel={tc("default")}
                disabled={disabled}
              />
            </div>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-destructive hover:bg-destructive/10"
            aria-label={tc("removeValue", { value: t("shared.proposalN", { number: row.number }) })}
            onClick={() => onChange(rows.filter((other) => other.number !== row.number))}
            disabled={disabled}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
    </div>
  );
}

/** The message of a proposal-row save check. */
export function useProposalMessage(): (problem: ProposalProblem, params: Record<string, string | number>) => string {
  const t = useTranslations("ipsecSettings");
  const tc = useTranslations("common");
  return (problem, params) => {
    switch (problem) {
      case "proposalRange": return tc("rangeError", { field: t("shared.proposalNumber"), ...params });
    }
  };
}
