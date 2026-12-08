"use client";

import { AppLayout } from "@/components/layout/AppLayout";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { firewallGroupsService } from "@/lib/api/firewall-groups";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import type { InterfaceName } from "@/lib/api/show";
import type { ApiError } from "@/lib/types/api";
import { thrownMessage } from "@/lib/api-error";
import { FeatureGroup } from "@/lib/api/user-management";
import { usePermissions } from "@/hooks/usePermissions";
import { cn } from "@/lib/utils";
import { BridgeRuleModal } from "@/components/firewall/BridgeRuleModal";
import { DeleteBridgeRuleModal } from "@/components/firewall/DeleteBridgeRuleModal";
import { CreateCustomBridgeChainModal } from "@/components/firewall/CreateCustomBridgeChainModal";
import { DeleteCustomBridgeChainModal } from "@/components/firewall/DeleteCustomBridgeChainModal";
import { BridgeRuleRow } from "@/components/firewall/BridgeRuleRow";
import { BridgeReorderBanner } from "@/components/firewall/BridgeReorderBanner";
import { ColumnToggleButton } from "@/components/firewall/ColumnToggleButton";
import { isActionOption } from "@/components/firewall/bridge-firewall-form";
import { useColumnVisibility, type ColumnDef } from "@/hooks/useColumnVisibility";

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

type ChainChangeKind = "action" | "jumpTarget" | "log" | "description";

interface ChainChange {
  kind: ChainChangeKind;
  chain: string;
  draft: BridgeChainDraft;
}

function isForbidden(err: unknown): boolean {
  return (err as ApiError | null)?.status === 403;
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

export default function BridgeFirewallPage() {
  const t = useTranslations("firewallBridge");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.FIREWALL_BRIDGE);

  const [config, setConfig] = useState<BridgeConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<BridgeCapabilities | null>(null);
  const [groupsConfig, setGroupsConfig] = useState<GroupsConfigResponse | null>(null);
  const [interfaces, setInterfaces] = useState<InterfaceName[]>([]);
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
  const [deletingRule, setDeletingRule] = useState<{ chain: string; rule: BridgeRule } | null>(null);
  const [deleteRuleOpen, setDeleteRuleOpen] = useState(false);
  const [createChainOpen, setCreateChainOpen] = useState(false);
  const [deletingChain, setDeletingChain] = useState<BridgeChain | null>(null);
  const [deleteChainOpen, setDeleteChainOpen] = useState(false);
  const [chainChange, setChainChange] = useState<ChainChange | null>(null);
  const [chainChangeOpen, setChainChangeOpen] = useState(false);
  const [chainChangeSaving, setChainChangeSaving] = useState(false);
  const [chainChangeError, setChainChangeError] = useState<string | null>(null);

  // Reorder state
  const [reorderedRules, setReorderedRules] = useState<BridgeRule[] | null>(null);
  const [savingReorder, setSavingReorder] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);

  // Column visibility
  const { visibleColumns, toggleColumn, visibleColumnCount, orderedColumns, visibleOrderedColumns, reorderColumns, resetToDefault } =
    useColumnVisibility("firewall-bridge-columns", BRIDGE_COLUMNS);
  const columnLabels: Record<string, string> = {
    source: t("columns.source"),
    destination: t("columns.destination"),
    protocol: t("columns.protocol"),
    interface: t("columns.interface"),
    description: t("columns.description"),
    status: t("columns.status"),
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

  /** Picker lists for the rule dialog; a failed read is shown, a 403 is not. */
  const loadLists = useCallback(async () => {
    const [groups, ifaces] = await Promise.allSettled([
      firewallGroupsService.getConfig(),
      bridgeFirewallService.getInterfaces(),
    ]);
    const errors: string[] = [];
    if (groups.status === "fulfilled") {
      setGroupsConfig(groups.value);
    } else {
      setGroupsConfig(null);
      if (!isForbidden(groups.reason)) errors.push(thrownMessage(groups.reason, t("page.groupsLoadFailed")));
    }
    if (ifaces.status === "fulfilled") {
      setInterfaces(ifaces.value.interfaces.map((iface) => ({ name: iface.name, type: iface.type, description: iface.description ?? null })));
    } else {
      setInterfaces([]);
      if (!isForbidden(ifaces.reason)) errors.push(thrownMessage(ifaces.reason, t("page.interfacesLoadFailed")));
    }
    setListsError(errors.length ? errors.join("\n") : null);
  }, [t]);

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
      setError(thrownMessage(err, t("page.loadFailed")));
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
  const baseChains = capabilities?.supported_chains ?? ["forward"];
  const customChains = config?.custom_chains || [];
  const customChainNames = customChains.map((chain) => chain.name);
  const totalRules = config?.total_rules || 0;
  const showProtocol = firewallFeatureSupported(capabilities, "protocol_matching");
  const showDefaultLog = firewallFeatureSupported(capabilities, "chain_default_log");
  const showDefaultJumpTarget = isCustomChain && firewallFeatureSupported(capabilities, "default_jump_target");

  const loadedRules = currentChain?.rules || [];
  const rules = reorderedRules ?? loadedRules;
  const query = searchQuery.trim().toLowerCase();
  const filteredRules = query ? rules.filter((rule) => ruleMatches(rule, query)) : rules;
  const renumbered = reorderedRules
    ? reorderedRules.filter((rule, index) => rule.rule_number !== REORDER_BASE + index).length
    : 0;
  const reorderPending = reorderedRules !== null;
  const writeBusy = refreshing || savingReorder || reorderPending;

  const allGroups = groupsConfig
    ? [
        ...groupsConfig.address_groups,
        ...groupsConfig.network_groups,
        ...groupsConfig.ipv6_address_groups,
        ...groupsConfig.ipv6_network_groups,
        ...groupsConfig.port_groups,
        ...groupsConfig.interface_groups,
        ...groupsConfig.mac_groups,
      ]
    : [];
  const interfaceGroupNames = (groupsConfig?.interface_groups || []).map((group) => group.name);

  const listedDefaultActions = (isCustomChain
    ? (capabilities?.custom_default_actions || []).filter((action) => action !== "jump" || showDefaultJumpTarget)
    : capabilities?.base_default_actions) ?? [];
  const actionLabel = (action: string) => (isActionOption(action) ? t(`actionOptions.${action}`) : action);
  const actionLabels = Object.fromEntries(
    [...listedDefaultActions, currentChain?.default_action || ""].filter(Boolean).map((action) => [action, actionLabel(action)]),
  );

  const chainLabel = (chain: string) => {
    switch (chain) {
      case "input":
        return tc("shown.input");
      case "output":
        return tc("shown.output");
      case "prerouting":
        return t("page.chainPrerouting");
      default:
        return t("page.chainForward");
    }
  };

  const handleChainSelect = (chain: string) => {
    setReorderedRules(null);
    setReorderError(null);
    setSelectedChain(chain);
  };

  // ------------------------------------------------------------------------
  // Chain settings (default action, jump target, default log, description)
  // ------------------------------------------------------------------------

  const requestChainChange = (kind: ChainChangeKind, patch: Partial<BridgeChainDraft>) => {
    const draft = { ...chainDraftFrom(currentChain), ...patch };
    setChainChange({ kind, chain: selectedChain, draft });
    setChainChangeError(null);
    setChainChangeOpen(true);
  };

  const updateChainChange = (patch: Partial<BridgeChainDraft>) =>
    setChainChange((current) => (current ? { ...current, draft: { ...current.draft, ...patch } } : current));

  const handleChainChangeOpenChange = (next: boolean) => {
    if (!next && chainChangeSaving) return;
    setChainChangeOpen(next);
  };

  const chainChangeKeys = {
    action: ["page.defaultActionUpdated", "page.updateDefaultActionFailed"],
    jumpTarget: ["page.defaultActionUpdated", "page.updateDefaultActionFailed"],
    log: ["page.defaultLogUpdated", "page.updateDefaultLogFailed"],
    description: ["page.descriptionUpdated", "page.updateDescriptionFailed"],
  } as const;

  const applyChainChange = async () => {
    if (!chainChange) return;
    const problem = bridgeChainProblem(chainChange.chain, chainChange.draft);
    if (problem) {
      setChainChangeError(t(`problems.${problem.key}`, problem.values));
      return;
    }
    const [done, failed] = chainChangeKeys[chainChange.kind];
    setChainChangeSaving(true);
    setChainChangeError(null);
    try {
      await bridgeFirewallService.updateChain(chainChange.chain, chainByName(chainChange.chain) ?? null, chainChange.draft);
      setChainChangeOpen(false);
      flash(t(done));
      void reload();
    } catch (err) {
      setChainChangeError(thrownMessage(err, t(failed)));
    } finally {
      setChainChangeSaving(false);
    }
  };

  // ------------------------------------------------------------------------
  // Dialog openers and their success handlers
  // ------------------------------------------------------------------------

  const openRuleEditor = (rule: BridgeRule | null) => {
    setOpenCount((count) => count + 1);
    setRuleEditor({ chain: selectedChain, rule });
    setRuleEditorOpen(true);
  };

  const openDeleteRule = (rule: BridgeRule) => {
    setOpenCount((count) => count + 1);
    setDeletingRule({ chain: selectedChain, rule });
    setDeleteRuleOpen(true);
  };

  const openCreateChain = () => {
    setOpenCount((count) => count + 1);
    setCreateChainOpen(true);
  };

  const openDeleteChain = (chain: BridgeChain) => {
    setOpenCount((count) => count + 1);
    setDeletingChain(chain);
    setDeleteChainOpen(true);
  };

  const handleRuleSaved = () => {
    setRuleEditorOpen(false);
    flash(ruleEditor?.rule ? t("page.ruleUpdated") : t("page.ruleCreated"));
    void reload();
  };

  const handleRuleDeleted = () => {
    setDeleteRuleOpen(false);
    flash(t("page.ruleDeleted"));
    void reload();
  };

  const handleChainCreated = () => {
    setCreateChainOpen(false);
    flash(t("page.chainCreated"));
    void reload();
  };

  const handleChainDeleted = () => {
    setDeleteChainOpen(false);
    handleChainSelect("forward");
    flash(t("page.chainDeleted"));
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
    setReorderedRules(arrayMove(items, oldIndex, newIndex));
  };

  const handleCancelReorder = () => {
    setReorderedRules(null);
    setReorderError(null);
  };

  const handleSaveReorder = async () => {
    if (!reorderedRules || renumbered === 0) return;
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
      setReorderError(thrownMessage(err, t("page.reorderFailed")));
    } finally {
      setSavingReorder(false);
    }
  };

  if (loading && !config) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-96">
          <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </AppLayout>
    );
  }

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
      <div className="flex h-full">
        {/* Sidebar */}
        <div className="w-72 border-r border-border bg-card/50 flex flex-col h-full">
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

                {baseChains.map((chain) => (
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

                {capabilities?.features.custom_chains.supported && (
                  <>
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
                                  onClick={() => openDeleteChain(chain)}
                                  disabled={writeBusy}
                                  title={t("deleteChain.deleteChain")}
                                  aria-label={t("deleteChain.deleteChain")}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </ScrollArea>
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {reorderPending && hasWrite && (
            <BridgeReorderBanner
              onSave={handleSaveReorder}
              onCancel={handleCancelReorder}
              saving={savingReorder}
              count={renumbered}
              error={reorderError}
            />
          )}

          {/* Header */}
          <div className="border-b border-border bg-card/50 px-6 py-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
                  <span>{t("page.breadcrumbFirewall")}</span>
                  <ChevronRight className="h-4 w-4" />
                  <span>{t("page.breadcrumbBridge")}</span>
                  <ChevronRight className="h-4 w-4" />
                  <span className="text-foreground font-medium">{isCustomChain ? selectedChain : chainLabel(selectedChain)}</span>
                  {isCustomChain && (
                    <Badge variant="outline" className="ml-2">
                      {t("page.customChainBadge")}
                    </Badge>
                  )}
                </div>
                <h2 className="text-2xl font-bold text-foreground">
                  {t("page.chainTitle", { chain: isCustomChain ? selectedChain : chainLabel(selectedChain) })}
                </h2>
              </div>
              <div className="flex items-center gap-2">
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
                  <Button onClick={() => openRuleEditor(null)} disabled={writeBusy || !capabilities}>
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
              <div className="relative flex-1 max-w-md">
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
                  {t("page.defaultActionLabel")}
                </Label>
                <div className="w-[160px]">
                  <NamedListSelect
                    id="bridge-chain-default-action"
                    value={currentChain?.default_action || ""}
                    names={listedDefaultActions}
                    labels={actionLabels}
                    noneLabel={t("actionOptions.notSet")}
                    disabled={!hasWrite || writeBusy}
                    onValueChange={(value) => requestChainChange("action", { default_action: value })}
                  />
                </div>
                {showDefaultJumpTarget && currentChain?.default_action === "jump" && (
                  <div className="w-[160px]">
                    <NamedListSelect
                      id="bridge-chain-default-jump-target"
                      value={currentChain.default_jump_target || ""}
                      names={customChainNames.filter((name) => name !== selectedChain)}
                      disabled={!hasWrite || writeBusy}
                      onValueChange={(value) => requestChainChange("jumpTarget", { default_jump_target: value })}
                    />
                  </div>
                )}
                {showDefaultLog && (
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
                )}
                {hasWrite && (
                  <Button variant="outline" size="sm" onClick={() => requestChainChange("description", {})} disabled={writeBusy}>
                    {t("columns.description")}
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Rules Table with Drag and Drop */}
          <div className="flex-1 overflow-auto p-6 pt-4">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <div className="rounded-lg border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-10">
                        <span className="sr-only">{t("page.tableOrder")}</span>
                      </TableHead>
                      <TableHead className="w-14">{t("page.tableNumber")}</TableHead>
                      <TableHead className="w-24">{t("page.tableAction")}</TableHead>
                      {visibleOrderedColumns.map((col) => {
                        if (col.id === "protocol" && !showProtocol) return null;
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
                        <TableCell colSpan={4 + visibleColumnCount} className="h-32">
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
                            onDelete={openDeleteRule}
                            canWrite={hasWrite}
                            actionsDisabled={writeBusy}
                            visibleOrderedColumns={visibleOrderedColumns}
                            groups={allGroups}
                          />
                        ))}
                      </SortableContext>
                    )}
                  </TableBody>
                </Table>
              </div>
            </DndContext>
          </div>
        </div>
      </div>

      {ruleEditor && (
        <BridgeRuleModal
          key={`rule-${openCount}`}
          open={ruleEditorOpen}
          onOpenChange={setRuleEditorOpen}
          chain={ruleEditor.chain}
          capabilities={capabilities}
          existingRuleNumbers={(chainByName(ruleEditor.chain)?.rules || []).map((r) => r.rule_number)}
          interfaces={interfaces}
          interfaceGroupNames={interfaceGroupNames}
          groupNames={groupNamesByType(groupsConfig)}
          customChainNames={customChainNames}
          listsError={listsError}
          onSuccess={handleRuleSaved}
          existing={ruleEditor.rule}
        />
      )}

      {deletingRule && (
        <DeleteBridgeRuleModal
          key={`delete-rule-${openCount}`}
          open={deleteRuleOpen}
          onOpenChange={setDeleteRuleOpen}
          chain={deletingRule.chain}
          rule={deletingRule.rule}
          onSuccess={handleRuleDeleted}
        />
      )}

      <CreateCustomBridgeChainModal
        key={`create-chain-${openCount}`}
        open={createChainOpen}
        onOpenChange={setCreateChainOpen}
        capabilities={capabilities}
        customChainNames={customChainNames}
        onSuccess={handleChainCreated}
      />

      {deletingChain && (
        <DeleteCustomBridgeChainModal
          key={`delete-chain-${openCount}`}
          open={deleteChainOpen}
          onOpenChange={setDeleteChainOpen}
          chain={deletingChain}
          onSuccess={handleChainDeleted}
        />
      )}

      <Dialog open={chainChangeOpen} onOpenChange={handleChainChangeOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {chainChange?.kind === "log"
                ? t("page.defaultLogLabel")
                : chainChange?.kind === "description"
                  ? t("columns.description")
                  : chainChange?.kind === "jumpTarget"
                    ? t("page.defaultJumpTarget")
                    : t("page.defaultActionLabel")}
            </DialogTitle>
            <DialogDescription>{chainChange ? t("page.chainChangeFor", { chain: chainChange.chain }) : ""}</DialogDescription>
          </DialogHeader>

          {chainChange?.kind === "action" && (
            <p className="text-sm">
              {chainChange.draft.default_action ? actionLabel(chainChange.draft.default_action) : t("actionOptions.notSet")}
            </p>
          )}
          {chainChange?.kind === "log" && (
            <p className="text-sm">{chainChange.draft.default_log ? t("page.defaultLogOn") : t("page.defaultLogOff")}</p>
          )}
          {chainChange &&
            isNamedChain(chainChange.chain) &&
            chainChange.draft.default_action === "jump" &&
            (chainChange.kind === "action" || chainChange.kind === "jumpTarget") && (
              <div className="space-y-2">
                <Label htmlFor="bridge-chain-change-target">{t("page.defaultJumpTarget")}</Label>
                <NamedListSelect
                  id="bridge-chain-change-target"
                  value={chainChange.draft.default_jump_target}
                  names={customChainNames.filter((name) => name !== chainChange.chain)}
                  disabled={chainChangeSaving}
                  onValueChange={(value) => updateChainChange({ default_jump_target: value })}
                />
              </div>
            )}
          {chainChange?.kind === "description" && (
            <div className="space-y-2">
              <Label htmlFor="bridge-chain-change-description">{tc("description")}</Label>
              <Input
                id="bridge-chain-change-description"
                value={chainChange.draft.description}
                disabled={chainChangeSaving}
                onChange={(event) => updateChainChange({ description: event.target.value })}
              />
            </div>
          )}

          <FormErrorLine message={chainChangeError} />

          <DialogFooter>
            <Button variant="outline" onClick={() => handleChainChangeOpenChange(false)} disabled={chainChangeSaving}>
              {tc("cancel")}
            </Button>
            <Button onClick={() => void applyChainChange()} disabled={chainChangeSaving}>
              {chainChangeSaving && <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />}
              {tc("apply")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
