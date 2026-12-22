"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TableRow, TableCell } from "@/components/ui/table";
import type { PolicyListRule } from "@/lib/api/policy-list";
import { useTranslations } from "next-intl";
import { actionMessageKey } from "./policy-list-kinds";

interface PolicyListRuleRowProps {
  rule: PolicyListRule;
  onEdit: (rule: PolicyListRule) => void;
  onDelete: (rule: PolicyListRule) => void;
  canWrite: boolean;
  /** Drag is off while a search filters the table or a save or reload runs. */
  dragDisabled: boolean;
  /** Edit and delete are off while a reorder is pending or a save or reload runs. */
  disabled: boolean;
}

const empty = <span className="text-muted-foreground text-sm">—</span>;

export function PolicyListRuleRow({ rule, onEdit, onDelete, canWrite, dragDisabled, disabled }: PolicyListRuleRowProps) {
  const t = useTranslations("policyList");
  const tc = useTranslations("common");
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: rule.rule_number,
    disabled: !canWrite || dragDisabled,
    attributes: { roleDescription: tc("ruleDrag.roleDescription") },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };
  const actionKey = actionMessageKey(rule.action);

  return (
    <TableRow ref={setNodeRef} style={style} className="group">
      <TableCell>
        {canWrite && (
          <button
            {...attributes}
            {...listeners}
            type="button"
            aria-label={t("dragRule", { number: rule.rule_number })}
            disabled={dragDisabled}
            className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground transition-colors disabled:cursor-not-allowed"
          >
            <GripVertical className="h-4 w-4" />
          </button>
        )}
      </TableCell>
      <TableCell className="font-mono font-semibold text-base">{rule.rule_number}</TableCell>
      <TableCell>
        {rule.action ? (
          <Badge
            variant="outline"
            className={
              rule.action === "permit"
                ? "bg-green-500/10 text-green-500 border-green-500/20"
                : "bg-red-500/10 text-red-500 border-red-500/20"
            }
          >
            {actionKey ? t(actionKey) : rule.action}
          </Badge>
        ) : (
          empty
        )}
      </TableCell>
      <TableCell className="font-mono text-sm">{rule.regex || empty}</TableCell>
      <TableCell>{rule.description || empty}</TableCell>
      <TableCell className="text-right">
        {canWrite && (
          <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onEdit(rule)}
              className="h-8"
              aria-label={t("editRule", { number: rule.rule_number })}
              disabled={disabled}
            >
              <Pencil className="h-4 w-4 mr-1" />
              {tc("edit")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onDelete(rule)}
              className="h-8 text-destructive hover:text-destructive"
              aria-label={t("deleteRuleNumbered", { number: rule.rule_number })}
              disabled={disabled}
            >
              <Trash2 className="h-4 w-4 mr-1" />
              {tc("delete")}
            </Button>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}
