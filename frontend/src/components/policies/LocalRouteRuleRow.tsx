"use client";

import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { TableCell, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { GripVertical, Pencil, Trash2 } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { LocalRouteRule } from "@/lib/api/local-route";

interface LocalRouteRuleRowProps {
  rule: LocalRouteRule;
  /** The device has a VRF target (1.5), so the table has its column. */
  showVrf: boolean;
  onEdit: (rule: LocalRouteRule) => void;
  onDelete: (rule: LocalRouteRule) => void;
  /** The user may change the rules (shows drag, Edit and Delete). */
  canWrite: boolean;
  /** Dragging is off while a search filters the table, the page reloads or a reorder commits. */
  dragDisabled: boolean;
  /** Edit and Delete are off while the page reloads or a new order is unsaved. */
  disabled: boolean;
}

export function LocalRouteRuleRow({ rule, showVrf, onEdit, onDelete, canWrite, dragDisabled, disabled }: LocalRouteRuleRowProps) {
  const t = useTranslations("localRoute");
  const tc = useTranslations("common");
  const locale = useLocale();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: rule.rule_number,
    disabled: !canWrite || dragDisabled,
    attributes: { roleDescription: tc("ruleDrag.roleDescription") },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const unset = <span className="text-muted-foreground text-sm">—</span>;
  const text = (value: ReactNode) => <span className="font-mono text-sm">{value}</span>;
  const side = (addresses: string[], port: string | null) => {
    if (addresses.length === 0 && !port) return unset;
    const listed = new Intl.ListFormat(locale, { type: "conjunction", style: "narrow" }).format(addresses);
    return text(`${listed || tc("shown.any")}${port ? ` ${tc("shown.port")} ${port}` : ""}`);
  };
  /** A table or VRF; the device's own routing (main, default) is tinted. */
  const target = (value: string | null, own: string) =>
    value ? (
      <Badge variant="secondary" className={value === own ? "bg-blue-500/10 text-blue-500 border-blue-500/20" : ""}>
        {value}
      </Badge>
    ) : (
      unset
    );

  return (
    <TableRow ref={setNodeRef} style={style} className="group">
      <TableCell>
        {canWrite && (
          <button
            {...attributes}
            {...listeners}
            type="button"
            aria-label={t("page.dragRule", { number: rule.rule_number })}
            disabled={dragDisabled}
            className="cursor-grab active:cursor-grabbing p-1 hover:bg-accent rounded disabled:cursor-not-allowed"
          >
            <GripVertical className="h-4 w-4 text-muted-foreground" />
          </button>
        )}
      </TableCell>
      <TableCell className="font-mono font-semibold text-base">{rule.rule_number}</TableCell>
      <TableCell>{side(rule.source_addresses, rule.source_port)}</TableCell>
      <TableCell>{side(rule.destination_addresses, rule.destination_port)}</TableCell>
      <TableCell>{rule.protocol ? text(rule.protocol) : unset}</TableCell>
      <TableCell>{rule.fwmark ? text(rule.fwmark) : unset}</TableCell>
      <TableCell>
        {rule.inbound_interface ? (
          <Badge variant="outline" className="font-mono">
            {rule.inbound_interface}
          </Badge>
        ) : (
          unset
        )}
      </TableCell>
      <TableCell>{target(rule.table, "main")}</TableCell>
      {showVrf && <TableCell>{target(rule.vrf, "default")}</TableCell>}
      <TableCell className="text-right">
        {canWrite && (
          <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => onEdit(rule)}
              disabled={disabled}
              aria-label={t("page.editRule", { number: rule.rule_number })}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-destructive hover:text-destructive"
              onClick={() => onDelete(rule)}
              disabled={disabled}
              aria-label={t("page.deleteRule", { number: rule.rule_number })}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}
