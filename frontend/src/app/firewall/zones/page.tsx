"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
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
  Eye,
  GripVertical,
  Pencil,
  ArrowUpDown,
  ArrowRight,
  SlidersHorizontal,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useState, useEffect, useCallback, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { firewallZonesService, resolveChainName } from "@/lib/api/firewall-zones";
import { firewallGroupsService, type FirewallGroup } from "@/lib/api/firewall-groups";
import {
  firewallIPv4Service,
  firewallIPv6Service,
  firewallService,
  reorderMoves,
  ruleMatches,
  type FirewallCapabilitiesResponse,
  type FirewallConfigResponse,
  type FirewallFamily,
  type FirewallRule,
} from "@/lib/api/firewall-family";
import { allFirewallGroups } from "@/lib/api/firewall-groups-save-ops";
import { hasNode, nodeValue } from "@/lib/api/firewall-rule-save-ops";
import { findFirewallCounter, showService, type FirewallRuleCounter } from "@/lib/api/show";
import type { FirewallZone, ZonesCapabilities } from "@/lib/api/types/firewall-zones";
import { caughtMessage } from "@/lib/api-error";
import { isRefused, RefusedReads } from "@/lib/refused-reads";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { CreateZoneModal } from "@/components/firewall/zones/CreateZoneModal";
import { EditZoneModal } from "@/components/firewall/zones/EditZoneModal";
import { ZonePolicyModal } from "@/components/firewall/zones/ZonePolicyModal";
import { ZoneRulePanel } from "@/components/firewall/zones/ZoneRulePanel";
import { SeparatorBar, separatorDragId } from "@/components/firewall/SeparatorBar";
import { SeparatorDivider } from "@/components/firewall/SeparatorDivider";
import { SeparatorInsertZone } from "@/components/firewall/SeparatorInsertZone";
import { SeparatorModal } from "@/components/firewall/SeparatorModal";
import { ActionBadge, RuleAddressMatch, RulePortMatch } from "@/components/firewall/RuleMatchCells";
import { useFirewallSeparators } from "@/components/firewall/use-firewall-separators";
import { RuleReorderBanner } from "@/components/ui/rule-reorder-banner";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import type { FirewallSeparator, RuleRenumber, SeparatorFamily } from "@/lib/api/firewall-separators";
import { chainSeparators, droppedPosition, withSeparators, type OrderedEntry } from "@/lib/firewall-separator-order";
import { ruleDragAccessibility } from "@/lib/rule-drag-accessibility";
import { FeatureGroup } from "@/lib/api/user-management";
import { cn } from "@/lib/utils";
import { Loads } from "@/lib/overlapping-reads";
import {
  DndContext,
  closestCenter,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, arrayMove, useSortable, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";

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

/** Drag/row id. */
const rowId = (row: PolicyRow) => `${pairChainKey(row)}-${row.rule.rule_number}`;

const ruleNumberOf = (row: PolicyRow) => row.rule.rule_number;
const dragIdFor = (entry: OrderedEntry<PolicyRow>): string =>
  entry.kind === "separator" ? separatorDragId(entry.separator.id) : rowId(entry.rule);

// ============================================================================
// Sortable row wrapper for drag-and-drop reordering
// ============================================================================

function SortableRuleRow({
  id,
  row,
  onClick,
  onClone,
  isReordering,
  dragDisabled,
  groups,
  counter,
}: {
  id: string;
  row: PolicyRow;
  onClick: () => void;
  onClone?: (e: React.MouseEvent) => void;
  isReordering: boolean;
  /** No drag while the order is being saved. */
  dragDisabled: boolean;
  groups: FirewallGroup[];
  counter?: { packets: number; bytes: number } | null;
}) {
  const t = useTranslations("firewallZones");
  const tp = useTranslations("firewallPolicies");
  const tc = useTranslations("common");
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: dragDisabled, attributes: { roleDescription: tc("ruleDrag.roleDescription") } });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const { nodes } = row.rule;
  const disabled = hasNode(nodes, "disable");
  const match = { nodes, family: row.ipVersion === "IPv4" ? "ipv4" : "ipv6", groups } as const;

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className={cn(
        "group text-xs",
        disabled && "opacity-50",
        !isReordering && "cursor-pointer hover:bg-muted/50",
        isDragging && "opacity-40 bg-primary/5"
      )}
      onClick={isReordering ? undefined : onClick}
    >
      {/* Drag handle (only in reorder mode) */}
      <TableCell className="w-8 px-2">
        {isReordering ? (
          <div
            {...attributes}
            {...listeners}
            aria-label={tp("rule.drag", { number: String(row.rule.rule_number) })}
            className={cn("p-1", dragDisabled ? "cursor-not-allowed opacity-50" : "cursor-grab active:cursor-grabbing")}
          >
            <GripVertical className="h-3.5 w-3.5 text-muted-foreground" />
          </div>
        ) : (
          <div className="w-5" />
        )}
      </TableCell>

      <TableCell className="font-mono text-muted-foreground">
        <div className="flex items-center gap-1">
          <span className="w-3 shrink-0 flex items-center justify-center">
            {disabled && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Ban tabIndex={0} aria-label={tc("disabled")} className="h-3 w-3 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent>{tc("disabled")}</TooltipContent>
              </Tooltip>
            )}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0} className="cursor-help border-b border-dotted border-muted-foreground/40">
                {row.rule.rule_number}
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {counter ? (
                <div className="text-xs tabular-nums">
                  <div>{t("table.packets", { count: counter.packets })}</div>
                  <div>{t("table.bytes", { count: counter.bytes })}</div>
                </div>
              ) : (
                <span className="text-xs">{t("table.noLiveCounters")}</span>
              )}
            </TooltipContent>
          </Tooltip>
        </div>
      </TableCell>

      <TableCell className="max-w-28 truncate">
        {nodeValue(nodes, "description")}
      </TableCell>

      <TableCell>
        <ActionBadge action={nodeValue(nodes, "action")} target={nodeValue(nodes, "jump-target") || nodeValue(nodes, "offload-target")} />
      </TableCell>

      <TableCell>
        <Badge variant="secondary" className="text-[10px]">{row.ipVersion}</Badge>
      </TableCell>

      <TableCell className="font-mono">{nodeValue(nodes, "protocol") || tc("shown.any")}</TableCell>

      <TableCell>
        <Badge variant="outline" className="font-mono text-[10px]">{row.sourceZone}</Badge>
      </TableCell>

      <TableCell><RuleAddressMatch side="source" {...match} /></TableCell>
      <TableCell><RulePortMatch side="source" {...match} /></TableCell>

      <TableCell>
        <Badge variant="outline" className="font-mono text-[10px]">{row.destZone}</Badge>
      </TableCell>

      <TableCell><RuleAddressMatch side="destination" {...match} /></TableCell>
      <TableCell><RulePortMatch side="destination" {...match} /></TableCell>

      {/* Actions */}
      <TableCell>
        {!isReordering && (
          <div className="flex items-center justify-end opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={(e) => { e.stopPropagation(); onClick(); }}
              aria-label={tp(onClone ? "rule.edit" : "rule.view", { number: String(row.rule.rule_number) })}
            >
              {onClone ? <Pencil className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </Button>
            {onClone && <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={(e) => { e.stopPropagation(); onClone(e); }}
              aria-label={tp("rule.clone", { number: String(row.rule.rule_number) })}
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>}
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

/** `canEditRules`: rules and their chains are firewall ipv4/ipv6 rulesets, under their own write permission. */
function FirewallZonesScreen({ hasWrite: canEdit, canEditRules }: { hasWrite: boolean; canEditRules: boolean }) {
  const t = useTranslations("firewallZones");
  const tc = useTranslations("common");
  const tp = useTranslations("firewallPolicies");
  const tr = useTranslations("firewallRuleModal");
  const ts = useTranslations("firewallCommon");
  // Provision and deprovision write the zone and its chains.
  const canProvision = canEdit && canEditRules;

  const [zones, setZones] = useState<FirewallZone[]>([]);
  const [capabilities, setCapabilities] = useState<ZonesCapabilities | null>(null);
  const [ipv4Config, setIpv4Config] = useState<FirewallConfigResponse | null>(null);
  const [ipv6Config, setIpv6Config] = useState<FirewallConfigResponse | null>(null);
  const [firewallCaps, setFirewallCaps] = useState<Partial<Record<FirewallFamily, FirewallCapabilitiesResponse | null>>>({});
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
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  // Coloured separators (UI-only metadata, shared per instance). On this page a
  // separator's chain is the custom chain backing a zone-pair.
  const { separators, save: saveSeparator, load: loadSeparators, move: moveSeparator, renumber, deleteAction } =
    useFirewallSeparators(setError);
  const [deletingSeparator, setDeletingSeparator] = useState<FirewallSeparator | null>(null);
  const [deleteSeparatorOpen, setDeleteSeparatorOpen] = useState(false);
  const [separatorModalOpen, setSeparatorModalOpen] = useState(false);
  const [separatorKey, setSeparatorKey] = useState(0);
  const [editingSeparator, setEditingSeparator] = useState<FirewallSeparator | null>(null);
  const [separatorAnchor, setSeparatorAnchor] = useState<number | null>(null);
  const [activeSeparatorId, setActiveSeparatorId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // ── Data loading ──────────────────────────────────────────────────────────

  const [counterLoads] = useState(() => new Loads());
  const loadCounters = useCallback(async () => {
    const overtaken = counterLoads.begin();
    try {
      const { rules } = await showService.getFirewallStatistics();
      if (!overtaken()) setRuleCounters(rules);
    } catch (err) {
      if (overtaken()) return;
      setRuleCounters([]);
      if (!isRefused(err)) setError(caughtMessage(err, tp("page.countersFailed")));
    }
  }, [tp, counterLoads]);

  const [loads] = useState(() => new Loads());
  const loadData = useCallback(async (refresh = false) => {
    const overtaken = loads.begin();
    setLoading(true);
    setError(null);
    try {
      // Rulesets and groups sit under other permissions: a refused
      // read leaves that part empty instead of failing the zones page.
      const reads = new RefusedReads<"policies" | "groups">();
      const [caps, zonesData, v4, v6, caps4, caps6, groupsData] = await Promise.all([
        firewallZonesService.getCapabilities(),
        firewallZonesService.getConfig(refresh),
        reads.read("policies", firewallIPv4Service.getConfig(refresh)),
        reads.read("policies", firewallIPv6Service.getConfig(refresh)),
        reads.read("policies", firewallIPv4Service.getCapabilities()),
        reads.read("policies", firewallIPv6Service.getCapabilities()),
        reads.read("groups", firewallGroupsService.getConfig(refresh)),
        loadCounters(),
        loadSeparators(),
      ]);
      if (overtaken()) return;
      setCapabilities(caps);
      setZones(zonesData.zones);
      setIpv4Config(v4);
      setIpv6Config(v6);
      setFirewallCaps({ ipv4: caps4, ipv6: caps6 });
      setGroups(groupsData ? allFirewallGroups(groupsData) : []);
    } catch (err) {
      if (!overtaken()) setError(caughtMessage(err, t("page.loadFailed")));
    } finally {
      if (!overtaken()) setLoading(false);
    }
  }, [t, loadSeparators, loadCounters, loads]);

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

  const getChainRules = (chainName: string): FirewallRule[] => {
    const config = ipVersion === "ipv4" ? ipv4Config : ipv6Config;
    return config?.custom_chains.find((c) => c.name === chainName)?.rules ?? [];
  };

  // ── Policy table construction ─────────────────────────────────────────────

  const buildPolicyRows = (query: string): PolicyRow[] => {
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
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      filtered = filtered.filter(
        (r) =>
          ruleMatches(r.rule, q) ||
          r.chainName.toLowerCase().includes(q) ||
          r.sourceZone.toLowerCase().includes(q) ||
          r.destZone.toLowerCase().includes(q)
      );
    }
    return filtered;
  };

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

  const allPolicyRows = buildPolicyRows(searchQuery);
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
  const focusedSeparators = focusedChain ? chainSeparators(separators, currentFamily, focusedChain) : [];
  // Editable separators are shown in the focused pair view outside reorder mode.
  const showFocusedSeparators =
    selectedPair !== "all" && !isReordering && !!focusedChain && !searchQuery;

  const buildFocusedOrder = (rows: PolicyRow[]) => withSeparators(rows, focusedSeparators, ruleNumberOf);

  const openCreateSeparator = (anchorRuleNumber: number | null) => {
    setEditingSeparator(null);
    setSeparatorAnchor(anchorRuleNumber);
    setSeparatorKey((key) => key + 1);
    setSeparatorModalOpen(true);
  };

  const openEditSeparator = (sep: FirewallSeparator) => {
    setEditingSeparator(sep);
    setSeparatorAnchor(null);
    setSeparatorKey((key) => key + 1);
    setSeparatorModalOpen(true);
  };

  const openDeleteSeparator = (separator: FirewallSeparator) => {
    if (!canEditSeparators) return;
    setDeletingSeparator(separator);
    setDeleteSeparatorOpen(true);
  };

  // Derive and persist a dragged separator's new position from where it landed.
  const handleSeparatorDragEnd = (activeDragId: string, overId: string | number) => {
    const entries = buildFocusedOrder(displayRows.filter((r) => r.chainName === focusedChain));
    const from = entries.findIndex((entry) => dragIdFor(entry) === activeDragId);
    const to = entries.findIndex((entry) => dragIdFor(entry) === String(overId));
    if (from < 0 || to < 0) return;
    void moveSeparator(activeDragId.slice("sep:".length), droppedPosition(arrayMove(entries, from, to), to, ruleNumberOf));
  };

  // ── Reorder handlers ──────────────────────────────────────────────────────

  const handleEnterReorder = () => {
    // The whole chain is renumbered, not the rules a search shows.
    setSearchQuery("");
    setReorderedRows(buildPolicyRows(""));
    setReorderError(null);
    setIsReordering(true);
  };

  const handleCancelReorder = () => {
    setIsReordering(false);
    setReorderedRows([]);
    setReorderError(null);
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

  /** Escape, or the window losing the drag: nothing is being dragged any more. */
  const handleDragCancel = () => {
    setActiveId(null);
    setActiveSeparatorId(null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    handleDragCancel();
    if (!over || active.id === over.id) return;

    // Dragging a separator → reposition it (DB only, instant, no VyOS write).
    if (isSeparatorDragId(active.id)) {
      handleSeparatorDragEnd(active.id, over.id);
      return;
    }

    // Dragging a rule → existing reorder (focused pair, reorder mode only).
    setReorderError(null);
    setReorderedRows((prev) => {
      const oldIdx = prev.findIndex((r) => rowId(r) === active.id);
      const newIdx = prev.findIndex((r) => rowId(r) === over.id);
      if (oldIdx < 0 || newIdx < 0) return prev;
      return arrayMove(prev, oldIdx, newIdx);
    });
  };

  const reorderedMoves = reorderMoves(reorderedRows.map((row) => row.rule));
  const renumbered = reorderedMoves.filter((move) => move.old_number !== move.new_number).length;
  const handleSaveReorder = async () => {
    if (!canEditRules || !reorderedRows.length) return;
    setSavingReorder(true);
    setReorderError(null);
    const chain = reorderedRows[0].chainName;
    try {
      await firewallService(ipVersion).reorderRules({ name: chain, isCustom: true }, reorderedMoves);
      await reloadRenumbered(chain, reorderedMoves);
    } catch (err) {
      setReorderError(caughtMessage(err, t("page.saveOrderFailed")));
    } finally {
      setSavingReorder(false);
    }
  };

  /** The rules are saved: move the chain's separators with them, then re-read. */
  const reloadRenumbered = async (chain: string, moves: RuleRenumber[]) => {
    const failed = await renumber(currentFamily, chain, moves);
    await handleSuccess(failed ?? undefined);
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
  const panelCaps = firewallCaps[ipVersion];
  const panelSourceZone = selectedPair !== "all" ? selectedPair.source : (selectedRow?.sourceZone ?? undefined);
  const panelDestZone = selectedPair !== "all" ? selectedPair.dest : (selectedRow?.destZone ?? undefined);
  const panelChainName = (panelSourceZone && panelDestZone)
    ? (resolveChainName(panelSourceZone, panelDestZone, ipVersion, zones) ?? undefined)
    : undefined;

  // ── Render ────────────────────────────────────────────────────────────────

  // A separator the reload dropped closes its confirm.
  if (deleteSeparatorOpen && !separators.some((entry) => entry.id === deletingSeparator?.id)) setDeleteSeparatorOpen(false);

  if (loading) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  if (error && !capabilities) {
    return (
      <AppLayout>
        <PageLoadFailed message={error} onRetry={() => void loadData(true)} />
      </AppLayout>
    );
  }

  const canReorder = selectedPair !== "all";

  const dragName = (id: UniqueIdentifier) => {
    const separator = separators.find((entry) => separatorDragId(entry.id) === id);
    if (separator) return ts("separatorBar.name", { label: separator.label });
    const row = displayRows.find((entry) => rowId(entry) === id);
    return tc("ruleDrag.rule", { number: row ? String(row.rule.rule_number) : "" });
  };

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
        if (item.kind === "separator") {
          out.push(
            <SeparatorBar
              key={`sep-${item.separator.id}`}
              separator={item.separator}
              colSpan={colSpan}
              canWrite={canEditSeparators}
              onEdit={() => openEditSeparator(item.separator)}
              onDelete={() => openDeleteSeparator(item.separator)}
            />
          );
          continue;
        }
        const row = item.rule;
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
            dragDisabled={savingReorder}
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
    let chainSeps: FirewallSeparator[] = [];
    let csi = 0;
    displayRows.forEach((row, idx) => {
      const id = rowId(row);
      if (allViewGrouping && pairChainKey(row) !== currentGroup) {
        currentGroup = pairChainKey(row);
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
                  {tp("page.ruleCount", { count })}
                </span>
              </div>
            </TableCell>
          </TableRow>
        );
        chainSeps = allViewDividers
          ? chainSeparators(separators, currentFamily, row.chainName)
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
          key={id}
          id={id}
          row={row}
          isReordering={isReordering}
          dragDisabled={savingReorder}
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
            <Button variant="outline" size="sm" onClick={() => loadData(true)} disabled={isReordering} className="gap-2">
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
                                  <Lock tabIndex={0} aria-label={t("zoneTable.localZone")} className="h-4 w-4 text-blue-500 shrink-0" />
                                </TooltipTrigger>
                                <TooltipContent>{t("zoneTable.localZone")}</TooltipContent>
                              </Tooltip>
                            )}
                            {canEdit ? (
                              <button type="button" aria-pressed={selectedZone?.name === zone.name} className="font-mono font-medium">
                                {zone.name}
                              </button>
                            ) : (
                              <span className="font-mono font-medium">{zone.name}</span>
                            )}
                            {zone.description && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info tabIndex={0} aria-label={tc("description")} className="h-4 w-4 text-muted-foreground cursor-help shrink-0" />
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
                              <span className="text-xs text-muted-foreground">{tp("rule.noMembers")}</span>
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
                    <Button size="sm" onClick={() => setCreateOpen(true)} disabled={isReordering}>{t("zoneTable.createZone")}</Button>
                  )}
                  {selectedZone ? (
                    <Button variant="outline" size="sm" onClick={() => setEditOpen(true)} disabled={isReordering}>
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
                        {tr("tabs.source")}
                      </span>
                    </div>

                    <div className="rounded-xl overflow-hidden ring-1 ring-border">
                      <table className="text-xs" style={{ borderCollapse: "collapse" }}>
                        <thead>
                          <tr>
                            <th rowSpan={2} className="p-0" style={{ minWidth: "7rem" }}>
                              <button
                                disabled={savingReorder}
                                onClick={() => {
                                  setPickedPair("all");
                                  // Cancel reorder when leaving the pair
                                  if (isReordering) handleCancelReorder();
                                }}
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
                              {tr("tabs.destination")}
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
                                  defaultAction: (action) => tc("defaultPlaceholder", { value: action === "reject" ? tc("shown.reject") : tc("shown.drop") }),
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
                                      if (isLocalSelf || savingReorder) return;
                                      const pair = { source: srcZone.name, dest: dstZone.name };
                                      setPickedPair(isSelected ? "all" : pair);
                                      // Cancel reorder when changing pair
                                      if (isReordering) handleCancelReorder();
                                    }}
                                  >
                                    <button
                                      type="button"
                                      disabled={isLocalSelf || savingReorder}
                                      aria-pressed={isSelected}
                                      aria-label={t("matrix.cell", { source: srcZone.name, dest: dstZone.name, ruleset: cell.label })}
                                      className={cn(
                                        "w-full h-10 flex items-center justify-between gap-2 px-3 transition-all",
                                        isSelected && "ring-2 ring-inset ring-white/60",
                                        !isLocalSelf && "hover:brightness-125"
                                      )}
                                    >
                                      <span className={cn("text-xs font-medium truncate", cell.textClass)}>{cell.label}</span>
                                      {cell.count > 0 && (
                                        <span className="text-xs text-cyan-400 font-semibold shrink-0">({cell.count})</span>
                                      )}
                                    </button>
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
          {isReordering && renumbered > 0 && (
            <RuleReorderBanner
              count={renumbered}
              saving={savingReorder}
              error={reorderError}
              onSave={() => void handleSaveReorder()}
              onCancel={handleCancelReorder}
            />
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
                    disabled={savingReorder}
                    className="text-xs h-7"
                  >
                    IPv4
                  </Button>
                  <Button
                    variant={ipVersion === "ipv6" ? "default" : "outline"}
                    size="sm"
                    onClick={() => { setIpVersion("ipv6"); if (isReordering) handleCancelReorder(); }}
                    disabled={savingReorder}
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
                    {ts("separatorModal.add")}
                  </Button>
                )}

                {/* Search */}
                {!isReordering && (
                  <div className="relative flex-1 max-w-xs">
                    <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={tp("page.searchPlaceholder")}
                      aria-label={tp("page.searchPlaceholder")}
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

                {/* Reorder mode label */}
                {isReordering && (
                  <span className="text-xs text-muted-foreground ml-auto">
                    {t("toolbar.dragHint")}
                  </span>
                )}

                {/* Reorder button: enters reorder mode, and leaves it with the order dropped */}
                {canEditRules && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className={cn(!isReordering && "ml-auto")} tabIndex={canReorder ? undefined : 0}>
                        <Button
                          variant={isReordering ? "default" : "outline"}
                          size="sm"
                          className="h-7 text-xs gap-1"
                          aria-pressed={isReordering}
                          disabled={savingReorder || (!isReordering && !canReorder)}
                          onClick={isReordering ? handleCancelReorder : handleEnterReorder}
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
              </div>

              {/* Rule table */}
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
                onDragCancel={handleDragCancel}
                accessibility={ruleDragAccessibility(tc, dragName)}
              >
                <Table>
                  <TableHeader>
                    <TableRow className="text-xs">
                      <TableHead className="w-8" />
                      <TableHead className="w-8"><span className="pl-4">#</span></TableHead>
                      <TableHead>{tc("description")}</TableHead>
                      <TableHead>{tr("nodes.action")}</TableHead>
                      <TableHead>IP</TableHead>
                      <TableHead>{tr("nodes.protocol")}</TableHead>
                      <TableHead>{t("table.srcZone")}</TableHead>
                      <TableHead>{tr("tabs.source")}</TableHead>
                      <TableHead>{t("table.srcPort")}</TableHead>
                      <TableHead>{t("table.dstZone")}</TableHead>
                      <TableHead>{tr("tabs.destination")}</TableHead>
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
                        {hasNode(row.rule.nodes, "description") ? ` — ${nodeValue(row.rule.nodes, "description")}` : ""}
                      </div>
                    );
                  })() : null}
                </DragOverlay>
              </DndContext>

              {displayRows.length > 0 && (
                <div className="flex items-center px-4 py-2 border-t text-xs text-muted-foreground">
                  {tp("page.ruleCount", { count: displayRows.length })}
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
            key={separatorKey}
            open={separatorModalOpen}
            onOpenChange={setSeparatorModalOpen}
            family={currentFamily}
            chain={focusedChain}
            chainLabel={focusedChain}
            editing={editingSeparator}
            defaultPosition={separatorAnchor}
            onSave={saveSeparator}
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

        {rulePanelOpen && panelCaps && (
          <ZoneRulePanel
            key={rulePanelKey}
            onOpenChange={(open) => { setRulePanelOpen(open); if (!open) setCloningRow(null); }}
            onSuccess={(renumbered) =>
              void (renumbered ? reloadRenumbered(renumbered.chain, renumbered.moves) : handleSuccess())
            }
            existing={rulePanelMode === "edit" ? (selectedRow?.rule ?? null) : null}
            cloned={cloningRow?.rule ?? null}
            sourceZone={panelSourceZone}
            destZone={panelDestZone}
            chainName={panelChainName}
            zones={zones}
            getChainRules={getChainRules}
            customChains={ipVersion === "ipv4" ? ipv4Rulesets : ipv6Rulesets}
            capabilities={panelCaps}
            canEdit={canEditRules}
          />
        )}

        {canEditSeparators && (
          <PageConfirmDialog
            open={deleteSeparatorOpen}
            onOpenChange={setDeleteSeparatorOpen}
            action={deletingSeparator && deleteAction(deletingSeparator)}
          />
        )}
      </TooltipProvider>
    </AppLayout>
  );
}

export default function FirewallZonesPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.FIREWALL_ZONES} page={navTitle("Zones")}>
      {({ hasWrite, canWrite }) => <FirewallZonesScreen hasWrite={hasWrite} canEditRules={canWrite(FeatureGroup.FIREWALL_POLICIES)} />}
    </ReadGate>
  );
}
