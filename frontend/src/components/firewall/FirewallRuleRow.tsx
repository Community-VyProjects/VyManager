"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Copy, Eye, GripVertical, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TableCell, TableRow } from "@/components/ui/table";
import type { ColumnDef } from "@/hooks/useColumnVisibility";
import type { FirewallFamily, FirewallRule } from "@/lib/api/firewall-family";
import { hasNode, nodeValue } from "@/lib/api/firewall-rule-save-ops";
import type { FirewallGroup } from "@/lib/api/types/firewall-groups";
import { cn } from "@/lib/utils";
import { ActionBadge, RuleAddressMatch, RulePortMatch } from "./RuleMatchCells";

interface FirewallRuleRowProps {
  rule: FirewallRule;
  family: FirewallFamily;
  groups: readonly FirewallGroup[];
  columns: ColumnDef[];
  counters: { packets: number; bytes: number } | null;
  /** The user may change rules; others get a button that shows the rule. */
  canWrite: boolean;
  /** The list shows the whole chain in its saved or new order. */
  canDrag: boolean;
  /** A save or an unsaved order is pending: the row buttons wait. */
  busy: boolean;
  onEdit: () => void;
  onClone: () => void;
  onDelete: () => void;
}

const STATE_STYLES: Record<string, string> = {
  established: "bg-green-500/10 text-green-500 border-green-500/20",
  new: "bg-blue-500/10 text-blue-500 border-blue-500/20",
  related: "bg-purple-500/10 text-purple-500 border-purple-500/20",
  invalid: "bg-red-500/10 text-red-500 border-red-500/20",
};

export function FirewallRuleRow({
  rule,
  family,
  groups,
  columns,
  counters,
  canWrite,
  canDrag,
  busy,
  onEdit,
  onClone,
  onDelete,
}: FirewallRuleRowProps) {
  const t = useTranslations("firewallPolicies");
  const tc = useTranslations("common");
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({
    id: rule.rule_number,
    disabled: !canDrag,
    attributes: { roleDescription: tc("ruleDrag.roleDescription") },
  });
  const { nodes } = rule;
  const number = String(rule.rule_number);

  const code = (text: string) =>
    text ? (
      <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">{text}</code>
    ) : (
      <span className="text-sm text-muted-foreground">-</span>
    );
  const joined = (names: string[], separator: string) =>
    names.map((node) => (nodes[node] ?? []).join(", ")).filter(Boolean).join(separator);

  const cell = (id: string): ReactNode => {
    switch (id) {
      case "protocol":
        return <span className="text-sm font-mono">{nodeValue(nodes, "protocol") || tc("shown.all")}</span>;
      case "source":
      case "destination":
        return <RuleAddressMatch nodes={nodes} side={id} family={family} groups={groups} />;
      case "srcPort":
        return <RulePortMatch nodes={nodes} side="source" family={family} groups={groups} />;
      case "dstPort":
        return <RulePortMatch nodes={nodes} side="destination" family={family} groups={groups} />;
      case "state":
        return nodes.state ? (
          <div className="flex flex-wrap gap-1">
            {nodes.state.map((state) => (
              <Badge key={state} variant="outline" className={cn("text-xs", STATE_STYLES[state])}>
                {state}
              </Badge>
            ))}
          </div>
        ) : (
          code("")
        );
      case "description":
        return <span className="text-sm text-muted-foreground">{nodeValue(nodes, "description") || "-"}</span>;
      case "status": {
        const disabled = hasNode(nodes, "disable");
        return (
          <Badge variant="outline" className={disabled ? STATE_STYLES.invalid : STATE_STYLES.established}>
            {disabled ? tc("disabled") : tc("enabled")}
          </Badge>
        );
      }
      case "log":
        return <span className="text-sm">{hasNode(nodes, "log") ? tc("enabled") : "-"}</span>;
      case "interface": {
        const inbound = joined(["inbound-interface name", "inbound-interface group"], "");
        const outbound = joined(["outbound-interface name", "outbound-interface group"], "");
        return code(inbound || outbound ? `${inbound || "*"} → ${outbound || "*"}` : "");
      }
      case "limit":
        return code(joined(["limit rate", "limit burst"], " / "));
      case "time":
        return code(
          joined(["time startdate", "time stopdate", "time starttime", "time stoptime", "time weekdays"], " "),
        );
      case "icmpType": {
        const icmp = family === "ipv4" ? "icmp" : "icmpv6";
        return code(joined([`${icmp} type-name`, `${icmp} type`, `${icmp} code`], " / "));
      }
      case "tcpFlags":
        return code(joined(["tcp flags"], ""));
      case "connectionStatus":
        return code(nodeValue(nodes, "connection-status nat"));
      case "mark":
        return code(joined(["mark", "connection-mark"], " / "));
      case "packetLength":
        return code(joined(["packet-length"], ""));
      case "recent":
        return code(joined(["recent count", "recent time"], " / "));
      case "packets":
      case "bytes":
        return <span className="font-mono text-sm tabular-nums">{counters ? counters[id].toLocaleString() : "-"}</span>;
      default:
        return null;
    }
  };

  return (
    <TableRow
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group relative",
        isDragging && "opacity-50 bg-primary/5",
        isOver && !isDragging && "border-t-4 border-t-primary bg-primary/5",
      )}
    >
      <TableCell className="w-[40px] p-0">
        {canDrag && (
          <div
            {...attributes}
            {...listeners}
            aria-label={t("rule.drag", { number })}
            className="flex h-full cursor-grab items-center justify-center px-2 text-muted-foreground hover:text-primary active:cursor-grabbing"
          >
            <GripVertical className="h-4 w-4" />
          </div>
        )}
      </TableCell>
      <TableCell className="font-mono font-semibold text-base">{rule.rule_number}</TableCell>
      <TableCell>
        <ActionBadge
          action={nodeValue(nodes, "action")}
          target={nodeValue(nodes, "jump-target") || nodeValue(nodes, "offload-target")}
        />
      </TableCell>
      {columns.map((column) => (
        <TableCell key={column.id}>{cell(column.id)}</TableCell>
      ))}
      <TableCell>
        {canWrite ? (
          <div className="flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onEdit} disabled={busy} aria-label={t("rule.edit", { number })}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClone} disabled={busy} aria-label={t("rule.clone", { number })}>
              <Copy className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
              onClick={onDelete}
              disabled={busy}
              aria-label={t("rule.delete", { number })}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <div className="flex justify-end">
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onEdit} aria-label={t("rule.view", { number })}>
              <Eye className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}
