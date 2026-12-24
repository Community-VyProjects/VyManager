"use client";

import type { ReactNode } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useLocale, useTranslations } from "next-intl";
import { GripVertical, Pencil, Trash2, ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TableRow, TableCell } from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { BridgeRule } from "@/lib/api/firewall-bridge";
import {
  GROUP_TYPE_FIELDS,
  groupField,
  groupsOfType,
  type BridgeGroupType,
  type BridgeSide,
} from "@/lib/api/firewall-bridge-save-ops";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import type { ColumnDef } from "@/hooks/useColumnVisibility";
import { cn } from "@/lib/utils";
import { isActionOption, isWeekday, weekdayItems } from "./bridge-firewall-form";

/** Shown for an unset time-of-day bound, in the Time column and the tooltip. */
const DAY_START = "00:00:00";
const DAY_END = "23:59:59";

const GROUP_TYPES = Object.keys(GROUP_TYPE_FIELDS) as BridgeGroupType[];

interface BridgeRuleRowProps {
  rule: BridgeRule;
  showProtocol: boolean;
  onEdit: (rule: BridgeRule) => void;
  onDelete: (rule: BridgeRule) => void;
  /** Hides Edit and Delete (read-only user). */
  canWrite: boolean;
  /** Disables Edit and Delete (a reorder or reload is pending). */
  actionsDisabled: boolean;
  visibleOrderedColumns: ColumnDef[];
  /** Configured firewall groups, for the member tooltip. */
  groupsConfig: GroupsConfigResponse | null;
}

export function BridgeRuleRow({
  rule,
  showProtocol,
  onEdit,
  onDelete,
  canWrite,
  actionsDisabled,
  visibleOrderedColumns,
  groupsConfig,
}: BridgeRuleRowProps) {
  const t = useTranslations("firewallBridge");
  const tc = useTranslations("common");
  const locale = useLocale();
  const list = (values: string[]) => new Intl.ListFormat(locale, { type: "conjunction", style: "narrow" }).format(values);
  const weekdays = (value: string) =>
    list(weekdayItems(value).map((item) => (isWeekday(item) ? t(`ruleModal.weekdays.${item}`) : item)));

  const getGroupMembers = (type: BridgeGroupType | "interface-group", groupName: string): string[] => {
    const cleanName = groupName.startsWith("!") ? groupName.substring(1) : groupName;
    return groupsOfType(groupsConfig, type).find((g) => g.name === cleanName)?.members || [];
  };

  const renderGroupBadge = (key: string, type: BridgeGroupType | "interface-group", name: string) => {
    const inv = name.startsWith("!");
    const display = inv ? name.substring(1) : name;
    const members = getGroupMembers(type, name);
    const isPort = type === "port-group";
    return (
      <TooltipProvider key={key}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge
              variant="outline"
              className={cn(
                "text-xs cursor-help w-fit",
                inv && "bg-orange-500/10 text-orange-500 border-orange-500/20",
                !inv && isPort && "bg-blue-500/10 text-blue-500 border-blue-500/20"
              )}
            >
              {inv && "!"}{display}
            </Badge>
          </TooltipTrigger>
          <TooltipContent>
            <div className="max-w-xs">
              <p className="font-semibold text-xs mb-2">{inv ? t("ruleRow.notGroup", { name: display }) : display}</p>
              {members.length > 0 ? (
                <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                  {members.map((m) => (
                    <code key={m} className="text-xs font-mono px-1.5 py-0.5 rounded bg-muted/60 whitespace-nowrap">{m}</code>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{t("ruleRow.noMembers")}</p>
              )}
            </div>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  };

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: rule.rule_number, attributes: { roleDescription: tc("ruleDrag.roleDescription") } });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const getActionBadge = () => {
    const action = rule.action || "";
    const actionColors: Record<string, string> = {
      accept: "bg-green-500/10 text-green-500 border-green-500/20",
      drop: "bg-red-500/10 text-red-500 border-red-500/20",
      continue: "bg-blue-500/10 text-blue-500 border-blue-500/20",
      jump: "bg-purple-500/10 text-purple-500 border-purple-500/20",
      notrack: "bg-yellow-500/10 text-yellow-500 border-yellow-500/20",
    };
    const label = !action ? tc("notSet") : isActionOption(action) ? t(`actionOptions.${action}`) : action;
    const target = action === "jump" ? rule.jump_target : action === "queue" ? rule.queue : null;

    return (
      <Badge variant="outline" className={actionColors[action] || ""}>
        {target ? (
          <span className="inline-flex items-center gap-1">
            {label}
            <ArrowRight className="h-3 w-3 shrink-0" />
            {target}
          </span>
        ) : (
          label
        )}
      </Badge>
    );
  };

  const formatSide = (side: BridgeSide) => {
    const items: ReactNode[] = [];
    const mac = rule[`${side}_mac`];
    const macMask = rule[`${side}_mac_mask`];
    const address = rule[`${side}_address`];
    const addressMask = rule[`${side}_address_mask`];
    const port = rule[`${side}_port`];

    if (mac) {
      items.push(
        <div key="mac" className="font-mono text-xs">
          {mac}
          {macMask && <span className="text-muted-foreground"> {t("ruleRow.mask", { mask: macMask })}</span>}
        </div>
      );
    }

    if (address) {
      const isNegated = address.startsWith("!");
      items.push(
        <div key="ip" className="font-mono text-xs flex items-center gap-1">
          {isNegated && <span className="text-red-500 font-bold">!</span>}
          <span>{isNegated ? address.slice(1) : address}</span>
          {addressMask && <span className="text-muted-foreground">{t("ruleRow.mask", { mask: addressMask })}</span>}
        </div>
      );
    } else if (addressMask) {
      items.push(
        <div key="ip-mask" className="font-mono text-xs text-muted-foreground">
          {t("ruleRow.mask", { mask: addressMask })}
        </div>
      );
    }

    for (const type of GROUP_TYPES) {
      const name = rule[groupField(side, type) as keyof BridgeRule];
      if (typeof name === "string" && name) items.push(renderGroupBadge(type, type, name));
    }

    if (port) {
      items.push(
        <div key="port" className="text-xs text-muted-foreground">
          {t("ruleRow.port", { port })}
        </div>
      );
    }

    if (side === "source" && rule.vlan_id) {
      items.push(
        <Badge key="vlan" variant="secondary" className="text-xs w-fit">
          {t("ruleRow.vlanBadge", { id: rule.vlan_id })}
        </Badge>
      );
    }

    if (items.length === 0) {
      return <span className="text-muted-foreground text-sm">{t("any")}</span>;
    }

    return <div className="flex flex-col gap-0.5">{items}</div>;
  };

  const formatProtocol = () => {
    if (!rule.protocol) {
      return <span className="text-muted-foreground text-sm">{t("any")}</span>;
    }
    return (
      <Badge variant="outline" className="text-xs uppercase">
        {rule.protocol}
      </Badge>
    );
  };

  const formatInterfaces = () => {
    const hasAny = rule.inbound_interface || rule.inbound_interface_group || rule.outbound_interface || rule.outbound_interface_group;
    if (!hasAny) {
      return <span className="text-muted-foreground text-sm">{t("any")}</span>;
    }

    const side = (name: string | null | undefined, group: string | null | undefined, key: string) =>
      group ? (
        renderGroupBadge(key, "interface-group", group)
      ) : name ? (
        <span className="font-mono">{name}</span>
      ) : (
        <span className="text-muted-foreground">{t("any")}</span>
      );
    const inbound = side(rule.inbound_interface, rule.inbound_interface_group, "in");
    const outbound = side(rule.outbound_interface, rule.outbound_interface_group, "out");

    return (
      <div className="flex items-center gap-1 text-xs">
        {inbound}
        <ArrowRight className="h-3 w-3 text-muted-foreground" />
        {outbound}
      </div>
    );
  };

  // Description and the leaves no column shows.
  const getTooltipContent = () => {
    const items: string[] = [];
    const field = (label: string, value: string | null | undefined) => {
      if (value) items.push(t("ruleRow.tooltipField", { label, value }));
    };

    if (rule.description) items.push(rule.description);
    if (rule.limit_rate) {
      items.push(
        rule.limit_burst
          ? t("ruleRow.tooltipRateLimitBurst", { rate: rule.limit_rate, burst: rule.limit_burst })
          : t("ruleRow.tooltipRateLimit", { rate: rule.limit_rate })
      );
    }
    if (rule.time_starttime || rule.time_stoptime) {
      items.push(t("ruleRow.tooltipTime", { start: rule.time_starttime || DAY_START, stop: rule.time_stoptime || DAY_END }));
    }
    field(t("ruleModal.activeDays"), rule.time_weekdays ? weekdays(rule.time_weekdays) : "");
    field(t("columns.ethernetType"), rule.ethernet_type);
    field(t("ruleModal.packetType"), rule.packet_type);
    field(t("ruleModal.state"), list(rule.state));
    field(t("ruleModal.connectionStatusNat"), rule.connection_status_nat);
    field(t("ruleModal.mark"), rule.mark);
    field(t("ruleModal.connectionMark"), list(rule.connection_mark));
    field(t("ruleModal.dscp"), list(rule.dscp));
    field(t("ruleModal.dscpExclude"), list(rule.dscp_exclude));
    field(t("ruleModal.packetLength"), list(rule.packet_length));
    field(t("ruleModal.packetLengthExclude"), list(rule.packet_length_exclude));
    field(t("ruleModal.ttlEq"), rule.ttl_eq);
    field(t("ruleModal.ttlGt"), rule.ttl_gt);
    field(t("ruleModal.ttlLt"), rule.ttl_lt);
    field(t("ruleModal.hopEq"), rule.hop_limit_eq);
    field(t("ruleModal.hopGt"), rule.hop_limit_gt);
    field(t("ruleModal.hopLt"), rule.hop_limit_lt);
    if (rule.fragment_match_frag) items.push(t("ruleModal.matchFrag"));
    if (rule.fragment_match_non_frag) items.push(t("ruleModal.matchNonFrag"));
    field(t("ruleModal.tcpMss"), rule.tcp_mss);
    field(t("ruleModal.queueOptions"), list(rule.queue_options));
    field(t("ruleModal.logLevel"), rule.log_options_level);
    field(t("ruleModal.logGroup"), rule.log_options_group);
    field(t("ruleModal.logQueueThreshold"), rule.log_options_queue_threshold);
    field(t("ruleModal.logSnapshotLength"), rule.log_options_snapshot_length);
    if (rule.last_used) items.push(t("ruleModal.lastUsed"));
    field(t("ruleModal.setDscp"), rule.set_dscp);
    field(t("ruleModal.setMark"), rule.set_mark);
    field(t("ruleModal.setConnectionMark"), rule.set_connection_mark);
    field(t("ruleModal.setTtl"), rule.set_ttl);
    field(t("ruleModal.setHopLimit"), rule.set_hop_limit);
    field(t("ruleModal.setTcpMss"), rule.set_tcp_mss);

    return items.length > 0 ? items.join("\n") : null;
  };

  const tooltipContent = getTooltipContent();
  const icmp = [rule.icmp_type_name, rule.icmp_type, rule.icmp_code].filter(Boolean).join("/");
  const icmpv6 = [rule.icmpv6_type_name, rule.icmpv6_type, rule.icmpv6_code].filter(Boolean).join("/");

  return (
    <TableRow ref={setNodeRef} style={style} className="group">
      <TableCell>
        {canWrite && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground transition-colors"
            aria-label={t("ruleRow.dragHandle", { number: String(rule.rule_number) })}
          >
            <GripVertical className="h-4 w-4" />
          </button>
        )}
      </TableCell>
      <TableCell>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="font-mono font-semibold text-sm cursor-default">
                {rule.rule_number}
              </span>
            </TooltipTrigger>
            {tooltipContent && (
              <TooltipContent side="right" className="max-w-xs">
                <pre className="whitespace-pre-wrap text-xs">{tooltipContent}</pre>
              </TooltipContent>
            )}
          </Tooltip>
        </TooltipProvider>
      </TableCell>
      <TableCell>
        <div className="flex flex-col gap-1">
          {getActionBadge()}
          <div className="flex gap-1 flex-wrap">
            {rule.disabled && (
              <Badge variant="outline" className="text-[10px] bg-muted">
                {tc("disabled")}
              </Badge>
            )}
            {rule.log && (
              <Badge variant="outline" className="text-[10px] bg-blue-500/10 text-blue-500 border-blue-500/20">
                {t("columns.log")}
              </Badge>
            )}
          </div>
        </div>
      </TableCell>
      {visibleOrderedColumns.map((col) => {
        switch (col.id) {
          case "source":
            return <TableCell key="source">{formatSide("source")}</TableCell>;
          case "destination":
            return <TableCell key="destination">{formatSide("destination")}</TableCell>;
          case "protocol":
            return showProtocol ? <TableCell key="protocol">{formatProtocol()}</TableCell> : null;
          case "interface":
            return <TableCell key="interface">{formatInterfaces()}</TableCell>;
          case "description":
            return (
              <TableCell key="description">
                <span className="text-sm text-muted-foreground">{rule.description || "-"}</span>
              </TableCell>
            );
          case "status":
            return (
              <TableCell key="status">
                <Badge variant="outline" className={rule.disabled ? "bg-red-500/10 text-red-500 border-red-500/20" : "bg-green-500/10 text-green-500 border-green-500/20"}>
                  {rule.disabled ? tc("disabled") : tc("enabled")}
                </Badge>
              </TableCell>
            );
          case "log":
            return (
              <TableCell key="log">
                {rule.log ? (
                  <Badge variant="outline" className="text-xs bg-blue-500/10 text-blue-500 border-blue-500/20">{t("ruleRow.logOn")}</Badge>
                ) : (
                  <span className="text-sm text-muted-foreground">{t("ruleRow.logOff")}</span>
                )}
              </TableCell>
            );
          case "vlan":
            return (
              <TableCell key="vlan">
                {rule.vlan_id || rule.vlan_priority || rule.vlan_ethernet_type ? (
                  <div className="flex flex-col gap-0.5 text-xs">
                    {rule.vlan_id && <code className="bg-muted/50 px-2 py-1 rounded font-mono">{rule.vlan_id}</code>}
                    {rule.vlan_priority && <span className="text-muted-foreground">{t("ruleRow.vlanPriority", { priority: rule.vlan_priority })}</span>}
                    {rule.vlan_ethernet_type && <span className="text-muted-foreground">{rule.vlan_ethernet_type}</span>}
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">-</span>
                )}
              </TableCell>
            );
          case "ethernetType":
            return (
              <TableCell key="ethernetType">
                {rule.ethernet_type ? (
                  <Badge variant="outline" className="text-xs font-mono uppercase">{rule.ethernet_type}</Badge>
                ) : (
                  <span className="text-sm text-muted-foreground">-</span>
                )}
              </TableCell>
            );
          case "limit":
            return (
              <TableCell key="limit">
                {rule.limit_rate || rule.limit_burst ? (
                  <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                    {rule.limit_rate || "-"}{rule.limit_burst ? ` / ${rule.limit_burst}` : ""}
                  </code>
                ) : (
                  <span className="text-sm text-muted-foreground">-</span>
                )}
              </TableCell>
            );
          case "time":
            return (
              <TableCell key="time">
                {rule.time_startdate || rule.time_stopdate || rule.time_starttime || rule.time_stoptime || rule.time_weekdays ? (
                  <div className="flex flex-col gap-0.5 text-xs">
                    {(rule.time_startdate || rule.time_stopdate) && (
                      <span className="font-mono text-muted-foreground">
                        {rule.time_startdate || ""}–{rule.time_stopdate || ""}
                      </span>
                    )}
                    {(rule.time_starttime || rule.time_stoptime) && (
                      <span className="font-mono text-muted-foreground">
                        {rule.time_starttime || DAY_START}–{rule.time_stoptime || DAY_END}
                      </span>
                    )}
                    {rule.time_weekdays && <span className="text-muted-foreground">{weekdays(rule.time_weekdays)}</span>}
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">-</span>
                )}
              </TableCell>
            );
          case "icmpType":
            return (
              <TableCell key="icmpType">
                {icmp || icmpv6 ? (
                  <div className="flex flex-col gap-0.5">
                    {icmp && <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">{icmp}</code>}
                    {icmpv6 && <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">{icmpv6}</code>}
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">-</span>
                )}
              </TableCell>
            );
          case "tcpFlags":
            return (
              <TableCell key="tcpFlags">
                {rule.tcp_flags.length || rule.tcp_flags_not.length ? (
                  <div className="flex flex-col gap-0.5">
                    {rule.tcp_flags.length > 0 && (
                      <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">{list(rule.tcp_flags)}</code>
                    )}
                    {rule.tcp_flags_not.length > 0 && (
                      <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                        {t("ruleRow.notGroup", { name: list(rule.tcp_flags_not) })}
                      </code>
                    )}
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">-</span>
                )}
              </TableCell>
            );
          default:
            return null;
        }
      })}
      <TableCell className="text-right">
        {canWrite && (
          <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onEdit(rule)}
              disabled={actionsDisabled}
              className="h-7 px-2"
            >
              <Pencil className="h-3.5 w-3.5 mr-1" />
              {tc("edit")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onDelete(rule)}
              disabled={actionsDisabled}
              className="h-7 px-2 text-destructive hover:text-destructive"
              aria-label={t("ruleRow.deleteRule", { number: String(rule.rule_number) })}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}
