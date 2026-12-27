"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Trash2 } from "lucide-react";
import type { QoSCapabilities, QoSLeafTable } from "@/lib/api/qos";
import type { QoSMatchDraft } from "@/lib/api/qos-save-ops";
import { QOS_MATCH_SECTIONS, qosMatchSection, qosOrderedLeaves } from "./qos-form";
import { QoSFieldForm, qosFieldId, useQoSText, withLeaf } from "./QoSFieldForm";

interface QoSMatchRuleEditorProps {
  rule: QoSMatchDraft;
  onChange: (rule: QoSMatchDraft) => void;
  onRemove: () => void;
  /** Match leaves of this device (class match or traffic-match-group match). */
  table: QoSLeafTable;
  flags: string[];
  capabilities: QoSCapabilities;
  idPrefix: string;
  disabled?: boolean;
}

/** One match rule: a section per leaf group the device has (general, ether, ip, ipv6). */
export function QoSMatchRuleEditor({
  rule,
  onChange,
  onRemove,
  table,
  flags,
  capabilities,
  idPrefix,
  disabled,
}: QoSMatchRuleEditorProps) {
  const t = useTranslations("qos");
  const tc = useTranslations("common");
  const { leafLabel } = useQoSText();

  const sections = QOS_MATCH_SECTIONS.map((section) => ({
    section,
    leaves: qosOrderedLeaves(table, (leaf) => qosMatchSection(leaf) === section),
    flags: flags.filter((flag) => qosMatchSection(flag) === section),
  })).filter((s) => s.leaves.length > 0 || s.flags.length > 0);

  const toggleFlag = (flag: string, on: boolean) => {
    const next = on ? [...rule.flags.filter((f) => f !== flag), flag] : rule.flags.filter((f) => f !== flag);
    onChange({ ...rule, flags: next });
  };

  return (
    <div className="space-y-4 rounded-md border border-border p-3">
      <div className="flex items-end justify-between gap-2">
        <div className="flex-1 space-y-1">
          <Label htmlFor={`${idPrefix}-name`} className="text-xs font-medium">
            {t("matchRule.ruleName")}
          </Label>
          <Input
            id={`${idPrefix}-name`}
            placeholder={t("example", { value: "voip" })}
            value={rule.name}
            onChange={(e) => onChange({ ...rule, name: e.target.value })}
            className="font-mono"
            disabled={disabled}
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 text-destructive hover:text-destructive"
          onClick={onRemove}
          disabled={disabled}
          aria-label={tc("removeValue", { value: rule.name || t("matchRule.ruleName") })}
          title={tc("removeValue", { value: rule.name || t("matchRule.ruleName") })}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      {sections.map(({ section, leaves, flags: sectionFlags }) => (
        <div key={section} className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">{t(`matchSections.${section}`)}</p>
          <QoSFieldForm
            leaves={leaves}
            table={table}
            values={rule.values}
            onChange={(leaf, value) => onChange({ ...rule, values: withLeaf(rule.values, leaf, value) })}
            capabilities={capabilities}
            idPrefix={idPrefix}
            disabled={disabled}
          />
          {sectionFlags.length > 0 && (
            <div className="flex flex-wrap gap-4 pt-1">
              {sectionFlags.map((flag) => {
                const id = qosFieldId(idPrefix, flag);
                return (
                  <div key={flag} className="flex items-center gap-2">
                    <Checkbox
                      id={id}
                      checked={rule.flags.includes(flag)}
                      onCheckedChange={(on) => toggleFlag(flag, !!on)}
                      disabled={disabled}
                    />
                    <Label htmlFor={id} className="text-xs cursor-pointer">
                      {leafLabel(flag)}
                    </Label>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
