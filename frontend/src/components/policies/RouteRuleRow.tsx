"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { TableCell, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { GripVertical, Pencil, Trash2 } from "lucide-react";
import type { GeoIPMatch, PolicyRouteRule } from "@/lib/api/route";
import { useLocale, useTranslations } from "next-intl";
import { activeMatchEntries } from "./route-rule-form";

interface RouteRuleRowProps {
  rule: PolicyRouteRule;
  onEdit: (rule: PolicyRouteRule) => void;
  onDelete: (rule: PolicyRouteRule) => void;
  /** The user may change the policy (shows drag, Edit and Delete). */
  canWrite: boolean;
  /** Dragging is off while a search filters the table, the page reloads or a reorder commits. */
  dragDisabled: boolean;
  /** Edit and Delete are off while the page reloads or a new order is unsaved. */
  disabled: boolean;
}

export function RouteRuleRow({ rule, onEdit, onDelete, canWrite, dragDisabled, disabled }: RouteRuleRowProps) {
  const t = useTranslations("routePolicy.ruleRow");
  const tp = useTranslations("routePolicy.page");
  const tm = useTranslations("routeRuleModal");
  const tc = useTranslations("common");
  const locale = useLocale();
  const listed = (values: string[]) => new Intl.ListFormat(locale, { type: "conjunction", style: "narrow" }).format(values);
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

  const MATCH_LABELS: Record<string, string> = {
    source_address: t("match.sourceAddress"),
    destination_address: t("match.destinationAddress"),
    source_mac_address: t("match.sourceMac"),
    source_geoip: t("match.sourceGeoip"),
    destination_geoip: t("match.destinationGeoip"),
    source_group_address: t("match.sourceGroupAddress"),
    source_group_domain: t("match.sourceGroupDomain"),
    source_group_mac: t("match.sourceGroupMac"),
    source_group_network: t("match.sourceGroupNetwork"),
    source_group_port: t("match.sourceGroupPort"),
    destination_group_address: t("match.destinationGroupAddress"),
    destination_group_domain: t("match.destinationGroupDomain"),
    destination_group_mac: t("match.destinationGroupMac"),
    destination_group_network: t("match.destinationGroupNetwork"),
    destination_group_port: t("match.destinationGroupPort"),
    source_port: t("match.sourcePort"),
    destination_port: t("match.destinationPort"),
    protocol: tm("protocol.protocol"),
    tcp_flags: tm("protocol.tcpFlags"),
    tcp_flags_not: t("match.tcpFlagsNot"),
    tcp_mss: tm("protocol.tcpMss"),
    icmp_code: tm("icmp.code"),
    icmp_type: tm("icmp.type"),
    icmp_type_name: t("match.icmpTypeName"),
    icmpv6_type: tm("icmp.v6Type"),
    fragment: tm("packet.fragment"),
    packet_type: t("match.packetType"),
    packet_length: t("match.packetLength"),
    packet_length_exclude: t("match.packetLengthExclude"),
    dscp: tm("packet.dscp"),
    dscp_exclude: t("match.dscpExclude"),
    state: t("match.state"),
    ipsec: tm("state.ipsec"),
    mark: tm("state.mark"),
    connection_mark: t("match.connectionMark"),
    ttl_eq: t("match.ttlEq"),
    ttl_gt: t("match.ttlGt"),
    ttl_lt: t("match.ttlLt"),
    hop_limit_eq: t("match.hopLimitEq"),
    hop_limit_gt: t("match.hopLimitGt"),
    hop_limit_lt: t("match.hopLimitLt"),
    time_monthdays: tm("time.monthDays"),
    time_startdate: tm("time.startDate"),
    time_starttime: tm("time.startTime"),
    time_stopdate: tm("time.stopDate"),
    time_stoptime: tm("time.stopTime"),
    time_utc: t("match.utc"),
    time_weekdays: tm("time.weekdays"),
    limit_burst: tm("limit.burst"),
    limit_rate: tm("limit.rate"),
    recent_count: t("match.recentCount"),
    recent_time: t("match.recentTime"),
  };

  const SET_LABELS: Record<string, string> = {
    connection_mark: t("match.connectionMark"),
    dscp: tm("packet.dscp"),
    mark: tm("state.mark"),
    table: t("set.table"),
    tcp_mss: tm("protocol.tcpMss"),
    vrf: tc("vrf"),
  };

  const formatMatchValue = (key: string, value: unknown): string => {
    if ((key === "source_geoip" || key === "destination_geoip") && value && typeof value === "object") {
      const geoip = value as GeoIPMatch;
      const parts = [
        ...(geoip.country_code.length ? [t("match.geoipCountries", { codes: listed(geoip.country_code) })] : []),
        ...(geoip.asn.length ? [t("match.geoipAsn", { asn: listed(geoip.asn.map(String)) })] : []),
      ];
      return `${geoip.inverse_match ? "!" : ""}${listed(parts)}`;
    }
    if (Array.isArray(value)) {
      return listed(value.map(String));
    }
    return String(value);
  };

  const activeMatchConditions = activeMatchEntries(rule.match);

  const activeSetActions = rule.set
    ? Object.entries(rule.set).filter(([, value]) => value !== null && value !== undefined && value !== "")
    : [];

  const matchCount = activeMatchConditions.length;
  const setCount = activeSetActions.length;

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className="group hover:bg-accent/50"
    >
      <TableCell className="w-12">
        {canWrite && (
          <button
            {...attributes}
            {...listeners}
            type="button"
            aria-label={tp("dragRule", { number: rule.rule_number })}
            disabled={dragDisabled}
            className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground transition-colors disabled:cursor-not-allowed"
          >
            <GripVertical className="h-4 w-4" />
          </button>
        )}
      </TableCell>
      <TableCell className="font-mono font-medium">{rule.rule_number}</TableCell>
      <TableCell>{rule.description || <span className="text-muted-foreground text-sm">—</span>}</TableCell>
      <TableCell>
        {matchCount > 0 ? (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="secondary" className="text-xs cursor-help">
                  {t("conditions", { count: matchCount })}
                </Badge>
              </TooltipTrigger>
              <TooltipContent
                side="top"
                avoidCollisions
                collisionPadding={8}
                className="p-2 max-w-[260px]"
              >
                <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                  {activeMatchConditions.map(([key, value]) =>
                    value === true ? (
                      <span key={key} className="col-span-2 text-xs text-muted-foreground whitespace-nowrap">
                        {MATCH_LABELS[key] ?? key}
                      </span>
                    ) : (
                      <div key={key} className="contents">
                        <span className="text-xs text-muted-foreground whitespace-nowrap">{tc("inlineLabel", { label: MATCH_LABELS[key] ?? key })}</span>
                        <span className="text-xs font-mono truncate">{formatMatchValue(key, value)}</span>
                      </div>
                    )
                  )}
                </div>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ) : (
          <span className="text-muted-foreground text-sm">—</span>
        )}
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center gap-1">
        {rule.action && (
          <Badge variant={rule.action === "drop" || rule.action === "reject" ? "destructive" : "outline"} className="font-mono">
            {rule.action}
          </Badge>
        )}
        {setCount > 0 ? (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="secondary" className="text-xs bg-blue-500/10 text-blue-500 border-blue-500/20 cursor-help">
                  {t("actions", { count: setCount })}
                </Badge>
              </TooltipTrigger>
              <TooltipContent
                side="top"
                avoidCollisions
                collisionPadding={8}
                className="p-2 max-w-[220px]"
              >
                <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                  {activeSetActions.map(([key, value]) => (
                    <div key={key} className="contents">
                      <span className="text-xs text-muted-foreground whitespace-nowrap">{tc("inlineLabel", { label: SET_LABELS[key] ?? key })}</span>
                      <span className="text-xs font-mono truncate">{String(value)}</span>
                    </div>
                  ))}
                </div>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ) : (
          !rule.action && <span className="text-muted-foreground text-sm">—</span>
        )}
        </div>
      </TableCell>
      <TableCell>
        {rule.disable ? (
          <Badge variant="outline" className="bg-gray-500/10 text-gray-500 border-gray-500/20">{tc("disabled")}</Badge>
        ) : (
          <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20">{tc("enabled")}</Badge>
        )}
      </TableCell>
      <TableCell className="text-right">
        {canWrite && (
        <div className="flex gap-2 justify-end opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => onEdit(rule)}
            disabled={disabled}
            aria-label={tp("editRule", { number: rule.rule_number })}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 text-destructive hover:text-destructive"
            onClick={() => onDelete(rule)}
            disabled={disabled}
            aria-label={tp("deleteRule", { number: rule.rule_number })}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
        )}
      </TableCell>
    </TableRow>
  );
}
