"use client";

export const dynamic = "force-dynamic";

import { Fragment, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import {
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Shield,
  Trash2,
} from "lucide-react";
import { ColumnToggleButton } from "@/components/firewall/ColumnToggleButton";
import { FirewallChainModal } from "@/components/firewall/FirewallChainModal";
import { FirewallRuleModal } from "@/components/firewall/FirewallRuleModal";
import { FirewallRuleRow } from "@/components/firewall/FirewallRuleRow";
import { ActionBadge } from "@/components/firewall/RuleMatchCells";
import { SeparatorBar, separatorDragId } from "@/components/firewall/SeparatorBar";
import { SeparatorInsertZone } from "@/components/firewall/SeparatorInsertZone";
import { SeparatorModal } from "@/components/firewall/SeparatorModal";
import { useFirewallSeparators } from "@/components/firewall/use-firewall-separators";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoading, PaneLoadFailed, PaneLoading } from "@/components/layout/PageStates";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { RuleReorderBanner } from "@/components/ui/rule-reorder-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useColumnVisibility, type ColumnDef } from "@/hooks/useColumnVisibility";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import { readPickLists } from "@/lib/pick-lists";
import { usePickListText } from "@/hooks/usePickLists";
import {
  deleteRuleMoves,
  findChain,
  firewallService,
  reorderMoves,
  ruleMatches,
  type ChainRef,
  type FirewallChain,
  type FirewallCapabilitiesResponse,
  type FirewallConfigResponse,
  type FirewallFamily,
  type FirewallRule,
  type ReorderRuleItem,
} from "@/lib/api/firewall-family";
import { allFirewallGroups } from "@/lib/api/firewall-groups-save-ops";
import type { FirewallSeparator } from "@/lib/api/firewall-separators";
import { findFirewallCounter, showService, type FirewallRuleCounter } from "@/lib/api/show";
import type { FirewallGroup } from "@/lib/api/types/firewall-groups";
import { FeatureGroup } from "@/lib/api/user-management";
import {
  chainSeparators,
  droppedPosition,
  positionPastRules,
  withSeparators,
  type OrderedEntry,
} from "@/lib/firewall-separator-order";
import { Loads } from "@/lib/overlapping-reads";
import { isRefused } from "@/lib/refused-reads";
import { ruleDragAccessibility } from "@/lib/rule-drag-accessibility";
import { cn } from "@/lib/utils";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

const POLICIES_COLUMNS = [
  { id: "protocol" },
  { id: "source" },
  { id: "srcPort" },
  { id: "destination" },
  { id: "dstPort" },
  { id: "state" },
  { id: "description" },
  { id: "status" },
  { id: "log", defaultVisible: false },
  { id: "interface", defaultVisible: false },
  { id: "limit", defaultVisible: false },
  { id: "time", defaultVisible: false },
  { id: "icmpType", defaultVisible: false },
  { id: "tcpFlags", defaultVisible: false },
  { id: "connectionStatus", defaultVisible: false },
  { id: "mark", defaultVisible: false },
  { id: "packetLength", defaultVisible: false },
  { id: "recent", defaultVisible: false },
  { id: "packets", defaultVisible: false },
  { id: "bytes", defaultVisible: false },
] as const;

/** Drag handle, number, action and row buttons around the chosen columns. */
const FIXED_COLUMNS = 4;

const FAMILY_LABELS: Record<FirewallFamily, string> = { ipv4: "IPv4", ipv6: "IPv6" };
const FAMILIES: readonly FirewallFamily[] = ["ipv4", "ipv6"];

interface FamilyData {
  config: FirewallConfigResponse;
  capabilities: FirewallCapabilitiesResponse;
}

type ConfirmSubject =
  | { kind: "rule"; family: FirewallFamily; chain: ChainRef; number: string; moves: ReorderRuleItem[] }
  | { kind: "chain"; family: FirewallFamily; chain: ChainRef; ruleCount: number }
  | { kind: "separator"; separator: FirewallSeparator };

/** The rule's place among the separators, whose positions are numbers. */
const positionOf = (rule: FirewallRule) => Number(rule.rule_number);
const dragId = (entry: OrderedEntry<FirewallRule>) =>
  entry.kind === "separator" ? separatorDragId(entry.separator.id) : entry.rule.rule_number;

/** Base chains are CLI words: `output_raw` reads `output raw`. */
const chainLabel = (chain: ChainRef) => (chain.isCustom ? chain.name : chain.name.replace("_", " "));

function FirewallPoliciesScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("firewallPolicies");
  const tr = useTranslations("firewallRuleModal");
  const ts = useTranslations("firewallCommon");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();

  // The link's family and chain (search results) seed the selection, and win again when they change.
  const linkKey = searchParams.toString();
  const linked = () => ({
    family: (searchParams.get("section") === "ipv6" ? "ipv6" : "ipv4") as FirewallFamily,
    chain: searchParams.get("chain"),
    custom: searchParams.get("view") === "custom-chains" || searchParams.get("custom") === "1",
  });
  const [seenLink, setSeenLink] = useState(linkKey);
  const [link, setLink] = useState(linked);
  const [family, setFamily] = useState<FirewallFamily>(link.family);
  const [picked, setPicked] = useState<Partial<Record<FirewallFamily, ChainRef>>>({});
  const [reordered, setReordered] = useState<FirewallRule[] | null>(null);
  const [reorderError, setReorderError] = useState<string | null>(null);
  if (seenLink !== linkKey) {
    const next = linked();
    setSeenLink(linkKey);
    setLink(next);
    setFamily(next.family);
    setPicked({});
    // An unsaved order belongs to the chain it was dragged in: a link to another one drops it.
    setReordered(null);
    setReorderError(null);
  }

  const [data, setData] = useState<Partial<Record<FirewallFamily, FamilyData>>>({});
  const [loadErrors, setLoadErrors] = useState<Partial<Record<FirewallFamily, string>>>({});
  const [groups, setGroups] = useState<FirewallGroup[]>([]);
  const [ruleCounters, setRuleCounters] = useState<FirewallRuleCounter[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  /** A failure beside the rules: groups, separators or counters. */
  const [notice, setNotice] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { separators, save: saveSeparator, load: loadSeparators, move, renumber, deleteAction } =
    useFirewallSeparators(setNotice);

  // Dialogs keep their subject after close, so the text does not change while they animate out.
  const [openCount, setOpenCount] = useState(0);
  const [ruleEditor, setRuleEditor] = useState<{ chain: ChainRef; existing: FirewallRule | null; cloned: FirewallRule | null } | null>(null);
  const [ruleEditorOpen, setRuleEditorOpen] = useState(false);
  const [chainEditor, setChainEditor] = useState<{ chain: FirewallChain; isCustom: boolean; label: string } | null>(null);
  const [chainEditorOpen, setChainEditorOpen] = useState(false);
  const [separatorEditor, setSeparatorEditor] = useState<{ editing: FirewallSeparator | null; position: number }>({
    editing: null,
    position: 0,
  });
  const [separatorEditorOpen, setSeparatorEditorOpen] = useState(false);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [savingReorder, setSavingReorder] = useState(false);
  const pickListText = usePickListText();

  const columnLabel = useCallback(
    (id: (typeof POLICIES_COLUMNS)[number]["id"]) => {
      switch (id) {
        case "description":
        case "status":
          return tc(id);
        case "source":
        case "destination":
          return tr(`tabs.${id}`);
        case "protocol":
        case "mark":
          return tr(`nodes.${id}`);
        case "tcpFlags":
          return tr("nodes.tcp_flags");
        default:
          return t(`columns.${id}`);
      }
    },
    [t, tc, tr],
  );
  const columns = useMemo<ColumnDef[]>(
    () =>
      POLICIES_COLUMNS.map((column) => ({
        ...column,
        label: columnLabel(column.id),
      })),
    [columnLabel],
  );
  const { visibleColumns, toggleColumn, isVisible, orderedColumns, visibleOrderedColumns, reorderColumns, resetToDefault } =
    useColumnVisibility("firewall-policies-columns", columns);
  const countersVisible = isVisible("packets") || isVisible("bytes");

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // ------------------------------------------------------------------------
  // Loading
  // ------------------------------------------------------------------------

  const [familyLoads] = useState<Record<FirewallFamily, Loads>>(() => ({ ipv4: new Loads(), ipv6: new Loads() }));
  const loadFamily = useCallback(async (which: FirewallFamily, refresh: boolean) => {
    const overtaken = familyLoads[which].begin();
    const service = firewallService(which);
    try {
      const [config, capabilities] = await Promise.all([service.getConfig(refresh), service.getCapabilities()]);
      if (overtaken()) return;
      setData((current) => ({ ...current, [which]: { config, capabilities } }));
      setLoadErrors((current) => ({ ...current, [which]: undefined }));
    } catch (err) {
      if (overtaken()) return;
      setLoadErrors((current) => ({ ...current, [which]: caughtMessage(err, t("page.loadFailed")) }));
    }
  }, [t, familyLoads]);

  const [counterLoads] = useState(() => new Loads());
  const loadCounters = useCallback(async () => {
    const overtaken = counterLoads.begin();
    try {
      const { rules } = await showService.getFirewallStatistics();
      if (!overtaken()) setRuleCounters(rules);
    } catch (err) {
      if (!overtaken() && !isRefused(err)) setNotice(caughtMessage(err, t("page.countersFailed")));
    }
  }, [t, counterLoads]);

  const [groupLoads] = useState(() => new Loads());
  const loadGroups = useCallback(async () => {
    const overtaken = groupLoads.begin();
    const { lists, errors } = await readPickLists(["firewallGroups"], pickListText);
    if (overtaken()) return;
    // A failed re-read keeps the groups on screen.
    if (lists.firewallGroups) setGroups(allFirewallGroups(lists.firewallGroups));
    if (errors.length > 0) setNotice(errors.join("\n"));
  }, [pickListText, groupLoads]);

  useEffect(() => {
    void Promise.all([...FAMILIES.map((which) => loadFamily(which, false)), loadGroups(), loadSeparators()]);
  }, [loadFamily, loadGroups, loadSeparators]);

  useEffect(() => {
    if (countersVisible) void loadCounters();
  }, [countersVisible, loadCounters]);

  const clearReorder = () => {
    setReordered(null);
    setReorderError(null);
  };

  const [reloads] = useState(() => new Loads());
  /** Re-read after a save; the page stays on screen while the Refresh icon spins. */
  const reload = async (which: FirewallFamily) => {
    const overtaken = reloads.begin();
    setRefreshing(true);
    setNotice(null);
    await Promise.all([loadFamily(which, true), loadGroups(), loadSeparators(), countersVisible && loadCounters()]);
    if (overtaken()) return;
    clearReorder();
    setRefreshing(false);
  };

  // ------------------------------------------------------------------------
  // Selection
  // ------------------------------------------------------------------------

  const loaded = data[family];
  const customChains = loaded?.config.custom_chains ?? [];
  const linkedChain = (): ChainRef | null => {
    if (link.family !== family) return null;
    // A custom link without a chain opens the first one; a base chain's own link never opens a namesake.
    const custom = link.custom ? customChains.find(({ name }) => !link.chain || name === link.chain) : undefined;
    if (custom) return { name: custom.name, isCustom: true };
    return link.chain ? { name: link.chain, isCustom: false } : null;
  };
  const wanted = picked[family] ?? linkedChain();
  const base: ChainRef = { name: loaded?.capabilities.base_chains[0] ?? "forward", isCustom: false };
  // A custom chain a reload dropped falls back to the first base chain.
  const selected = wanted && findChain(loaded?.config ?? null, wanted) ? wanted : base;
  const chain = findChain(loaded?.config ?? null, selected);
  const label = chainLabel(selected);

  const loadedRules = chain?.rules ?? [];
  const rules = reordered ?? loadedRules;
  const moves = reordered ? reorderMoves(reordered) : [];
  const renumbered = moves.filter((entry) => entry.old_number !== entry.new_number).length;
  const busy = refreshing || savingReorder || reordered !== null;
  const searching = searchQuery.trim() !== "";
  const shownRules = rules.filter((rule) => ruleMatches(rule, searchQuery));
  // A bar's place refers to the saved numbers of the whole chain.
  const barsShown = !searching && reordered === null;
  const entries = withSeparators(
    shownRules,
    barsShown ? chainSeparators(separators, family, selected.name) : [],
    positionOf,
  );

  const selectFamily = (next: FirewallFamily) => {
    clearReorder();
    setFamily(next);
  };

  const selectChain = (next: ChainRef) => {
    clearReorder();
    setPicked((current) => ({ ...current, [family]: next }));
  };

  // ------------------------------------------------------------------------
  // Openers
  // ------------------------------------------------------------------------

  /** Without write permission a stored rule opens read-only. */
  const openRuleEditor = (existing: FirewallRule | null, cloned: FirewallRule | null) => {
    if (!hasWrite && !existing) return;
    setOpenCount((count) => count + 1);
    setRuleEditor({ chain: selected, existing, cloned });
    setRuleEditorOpen(true);
  };

  /** Settings of a chain; null creates a custom one. */
  const openChainEditor = (target: typeof chainEditor) => {
    if (!hasWrite) return;
    setOpenCount((count) => count + 1);
    setChainEditor(target);
    setChainEditorOpen(true);
  };

  const openSeparatorEditor = (editing: FirewallSeparator | null, position: number) => {
    if (!hasWrite) return;
    setOpenCount((count) => count + 1);
    setSeparatorEditor({ editing, position });
    setSeparatorEditorOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  // ------------------------------------------------------------------------
  // Page confirm
  // ------------------------------------------------------------------------

  const chainIn = (subject: { family: FirewallFamily; chain: ChainRef }) =>
    findChain(data[subject.family]?.config ?? null, subject.chain);

  const confirmAction = (subject: ConfirmSubject): PageConfirmAction => {
    if (subject.kind === "separator") return deleteAction(subject.separator);
    const service = firewallService(subject.family);
    if (subject.kind === "chain") {
      return {
        title: t("deleteChain.title"),
        description: t("deleteChain.question", { name: subject.chain.name, count: subject.ruleCount }),
        confirmLabel: tc("delete"),
        failedMessage: t("deleteChain.failed"),
        destructive: true,
        run: answeredRun(() => service.deleteCustomChain(subject.chain.name), t("deleteChain.failed")),
        onSuccess: () => void reload(subject.family),
      };
    }
    return {
      title: t("deleteRule.title"),
      description: t("deleteRule.question", { number: subject.number, chain: chainLabel(subject.chain) }),
      confirmLabel: tc("delete"),
      failedMessage: t("deleteRule.failed"),
      destructive: true,
      run: answeredRun(() => service.reorderRules(subject.chain, subject.moves), t("deleteRule.failed")),
      onSuccess: () => void afterRenumber(subject.family, subject.chain.name, subject.moves),
    };
  };

  /** The rules are saved: move the bars with them, then re-read. */
  const afterRenumber = async (which: FirewallFamily, chainName: string, done: ReturnType<typeof reorderMoves>) => {
    const failed = await renumber(which, chainName, done);
    await reload(which);
    if (failed) setNotice(failed);
  };

  // A subject the reload dropped closes the confirm.
  const subjectPresent =
    !!confirmSubject &&
    (confirmSubject.kind === "separator"
      ? separators.some((entry) => entry.id === confirmSubject.separator.id)
      : confirmSubject.kind === "chain"
        ? !!chainIn(confirmSubject)
        : !!chainIn(confirmSubject)?.rules.some((rule) => rule.rule_number === confirmSubject.number));
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // ------------------------------------------------------------------------
  // Drag and drop
  // ------------------------------------------------------------------------

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!hasWrite || !over || active.id === over.id) return;
    const from = entries.findIndex((entry) => dragId(entry) === active.id);
    const to = entries.findIndex((entry) => dragId(entry) === over.id);
    if (from < 0 || to < 0) return;
    const next = arrayMove(entries, from, to);
    const dragged = entries[from];
    if (dragged.kind === "separator") {
      void move(dragged.separator.id, droppedPosition(next, to, positionOf));
      return;
    }
    // Dropped beside a bar without passing a rule, the order is unchanged.
    const order = next.flatMap((entry) => (entry.kind === "rule" ? [entry.rule] : []));
    if (order.every((rule, i) => rule === shownRules[i])) return;
    // An order dragged back to one that renumbers no rule is no pending change.
    setReorderError(null);
    setReordered(reorderMoves(order).some((move) => move.old_number !== move.new_number) ? order : null);
  };

  const saveReorder = async () => {
    if (!hasWrite || renumbered === 0) return;
    setSavingReorder(true);
    setReorderError(null);
    try {
      await firewallService(family).reorderRules(selected, moves);
      await afterRenumber(family, selected.name, moves);
    } catch (err) {
      setReorderError(caughtMessage(err, t("page.reorderFailed")));
    } finally {
      setSavingReorder(false);
    }
  };

  // ------------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------------

  const loadError = loadErrors[family];
  const colSpan = FIXED_COLUMNS + visibleOrderedColumns.length;

  const chainButton = (target: ChainRef) => {
    const current = target.name === selected.name && target.isCustom === selected.isCustom;
    const listed = findChain(loaded?.config ?? null, target);
    return (
      <div
        key={target.name}
        className={cn("group flex items-center gap-1 rounded-lg pr-1", current ? "bg-accent shadow-sm" : "hover:bg-accent/50")}
      >
        <button
          type="button"
          onClick={() => selectChain(target)}
          aria-current={current ? "true" : undefined}
          disabled={savingReorder}
          className={cn("flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2.5 text-sm", !target.isCustom && "capitalize")}
        >
          <span className="truncate font-medium text-foreground">{chainLabel(target)}</span>
          <Badge variant="secondary">{listed?.rules.length ?? 0}</Badge>
        </button>
        {target.isCustom && hasWrite && (
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-destructive opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100"
            onClick={() => openConfirm({ kind: "chain", family, chain: target, ruleCount: listed?.rules.length ?? 0 })}
            disabled={busy}
            aria-label={t("deleteChain.label", { name: target.name })}
          >
            <Trash2 className="h-3 w-3" />
          </Button>
        )}
      </div>
    );
  };

  const insertZone = (position: number) =>
    hasWrite && !busy && barsShown && (
      <SeparatorInsertZone colSpan={colSpan} onInsert={() => openSeparatorEditor(null, position)} />
    );

  const rows: ReactNode[] = entries.map((entry) =>
    entry.kind === "separator" ? (
      <SeparatorBar
        key={dragId(entry)}
        separator={entry.separator}
        colSpan={colSpan}
        canWrite={hasWrite && !busy}
        onEdit={() => openSeparatorEditor(entry.separator, entry.separator.position)}
        onDelete={() => openConfirm({ kind: "separator", separator: entry.separator })}
      />
    ) : (
      <Fragment key={dragId(entry)}>
        {insertZone(positionOf(entry.rule))}
        <FirewallRuleRow
          rule={entry.rule}
          family={family}
          groups={groups}
          columns={visibleOrderedColumns}
          counters={
            findFirewallCounter(ruleCounters, family, selected.name, entry.rule.rule_number, selected.isCustom) ?? null
          }
          canWrite={hasWrite}
          canDrag={hasWrite && !searching && !savingReorder && !refreshing}
          busy={busy}
          onEdit={() => openRuleEditor(entry.rule, null)}
          onClone={() => openRuleEditor(null, entry.rule)}
          onDelete={() =>
            openConfirm({
              kind: "rule",
              family,
              chain: selected,
              number: entry.rule.rule_number,
              moves: deleteRuleMoves(loadedRules, entry.rule.rule_number),
            })
          }
        />
      </Fragment>
    ),
  );

  const dragName = (id: UniqueIdentifier) => {
    const entry = entries.find((candidate) => dragId(candidate) === id);
    return entry?.kind === "separator"
      ? ts("separatorBar.name", { label: entry.separator.label })
      : tc("ruleDrag.rule", { number: String(id) });
  };

  const table = (
    <div className="rounded-lg border border-border bg-card">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        accessibility={ruleDragAccessibility(tc, dragName)}
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[40px]" />
              <TableHead className="w-[80px]">{t("page.ruleNumberHeader")}</TableHead>
              <TableHead className="w-[100px]">{tr("nodes.action")}</TableHead>
              {visibleOrderedColumns.map((column) => (
                <TableHead key={column.id}>{column.label}</TableHead>
              ))}
              <TableHead className="w-[140px] text-right">{tc("actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <SortableContext items={entries.map(dragId)} strategy={verticalListSortingStrategy}>
              {rows}
            </SortableContext>
            {shownRules.length === 0 ? (
              <TableRow>
                <TableCell colSpan={colSpan} className="h-32 text-center text-sm text-muted-foreground">
                  {searching ? t("page.noMatchingRules") : t("page.noRulesInChain", { chain: label })}
                </TableCell>
              </TableRow>
            ) : (
              insertZone(positionPastRules(shownRules.map(positionOf)))
            )}
          </TableBody>
        </Table>
      </DndContext>
    </div>
  );

  // Until the page's first read answers, for either family, there is nothing to show: the gate's spinner goes on.
  // After that a family still being read waits in the rules pane, with the family tabs in reach.
  const unanswered = Object.keys(data).length === 0 && !Object.values(loadErrors).some(Boolean);
  if (unanswered) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <SplitPage>
        <SplitPageSide
          className={cn(
            "bg-card/50 transition-all duration-300",
            sidebarCollapsed ? "w-12 items-center py-4" : "w-80 p-6 pb-4",
          )}
        >
          {sidebarCollapsed ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => setSidebarCollapsed(false)}
              aria-label={t("page.showChains")}
            >
              <PanelLeftOpen className="h-4 w-4" />
            </Button>
          ) : (
            <>
              <div className="mb-6 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
                  <Shield className="h-5 w-5 text-primary" />
                </div>
                <div className="min-w-0 flex-1">
                  <h1 className="text-lg font-semibold text-foreground">{t("page.title")}</h1>
                  <p className="text-xs text-muted-foreground">
                    {t("page.ruleCount", {
                      count: [...(loaded?.config.base_chains ?? []), ...customChains].reduce(
                        (total, entry) => total + entry.rules.length,
                        0,
                      ),
                    })}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                  onClick={() => setSidebarCollapsed(true)}
                  aria-label={t("page.hideChains")}
                >
                  <PanelLeftClose className="h-4 w-4" />
                </Button>
              </div>
              <Tabs value={family} onValueChange={(value) => selectFamily(value as FirewallFamily)}>
                <TabsList className="grid w-full grid-cols-2">
                  {FAMILIES.map((which) => (
                    <TabsTrigger key={which} value={which} disabled={savingReorder}>
                      {FAMILY_LABELS[which]}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <Separator className="my-3" />
              <ScrollArea className="min-h-0 flex-1">
                <div className="space-y-1 py-1">
                  <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("page.baseChains")}
                  </p>
                  {loaded?.capabilities.base_chains.map((name) => chainButton({ name, isCustom: false }))}
                  <Separator className="my-4" />
                  <div className="mb-2 flex items-center justify-between px-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {t("page.customChains")}
                    </p>
                    {hasWrite && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs"
                        onClick={() => openChainEditor(null)}
                        disabled={!loaded || busy}
                      >
                        <Plus className="mr-1 h-3 w-3" />
                        {t("page.newChain")}
                      </Button>
                    )}
                  </div>
                  {customChains.length === 0 ? (
                    <p className="px-2 py-4 text-center text-xs text-muted-foreground">{t("page.noCustomChains")}</p>
                  ) : (
                    customChains.map(({ name }) => chainButton({ name, isCustom: true }))
                  )}
                </div>
              </ScrollArea>
            </>
          )}
        </SplitPageSide>

        <SplitPageContent className="flex flex-col overflow-hidden">
          <div className="space-y-4 border-b border-border bg-card/50 px-6 py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-48 wrap-anywhere space-y-1">
                <h2 className={cn("truncate text-2xl font-bold text-foreground", !selected.isCustom && "capitalize")}>
                  {t("page.chainTitle", { chain: label })}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <Badge variant="outline">{FAMILY_LABELS[family]}</Badge>
                  {selected.isCustom && <Badge variant="outline">{t("page.customChainBadge")}</Badge>}
                  <span>{t("chainModal.defaultAction")}</span>
                  {chain?.default_action ? (
                    <ActionBadge action={chain.default_action} target={chain.default_jump_target ?? undefined} />
                  ) : (
                    <span>{tc("notSet")}</span>
                  )}
                  {chain?.default_log && <Badge variant="outline">{t("chainModal.defaultLog")}</Badge>}
                  {chain?.disable_conntrack && <Badge variant="outline">{t("chainModal.disableConntrack")}</Badge>}
                </div>
                {chain?.description && <p className="text-sm text-muted-foreground">{chain.description}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => void reload(family)}
                  disabled={busy}
                  aria-label={tc("refresh")}
                >
                  <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
                </Button>
                <ColumnToggleButton
                  columns={orderedColumns}
                  visibleColumns={visibleColumns}
                  onToggle={toggleColumn}
                  onReorder={reorderColumns}
                  onReset={resetToDefault}
                />
                {hasWrite && chain && (
                  <>
                    <Button variant="outline" onClick={() => openChainEditor({ chain, isCustom: selected.isCustom, label })} disabled={busy}>
                      <Settings2 className="mr-2 h-4 w-4" />
                      {t("page.chainSettings")}
                    </Button>
                    <Button variant="outline" onClick={() => openSeparatorEditor(null, 0)} disabled={busy}>
                      <Plus className="mr-2 h-4 w-4" />
                      {ts("separatorModal.add")}
                    </Button>
                    <Button onClick={() => openRuleEditor(null, null)} disabled={busy}>
                      <Plus className="mr-2 h-4 w-4" />
                      {t("page.addRule")}
                    </Button>
                  </>
                )}
              </div>
            </div>
            <div className="relative max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={t("page.searchPlaceholder")}
                aria-label={t("page.searchPlaceholder")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                disabled={reordered !== null}
                className="pl-10"
              />
            </div>
          </div>

          {reordered && (
            <RuleReorderBanner
              count={renumbered}
              saving={savingReorder}
              error={reorderError}
              onSave={() => void saveReorder()}
              onCancel={clearReorder}
            />
          )}

          <div className="flex-1 space-y-4 overflow-auto p-6">
            <FormErrorLine message={notice} />
            {/* A save refused after a new link dropped its order has no banner left to say so. */}
            {!reordered && <FormErrorLine message={reorderError} />}
            {loaded ? (
              <>
                <FormErrorLine message={loadError ?? null} />
                {table}
              </>
            ) : loadError ? (
              <PaneLoadFailed message={loadError} onRetry={() => void reload(family)} busy={refreshing} />
            ) : (
              <PaneLoading />
            )}
          </div>
        </SplitPageContent>
      </SplitPage>

      {loaded && ruleEditor && (
        <FirewallRuleModal
          key={`rule-${openCount}`}
          open={ruleEditorOpen}
          onOpenChange={setRuleEditorOpen}
          onSuccess={() => {
            setRuleEditorOpen(false);
            void reload(family);
          }}
          chain={ruleEditor.chain}
          chainLabel={chainLabel(ruleEditor.chain)}
          rules={findChain(loaded.config, ruleEditor.chain)?.rules ?? []}
          capabilities={loaded.capabilities}
          existing={ruleEditor.existing}
          cloned={ruleEditor.cloned}
          customChains={customChains.map(({ name }) => name)}
          readOnly={!hasWrite}
        />
      )}

      {hasWrite && loaded && openCount > 0 && (
        <FirewallChainModal
          key={`chain-${openCount}`}
          open={chainEditorOpen}
          onOpenChange={setChainEditorOpen}
          onSuccess={(name) => {
            setChainEditorOpen(false);
            if (!chainEditor) selectChain({ name, isCustom: true });
            void reload(family);
          }}
          capabilities={loaded.capabilities}
          existing={chainEditor}
          customChainNames={customChains.map(({ name }) => name)}
        />
      )}

      {hasWrite && (
        <SeparatorModal
          key={`separator-${openCount}`}
          open={separatorEditorOpen}
          onOpenChange={setSeparatorEditorOpen}
          family={family}
          chain={selected.name}
          chainLabel={label}
          editing={separatorEditor.editing}
          defaultPosition={separatorEditor.position}
          onSave={saveSeparator}
        />
      )}

      {hasWrite && (
        <PageConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          action={confirmSubject && confirmAction(confirmSubject)}
        />
      )}
    </AppLayout>
  );
}

function FirewallPoliciesPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.FIREWALL_POLICIES} page={navTitle("Policies")}>
      {({ hasWrite }) => <FirewallPoliciesScreen hasWrite={hasWrite} />}
    </ReadGate>
  );
}

export default function FirewallPoliciesPage() {
  return (
    <Suspense>
      <FirewallPoliciesPageInner />
    </Suspense>
  );
}
