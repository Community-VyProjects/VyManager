"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Plus,
  Search,
  RefreshCw,
  AlertCircle,
  Network,
  ChevronRight,
  Trash2,
  CheckCircle2,
} from "lucide-react";
import { useEffect, useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import {
  bridgeFirewallService,
  type BridgeConfigResponse,
  type BridgeCapabilities,
  type BridgeRule,
  type BridgeChain,
} from "@/lib/api/firewall-bridge";
import {
  bridgeChainProblem,
  chainDraftFrom,
  groupNamesByType,
  isNamedChain,
  type BridgeChainDraft,
} from "@/lib/api/firewall-bridge-save-ops";
import { firewallFeatureSupported } from "@/lib/api/firewall-capability-gates";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import { readPickLists } from "@/lib/pick-lists";
import { usePickListText } from "@/hooks/usePickLists";
import { ruleDragAccessibility } from "@/lib/rule-drag-accessibility";
import { FeatureGroup } from "@/lib/api/user-management";
import { cn } from "@/lib/utils";
import { BridgeRuleModal } from "@/components/firewall/BridgeRuleModal";
import { BridgeChainModal } from "@/components/firewall/BridgeChainModal";
import { CreateCustomBridgeChainModal } from "@/components/firewall/CreateCustomBridgeChainModal";
import { BridgeRuleRow } from "@/components/firewall/BridgeRuleRow";
import { RuleReorderBanner } from "@/components/ui/rule-reorder-banner";
import { ColumnToggleButton } from "@/components/firewall/ColumnToggleButton";
import { isActionOption, useBridgeProblemText, useChainLabel } from "@/components/firewall/bridge-firewall-form";
import { useColumnVisibility, type ColumnDef } from "@/hooks/useColumnVisibility";
import { PageLoading } from "@/components/layout/PageStates";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

const BRIDGE_COLUMNS: ColumnDef[] = [
  { id: "source",          label: "Source" },
  { id: "destination",     label: "Destination" },
  { id: "protocol",        label: "Protocol" },
  { id: "interface",       label: "Interface" },
  // Extra columns — hidden by default
  { id: "description",     label: "Description",      defaultVisible: false },
  { id: "status",          label: "Status",           defaultVisible: false },
  { id: "log",             label: "Log",              defaultVisible: false },
  { id: "vlan",            label: "VLAN",             defaultVisible: false },
  { id: "ethernetType",    label: "Ethernet Type",    defaultVisible: false },
  { id: "limit",           label: "Limit",            defaultVisible: false },
  { id: "time",            label: "Time",             defaultVisible: false },
  { id: "icmpType",        label: "ICMP Type",        defaultVisible: false },
  { id: "tcpFlags",        label: "TCP Flags",        defaultVisible: false },
];

/** First number the reorder renumbers rules from. */
const REORDER_BASE = 100;

/** What the page confirm asks about: a delete, or a chain setting picked in the header. */
type ConfirmSubject =
  | { kind: "rule"; chain: string; number: number }
  | { kind: "chain"; chain: string; rules: number }
  | { kind: "action" | "jumpTarget" | "log"; chain: string; draft: BridgeChainDraft };

/** A chain setting that needs an input before it can be applied. */
interface ChainEditor {
  field: "action" | "jumpTarget" | "description";
  chain: string;
  draft: BridgeChainDraft;
}

function ruleMatches(rule: BridgeRule, query: string): boolean {
  const values: (string | null | undefined)[] = [
    String(rule.rule_number),
    rule.action,
    rule.jump_target,
    rule.description,
    rule.protocol,
    rule.source_mac,
    rule.source_address,
    rule.source_port,
    rule.source_group_ipv4_address,
    rule.source_group_ipv4_network,
    rule.source_group_ipv6_address,
    rule.source_group_ipv6_network,
    rule.source_group_mac,
    rule.source_group_port,
    rule.destination_mac,
    rule.destination_address,
    rule.destination_port,
    rule.destination_group_ipv4_address,
    rule.destination_group_ipv4_network,
    rule.destination_group_ipv6_address,
    rule.destination_group_ipv6_network,
    rule.destination_group_mac,
    rule.destination_group_port,
    rule.inbound_interface,
    rule.inbound_interface_group,
    rule.outbound_interface,
    rule.outbound_interface_group,
    rule.vlan_id,
    rule.ethernet_type,
  ];
  return values.some((value) => value?.toLowerCase().includes(query));
}

function BridgeFirewallScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("firewallBridge");
  const problemText = useBridgeProblemText();
  const tc = useTranslations("common");
  const chainLabel = useChainLabel();

  const [config, setConfig] = useState<BridgeConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<BridgeCapabilities | null>(null);
  const [groupsConfig, setGroupsConfig] = useState<GroupsConfigResponse | null>(null);
  const [listsError, setListsError] = useState<string | null>(null);
  const [selectedChain, setSelectedChain] = useState<string>("forward");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Dialogs: the subject stays set after close so the text does not change while it animates out.
  const [openCount, setOpenCount] = useState(0);
  const [ruleEditor, setRuleEditor] = useState<{ chain: string; rule: BridgeRule | null } | null>(null);
  const [ruleEditorOpen, setRuleEditorOpen] = useState(false);
  const [createChainOpen, setCreateChainOpen] = useState(false);
  const [chainEditor, setChainEditor] = useState<ChainEditor | null>(null);
  const [chainEditorOpen, setChainEditorOpen] = useState(false);
  // The page confirm; its action is built from the subject each render.
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Reorder state
  const [reorderedRules, setReorderedRules] = useState<BridgeRule[] | null>(null);
  const [savingReorder, setSavingReorder] = useState(false);
  const pickListText = usePickListText();
  const [reorderError, setReorderError] = useState<string | null>(null);

  // Column visibility
  const { visibleColumns, toggleColumn, orderedColumns, visibleOrderedColumns, reorderColumns, resetToDefault } =
    useColumnVisibility("firewall-bridge-columns", BRIDGE_COLUMNS);
  const columnLabels: Record<string, string> = {
    source: t("columns.source"),
    destination: t("columns.destination"),
    protocol: t("columns.protocol"),
    interface: t("columns.interface"),
    description: tc("description"),
    status: tc("status"),
    log: t("columns.log"),
    vlan: t("columns.vlan"),
    ethernetType: t("columns.ethernetType"),
    limit: t("columns.limit"),
    time: t("columns.time"),
    icmpType: t("columns.icmpType"),
    tcpFlags: t("columns.tcpFlags"),
  };
  const translatedOrderedColumns = orderedColumns.map((c) => ({ ...c, label: columnLabels[c.id] ?? c.label }));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  /** Firewall groups for the rule dialog. */
  const loadLists = useCallback(async () => {
    const { lists, errors } = await readPickLists(["firewallGroups"], pickListText);
    setGroupsConfig(lists.firewallGroups);
    setListsError(errors.join("\n") || null);
  }, [pickListText]);

  const loadData = useCallback(async (refresh: boolean) => {
    try {
      const [configData, capabilitiesData] = await Promise.all([
        bridgeFirewallService.getConfig(refresh),
        bridgeFirewallService.getCapabilities(),
      ]);
      setConfig(configData);
      setCapabilities(capabilitiesData);
      setError(null);
    } catch (err) {
      setError(caughtMessage(err, t("page.loadFailed")));
    } finally {
      setLoading(false);
    }
    await loadLists();
  }, [t, loadLists]);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  /** Re-read after a save; the page stays on screen with the Refresh icon spinning. */
  const reload = async () => {
    setRefreshing(true);
    try {
      await loadData(true);
      setReorderedRules(null);
      setReorderError(null);
    } finally {
      setRefreshing(false);
    }
  };

  const flash = (message: string) => {
    setSuccessMessage(message);
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  const isCustomChain = isNamedChain(selectedChain);
  const chainByName = (name: string): BridgeChain | undefined =>
    (isNamedChain(name) ? config?.custom_chains : config?.chains)?.find((c) => c.name === name);
  const currentChain = chainByName(selectedChain);
  const customChains = config?.custom_chains || [];
  const customChainNames = customChains.map((chain) => chain.name);
  const totalRules = config?.total_rules || 0;
  const showProtocol = firewallFeatureSupported(capabilities, "protocol_matching");
  const shownColumns = visibleOrderedColumns.filter((col) => col.id !== "protocol" || showProtocol);

  const loadedRules = currentChain?.rules || [];
  const rules = reorderedRules ?? loadedRules;
  const query = searchQuery.trim().toLowerCase();
  const filteredRules = query ? rules.filter((rule) => ruleMatches(rule, query)) : rules;
  const renumbered = reorderedRules
    ? reorderedRules.filter((rule, index) => rule.rule_number !== REORDER_BASE + index).length
    : 0;
  const reorderPending = reorderedRules !== null;
  const writeBusy = refreshing || savingReorder || reorderPending;

  const interfaceGroupNames = (groupsConfig?.interface_groups || []).map((group) => group.name);

  const actionLabel = (action: string) => (isActionOption(action) ? t(`actionOptions.${action}`) : action);

  const handleChainSelect = (chain: string) => {
    setReorderedRules(null);
    setReorderError(null);
    setSelectedChain(chain);
  };

  // ------------------------------------------------------------------------
  // Chain settings (default action, jump target, default log, description)
  // ------------------------------------------------------------------------

  /** The selected chain's settings with one change. A jump without a target asks for it first. */
  const requestChainChange = (kind: "action" | "jumpTarget" | "log", patch: Partial<BridgeChainDraft>) => {
    if (!hasWrite) return;
    const draft = { ...chainDraftFrom(currentChain), ...patch };
    if (kind !== "log" && draft.default_action === "jump" && !draft.default_jump_target) {
      openChainEditor(kind, draft);
      return;
    }
    openConfirm({ kind, chain: selectedChain, draft });
  };

  const openChainEditor = (field: ChainEditor["field"], draft: BridgeChainDraft) => {
    if (!hasWrite) return;
    setOpenCount((count) => count + 1);
    setChainEditor({ field, chain: selectedChain, draft });
    setChainEditorOpen(true);
  };

  // ------------------------------------------------------------------------
  // Page confirm
  // ------------------------------------------------------------------------

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const chainChangeTexts = {
    action: { done: t("page.defaultActionUpdated"), failed: t("page.updateDefaultActionFailed") },
    jumpTarget: { done: t("page.defaultJumpTargetUpdated"), failed: t("page.updateDefaultJumpTargetFailed") },
    log: { done: t("page.defaultLogUpdated"), failed: t("page.updateDefaultLogFailed") },
    description: { done: t("page.descriptionUpdated"), failed: t("page.updateDescriptionFailed") },
  };

  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const chain = chainLabel(subject.chain);
    const done = (message: string) => () => {
      flash(message);
      void reload();
    };
    if (subject.kind === "rule") {
      return {
        title: t("deleteRule.title"),
        description: t("deleteRule.question", { number: String(subject.number), chain }),
        confirmLabel: tc("delete"),
        failedMessage: t("deleteRule.deleteFailed"),
        destructive: true,
        run: answeredRun(() => bridgeFirewallService.deleteRule(subject.chain, subject.number), t("deleteRule.deleteFailed")),
        onSuccess: done(t("page.ruleDeleted")),
      };
    }
    if (subject.kind === "chain") {
      return {
        title: t("deleteChain.title"),
        description: t("deleteChain.question", { name: subject.chain, count: subject.rules }),
        confirmLabel: tc("delete"),
        failedMessage: t("deleteChain.deleteFailed"),
        destructive: true,
        run: answeredRun(() => bridgeFirewallService.deleteChain(subject.chain), t("deleteChain.deleteFailed")),
        onSuccess: () => {
          if (selectedChain === subject.chain) handleChainSelect("forward");
          done(t("page.chainDeleted"))();
        },
      };
    }
    const { kind, draft } = subject;
    const { failed, done: applied } = chainChangeTexts[kind];
    const texts = {
      action: {
        title: t("createChain.defaultAction"),
        description: draft.default_action
          ? t("page.setDefaultAction", { chain, action: actionLabel(draft.default_action) })
          : t("page.clearDefaultAction", { chain }),
      },
      jumpTarget: {
        title: t("page.defaultJumpTarget"),
        description: t("page.setDefaultJumpTarget", { chain, target: draft.default_jump_target }),
      },
      log: {
        title: t("page.defaultLogLabel"),
        description: draft.default_log ? t("page.enableDefaultLog", { chain }) : t("page.disableDefaultLog", { chain }),
      },
    }[kind];
    return {
      title: texts.title,
      description: texts.description,
      confirmLabel: tc("apply"),
      failedMessage: failed,
      run: async () => {
        const current = chainByName(subject.chain) ?? null;
        const problem = bridgeChainProblem(subject.chain, current, draft);
        if (problem) throw new Error(problemText(problem.key, problem.values));
        await answeredRun(() => bridgeFirewallService.updateChain(subject.chain, current, draft), failed)();
      },
      onSuccess: done(applied),
    };
  };

  // The page stays mounted across a reload: a rule or named chain the reload dropped closes the confirm.
  const subjectPresent =
    !!confirmSubject &&
    (confirmSubject.kind === "rule"
      ? !!chainByName(confirmSubject.chain)?.rules.some((rule) => rule.rule_number === confirmSubject.number)
      : !isNamedChain(confirmSubject.chain) || !!chainByName(confirmSubject.chain));
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // ------------------------------------------------------------------------
  // Dialog openers and their success handlers
  // ------------------------------------------------------------------------

  const openRuleEditor = (rule: BridgeRule | null) => {
    if (!hasWrite) return;
    setOpenCount((count) => count + 1);
    setRuleEditor({ chain: selectedChain, rule });
    setRuleEditorOpen(true);
  };

  const openCreateChain = () => {
    if (!hasWrite) return;
    setOpenCount((count) => count + 1);
    setCreateChainOpen(true);
  };

  const handleRuleSaved = () => {
    setRuleEditorOpen(false);
    flash(ruleEditor?.rule ? t("page.ruleUpdated") : t("page.ruleCreated"));
    void reload();
  };

  const handleChainCreated = () => {
    setCreateChainOpen(false);
    flash(t("page.chainCreated"));
    void reload();
  };

  const handleChainEdited = () => {
    if (chainEditor) flash(chainChangeTexts[chainEditor.field].done);
    void reload();
  };

  // ------------------------------------------------------------------------
  // Reorder
  // ------------------------------------------------------------------------

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const items = reorderedRules ?? loadedRules;
    const oldIndex = items.findIndex((item) => item.rule_number === active.id);
    const newIndex = items.findIndex((item) => item.rule_number === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const moved = arrayMove(items, oldIndex, newIndex);
    setReorderError(null);
    // An order that renumbers no rule is no pending change.
    setReorderedRules(moved.some((rule, index) => rule.rule_number !== REORDER_BASE + index) ? moved : null);
  };

  const handleCancelReorder = () => {
    setReorderedRules(null);
    setReorderError(null);
  };

  const handleSaveReorder = async () => {
    if (!hasWrite || !reorderedRules) return;
    setSavingReorder(true);
    setReorderError(null);
    try {
      await bridgeFirewallService.reorderRules(
        selectedChain,
        reorderedRules.map((rule, index) => ({
          old_number: rule.rule_number,
          new_number: REORDER_BASE + index,
          rule_data: rule,
        })),
      );
      flash(t("page.rulesReordered"));
      await reload();
    } catch (err) {
      setReorderError(caughtMessage(err, t("page.reorderFailed")));
    } finally {
      setSavingReorder(false);
    }
  };

  if (loading && !config) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  // The first load failed: there is nothing to show but the reason and a retry.
  if (!config || !capabilities) {
    return (
      <AppLayout>
        <div className="flex h-full items-center justify-center">
          <div className="text-center space-y-4">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
            <h2 className="text-xl font-semibold text-foreground">{t("page.title")}</h2>
            <p className="text-muted-foreground max-w-md whitespace-pre-wrap">{error}</p>
            <Button onClick={() => void reload()} variant="outline" disabled={refreshing}>
              <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
              {tc("retry")}
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  const listedDefaultActions = isCustomChain ? capabilities.custom_default_actions : capabilities.base_default_actions;
  const actionLabels = Object.fromEntries(
    [...listedDefaultActions, currentChain?.default_action || ""].filter(Boolean).map((action) => [action, actionLabel(action)]),
  );

  const chainBadges = (chain: BridgeChain | undefined) => (
    <div className="flex items-center gap-1.5">
      {chain?.default_action && (
        <Badge
          variant="outline"
          className={cn(
            "text-xs",
            chain.default_action === "accept" && "bg-green-500/10 text-green-500 border-green-500/20",
            chain.default_action === "drop" && "bg-red-500/10 text-red-500 border-red-500/20",
          )}
        >
          {actionLabel(chain.default_action)}
        </Badge>
      )}
      <Badge variant="secondary">{chain?.rule_count || 0}</Badge>
    </div>
  );

  return (
    <AppLayout>
      <SplitPage>
        {/* Sidebar */}
        <SplitPageSide className="w-72 bg-card/50">
          <div className="p-6 pb-4 flex flex-col min-h-0 flex-1">
            <div className="flex items-center gap-3 mb-6">
              <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <Network className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-foreground">{t("page.title")}</h1>
                <p className="text-xs text-muted-foreground">{t("page.totalRules", { count: totalRules })}</p>
              </div>
            </div>

            <Separator className="mb-3" />

            <ScrollArea className="flex-1 min-h-0">
              <div className="space-y-1 py-3">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider px-2 py-1 mb-2">
                  {t("page.baseChains")}
                </div>

                {capabilities.supported_chains.map((chain) => (
                  <button
                    key={chain}
                    onClick={() => handleChainSelect(chain)}
                    disabled={savingReorder}
                    className={cn(
                      "w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-all",
                      selectedChain === chain
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50 text-foreground"
                    )}
                  >
                    <span className="font-medium">{chainLabel(chain)}</span>
                    {chainBadges(chainByName(chain))}
                  </button>
                ))}

                <Separator className="my-4" />
                <div className="flex items-center justify-between px-2 py-1 mb-2">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    {t("page.customChains")}
                  </div>
                  {hasWrite && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      onClick={openCreateChain}
                      disabled={writeBusy}
                      title={t("createChain.title")}
                      aria-label={t("createChain.title")}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  )}
                </div>

                {customChains.length === 0 ? (
                  <div className="px-2 py-4 text-center">
                    <p className="text-xs text-muted-foreground">{t("page.noCustomChains")}</p>
                    {hasWrite && (
                      <Button variant="link" size="sm" className="text-xs mt-1" onClick={openCreateChain} disabled={writeBusy}>
                        {t("page.createOne")}
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1">
                    {customChains.map((chain) => (
                      <div
                        key={chain.name}
                        className={cn(
                          "group flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-all",
                          selectedChain === chain.name
                            ? "bg-accent text-accent-foreground shadow-sm"
                            : "hover:bg-accent/50 text-foreground"
                        )}
                      >
                        <button
                          onClick={() => handleChainSelect(chain.name)}
                          disabled={savingReorder}
                          className="flex-1 text-left font-medium truncate"
                        >
                          {chain.name}
                        </button>
                        <div className="flex items-center gap-1.5">
                          {chainBadges(chain)}
                          {hasWrite && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity text-destructive hover:text-destructive"
                              onClick={() => openConfirm({ kind: "chain", chain: chain.name, rules: chain.rule_count })}
                              disabled={writeBusy}
                              title={t("page.deleteChainNamed", { name: chain.name })}
                              aria-label={t("page.deleteChainNamed", { name: chain.name })}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </ScrollArea>
          </div>
        </SplitPageSide>

        {/* Main Content */}
        <SplitPageContent className="flex flex-col overflow-hidden">

          {/* Header */}
          <div className="border-b border-border bg-card/50 px-6 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground mb-1">
                  <span>{t("page.breadcrumbFirewall")}</span>
                  <ChevronRight className="h-4 w-4" />
                  <span>{t("page.breadcrumbBridge")}</span>
                  <ChevronRight className="h-4 w-4" />
                  <span className="text-foreground font-medium">{chainLabel(selectedChain)}</span>
                  {isCustomChain && (
                    <Badge variant="outline" className="ml-2">
                      {t("page.customChainBadge")}
                    </Badge>
                  )}
                </div>
                <h2 className="text-2xl font-bold text-foreground">
                  {t("page.chainTitle", { chain: chainLabel(selectedChain) })}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => void reload()}
                  disabled={refreshing || savingReorder || reorderPending}
                  aria-label={tc("refresh")}
                >
                  <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
                </Button>
                <ColumnToggleButton
                  columns={translatedOrderedColumns}
                  visibleColumns={visibleColumns}
                  onToggle={toggleColumn}
                  onReorder={reorderColumns}
                  onReset={resetToDefault}
                />
                {hasWrite && (
                  <Button onClick={() => openRuleEditor(null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("page.addRule")}
                  </Button>
                )}
              </div>
            </div>

            {successMessage && (
              <div className="bg-green-500/10 border border-green-500/20 rounded-md px-3 py-2 flex items-center gap-2 mt-4">
                <CheckCircle2 className="h-4 w-4 text-green-500" />
                <p className="text-sm text-green-600 dark:text-green-400">{successMessage}</p>
              </div>
            )}
            {error && (
              <div className="mt-4 space-y-2">
                <FormErrorLine message={error} />
                <Button variant="ghost" size="sm" className="h-6 px-2" onClick={() => setError(null)}>
                  {t("page.dismiss")}
                </Button>
              </div>
            )}

            {/* Search and chain settings */}
            <div className="flex flex-wrap items-center gap-4 mt-4">
              <div className="relative flex-1 basis-48 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder={t("page.searchPlaceholder")}
                  aria-label={t("page.searchPlaceholder")}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>
              <div className="text-sm text-muted-foreground">
                {t("page.ruleCount", { count: filteredRules.length })}
              </div>
              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <Label htmlFor="bridge-chain-default-action" className="text-sm text-muted-foreground font-normal">
                  {t("createChain.defaultAction")}
                </Label>
                <div className="w-[160px]">
                  <NamedListSelect
                    id="bridge-chain-default-action"
                    value={currentChain?.default_action || ""}
                    names={listedDefaultActions}
                    labels={actionLabels}
                    noneLabel={tc("notSet")}
                    disabled={!hasWrite || writeBusy}
                    onValueChange={(value) => requestChainChange("action", { default_action: value })}
                  />
                </div>
                {isCustomChain && currentChain?.default_action === "jump" && (
                  <div className="w-[160px]">
                    <Label htmlFor="bridge-chain-default-jump-target" className="sr-only">
                      {t("page.defaultJumpTarget")}
                    </Label>
                    <NamedListSelect
                      id="bridge-chain-default-jump-target"
                      value={currentChain.default_jump_target || ""}
                      names={customChainNames.filter((name) => name !== selectedChain)}
                      disabled={!hasWrite || writeBusy}
                      onValueChange={(value) => requestChainChange("jumpTarget", { default_jump_target: value })}
                    />
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="bridge-chain-default-log"
                    checked={currentChain?.default_log === true}
                    onCheckedChange={(checked) => requestChainChange("log", { default_log: checked === true })}
                    disabled={!hasWrite || writeBusy}
                  />
                  <Label htmlFor="bridge-chain-default-log" className="text-sm text-muted-foreground font-normal">
                    {t("page.defaultLogLabel")}
                  </Label>
                </div>
                {hasWrite && (
                  <Button variant="outline" size="sm" onClick={() => openChainEditor("description", chainDraftFrom(currentChain))} disabled={writeBusy}>
                    {tc("description")}
                  </Button>
                )}
              </div>
            </div>
          </div>

          {reorderPending && hasWrite && (
            <RuleReorderBanner
              count={renumbered}
              saving={savingReorder}
              error={reorderError}
              onSave={handleSaveReorder}
              onCancel={handleCancelReorder}
            />
          )}

          {/* Rules Table with Drag and Drop */}
          <div className="flex-1 overflow-auto p-6 pt-4">
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
              accessibility={ruleDragAccessibility(tc)}
            >
              <div className="rounded-lg border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-10">
                        <span className="sr-only">{t("page.tableOrder")}</span>
                      </TableHead>
                      <TableHead className="w-14">{t("page.tableNumber")}</TableHead>
                      <TableHead className="w-24">{t("page.tableAction")}</TableHead>
                      {shownColumns.map((col) => {
                        const widths: Record<string, string> = {
                          source: "min-w-[120px]",
                          destination: "min-w-[120px]",
                          protocol: "w-20",
                          interface: "w-28",
                          status: "w-[100px]",
                          log: "w-[80px]",
                          ethernetType: "w-[120px]",
                          limit: "w-[120px]",
                          icmpType: "w-[120px]",
                          tcpFlags: "w-[100px]",
                        };
                        return (
                          <TableHead key={col.id} className={widths[col.id] ?? ""}>
                            {columnLabels[col.id] ?? col.label}
                          </TableHead>
                        );
                      })}
                      <TableHead className="w-28 text-right">{tc("actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRules.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4 + shownColumns.length} className="h-32">
                          <div className="flex flex-col items-center justify-center text-center">
                            <AlertCircle className="h-8 w-8 text-muted-foreground mb-2" />
                            <p className="text-sm font-medium text-foreground">
                              {query ? t("page.noMatchingRules") : t("page.noRulesConfigured")}
                            </p>
                            <p className="text-xs text-muted-foreground mt-1">
                              {query ? t("page.tryAdjustingSearch") : t("page.addRuleToStart")}
                            </p>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      <SortableContext
                        items={filteredRules.map((r) => r.rule_number)}
                        strategy={verticalListSortingStrategy}
                        disabled={!hasWrite || refreshing || savingReorder || !!query}
                      >
                        {filteredRules.map((rule) => (
                          <BridgeRuleRow
                            key={rule.rule_number}
                            rule={rule}
                            showProtocol={showProtocol}
                            onEdit={openRuleEditor}
                            onDelete={(r) => openConfirm({ kind: "rule", chain: selectedChain, number: r.rule_number })}
                            canWrite={hasWrite}
                            actionsDisabled={writeBusy}
                            visibleOrderedColumns={visibleOrderedColumns}
                            groupsConfig={groupsConfig}
                          />
                        ))}
                      </SortableContext>
                    )}
                  </TableBody>
                </Table>
              </div>
            </DndContext>
          </div>
        </SplitPageContent>
      </SplitPage>

      {hasWrite && ruleEditor && (
        <BridgeRuleModal
          key={`rule-${openCount}`}
          open={ruleEditorOpen}
          onOpenChange={setRuleEditorOpen}
          chain={ruleEditor.chain}
          capabilities={capabilities}
          existingRuleNumbers={(chainByName(ruleEditor.chain)?.rules || []).map((r) => r.rule_number)}
          vrfNames={config.vrf_names}
          interfaceGroupNames={interfaceGroupNames}
          groupNames={groupNamesByType(groupsConfig)}
          customChainNames={customChainNames}
          listsError={listsError}
          onSuccess={handleRuleSaved}
          existing={ruleEditor.rule}
        />
      )}

      {hasWrite && (
        <CreateCustomBridgeChainModal
          key={`create-chain-${openCount}`}
          open={createChainOpen}
          onOpenChange={setCreateChainOpen}
          capabilities={capabilities}
          customChainNames={customChainNames}
          onSuccess={handleChainCreated}
        />
      )}

      {hasWrite && chainEditor && (
        <BridgeChainModal
          key={`edit-chain-${openCount}`}
          open={chainEditorOpen}
          onOpenChange={setChainEditorOpen}
          chain={chainEditor.chain}
          current={chainByName(chainEditor.chain) ?? null}
          initial={chainEditor.draft}
          field={chainEditor.field}
          failedMessage={chainChangeTexts[chainEditor.field].failed}
          jumpTargets={customChainNames.filter((name) => name !== chainEditor.chain)}
          onSuccess={handleChainEdited}
        />
      )}

      {hasWrite && (
        <PageConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          action={confirmSubject && pageConfirm(confirmSubject)}
        />
      )}
    </AppLayout>
  );
}

export default function BridgeFirewallPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.FIREWALL_BRIDGE} page={navTitle("Bridge")}>
      {({ hasWrite }) => <BridgeFirewallScreen hasWrite={hasWrite} />}
    </ReadGate>
  );
}
