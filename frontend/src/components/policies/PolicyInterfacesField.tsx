"use client";

import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { interfacePatternValid } from "@/lib/api/route-save-ops";

const PATTERN_EXAMPLE = "eth*";

interface PolicyInterfacesFieldProps {
  id: string;
  values: string[];
  onChange: (values: string[]) => void;
  /** The typed pattern, held by the modal so a submit can add it (see `policyWithDraft`). */
  patternDraft: string;
  onPatternDraftChange: (patternDraft: string) => void;
  /** The save runs: the surrounding fieldset locks the inputs, the picker needs it said. */
  saving: boolean;
}

/**
 * Interfaces a policy is applied to: picks from the interface list plus a
 * typed pattern (the lab takes wildcards such as `eth*`). Every value, picked,
 * typed or loaded, shows as a removable chip. A pattern still in the box is
 * added by the modal's submit.
 */
export function PolicyInterfacesField({ id, values, onChange, patternDraft, onPatternDraftChange, saving }: PolicyInterfacesFieldProps) {
  const t = useTranslations("routePolicy.interfacesField");
  const tr = useTranslations("routeRuleModal");
  const tc = useTranslations("common");
  const trimmed = patternDraft.trim();
  const canAdd = interfacePatternValid(trimmed) && !values.includes(trimmed);

  const add = () => {
    if (!canAdd) return;
    onChange([...values, trimmed]);
    onPatternDraftChange("");
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("interfaces")}</Label>
      <InterfaceMultiSelect id={id} values={values} onChange={onChange} disabled={saving} />
      <Label htmlFor={`${id}-pattern`}>{t("pattern")}</Label>
      <div className="flex gap-2">
        <Input
          id={`${id}-pattern`}
          value={patternDraft}
          onChange={(e) => onPatternDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder={tr("examplePlaceholder", { example: PATTERN_EXAMPLE })}
          className="flex-1 font-mono"
        />
        <Button type="button" variant="outline" size="sm" onClick={add} disabled={!canAdd}>
          <Plus className="h-4 w-4 mr-1" />
          {tc("add")}
        </Button>
      </div>
    </div>
  );
}
