"use client";

import { useTranslations } from "next-intl";
import { NumberField } from "@/components/ui/number-field";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Plus, Trash2 } from "lucide-react";
import type { QoSCapabilities, QoSLeafTable } from "@/lib/api/qos";
import type { NumberRange } from "@/lib/validators/number-range";
import { qosMatchDraft, type QoSClassDraft, type QoSMatchDraft } from "@/lib/api/qos-save-ops";
import { qosOrderedLeaves } from "./qos-form";
import { QoSFieldForm, withLeaf } from "./QoSFieldForm";
import { QoSMatchRuleEditor } from "./QoSMatchRuleEditor";
import { MatchGroupSelect } from "./MatchGroupSelect";

interface QoSClassEditorProps {
  draft: QoSClassDraft;
  onChange: (draft: QoSClassDraft) => void;
  /** Absent for the default class (its checkbox removes it). */
  onRemove?: () => void;
  isDefault: boolean;
  /** Class (or default) leaves of this policy type on this device. */
  table: QoSLeafTable;
  /** Class id range of this policy type (classes only). */
  idRange?: NumberRange;
  capabilities: QoSCapabilities;
  /** Configured traffic-match-group names (1.5). */
  groupNames: string[];
  idPrefix: string;
  disabled?: boolean;
}

export function QoSClassEditor({
  draft,
  onChange,
  onRemove,
  isDefault,
  table,
  idRange,
  capabilities,
  groupNames,
  idPrefix,
  disabled,
}: QoSClassEditorProps) {
  const t = useTranslations("qos");
  const tc = useTranslations("common");

  const updateMatch = (index: number, rule: QoSMatchDraft) =>
    onChange({ ...draft, matches: draft.matches.map((m, i) => (i === index ? rule : m)) });

  return (
    <div className="space-y-4 rounded-md border border-border p-3">
      <div className="flex items-end justify-between gap-2">
        {isDefault ? (
          <p className="text-sm font-semibold">{t("classEditor.defaultClass")}</p>
        ) : (
          <NumberField
            id={`${idPrefix}-id`}
            className="flex-1 space-y-1"
            labelClassName="text-xs font-medium"
            inputClassName="max-w-[160px]"
            label={t("classEditor.classId")}
            value={draft.id}
            onChange={(id) => onChange({ ...draft, id })}
            range={idRange}
            disabled={disabled}
            mono
          />
        )}
        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-destructive hover:text-destructive"
            onClick={onRemove}
            disabled={disabled}
            aria-label={tc("removeValue", { value: draft.id || t("classEditor.classId") })}
            title={tc("removeValue", { value: draft.id || t("classEditor.classId") })}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>

      <QoSFieldForm
        leaves={qosOrderedLeaves(table)}
        table={table}
        values={draft.values}
        onChange={(leaf, value) => onChange({ ...draft, values: withLeaf(draft.values, leaf, value) })}
        capabilities={capabilities}
        idPrefix={idPrefix}
        disabled={disabled}
      />

      {!isDefault && (
        <>
          <Separator />
          {capabilities.features.class_match_group && (
            <MatchGroupSelect
              id={`${idPrefix}-match-groups`}
              label={t("matchGroups")}
              names={groupNames}
              selected={draft.matchGroups}
              onChange={(matchGroups) => onChange({ ...draft, matchGroups })}
              disabled={disabled}
            />
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium">{t("matchRules")}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onChange({ ...draft, matches: [...draft.matches, qosMatchDraft(null)] })}
                disabled={disabled}
              >
                <Plus className="h-4 w-4 mr-1" />
                {t("addMatch")}
              </Button>
            </div>
            {draft.matches.map((m, i) => (
              <QoSMatchRuleEditor
                key={i}
                rule={m}
                onChange={(rule) => updateMatch(i, rule)}
                onRemove={() => onChange({ ...draft, matches: draft.matches.filter((_, idx) => idx !== i) })}
                table={capabilities.leaves.match}
                flags={capabilities.leaves.match_flags}
                capabilities={capabilities}
                idPrefix={`${idPrefix}-m${i}`}
                disabled={disabled}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
