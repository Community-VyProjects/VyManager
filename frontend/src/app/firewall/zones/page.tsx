"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Ban,
  Copy,
  Lock,
  Info,
  RefreshCw,
  Search,
  Filter,
  Shield,
  Plus,
  GripVertical,
  ArrowUpDown,
  ArrowRight,
  Globe,
  SlidersHorizontal,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useState, useEffect, useCallback, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { firewallZonesService, resolveChainName } from "@/lib/api/firewall-zones";
import { firewallGroupsService, type FirewallGroup } from "@/lib/api/firewall-groups";
import { firewallIPv4Service } from "@/lib/api/firewall-ipv4";
import { firewallIPv6Service } from "@/lib/api/firewall-ipv6";
import { findFirewallCounter, showService, type FirewallRuleCounter } from "@/lib/api/show";
import type { FirewallZone, ZonesCapabilities } from "@/lib/api/types/firewall-zones";
import type { FirewallConfigResponse, FirewallRule, FirewallCapabilitiesResponse } from "@/lib/api/firewall-ipv4";
import type { ApiError } from "@/lib/types/api";
import { failedSaveMessage } from "@/lib/failed-save-message";
import { RefusedReads } from "@/lib/refused-reads";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { CreateZoneModal } from "@/components/firewall/zones/CreateZoneModal";
import { EditZoneModal } from "@/components/firewall/zones/EditZoneModal";
import { ZonePolicyModal } from "@/components/firewall/zones/ZonePolicyModal";
import { ZoneRulePanel } from "@/components/firewall/zones/ZoneRulePanel";
import { SeparatorBar, separatorDragId } from "@/components/firewall/SeparatorBar";
import { SeparatorDivider } from "@/components/firewall/SeparatorDivider";
import { SeparatorInsertZone } from "@/components/firewall/SeparatorInsertZone";
import { SeparatorModal } from "@/components/firewall/SeparatorModal";
import {
  firewallSeparatorsService,
  type FirewallSeparator,
  type SeparatorFamily,
} from "@/lib/api/firewall-separators";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { cn } from "@/lib/utils";
import {
  DndContext,
  closestCenter,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, arrayMove, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

// ============================================================================
// Types
// ============================================================================

interface MatrixPair {
  source: string;
  dest: string;
}

interface PolicyRow {
  sourceZone: string;
  destZone: string;
  ipVersion: "IPv4" | "IPv6";
  rule: FirewallRule;
  chainName: string;
}

/** Columns of the policy table (rule rows, separators and the empty row span them all). */
const POLICY_COLUMNS = 13;

/** The pair and chain a row belongs to (one ruleset can back several pairs). */
const pairChainKey = (row: PolicyRow) => `${row.sourceZone}>${row.destZone}>${row.chainName}`;

/** Drag/row id; ends in `-<rule number>`, which the separator drop reads back. */
const rowId = (row: PolicyRow) => `${pairChainKey(row)}-${row.rule.rule_number}`;

// ============================================================================
// Sortable row wrapper for drag-and-drop reordering
// ============================================================================

function SortableRuleRow({
  id,
  row,
  onClick,
  onClone,
  isReordering,
  groups,
  counter,
}: {
  id: string;
  row: PolicyRow;
  onClick: () => void;
  onClone?: (e: React.MouseEvent) => void;
  isReordering: boolean;
  groups: FirewallGroup[];
  counter?: { packets: number; bytes: number } | null;
}) {
  const t = useTranslations("firewallZones");
  const tc = useTranslations("common");
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  function getGroupMembers(name: string): string[] {
    const cleanName = name.startsWith("!") ? name.substring(1) : name;
    return groups.find((g) => g.name === cleanName)?.members ?? [];
  }

  type AddrObj = { address?: string | null; group?: Record<string, string> | null; geoip?: { country_code?: string[] | null; inverse_match?: boolean | null } | null; mac_address?: string | null } | null | undefined;
  type PortObj = { port?: string | null; group?: Record<string, string> | null } | null | undefined;

  function renderAddr(obj: AddrObj) {
    if (!obj) return <span className="text-muted-foreground">{t("rulePanel.modes.any")}</span>;
    const nonPortGroups = obj.group ? Object.entries(obj.group).filter(([k]) => k !== "port-group") : [];
    const hasContent = obj.address || nonPortGroups.length > 0 || (obj.geoip?.country_code?.length ?? 0) > 0 || obj.mac_address;
    if (!hasContent) return <span className="text-muted-foreground">{t("rulePanel.modes.any")}</span>;
    return (
      <div className="flex flex-col gap-1">
        {obj.address && (
          <code className="text-xs bg-muted/50 px-1.5 py-0.5 rounded font-mono">{obj.address}</code>
        )}
        {obj.mac_address && (
          <code className="text-xs bg-muted/50 px-1.5 py-0.5 rounded font-mono">{obj.mac_address}</code>
        )}
        {nonPortGroups.map(([, name]) => {
          const inverted = name.startsWith("!");
          const displayName = inverted ? name.substring(1) : name;
          const members = getGroupMembers(name);
          return (
            <Tooltip key={name}>
              <TooltipTrigger asChild>
                <Badge variant="outline" className={cn("text-xs cursor-help w-fit", inverted && "bg-orange-500/10 text-orange-500 border-orange-500/20")}>
                  {inverted && "!"}{displayName}
                </Badge>
              </TooltipTrigger>
              <TooltipContent>
                <div className="max-w-xs">
                  <p className="font-semibold text-xs mb-2">{inverted ? t("table.notGroup", { name: displayName }) : displayName}</p>
                  {members.length > 0 ? (
                    <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                      {members.map((m, i) => (
                        <code key={i} className="text-xs font-mono px-1.5 py-0.5 rounded bg-muted/60 whitespace-nowrap">{m}</code>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">{t("table.noMembers")}</p>
                  )}
                </div>
              </TooltipContent>
            </Tooltip>
          );
        })}
        {(obj.geoip?.country_code?.length ?? 0) > 0 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="outline"
                className={cn(
                  "text-xs cursor-help gap-1 w-fit",
                  obj.geoip!.inverse_match
                    ? "bg-orange-500/10 text-orange-500 border-orange-500/20"
                    : "bg-purple-500/10 text-purple-500 border-purple-500/20"
                )}
              >
                <Globe className="h-3 w-3" />
                {obj.geoip!.inverse_match && "!"}
                {obj.geoip!.country_code!.length === 1
                  ? obj.geoip!.country_code![0].toUpperCase()
                  : t("table.countriesCount", { count: obj.geoip!.country_code!.length })}
              </Badge>
            </TooltipTrigger>
            <TooltipContent>
              <div className="max-w-xs">
                <p className="font-semibold text-xs mb-2">{obj.geoip!.inverse_match ? t("table.excludedCountries") : t("table.countries")}</p>
                <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                  {obj.geoip!.country_code!.map((c, i) => (
                    <code key={i} className="text-xs font-mono px-1.5 py-0.5 rounded bg-muted/60 whitespace-nowrap">{c.toUpperCase()}</code>
                  ))}
                </div>
              </div>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    );
  }

  function renderPort(obj: PortObj) {
    if (!obj) return <span className="text-muted-foreground">{t("rulePanel.modes.any")}</span>;
    if (obj.port) return <span className="font-mono text-xs">{obj.port}</span>;
    if (obj.group?.["port-group"]) {
      const name = obj.group["port-group"];
      const inverted = name.startsWith("!");
      const displayName = inverted ? name.substring(1) : name;
      const members = getGroupMembers(name);
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="outline" className={cn("text-xs cursor-help", inverted ? "bg-orange-500/10 text-orange-500 border-orange-500/20" : "bg-blue-500/10 text-blue-500 border-blue-500/20")}>
              {inverted && "!"}{displayName}
            </Badge>
          </TooltipTrigger>
          <TooltipContent>
            <div className="max-w-xs">
              <p className="font-semibold text-xs mb-2">{inverted ? t("table.notGroup", { name: displayName }) : displayName}</p>
              {members.length > 0 ? (
                <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                  {members.map((m, i) => (
                    <code key={i} className="text-xs font-mono px-1.5 py-0.5 rounded bg-muted/60 whitespace-nowrap">{m}</code>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{t("table.noPorts")}</p>
              )}
            </div>
          </TooltipContent>
        </Tooltip>
      );
    }
    return <span className="text-muted-foreground">{t("rulePanel.modes.any")}</span>;
  }

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className={cn(
        "group text-xs",
        row.rule.disable && "opacity-50",
        !isReordering && "cursor-pointer hover:bg-muted/50",
        isDragging && "opacity-40 bg-primary/5"
      )}
      onClick={isReordering ? undefined : onClick}
    >
      {/* Drag handle (only in reorder mode) */}
      <TableCell className="w-8 px-2">
        {isReordering ? (
          <div {...attributes} {...listeners} className="cursor-grab active:cursor-grabbing p-1">
            <GripVertical className="h-3.5 w-3.5 text-muted-foreground" />
          </div>
        ) : (
          <div className="w-5" />
        )}
      </TableCell>

      <TableCell className="font-mono text-muted-foreground">
        <div className="flex items-center gap-1">
          <span className="w-3 shrink-0 flex items-center justify-center">
            {row.rule.disable && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Ban className="h-3 w-3 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent>{tc("disabled")}</TooltipContent>
              </Tooltip>
            )}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="cursor-help border-b border-dotted border-muted-foreground/40">
                {row.rule.rule_number}
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {counter ? (
                <div className="text-xs tabular-nums">
                  <div>{t("table.packets", { count: counter.packets.toLocaleString() })}</div>
                  <div>{t("table.bytes", { count: counter.bytes.toLocaleString() })}</div>
                </div>
              ) : (
                <span className="text-xs">{t("table.noLiveCounters")}</span>
              )}
            </TooltipContent>
          </Tooltip>
        </div>
      </TableCell>

      <TableCell className="max-w-28 truncate">
        {row.rule.description ?? ""}
      </TableCell>

      <TableCell>
        <Badge
          variant="outline"
          className={cn(
            "uppercase text-xs",
            row.rule.action === "accept" && "bg-green-500/10 text-green-500 border-green-500/20",
            row.rule.action === "drop" && "bg-red-500/10 text-red-500 border-red-500/20",
            row.rule.action === "reject" && "bg-orange-500/10 text-orange-500 border-orange-500/20",
            row.rule.action === "jump" && "bg-blue-500/10 text-blue-500 border-blue-500/20"
          )}
        >
          {row.rule.action ?? "—"}
        </Badge>
      </TableCell>

      <TableCell>
        <Badge variant="secondary" className="text-[10px]">{row.ipVersion}</Badge>
      </TableCell>

      <TableCell className="font-mono">{row.rule.protocol ?? t("rulePanel.modes.any")}</TableCell>

      <TableCell>
        <Badge variant="outline" className="font-mono text-[10px]">{row.sourceZone}</Badge>
      </TableCell>

      <TableCell>{renderAddr(row.rule.source)}</TableCell>
      <TableCell>{renderPort(row.rule.source)}</TableCell>

      <TableCell>
        <Badge variant="outline" className="font-mono text-[10px]">{row.destZone}</Badge>
      </TableCell>

      <TableCell>{renderAddr(row.rule.destination)}</TableCell>
      <TableCell>{renderPort(row.rule.destination)}</TableCell>

      {/* Actions */}
      <TableCell>
        {!isReordering && onClone && (
          <div className="flex items-center justify-end opacity-0 group-hover:opacity-100 transition-opacity">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={(e) => { e.stopPropagation(); onClone?.(e); }}
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}

// ============================================================================
// Cell color logic
// ============================================================================

function getCellInfo(
  sourceZone: string,
  destZone: string,
  zones: FirewallZone[],
  ipv4Config: FirewallConfigResponse | null,
  ipv6Config: FirewallConfigResponse | null,
  labels: { intraZone: string; defaultAction: (action: string) => string; intraAction: (action: string) => string }
): { bgClass: string; textClass: string; label: string; count: number } {
  const ACCEPT = { bgClass: "bg-green-800", textClass: "text-green-50" };
  const DROP = { bgClass: "bg-red-800/40", textClass: "text-white" };
  const REJECT = { bgClass: "bg-orange-800/40", textClass: "text-white" };
  const MUTED = { bgClass: "bg-muted/40", textClass: "text-muted-foreground" };
  const WARN = { bgClass: "bg-amber-900", textClass: "text-amber-100" };

  if (sourceZone === destZone) {
    const zoneObj = zones.find((z) => z.name === sourceZone);
    if (!zoneObj || zoneObj.local_zone) return { ...MUTED, label: "—", count: 0 };
    const intra = zoneObj.intra_zone_filtering;
    if (intra?.action === "accept") return { ...ACCEPT, label: labels.intraAction("accept"), count: 0 };
    if (intra?.action === "drop") return { ...DROP, label: labels.intraAction("drop"), count: 0 };
    if (!intra || (!intra.firewall_name && !intra.firewall_ipv6_name)) {
      return { ...MUTED, label: labels.intraZone, count: 0 };
    }
    const ipv4Chain = ipv4Config?.custom_chains.find((c) => c.name === intra.firewall_name);
    const ipv6Chain = ipv6Config?.custom_chains.find((c) => c.name === intra.firewall_ipv6_name);
    const count = (ipv4Chain?.rules.length ?? 0) + (ipv6Chain?.rules.length ?? 0);
    const label = intra.firewall_name ?? intra.firewall_ipv6_name ?? labels.intraZone;
    const action = ipv4Chain?.default_action ?? ipv6Chain?.default_action;
    if (action === "accept") return { ...ACCEPT, label, count };
    if (action === "drop") return { ...DROP, label, count };
    if (action === "reject") return { ...REJECT, label, count };
    return { bgClass: "bg-slate-700", textClass: "text-slate-100", label, count };
  }

  const destZoneObj = zones.find((z) => z.name === destZone);
  const fromEntry = destZoneObj?.from_zones.find((f) => f.from_zone === sourceZone);

  if (!fromEntry || (!fromEntry.firewall_name && !fromEntry.firewall_ipv6_name)) {
    // 1.5: traffic with no from-zone ruleset goes to the zone's default-firewall ruleset.
    const fallback = destZoneObj?.default_firewall;
    const fallbackName = fallback?.name ?? fallback?.ipv6_name;
    if (fallbackName) {
      const v4 = ipv4Config?.custom_chains.find((c) => c.name === fallback?.name);
      const v6 = ipv6Config?.custom_chains.find((c) => c.name === fallback?.ipv6_name);
      // Its rules are not listed under the pair, so the cell shows no rule count.
      const fallbackAction = v4?.default_action ?? v6?.default_action;
      if (fallbackAction === "accept") return { ...ACCEPT, label: fallbackName, count: 0 };
      if (fallbackAction === "drop") return { ...DROP, label: fallbackName, count: 0 };
      if (fallbackAction === "reject") return { ...REJECT, label: fallbackName, count: 0 };
      return { bgClass: "bg-slate-700", textClass: "text-slate-100", label: fallbackName, count: 0 };
    }
    const action = destZoneObj?.default_action ?? "drop";
    if (action === "reject") return { ...REJECT, label: labels.defaultAction(action), count: 0 };
    return { ...DROP, label: labels.defaultAction(action), count: 0 };
  }

  const ipv4Chain = ipv4Config?.custom_chains.find((c) => c.name === fromEntry.firewall_name);
  const ipv6Chain = ipv6Config?.custom_chains.find((c) => c.name === fromEntry.firewall_ipv6_name);
  const count = (ipv4Chain?.rules.length ?? 0) + (ipv6Chain?.rules.length ?? 0);
  const label = fromEntry.firewall_name ?? fromEntry.firewall_ipv6_name ?? "";
  const action = ipv4Chain?.default_action ?? ipv6Chain?.default_action;

  if (action === "accept") return { ...ACCEPT, label, count };
  if (action === "drop") return { ...DROP, label, count };
  if (action === "reject") return { ...REJECT, label, count };
  if (!ipv4Chain && !ipv6Chain) return { ...WARN, label: `⚠ ${label}`, count: 0 };
  return { bgClass: "bg-slate-700", textClass: "text-slate-100", label, count };
}

// ============================================================================
// Page component
// ============================================================================

export default function FirewallZonesPage() {
  const t = useTranslations("firewallZones");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const canEdit = canWrite(FeatureGroup.FIREWALL_ZONES);
  // Rules and their chains are firewall ipv4/ipv6 rulesets.
  const canEditRules = canWrite(FeatureGroup.FIREWALL_POLICIES);
  // Provision and deprovision write the zone and its chains.
  const canProvision = canEdit && canEditRules;

  const [zones, setZones] = useState<FirewallZone[]>([]);
  const [capabilities, setCapabilities] = useState<ZonesCapabilities | null>(null);
  const [ipv4Config, setIpv4Config] = useState<FirewallConfigResponse | null>(null);
  const [ipv6Config, setIpv6Config] = useState<FirewallConfigResponse | null>(null);
  const [firewallCaps, setFirewallCaps] = useState<FirewallCapabilitiesResponse | null>(null);
  const [groups, setGroups] = useState<FirewallGroup[]>([]);
  const [ruleCounters, setRuleCounters] = useState<FirewallRuleCounter[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Zone selection (by name: the zone object is read from the latest `zones`)
  const [selectedZoneName, setSelectedZoneName] = useState<string | null>(null);
  const selectedZone = zones.find((z) => z.name === selectedZoneName) ?? null;
  const [pickedPair, setPickedPair] = useState<MatrixPair | "all">("all");

  // Filter state — exclusive IPv4/IPv6
  const [ipVersion, setIpVersion] = useState<"ipv4" | "ipv6">("ipv4");
  const [searchQuery, setSearchQuery] = useState("");

  // Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);

  // Rule panel state
  const [rulePanelOpen, setRulePanelOpen] = useState(false);
  // Bumped on every opening: the panel is mounted with it as key and seeds its form once.
  const [rulePanelKey, setRulePanelKey] = useState(0);
  const [rulePanelMode, setRulePanelMode] = useState<"create" | "edit">("create");
  const [selectedRow, setSelectedRow] = useState<PolicyRow | null>(null);
  const [cloningRow, setCloningRow] = useState<PolicyRow | null>(null);

  // Reorder state
  const [isReordering, setIsReordering] = useState(false);
  const [reorderedRows, setReorderedRows] = useState<PolicyRow[]>([]);
  const [savingReorder, setSavingReorder] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  // Coloured separators (UI-only metadata, shared per instance). On this page a
  // separator's chain is the custom chain backing a zone-pair.
  const [separators, setSeparators] = useState<FirewallSeparator[]>([]);
  const [separatorModalOpen, setSeparatorModalOpen] = useState(false);
  const [editingSeparator, setEditingSeparator] = useState<FirewallSeparator | null>(null);
  const [separatorAnchor, setSeparatorAnchor] = useState<number | null>(null);
  const [activeSeparatorId, setActiveSeparatorId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );

  // ── Data loading ──────────────────────────────────────────────────────────

  const loadData = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      // Rulesets, groups and separators sit under other permissions: a refused
      // read leaves that part empty instead of failing the zones page.
      const reads = new RefusedReads<"policies" | "groups" | "separators">();
      const [caps, zonesData, v4, v6, fwCaps, groupsData, seps, stats] = await Promise.all([
        firewallZonesService.getCapabilities(),
        firewallZonesService.getConfig(refresh),
        reads.read("policies", firewallIPv4Service.getConfig(refresh)),
        reads.read("policies", firewallIPv6Service.getConfig(refresh)),
        reads.read("policies", firewallIPv4Service.getCapabilities()),
        reads.read("groups", firewallGroupsService.getConfig(refresh)),
        reads.read("separators", firewallSeparatorsService.list()),
        showService.getFirewallStatistics().catch(() => ({ rules: [] as FirewallRuleCounter[] })),
      ]);
      setCapabilities(caps);
      setZones(zonesData.zones);
      setIpv4Config(v4);
      setIpv6Config(v6);
      setFirewallCaps(fwCaps);
      setRuleCounters(stats.rules);
      setSeparators(seps ?? []);
      setGroups(
        groupsData
          ? [
              ...groupsData.address_groups,
              ...groupsData.ipv6_address_groups,
              ...groupsData.network_groups,
              ...groupsData.ipv6_network_groups,
              ...groupsData.port_groups,
              ...groupsData.interface_groups,
              ...groupsData.mac_groups,
              ...groupsData.domain_groups,
              ...groupsData.remote_groups,
            ]
          : []
      );
    } catch (err) {
      setError((err as ApiError).message || t("page.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // A pair whose zone no longer exists (deprovisioned, or gone on refresh) reads as "all".
  const selectedPair: MatrixPair | "all" =
    pickedPair !== "all" &&
    zones.some((z) => z.name === pickedPair.source) &&
    zones.some((z) => z.name === pickedPair.dest)
      ? pickedPair
      : "all";

  /** Re-read after a save; `notice` is a failure to show once the page has reloaded. */
  const handleSuccess = async (notice?: string) => {
    setSelectedZoneName(null);
    setIsReordering(false);
    setReorderedRows([]);
    await loadData(true);
    if (notice) setError(notice);
  };

  // ── Chain rules resolver (passed to ZoneRulePanel) ────────────────────────

  const supportsDefaultFirewall = capabilities?.features.default_firewall.supported ?? false;
  const ipv4Rulesets = ipv4Config?.custom_chains.map((c) => c.name) ?? [];
  const ipv6Rulesets = ipv6Config?.custom_chains.map((c) => c.name) ?? [];

  const getChainRules = useCallback(
    (chainName: string, ver: "ipv4" | "ipv6"): FirewallRule[] => {
      const config = ver === "ipv4" ? ipv4Config : ipv6Config;
      return config?.custom_chains.find((c) => c.name === chainName)?.rules ?? [];
    },
    [ipv4Config, ipv6Config]
  );

  // ── Policy table construction ─────────────────────────────────────────────

  const buildPolicyRows = useCallback((): PolicyRow[] => {
    const rows: PolicyRow[] = [];
    const showIpv4 = ipVersion === "ipv4";
    const showIpv6 = ipVersion === "ipv6";

    for (const destZone of zones) {
      for (const fromEntry of destZone.from_zones) {
        if (showIpv4 && fromEntry.firewall_name) {
          const chain = ipv4Config?.custom_chains.find((c) => c.name === fromEntry.firewall_name);
          for (const rule of chain?.rules ?? []) {
            rows.push({ sourceZone: fromEntry.from_zone, destZone: destZone.name, ipVersion: "IPv4", rule, chainName: fromEntry.firewall_name });
          }
        }
        if (showIpv6 && fromEntry.firewall_ipv6_name) {
          const chain = ipv6Config?.custom_chains.find((c) => c.name === fromEntry.firewall_ipv6_name);
          for (const rule of chain?.rules ?? []) {
            rows.push({ sourceZone: fromEntry.from_zone, destZone: destZone.name, ipVersion: "IPv6", rule, chainName: fromEntry.firewall_ipv6_name });
          }
        }
      }
    }

    // Intra-zone rows
    for (const zone of zones) {
      if (zone.local_zone) continue;
      const intra = zone.intra_zone_filtering;
      if (!intra) continue;
      if (showIpv4 && intra.firewall_name) {
        const chain = ipv4Config?.custom_chains.find((c) => c.name === intra.firewall_name);
        for (const rule of chain?.rules ?? []) {
          rows.push({ sourceZone: zone.name, destZone: zone.name, ipVersion: "IPv4", rule, chainName: intra.firewall_name });
        }
      }
      if (showIpv6 && intra.firewall_ipv6_name) {
        const chain = ipv6Config?.custom_chains.find((c) => c.name === intra.firewall_ipv6_name);
        for (const rule of chain?.rules ?? []) {
          rows.push({ sourceZone: zone.name, destZone: zone.name, ipVersion: "IPv6", rule, chainName: intra.firewall_ipv6_name });
        }
      }
    }

    let filtered = rows;
    if (selectedPair !== "all") {
      filtered = rows.filter(
        (r) => r.sourceZone === selectedPair.source && r.destZone === selectedPair.dest
      );
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(
        (r) =>
          r.rule.description?.toLowerCase().includes(q) ||
          r.chainName.toLowerCase().includes(q) ||
          r.sourceZone.toLowerCase().includes(q) ||
          r.destZone.toLowerCase().includes(q) ||
          String(r.rule.rule_number).includes(q)
      );
    }
    return filtered;
  }, [zones, ipVersion, ipv4Config, ipv6Config, selectedPair, searchQuery]);

  // Total rule count across all pairs (unfiltered)
  const totalAllRules = (() => {
    let count = 0;
    for (const zone of zones) {
      for (const fromEntry of zone.from_zones) {
        if (fromEntry.firewall_name) count += ipv4Config?.custom_chains.find((c) => c.name === fromEntry.firewall_name)?.rules.length ?? 0;
        if (fromEntry.firewall_ipv6_name) count += ipv6Config?.custom_chains.find((c) => c.name === fromEntry.firewall_ipv6_name)?.rules.length ?? 0;
      }
      if (!zone.local_zone) {
        const intra = zone.intra_zone_filtering;
        if (intra?.firewall_name) count += ipv4Config?.custom_chains.find((c) => c.name === intra.firewall_name)?.rules.length ?? 0;
        if (intra?.firewall_ipv6_name) count += ipv6Config?.custom_chains.find((c) => c.name === intra.firewall_ipv6_name)?.rules.length ?? 0;
      }
    }
    return count;
  })();

  const allPolicyRows = buildPolicyRows();
  const displayRows = isReordering ? reorderedRows : allPolicyRows;

  // ── Separators ────────────────────────────────────────────────────────────
  // On this page a separator's `chain` is the custom chain backing a zone-pair
  // and its `family` is the selected IP version. Editing is offered only in the
  // focused single-pair view; the "all" overview shows them read-only.
  // The separators router accepts zones or policies write.
  const canEditSeparators = canEdit || canEditRules;
  const currentFamily: SeparatorFamily = ipVersion;
  const focusedChain =
    selectedPair !== "all"
      ? resolveChainName(selectedPair.source, selectedPair.dest, ipVersion, zones)
      : null;
  const focusedSeparators = focusedChain
    ? separators
        .filter((s) => s.family === currentFamily && s.chain === focusedChain)
        .sort((a, b) => a.position - b.position)
    : [];
  // Editable separators are shown in the focused pair view outside reorder mode.
  const showFocusedSeparators =
    selectedPair !== "all" && !isReordering && !!focusedChain && !searchQuery;

  type SortableDescriptor =
    | { kind: "sep"; sep: FirewallSeparator }
    | { kind: "rule"; row: PolicyRow };

  // Interleave the focused chain's separators (by position) with its rule rows.
  const buildFocusedOrder = (rows: PolicyRow[]): SortableDescriptor[] => {
    const out: SortableDescriptor[] = [];
    let si = 0;
    const pushUpTo = (upTo: number) => {
      while (si < focusedSeparators.length && focusedSeparators[si].position <= upTo) {
        out.push({ kind: "sep", sep: focusedSeparators[si] });
        si++;
      }
    };
    for (const row of rows) {
      pushUpTo(row.rule.rule_number);
      out.push({ kind: "rule", row });
    }
    pushUpTo(Number.POSITIVE_INFINITY);
    return out;
  };

  const dragIdFor = (d: SortableDescriptor): string =>
    d.kind === "sep" ? separatorDragId(d.sep.id) : rowId(d.row);

  const openCreateSeparator = (anchorRuleNumber: number | null) => {
    setEditingSeparator(null);
    setSeparatorAnchor(anchorRuleNumber);
    setSeparatorModalOpen(true);
  };

  const openEditSeparator = (sep: FirewallSeparator) => {
    setEditingSeparator(sep);
    setSeparatorAnchor(null);
    setSeparatorModalOpen(true);
  };

  const handleDeleteSeparator = async (id: string) => {
    try {
      setSeparators(await firewallSeparatorsService.delete(id));
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
    }
  };

  // Persist a separator's new position (optimistic; reverts on failure).
  const moveSeparator = async (sepId: string, position: number) => {
    const sep = separators.find((s) => s.id === sepId);
    if (!sep || sep.position === position) return;
    setSeparators((prev) => prev.map((s) => (s.id === sepId ? { ...s, position } : s)));
    try {
      setSeparators(
        await firewallSeparatorsService.save({
          id: sep.id,
          family: sep.family,
          chain: sep.chain,
          position,
          label: sep.label,
          color: sep.color,
        })
      );
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
      setSeparators((prev) =>
        prev.map((s) => (s.id === sepId ? { ...s, position: sep.position } : s))
      );
    }
  };

  // Derive and persist a dragged separator's new position from where it landed.
  const handleSeparatorDragEnd = (activeDragId: string, overId: string | number) => {
    const focusedRules = displayRows.filter((r) => r.chainName === focusedChain);
    const ids = buildFocusedOrder(focusedRules).map(dragIdFor);
    const oldIndex = ids.indexOf(activeDragId);
    const newIndex = ids.indexOf(String(overId));
    if (oldIndex < 0 || newIndex < 0) return;
    const newIds = arrayMove(ids, oldIndex, newIndex);
    const at = newIds.indexOf(activeDragId);
    // The bar's position is the rule that now follows it (rule ids look like
    // "<chain>-<number>"); past the last rule it trails the chain.
    let position: number | null = null;
    for (let j = at + 1; j < newIds.length; j++) {
      if (!newIds[j].startsWith("sep:")) {
        position = Number(newIds[j].slice(newIds[j].lastIndexOf("-") + 1));
        break;
      }
    }
    if (position == null) {
      const nums = focusedRules.map((r) => r.rule.rule_number);
      position = (nums.length ? Math.max(...nums) : 0) + 1;
    }
    void moveSeparator(activeDragId.slice("sep:".length), position);
  };

  // ── Reorder handlers ──────────────────────────────────────────────────────

  const handleEnterReorder = () => {
    setReorderedRows([...allPolicyRows]);
    setIsReordering(true);
  };

  const handleCancelReorder = () => {
    setIsReordering(false);
    setReorderedRows([]);
    setActiveId(null);
  };

  const isSeparatorDragId = (id: string | number): id is string =>
    typeof id === "string" && id.startsWith("sep:");

  const handleDragStart = (event: { active: { id: string | number } }) => {
    if (isSeparatorDragId(event.active.id)) {
      setActiveSeparatorId(event.active.id);
      return;
    }
    setActiveId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    setActiveSeparatorId(null);
    if (!over || active.id === over.id) return;

    // Dragging a separator → reposition it (DB only, instant, no VyOS write).
    if (isSeparatorDragId(active.id)) {
      handleSeparatorDragEnd(active.id, over.id);
      return;
    }

    // Dragging a rule → existing reorder (focused pair, reorder mode only).
    setReorderedRows((prev) => {
      const oldIdx = prev.findIndex((r) => rowId(r) === active.id);
      const newIdx = prev.findIndex((r) => rowId(r) === over.id);
      if (oldIdx < 0 || newIdx < 0) return prev;
      return arrayMove(prev, oldIdx, newIdx);
    });
  };

  const handleSaveReorder = async () => {
    if (!reorderedRows.length) return;
    setSavingReorder(true);
    const chainName = reorderedRows[0].chainName;
    const service = ipVersion === "ipv4" ? firewallIPv4Service : firewallIPv6Service;
    const reorderItems = reorderedRows.map((row, index) => ({
      old_number: row.rule.rule_number,
      new_number: 10 + index,
      rule_data: row.rule,
    }));
    try {
      const result = await service.reorderRules({ chain: chainName, is_custom_chain: true, rules: reorderItems });
      const refused = failedSaveMessage(result, t("page.saveOrderFailed"));
      if (refused) {
        setError(refused);
        return;
      }
      // The rules are committed. Re-anchor this chain's separators to follow
      // their rules' new numbers; a failure there is reported after the reload.
      let notice: string | undefined;
      try {
        await firewallSeparatorsService.applyRenumber(
          currentFamily,
          chainName,
          reorderItems.map((it) => ({ old_number: it.old_number, new_number: it.new_number }))
        );
      } catch (err) {
        notice = t("page.renumberFailed", { error: (err as ApiError).message || tc("operationFailed") });
      }
      setIsReordering(false);
      setReorderedRows([]);
      await loadData(true);
      if (notice) setError(notice);
    } catch (err) {
      setError((err as ApiError).message || t("page.saveOrderFailed"));
    } finally {
      setSavingReorder(false);
    }
  };

  // ── Rule panel helpers ────────────────────────────────────────────────────

  const openCreatePanel = () => {
    setSelectedRow(null);
    setRulePanelMode("create");
    setRulePanelKey((k) => k + 1);
    setRulePanelOpen(true);
  };

  const openEditPanel = (row: PolicyRow) => {
    setSelectedRow(row);
    setCloningRow(null);
    setRulePanelMode("edit");
    setRulePanelKey((k) => k + 1);
    setRulePanelOpen(true);
  };

  const openClonePanel = (row: PolicyRow) => {
    setCloningRow(row);
    setSelectedRow(row);
    setRulePanelMode("create");
    setRulePanelKey((k) => k + 1);
    setRulePanelOpen(true);
  };

  // Derive context for the rule panel
  const panelSourceZone = selectedPair !== "all" ? selectedPair.source : (selectedRow?.sourceZone ?? undefined);
  const panelDestZone = selectedPair !== "all" ? selectedPair.dest : (selectedRow?.destZone ?? undefined);
  const panelChainName = (panelSourceZone && panelDestZone)
    ? (resolveChainName(panelSourceZone, panelDestZone, ipVersion, zones) ?? undefined)
    : undefined;

  // ── Render ────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-64">
          <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppLayout>
    );
  }

  const canReorder = selectedPair !== "all";

  // Separator sortable ids (focused editable view only); used by SortableContext.
  const separatorSortableIds = showFocusedSeparators
    ? buildFocusedOrder(displayRows).map(dragIdFor)
    : displayRows.map(rowId);

  // Render the policy table body: rule rows plus separators. In the focused
  // pair view separators are editable (drag + insert zones); in the "all"
  // overview they are read-only colour dividers grouped per chain.
  const renderPolicyRows = (): ReactNode[] => {
    const out: ReactNode[] = [];
    const colSpan = POLICY_COLUMNS;

    if (showFocusedSeparators) {
      let lastRuleNumber: number | null = null;
      for (const item of buildFocusedOrder(displayRows)) {
        if (item.kind === "sep") {
          out.push(
            <SeparatorBar
              key={`sep-${item.sep.id}`}
              separator={item.sep}
              colSpan={colSpan}
              canWrite={canEditSeparators}
              onEdit={() => openEditSeparator(item.sep)}
              onDelete={() => handleDeleteSeparator(item.sep.id)}
            />
          );
          continue;
        }
        const row = item.row;
        const id = rowId(row);
        if (canEditSeparators) {
          out.push(
            <SeparatorInsertZone
              key={`insert-${id}`}
              colSpan={colSpan}
              onInsert={() => openCreateSeparator(row.rule.rule_number)}
            />
          );
        }
        out.push(
          <SortableRuleRow
            key={id}
            id={id}
            row={row}
            isReordering={isReordering}
            onClick={() => openEditPanel(row)}
            onClone={canEditRules ? () => openClonePanel(row) : undefined}
            groups={groups}
            counter={findFirewallCounter(
              ruleCounters,
              row.ipVersion === "IPv4" ? "ipv4" : "ipv6",
              row.chainName,
              row.rule.rule_number,
              true,
            ) ?? null}
          />
        );
        lastRuleNumber = row.rule.rule_number;
      }
      if (canEditSeparators && lastRuleNumber !== null) {
        out.push(
          <SeparatorInsertZone
            key="insert-bottom"
            colSpan={colSpan}
            onInsert={() => openCreateSeparator(lastRuleNumber! + 1)}
          />
        );
      }
      return out;
    }

    // All-view (and focused while reordering/searching): plain rows. In the
    // "all" overview, group rules under a per-policy (zone-pair) header band and
    // interleave read-only dividers within each chain block.
    const allViewGrouping = selectedPair === "all";
    const allViewDividers = allViewGrouping && !searchQuery;
    // Rule count per policy/chain, computed in one pass (header bands below).
    const chainCounts = new Map<string, number>();
    if (allViewGrouping) {
      for (const r of displayRows) {
        chainCounts.set(pairChainKey(r), (chainCounts.get(pairChainKey(r)) ?? 0) + 1);
      }
    }
    let currentGroup: string | null = null;
    let currentChain: string | null = null;
    let chainSeps: FirewallSeparator[] = [];
    let csi = 0;
    displayRows.forEach((row, idx) => {
      const id = rowId(row);
      if (allViewGrouping && pairChainKey(row) !== currentGroup) {
        currentGroup = pairChainKey(row);
        currentChain = row.chainName;
        // Policy section header for this zone-pair.
        const count = chainCounts.get(currentGroup) ?? 0;
        const intra = row.sourceZone === row.destZone;
        out.push(
          <TableRow key={`grp-${currentGroup}`} className="hover:bg-transparent border-y bg-muted/40">
            <TableCell colSpan={colSpan} className="py-1.5">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="font-mono text-[10px]">{row.sourceZone}</Badge>
                <ArrowRight className="h-3 w-3 text-muted-foreground shrink-0" />
                <Badge variant="outline" className="font-mono text-[10px]">{row.destZone}</Badge>
                {intra && (
                  <span className="text-[10px] text-muted-foreground uppercase tracking-wide">{t("table.intraZoneTag")}</span>
                )}
                <span className="ml-auto text-[11px] text-muted-foreground">
                  {t("table.ruleCount", { count })}
                </span>
              </div>
            </TableCell>
          </TableRow>
        );
        chainSeps = allViewDividers
          ? separators
              .filter((s) => s.family === currentFamily && s.chain === currentChain)
              .sort((a, b) => a.position - b.position)
          : [];
        csi = 0;
      }
      if (allViewDividers) {
        while (csi < chainSeps.length && chainSeps[csi].position <= row.rule.rule_number) {
          out.push(
            <SeparatorDivider key={`div-${currentGroup ?? ""}-${chainSeps[csi].id}`} separator={chainSeps[csi]} colSpan={colSpan} />
          );
          csi++;
        }
      }
      out.push(
        <SortableRuleRow
          key={`${id}-${idx}`}
          id={id}
          row={row}
          isReordering={isReordering}
          onClick={() => openEditPanel(row)}
          onClone={canEditRules ? () => openClonePanel(row) : undefined}
          groups={groups}
          counter={findFirewallCounter(
            ruleCounters,
            row.ipVersion === "IPv4" ? "ipv4" : "ipv6",
            row.chainName,
            row.rule.rule_number,
            true,
          ) ?? null}
        />
      );
      const next = displayRows[idx + 1];
      if (allViewDividers && (!next || pairChainKey(next) !== currentGroup)) {
        while (csi < chainSeps.length) {
          out.push(
            <SeparatorDivider key={`div-${currentGroup ?? ""}-${chainSeps[csi].id}`} separator={chainSeps[csi]} colSpan={colSpan} />
          );
          csi++;
        }
      }
    });
    return out;
  };

  return (
    <AppLayout>
      <TooltipProvider>
        <div className="space-y-6 p-6">
          {/* Header */}
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-semibold">{t("page.title")}</h1>
              <p className="text-sm text-muted-foreground mt-1">{t("page.subtitle")}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => loadData(true)} className="gap-2">
              <RefreshCw className="h-4 w-4" />
              {tc("refresh")}
            </Button>
          </div>

          {/* Read-only banner */}
          {!canEdit && (
            <div className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/20 rounded-lg px-4 py-3">
              <Shield className="h-4 w-4 text-amber-500 shrink-0" />
              <p className="text-sm text-amber-700 dark:text-amber-400">
                {t("page.readOnly")}
              </p>
            </div>
          )}

          {/* Error */}
          <FormErrorLine message={error} />

          {/* ================================================================
              Zone Table
          ================================================================ */}
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-48">{t("zoneTable.zoneName")}</TableHead>
                    <TableHead>{t("zoneTable.networks")}</TableHead>
                    {supportsDefaultFirewall && <TableHead>{t("zoneForm.defaultFirewall")}</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {zones.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={supportsDefaultFirewall ? 3 : 2} className="text-center py-8 text-muted-foreground">
                        {t("zoneTable.empty")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    zones.map((zone) => (
                      <TableRow
                        key={zone.name}
                        className={cn(
                          canEdit && "cursor-pointer transition-colors",
                          selectedZone?.name === zone.name && "bg-primary/5 ring-1 ring-inset ring-primary/30"
                        )}
                        onClick={canEdit ? () => setSelectedZoneName(selectedZoneName === zone.name ? null : zone.name) : undefined}
                      >
                        <TableCell>
                          <div className="flex items-center gap-2">
                            {zone.local_zone && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Lock className="h-4 w-4 text-blue-500 shrink-0" />
                                </TooltipTrigger>
                                <TooltipContent>{t("zoneTable.localZone")}</TooltipContent>
                              </Tooltip>
                            )}
                            <span className="font-mono font-medium">{zone.name}</span>
                            {zone.description && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-4 w-4 text-muted-foreground cursor-help shrink-0" />
                                </TooltipTrigger>
                                <TooltipContent>{zone.description}</TooltipContent>
                              </Tooltip>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {zone.local_zone ? (
                              <Badge variant="outline" className="text-blue-600 border-blue-300">{t("zoneTable.routerLocal")}</Badge>
                            ) : zone.interfaces.length === 0 && zone.vrfs.length === 0 ? (
                              <span className="text-xs text-muted-foreground">{t("table.noMembers")}</span>
                            ) : (
                              <>
                                {[...zone.interfaces, ...zone.vrfs].slice(0, 4).map((iface) => (
                                  <Badge key={iface} variant="secondary" className="font-mono text-xs">{iface}</Badge>
                                ))}
                                {zone.interfaces.length + zone.vrfs.length > 4 && (
                                  <Badge variant="secondary" className="text-xs">
                                    {t("zoneTable.more", { count: zone.interfaces.length + zone.vrfs.length - 4 })}
                                  </Badge>
                                )}
                              </>
                            )}
                          </div>
                        </TableCell>
                        {supportsDefaultFirewall && (
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {zone.default_firewall?.name && (
                                <Badge variant="outline" className="font-mono text-xs gap-1">
                                  <span className="text-muted-foreground">IPv4</span>
                                  {zone.default_firewall.name}
                                </Badge>
                              )}
                              {zone.default_firewall?.ipv6_name && (
                                <Badge variant="outline" className="font-mono text-xs gap-1">
                                  <span className="text-muted-foreground">IPv6</span>
                                  {zone.default_firewall.ipv6_name}
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>

              {canEdit && (
                <div className="flex items-center gap-3 px-4 py-3 border-t bg-muted/20">
                  {canProvision && (
                    <Button size="sm" onClick={() => setCreateOpen(true)}>{t("zoneTable.createZone")}</Button>
                  )}
                  {selectedZone ? (
                    <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                      {t("zoneTable.manage", { name: selectedZone.name })}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">{t("zoneTable.selectToManage")}</span>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* ================================================================
              Zone Policy Matrix
          ================================================================ */}
          {zones.length > 0 && (
            <Card>
              <CardContent className="p-4 space-y-3">
                <p className="text-sm font-medium">{t("matrix.title")}</p>

                <div className="overflow-x-auto">
                  <div className="flex items-stretch gap-0 inline-flex">
                    <div className="flex items-center justify-center shrink-0 pr-2 self-stretch">
                      <span
                        className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest select-none"
                        style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
                      >
                        {t("table.source")}
                      </span>
                    </div>

                    <div className="rounded-xl overflow-hidden ring-1 ring-border">
                      <table className="text-xs" style={{ borderCollapse: "collapse" }}>
                        <thead>
                          <tr>
                            <th rowSpan={2} className="p-0" style={{ minWidth: "7rem" }}>
                              <button
                                onClick={() => setPickedPair("all")}
                                className={cn(
                                  "w-full h-full flex items-center justify-center px-3 py-2 text-xs font-semibold border border-border transition-colors",
                                  selectedPair === "all"
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-muted/50 text-muted-foreground hover:bg-muted"
                                )}
                              >
                                {t("matrix.allPolicies", { count: totalAllRules })}
                              </button>
                            </th>
                            <th
                              colSpan={zones.length}
                              className="border border-border py-1 text-center text-[10px] font-semibold uppercase tracking-widest text-muted-foreground bg-muted/20"
                            >
                              {t("table.destination")}
                            </th>
                          </tr>
                          <tr>
                            {zones.map((z) => (
                              <th
                                key={z.name}
                                className="border border-border px-4 py-2 text-center font-mono font-semibold bg-muted/50"
                                style={{ minWidth: "7rem" }}
                              >
                                {z.name}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {zones.map((srcZone) => (
                            <tr key={srcZone.name}>
                              <td className="border border-border px-3 py-0 font-mono font-semibold whitespace-nowrap bg-muted/50 h-10">
                                {srcZone.name}
                              </td>
                              {zones.map((dstZone) => {
                                const cell = getCellInfo(srcZone.name, dstZone.name, zones, ipv4Config, ipv6Config, {
                                  intraZone: t("matrix.intraZone"),
                                  defaultAction: (action) => t("matrix.defaultAction", { action }),
                                  intraAction: (action) => (action === "accept" ? t("policy.accept") : t("policy.drop")),
                                });
                                const isLocalSelf = srcZone.name === dstZone.name && srcZone.local_zone;
                                const isSelected =
                                  selectedPair !== "all" &&
                                  selectedPair.source === srcZone.name &&
                                  selectedPair.dest === dstZone.name;

                                return (
                                  <td
                                    key={dstZone.name}
                                    className={cn(cell.bgClass, "p-0 border border-black/20", !isLocalSelf && "cursor-pointer")}
                                    onClick={() => {
                                      if (isLocalSelf) return;
                                      const pair = { source: srcZone.name, dest: dstZone.name };
                                      setPickedPair(isSelected ? "all" : pair);
                                      // Cancel reorder when changing pair
                                      if (isReordering) handleCancelReorder();
                                    }}
                                  >
                                    <div
                                      className={cn(
                                        "h-10 flex items-center justify-between gap-2 px-3 transition-all",
                                        isSelected && "ring-2 ring-inset ring-white/60",
                                        !isLocalSelf && "hover:brightness-125"
                                      )}
                                    >
                                      <span className={cn("text-xs font-medium truncate", cell.textClass)}>{cell.label}</span>
                                      {cell.count > 0 && (
                                        <span className="text-xs text-cyan-400 font-semibold shrink-0">({cell.count})</span>
                                      )}
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* ================================================================
              Reorder banner — shown inline above the policy table
          ================================================================ */}
          {isReordering && (
            <div className="flex items-center gap-4 bg-card border-2 border-primary rounded-lg px-5 py-3 shadow-sm">
              <p className="text-sm font-semibold">{t("reorder.pending")}</p>
              <div className="h-8 w-px bg-border" />
              <div className="flex items-center gap-2 ml-auto">
                <Button variant="outline" size="sm" onClick={handleCancelReorder} disabled={savingReorder} className="gap-1.5">
                  {tc("cancel")}
                </Button>
                <Button size="sm" onClick={handleSaveReorder} disabled={savingReorder} className="gap-1.5">
                  {savingReorder ? (
                    <><RefreshCw className="h-3.5 w-3.5 animate-spin" />{tc("saving")}</>
                  ) : (
                    <>{t("reorder.saveOrder")}</>
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* ================================================================
              Firewall Policy Table
          ================================================================ */}
          <Card>
            <CardContent className="p-0">
              {/* Toolbar */}
              <div className="flex items-center gap-2 px-4 py-3 border-b flex-wrap">
                {/* Exclusive IPv4/IPv6 toggle */}
                <div className="flex items-center gap-1">
                  <Button
                    variant={ipVersion === "ipv4" ? "default" : "outline"}
                    size="sm"
                    onClick={() => { setIpVersion("ipv4"); if (isReordering) handleCancelReorder(); }}
                    className="text-xs h-7"
                  >
                    IPv4
                  </Button>
                  <Button
                    variant={ipVersion === "ipv6" ? "default" : "outline"}
                    size="sm"
                    onClick={() => { setIpVersion("ipv6"); if (isReordering) handleCancelReorder(); }}
                    className="text-xs h-7"
                  >
                    IPv6
                  </Button>
                </div>

                {/* New Rule button */}
                {canEditRules && !isReordering && (
                  <Button size="sm" className="h-7 text-xs gap-1" onClick={openCreatePanel}>
                    <Plus className="h-3.5 w-3.5" />
                    {t("toolbar.newRule")}
                  </Button>
                )}

                {/* Add Separator button — focused pair view only */}
                {canEditSeparators && showFocusedSeparators && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    onClick={() => openCreateSeparator(null)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t("toolbar.addSeparator")}
                  </Button>
                )}

                {/* Search */}
                {!isReordering && (
                  <div className="relative flex-1 max-w-xs">
                    <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t("toolbar.searchPlaceholder")}
                      className="pl-7 h-7 text-xs"
                    />
                  </div>
                )}

                {/* Active pair filter indicator */}
                {!isReordering && selectedPair !== "all" && (
                  <div className="flex items-center gap-1">
                    <Filter className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="flex items-center gap-1 text-xs text-muted-foreground font-mono">
                      {selectedPair.source}
                      <ArrowRight className="h-3 w-3 shrink-0" />
                      {selectedPair.dest}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPickedPair("all")}
                      className="h-6 px-1 text-xs"
                    >
                      ×
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPolicyOpen(true)}
                      className="h-7 text-xs gap-1"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      {t("toolbar.policy")}
                    </Button>
                  </div>
                )}

                {/* Reorder button */}
                {canEditRules && !isReordering && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="ml-auto">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs gap-1"
                          disabled={!canReorder}
                          onClick={handleEnterReorder}
                        >
                          <ArrowUpDown className="h-3.5 w-3.5" />
                          {t("toolbar.reorder")}
                        </Button>
                      </span>
                    </TooltipTrigger>
                    {!canReorder && (
                      <TooltipContent side="bottom" className="text-xs max-w-48 text-center">
                        {t("toolbar.reorderHint")}
                      </TooltipContent>
                    )}
                  </Tooltip>
                )}

                {/* Reorder mode label */}
                {isReordering && (
                  <span className="text-xs text-muted-foreground ml-auto">
                    {t("toolbar.dragHint")}
                  </span>
                )}
              </div>

              {/* Rule table */}
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
              >
                <Table>
                  <TableHeader>
                    <TableRow className="text-xs">
                      <TableHead className="w-8" />
                      <TableHead className="w-8"><span className="pl-4">#</span></TableHead>
                      <TableHead>{tc("description")}</TableHead>
                      <TableHead>{t("table.action")}</TableHead>
                      <TableHead>IP</TableHead>
                      <TableHead>{t("table.protocol")}</TableHead>
                      <TableHead>{t("table.srcZone")}</TableHead>
                      <TableHead>{t("table.source")}</TableHead>
                      <TableHead>{t("table.srcPort")}</TableHead>
                      <TableHead>{t("table.dstZone")}</TableHead>
                      <TableHead>{t("table.destination")}</TableHead>
                      <TableHead>{t("table.dstPort")}</TableHead>
                      <TableHead className="w-12" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {displayRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={POLICY_COLUMNS} className="text-center py-8 text-muted-foreground text-sm">
                          {selectedPair !== "all" ? (
                            <span className="inline-flex items-center gap-1">
                              {t.rich("table.emptyPair", {
                                source: selectedPair.source,
                                dest: selectedPair.dest,
                                arrow: () => <ArrowRight className="h-3 w-3 shrink-0" />,
                              })}
                            </span>
                          ) : (
                            t("table.emptyAll")
                          )}
                        </TableCell>
                      </TableRow>
                    ) : (
                      <SortableContext
                        items={separatorSortableIds}
                        strategy={verticalListSortingStrategy}
                      >
                        {renderPolicyRows()}
                      </SortableContext>
                    )}
                  </TableBody>
                </Table>

                {/* Drag overlay — ghost of the row or separator being dragged */}
                <DragOverlay>
                  {activeSeparatorId ? (() => {
                    const sep = separators.find((s) => separatorDragId(s.id) === activeSeparatorId);
                    if (!sep) return null;
                    return (
                      <div
                        className="rounded-md px-3 py-1.5 shadow-2xl"
                        style={{ backgroundColor: `${sep.color}1a`, borderLeft: `3px solid ${sep.color}` }}
                      >
                        <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: sep.color }}>
                          {sep.label}
                        </span>
                      </div>
                    );
                  })() : activeId ? (() => {
                    const row = displayRows.find((r) => rowId(r) === activeId);
                    if (!row) return null;
                    return (
                      <div className="bg-background border rounded text-xs px-3 py-2 shadow-lg font-mono opacity-90">
                        {t("table.ruleNumber", { number: String(row.rule.rule_number) })}
                        {row.rule.description ? ` — ${row.rule.description}` : ""}
                      </div>
                    );
                  })() : null}
                </DragOverlay>
              </DndContext>

              {displayRows.length > 0 && (
                <div className="flex items-center px-4 py-2 border-t text-xs text-muted-foreground">
                  {t("table.ruleCount", { count: displayRows.length })}
                  {selectedPair !== "all" && (
                    <span className="inline-flex items-center gap-1">
                      <span className="ml-1">{t("table.for")}</span>
                      {selectedPair.source}
                      <ArrowRight className="h-3 w-3 shrink-0" />
                      {selectedPair.dest}
                    </span>
                  )}
                  {isReordering && (
                    <span className="ml-2 text-primary font-medium">{t("table.reorderMode")}</span>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ================================================================
            Modals & Panels
        ================================================================ */}
        {createOpen && (
          <CreateZoneModal
            onOpenChange={setCreateOpen}
            onSuccess={() => void handleSuccess()}
            capabilities={capabilities}
            existingZones={zones}
            ipv4Rulesets={ipv4Rulesets}
            ipv6Rulesets={ipv6Rulesets}
          />
        )}

        {policyOpen && selectedPair !== "all" && (
          <ZonePolicyModal
            key={`${selectedPair.source}>${selectedPair.dest}`}
            onOpenChange={setPolicyOpen}
            onSuccess={() => void handleSuccess()}
            sourceZone={selectedPair.source}
            destZone={selectedPair.dest}
            zones={zones}
            capabilities={capabilities}
            ipv4Rulesets={ipv4Rulesets}
            ipv6Rulesets={ipv6Rulesets}
            canEdit={canEdit}
          />
        )}

        {focusedChain && (
          <SeparatorModal
            open={separatorModalOpen}
            onOpenChange={setSeparatorModalOpen}
            family={currentFamily}
            chain={focusedChain}
            editing={editingSeparator}
            defaultPosition={separatorAnchor}
            onSaved={setSeparators}
          />
        )}

        {editOpen && selectedZone && (
          <EditZoneModal
            key={selectedZone.name}
            onOpenChange={(open) => {
              setEditOpen(open);
              if (!open) setSelectedZoneName(null);
            }}
            onSuccess={() => void handleSuccess()}
            zone={selectedZone}
            zones={zones}
            capabilities={capabilities}
            ipv4Rulesets={ipv4Rulesets}
            ipv6Rulesets={ipv6Rulesets}
            canDelete={canProvision}
          />
        )}

        {rulePanelOpen && (
          <ZoneRulePanel
            key={rulePanelKey}
            onOpenChange={(open) => { setRulePanelOpen(open); if (!open) setCloningRow(null); }}
            onSuccess={(notice) => void handleSuccess(notice)}
            mode={rulePanelMode}
            rule={rulePanelMode === "edit" ? selectedRow?.rule : undefined}
            cloneRule={cloningRow?.rule ?? undefined}
            sourceZone={panelSourceZone}
            destZone={panelDestZone}
            chainName={panelChainName}
            ipVersion={ipVersion}
            zones={zones}
            getChainRules={getChainRules}
            capabilities={firewallCaps}
            canEdit={canEditRules}
          />
        )}

      </TooltipProvider>
    </AppLayout>
  );
}
