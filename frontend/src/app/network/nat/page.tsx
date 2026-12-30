"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoadFailed, PageLoading, PaneLoadFailed, PaneLoading } from "@/components/layout/PageStates";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { Card, CardContent } from "@/components/ui/card";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Plus,
  Search,
  RefreshCw,
  AlertCircle,
  ArrowLeftRight,
  ArrowRightLeft,
  Globe,
  ChevronRight,
  Network,
  Shield,
  GripVertical,
  Layers
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { DndContext, type DragStartEvent, type DragEndEvent, closestCenter, DragOverlay, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { natService, type NATConfigResponse, type NATCapabilities, type SourceNATRule, type DestinationNATRule, type StaticNATRule } from "@/lib/api/nat";
import {
  buildNatReorderItems,
  type ListNATType,
  type ReorderableNATRule,
  type ReorderNATType,
} from "@/lib/api/nat-reorder";
import { cgnatRanges } from "@/lib/api/cgnat-save-ops";
import { NAT_FIRST_RULE, nextNATRuleNumber } from "@/lib/api/nat-save-ops";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import { cn } from "@/lib/utils";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { readPickLists } from "@/lib/pick-lists";
import { usePickListText } from "@/hooks/usePickLists";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { SourceNATModal } from "@/components/network/SourceNATModal";
import { DestinationNATModal } from "@/components/network/DestinationNATModal";
import { StaticNATModal } from "@/components/network/StaticNATModal";
import { NATRuleRow, natTranslationText } from "@/components/network/NATRuleRow";
import { RuleReorderBanner } from "@/components/ui/rule-reorder-banner";
import { reorderMoveCount } from "@/lib/rule-list";
import { ruleDragAccessibility } from "@/lib/rule-drag-accessibility";
import { natGroupLabel } from "@/components/network/nat-groups";
import { CGNATView } from "@/components/network/CGNATView";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

const RULE_TYPES: ReorderNATType[] = ["source", "destination", "static", "cgnat"];

/** The rule a modal edits (null for a new one), per rule type. */
type RuleModal =
  | { type: "source"; rule: SourceNATRule | null }
  | { type: "destination"; rule: DestinationNATRule | null }
  | { type: "static"; rule: StaticNATRule | null };

/** The rule a page confirm deletes. */
interface ConfirmSubject {
  type: ListNATType;
  number: number;
}

function NATScreen({ hasWrite, canReadGroups }: { hasWrite: boolean; canReadGroups: boolean }) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const [config, setConfig] = useState<NATConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<NATCapabilities | null>(null);
  const [capabilitiesError, setCapabilitiesError] = useState<string | null>(null);
  const [groupsConfig, setGroupsConfig] = useState<GroupsConfigResponse | null>(null);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // The user's pick, kept with the link it overrode: a new deep link wins again.
  const link = searchParams.toString();
  const requestedType = searchParams.get("type");
  const [typePick, setTypePick] = useState<{ type: ReorderNATType; link: string } | null>(null);
  const cgnatSupported = capabilities?.nat_types?.cgnat?.supported ?? false;
  const cgnatBounds = cgnatRanges(capabilities);
  const wantedType: ReorderNATType =
    typePick && typePick.link === link
      ? typePick.type
      : RULE_TYPES.includes(requestedType as ReorderNATType)
        ? (requestedType as ReorderNATType)
        : "source";

  // Drag and drop: an unsaved order belongs to the list it was dragged in.
  const [reorder, setReorder] = useState<{ type: ListNATType; rules: ReorderableNATRule[] } | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [savingReorder, setSavingReorder] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);

  // An unsaved order pins its list: neither a picker nor a new `?type=` (search, back/forward) may hide it,
  // or a save in the other list would reload and drop it.
  // `nat cgnat` exists only where the capability says so (1.5); a deep link elsewhere shows source NAT.
  const selectedType: ReorderNATType = reorder
    ? reorder.type
    : wantedType === "cgnat" && !cgnatSupported
      ? "source"
      : wantedType;

  // Rule modals: the subject stays after close, the key remounts the modal on every open.
  const [ruleModal, setRuleModal] = useState<RuleModal | null>(null);
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  // Page confirm (rule delete): the subject stays after close so the text does not change while it animates out.
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const pickListText = usePickListText();
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Drag and drop sensors - require 8px movement before drag starts to prevent accidental drags
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const [loads] = useState(() => new Loads());
  /** Config, capabilities and (when readable) firewall groups; Refresh and Retry read all three again. */
  const fetchConfig = useCallback(async (refresh: boolean) => {
    const overtaken = loads.begin();
    const capabilitiesLoad = natService.getCapabilities().then(
      (caps) => {
        if (overtaken()) return;
        setCapabilities(caps);
        setCapabilitiesError(null);
      },
      (err) => {
        if (!overtaken()) setCapabilitiesError(answeredMessage(err, t("page.capabilitiesLoadFailed")));
      },
    );
    const groupsLoad = canReadGroups
      ? readPickLists(["firewallGroups"], pickListText).then(({ lists, errors }) => {
          if (overtaken()) return;
          // A failed re-read keeps the groups on screen.
          if (lists.firewallGroups) setGroupsConfig(lists.firewallGroups);
          setGroupsError(errors.join("\n") || null);
        })
      : Promise.resolve();
    try {
      const data = await natService.getConfig(refresh);
      if (overtaken()) return;
      setConfig(data);
      setError(null);
      // A new config drops an unsaved order.
      setReorder(null);
    } catch (err) {
      if (!overtaken()) setError(answeredMessage(err, t("page.failedToLoadConfig")));
    } finally {
      await Promise.all([capabilitiesLoad, groupsLoad]);
      if (!overtaken()) setLoading(false);
    }
  }, [t, canReadGroups, pickListText, loads]);

  /** Reload after a change or on Refresh; the page stays mounted behind the spinner. */
  const reload = () => {
    setLoading(true);
    return fetchConfig(true);
  };

  useEffect(() => {
    void fetchConfig(false);
  }, [fetchConfig]);

  const pickType = (type: ReorderNATType) => setTypePick({ type, link });

  const sourceRules = config ? config.source_rules : [];
  const destinationRules = config ? config.destination_rules : [];
  const staticRules = config ? config.static_rules : [];
  const rulesOf = (type: ListNATType): ReorderableNATRule[] =>
    type === "source" ? sourceRules : type === "destination" ? destinationRules : staticRules;

  const totalSourceRules = sourceRules.length;
  const totalDestinationRules = destinationRules.length;
  const totalStaticRules = staticRules.length;
  const cgnatRules = config?.cgnat?.rules?.length ?? 0;
  const cgnatPools = (config?.cgnat?.external_pools?.length ?? 0) + (config?.cgnat?.internal_pools?.length ?? 0);
  const fqdnSupported = capabilities?.features?.fqdn?.supported ?? false;
  const totalRules = totalSourceRules + totalDestinationRules + totalStaticRules + cgnatRules;

  const listType: ListNATType | null = selectedType === "cgnat" ? null : selectedType;
  const pendingOrder = reorder ? reorder.rules : null;
  const currentRules = listType === null ? [] : pendingOrder ?? rulesOf(listType);
  const ruleRange = capabilities?.ranges.rule_number;
  const nextRuleNumber = listType === null || !ruleRange ? null : nextNATRuleNumber(rulesOf(listType), ruleRange);
  // While an order is unsaved, a save elsewhere would reload and drop it.
  const writeBusy = loading || pendingOrder !== null || savingReorder;
  // The pickers of the other lists are off while an order is unsaved (the list is pinned above) or saving.
  const typeLocked = (type: ReorderNATType) => savingReorder || (reorder !== null && type !== reorder.type);
  // The rule dialogs need the capabilities (fqdn, value lists, number bounds): without them an edit
  // could set an address beside a stored fqdn. Deletes do not.
  const ruleDialogBlocked = capabilities === null;

  // Drag and drop handlers
  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as number);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);

    if (!over || active.id === over.id || listType === null) {
      return;
    }

    const oldIndex = currentRules.findIndex((r) => r.rule_number === active.id);
    const newIndex = currentRules.findIndex((r) => r.rule_number === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const moved = arrayMove(currentRules, oldIndex, newIndex);
    setReorderError(null);
    // An order dragged back to one that renumbers no rule is no pending change.
    const unchanged = reorderMoveCount(moved.map((rule) => rule.rule_number)) === 0;
    setReorder(unchanged ? null : { type: listType, rules: moved });
  };

  const handleCancelReorder = () => {
    setReorder(null);
    setReorderError(null);
  };

  const handleSaveReorder = async () => {
    if (!hasWrite || !reorder) return;
    setSavingReorder(true);
    setReorderError(null);
    try {
      // The sorted numbers of the list on screen are the new sequence.
      const sortedRuleNumbers = rulesOf(reorder.type)
        .map((r) => r.rule_number)
        .sort((a, b) => a - b);
      await natService.reorderRules(reorder.type, buildNatReorderItems(reorder.rules, sortedRuleNumbers));
    } catch (err) {
      setReorderError(caughtMessage(err, t("page.failedToSaveReorder")));
      return;
    } finally {
      setSavingReorder(false);
    }
    // The commit is on the device: the pending order is gone even if the reload fails.
    setReorder(null);
    void reload();
  };

  const openRuleModal = (modal: RuleModal) => {
    if (!hasWrite) return;
    setRuleModal(modal);
    setModalKey((key) => key + 1);
    setRuleModalOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const typeLabel = (type: ListNATType) => t(`types.${type}`);
  const list = (values: string[]) => new Intl.ListFormat(locale, { type: "conjunction", style: "narrow" }).format(values);
  const INTERFACE_LABELS: Record<string, string> = { name: t("form.interfaceName"), group: t("form.interfaceGroup") };
  const labelled = (labels: Record<string, string>, entries: Record<string, string> | null | undefined) =>
    list(Object.entries(entries ?? {}).map(([key, name]) => `${labels[key] ?? key} ${name}`));
  const groupText = (group: Record<string, string> | null | undefined) =>
    list(Object.entries(group ?? {}).map(([type, name]) => `${natGroupLabel(t, type)} ${name}`));
  const interfaceText = (iface: Record<string, string> | null | undefined) => labelled(INTERFACE_LABELS, iface);

  /** Label and value lines of the rule a delete confirm names. */
  const ruleFacts = (type: ListNATType, rule: ReorderableNATRule): [string, string][] => {
    const facts: [string, string][] = [];
    if (rule.description) facts.push([tc("description"), rule.description]);
    if (type === "static") {
      const r = rule as StaticNATRule;
      if (r.destination?.address) facts.push([t("fields.destinationAddress"), r.destination.address]);
      if (r.inbound_interface) facts.push([t("fields.inboundInterface"), r.inbound_interface]);
      if (r.translation?.address) facts.push([t("fields.translationAddress"), r.translation.address]);
      return facts;
    }
    const r = rule as SourceNATRule | DestinationNATRule;
    if (r.source?.address) facts.push([tc("sourceAddress"), r.source.address]);
    if (r.source?.fqdn) facts.push([t("form.sourceFqdn"), r.source.fqdn]);
    if (r.source?.group && Object.keys(r.source.group).length) facts.push([t("fields.sourceGroup"), groupText(r.source.group)]);
    if (r.source?.port) facts.push([t("fields.sourcePort"), r.source.port]);
    if (r.destination?.address) facts.push([t("fields.destinationAddress"), r.destination.address]);
    if (r.destination?.fqdn) facts.push([t("form.destinationFqdn"), r.destination.fqdn]);
    if (r.destination?.group && Object.keys(r.destination.group).length) {
      facts.push([t("fields.destinationGroup"), groupText(r.destination.group)]);
    }
    if (r.destination?.port) facts.push([t("fields.destinationPort"), r.destination.port]);
    const iface = type === "source" ? (r as SourceNATRule).outbound_interface : (r as DestinationNATRule).inbound_interface;
    if (iface && Object.keys(iface).length) {
      facts.push([type === "source" ? t("fields.outboundInterface") : t("fields.inboundInterface"), interfaceText(iface)]);
    }
    if (r.protocol) facts.push([t("fields.protocol"), r.protocol]);
    if (r.translation?.address) facts.push([t("fields.translationAddress"), r.translation.address]);
    if (r.translation?.port) facts.push([t("fields.translationPort"), r.translation.port]);
    // A redirect with a port is a fact line; without one it is a flag.
    const redirect = type === "destination" ? (r as DestinationNATRule).translation?.redirect : null;
    if (redirect?.port) facts.push([t("fields.redirectPort"), redirect.port]);
    const flags = [
      ...(redirect && !redirect.port ? [t("fields.redirect")] : []),
      ...(r.disable ? [tc("disabled")] : []),
      ...(r.exclude ? [t("deleteModal.excluded")] : []),
      ...(r.log ? [t("deleteModal.logging")] : []),
    ];
    if (flags.length) facts.push([t("fields.flags"), list(flags)]);
    return facts;
  };

  /** The delete the confirm runs, built each render from the rules on screen. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const rule = rulesOf(subject.type).find((r) => r.rule_number === subject.number);
    // The title names the rule; the description lists its facts, one label and value per line.
    const facts = rule ? ruleFacts(subject.type, rule) : [];
    const description: ReactNode = facts.length ? (
      <span className="block space-y-0.5 text-sm">
        {facts.map(([label, value]) => (
          <span key={label} className="flex gap-2">
            <span className="text-muted-foreground">{label}</span>
            <span className="font-mono break-all">{value}</span>
          </span>
        ))}
      </span>
    ) : (
      t("deleteModal.noFacts")
    );
    return {
      title: t("deleteModal.title", { type: typeLabel(subject.type), number: String(subject.number) }),
      description,
      confirmLabel: tc("delete"),
      failedMessage: t("deleteModal.failed"),
      destructive: true,
      // Delete and renumber the rest from 100 in one commit.
      run: () => natService.deleteAndCompactRules(subject.type, subject.number),
      onSuccess: () => void reload(),
    };
  };

  // The page stays mounted across a reload: one that drops the subject closes the confirm.
  const subjectPresent =
    confirmSubject !== null && rulesOf(confirmSubject.type).some((r) => r.rule_number === confirmSubject.number);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // Filter rules based on search
  const filteredRules = currentRules.filter((rule) => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();

    if (selectedType === "source") {
      const sRule = rule as SourceNATRule;
      return (
        sRule.rule_number.toString().includes(query) ||
        sRule.description?.toLowerCase().includes(query) ||
        sRule.protocol?.toLowerCase().includes(query) ||
        sRule.source?.address?.toLowerCase().includes(query) ||
        sRule.destination?.address?.toLowerCase().includes(query) ||
        sRule.outbound_interface?.name?.toLowerCase().includes(query) ||
        sRule.outbound_interface?.group?.toLowerCase().includes(query)
      );
    } else if (selectedType === "destination") {
      const dRule = rule as DestinationNATRule;
      return (
        dRule.rule_number.toString().includes(query) ||
        dRule.description?.toLowerCase().includes(query) ||
        dRule.protocol?.toLowerCase().includes(query) ||
        dRule.destination?.address?.toLowerCase().includes(query) ||
        dRule.inbound_interface?.name?.toLowerCase().includes(query) ||
        dRule.inbound_interface?.group?.toLowerCase().includes(query) ||
        dRule.translation?.address?.toLowerCase().includes(query)
      );
    } else {
      const stRule = rule as StaticNATRule;
      return (
        stRule.rule_number.toString().includes(query) ||
        stRule.description?.toLowerCase().includes(query) ||
        stRule.destination?.address?.toLowerCase().includes(query) ||
        stRule.translation?.address?.toLowerCase().includes(query)
      );
    }
  });

  const masqueradeRules = sourceRules.filter((rule) =>
    rule.translation?.address === "masquerade"
  ).length;

  if (loading && !config) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  if (error && !config) {
    return (
      <AppLayout>
        <PageLoadFailed message={error} onRetry={() => void reload()} />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <SplitPage>
        {/* Left Sidebar - Rule Type Selector */}
        <SplitPageSide className="w-80 bg-card">
          <div className="p-6 pb-4">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-semibold text-foreground">{t("page.natRules")}</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {t("page.totalRulesCount", { count: totalRules })}
                </p>
              </div>
              <Button
                variant="outline"
                size="icon"
                onClick={() => void reload()}
                disabled={writeBusy}
                aria-label={tc("refresh")}
                className="h-8 w-8"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </div>

          <Separator />

          {/* Rule Type List */}
          <ScrollArea className="flex-1 px-3 min-h-0">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <LoadingSpinner message="" size="sm" />
              </div>
            ) : error ? (
              <div className="p-4">
                <FormErrorLine message={t("page.failedToLoad")} />
              </div>
            ) : (
              <div className="space-y-1 py-3">
                {/* Source NAT */}
                <button
                  onClick={() => pickType("source")}
                  disabled={typeLocked("source")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all disabled:pointer-events-none disabled:opacity-50",
                    selectedType === "source"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "source" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <ArrowRightLeft className={cn(
                        "h-4 w-4",
                        selectedType === "source" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className={cn(
                          "font-medium text-sm",
                          selectedType === "source" ? "text-foreground" : "text-foreground"
                        )}>
                          {t("types.source")}
                        </span>
                        {selectedType === "source" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">
                          {t("page.ruleCount", { count: totalSourceRules })}
                        </span>
                        {masqueradeRules > 0 && (
                          <Badge variant="outline" className="text-xs h-5 w-fit bg-blue-500/10 text-blue-500 border-blue-500/20">
                            {t("page.masqueradeCount", { count: masqueradeRules })}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                </button>

                {/* Destination NAT */}
                <button
                  onClick={() => pickType("destination")}
                  disabled={typeLocked("destination")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all disabled:pointer-events-none disabled:opacity-50",
                    selectedType === "destination"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "destination" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <ArrowLeftRight className={cn(
                        "h-4 w-4",
                        selectedType === "destination" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className={cn(
                          "font-medium text-sm",
                          selectedType === "destination" ? "text-foreground" : "text-foreground"
                        )}>
                          {t("types.destination")}
                        </span>
                        {selectedType === "destination" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">
                          {t("page.ruleCount", { count: totalDestinationRules })}
                        </span>
                        <span className="text-xs text-muted-foreground">{t("page.portForwarding")}</span>
                      </div>
                    </div>
                  </div>
                </button>

                {/* Static NAT */}
                <button
                  onClick={() => pickType("static")}
                  disabled={typeLocked("static")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all disabled:pointer-events-none disabled:opacity-50",
                    selectedType === "static"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "static" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Network className={cn(
                        "h-4 w-4",
                        selectedType === "static" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className={cn(
                          "font-medium text-sm",
                          selectedType === "static" ? "text-foreground" : "text-foreground"
                        )}>
                          {t("types.static")}
                        </span>
                        {selectedType === "static" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">
                          {t("page.ruleCount", { count: totalStaticRules })}
                        </span>
                        <span className="text-xs text-muted-foreground">{t("page.oneToOneMapping")}</span>
                      </div>
                    </div>
                  </div>
                </button>

                {/* CGNAT (VyOS 1.5+ only) */}
                {cgnatSupported && (
                  <button
                    onClick={() => pickType("cgnat")}
                    disabled={typeLocked("cgnat")}
                    className={cn(
                      "w-full text-left rounded-lg px-3 py-3 transition-all disabled:pointer-events-none disabled:opacity-50",
                      selectedType === "cgnat"
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className={cn(
                        "mt-0.5 rounded-md p-1.5",
                        selectedType === "cgnat" ? "bg-primary/10" : "bg-muted"
                      )}>
                        <Layers className={cn(
                          "h-4 w-4",
                          selectedType === "cgnat" ? "text-primary" : "text-muted-foreground"
                        )} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-medium text-sm text-foreground">
                            CGNAT
                          </span>
                          {selectedType === "cgnat" && (
                            <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                          )}
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="text-xs text-muted-foreground">
                            {t("page.cgnatCounts", { rules: cgnatRules, pools: cgnatPools })}
                          </span>
                          <span className="text-xs text-muted-foreground">{t("page.carrierGradeNat")}</span>
                        </div>
                      </div>
                    </div>
                  </button>
                )}
              </div>
            )}
          </ScrollArea>
        </SplitPageSide>

        {/* Main Content */}
        <SplitPageContent className="flex flex-col">
          {selectedType === "cgnat" ? (
            <div className="flex-1 flex flex-col">
              <div className="p-6 pb-4 border-b border-border">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex-1">
                    <h1 className="text-2xl font-bold text-foreground">
                      {t("cgnat.rulesTitle")}
                    </h1>
                    <p className="text-sm text-muted-foreground mt-2">
                      {t("page.cgnatDescription")}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void reload()}
                    disabled={writeBusy}
                    className="gap-2"
                  >
                    <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
                    {tc("refresh")}
                  </Button>
                </div>
              </div>
              <div className="p-6 flex-1 overflow-auto">
                {cgnatBounds && (
                  <CGNATView
                    config={config?.cgnat}
                    ranges={cgnatBounds}
                    onRefresh={() => void reload()}
                    canWrite={hasWrite}
                    loading={loading}
                  />
                )}
              </div>
            </div>
          ) : (
          <>
          {/* Header */}
          <div className="p-6 pb-4 border-b border-border">
            <div className="flex items-start justify-between mb-4">
              <div className="flex-1">
                <h1 className="text-2xl font-bold text-foreground">
                  {selectedType === "source" ? t("page.sourceTitle") : selectedType === "destination" ? t("page.destinationTitle") : t("page.staticTitle")}
                </h1>
                <p className="text-sm text-muted-foreground mt-2">
                  {selectedType === "source"
                    ? t("page.sourceDescription")
                    : selectedType === "destination"
                    ? t("page.destinationDescription")
                    : t("page.staticDescription")}
                </p>
              </div>
              {hasWrite && (
                <Button
                  className="gap-2"
                  onClick={() => {
                    if (selectedType === "source") openRuleModal({ type: "source", rule: null });
                    else if (selectedType === "destination") openRuleModal({ type: "destination", rule: null });
                    else openRuleModal({ type: "static", rule: null });
                  }}
                  disabled={writeBusy || ruleDialogBlocked || nextRuleNumber === null}
                >
                  <Plus className="h-4 w-4" />
                  {t("page.addRule")}
                </Button>
              )}
            </div>

            <div className="space-y-2 mb-4">
              <FormErrorLine message={capabilitiesError} />
              {selectedType !== "static" && <FormErrorLine message={groupsError} />}
              {hasWrite && ruleRange && nextRuleNumber === null && (
                <FormErrorLine
                  message={t("problems.ruleNumbersExhausted", { min: NAT_FIRST_RULE, max: ruleRange.max })}
                />
              )}
            </div>

            {/* Stats Cards */}
            <div className="grid grid-cols-5 gap-4 mb-4">
              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-primary/10">
                      <Shield className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold">{totalRules}</p>
                      <p className="text-xs text-muted-foreground">{t("page.totalRules")}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-blue-500/10">
                      <ArrowRightLeft className="h-5 w-5 text-blue-500" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold">{totalSourceRules}</p>
                      <p className="text-xs text-muted-foreground">{t("types.source")}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-purple-500/10">
                      <ArrowLeftRight className="h-5 w-5 text-purple-500" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold">{totalDestinationRules}</p>
                      <p className="text-xs text-muted-foreground">{t("types.destination")}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-orange-500/10">
                      <Network className="h-5 w-5 text-orange-500" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold">{totalStaticRules}</p>
                      <p className="text-xs text-muted-foreground">{t("types.static")}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-green-500/10">
                      <Globe className="h-5 w-5 text-green-500" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold">{masqueradeRules}</p>
                      <p className="text-xs text-muted-foreground">{t("page.masqueradeCard")}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Toolbar */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={t("page.searchPlaceholder")}
                aria-label={t("page.searchPlaceholder")}
                className="pl-9"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          {pendingOrder && hasWrite && (
            <RuleReorderBanner
              count={reorderMoveCount(pendingOrder.map((rule) => rule.rule_number))}
              saving={savingReorder}
              error={reorderError}
              onSave={handleSaveReorder}
              onCancel={handleCancelReorder}
            />
          )}

          {/* Rules Table */}
          <div className="flex-1 overflow-auto">
            {loading ? (
              <PaneLoading />
            ) : error ? (
              <PaneLoadFailed message={error} onRetry={() => void reload()} />
            ) : (
              <div className="p-6 pt-0">
                <div className="rounded-lg border border-border bg-card">
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    accessibility={ruleDragAccessibility(tc)}
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                    onDragCancel={() => setActiveId(null)}
                  >
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="w-[40px]">
                            <span className="sr-only">{t("table.order")}</span>
                          </TableHead>
                          <TableHead className="w-[80px]">{t("table.ruleNumber")}</TableHead>
                          {selectedType === "source" ? (
                            <>
                              <TableHead className="w-[100px]">{t("fields.protocol")}</TableHead>
                              <TableHead>{t("table.source")}</TableHead>
                              <TableHead>{t("table.destination")}</TableHead>
                              <TableHead>{t("table.translation")}</TableHead>
                              <TableHead className="w-[150px]">{t("fields.outboundInterface")}</TableHead>
                              <TableHead className="w-[200px]">{tc("description")}</TableHead>
                              <TableHead className="w-[100px]">{tc("status")}</TableHead>
                            </>
                          ) : selectedType === "destination" ? (
                            <>
                              <TableHead className="w-[100px]">{t("fields.protocol")}</TableHead>
                              <TableHead>{t("table.source")}</TableHead>
                              <TableHead>{t("table.destination")}</TableHead>
                              <TableHead>{t("table.translation")}</TableHead>
                              <TableHead className="w-[150px]">{t("fields.inboundInterface")}</TableHead>
                              <TableHead className="w-[200px]">{tc("description")}</TableHead>
                              <TableHead className="w-[100px]">{tc("status")}</TableHead>
                            </>
                          ) : (
                            <>
                              <TableHead>{t("table.destination")}</TableHead>
                              <TableHead>{t("table.translation")}</TableHead>
                              <TableHead className="w-[150px]">{t("fields.inboundInterface")}</TableHead>
                              <TableHead className="w-[250px]">{tc("description")}</TableHead>
                            </>
                          )}
                          <TableHead className="w-[140px] text-right">{tc("actions")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        <SortableContext
                          items={filteredRules.map((r) => r.rule_number)}
                          strategy={verticalListSortingStrategy}
                        >
                          {filteredRules.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={selectedType === "static" ? 7 : 10} className="h-32">
                                <div className="flex flex-col items-center justify-center text-center">
                                  <AlertCircle className="h-8 w-8 text-muted-foreground mb-2" />
                                  <p className="text-sm font-medium text-foreground">
                                    {searchQuery ? t("page.noMatchingRules") : t("page.noRules", { type: selectedType })}
                                  </p>
                                  <p className="text-xs text-muted-foreground mt-1">
                                    {searchQuery ? t("page.tryAdjustingSearch") : t("page.addRuleToStart")}
                                  </p>
                                </div>
                              </TableCell>
                            </TableRow>
                          ) : (
                            filteredRules.map((rule) => (
                              <NATRuleRow
                                key={rule.rule_number}
                                rule={rule}
                                ruleType={selectedType}
                                onEdit={() => {
                                  if (selectedType === "source") {
                                    openRuleModal({ type: "source", rule: rule as SourceNATRule });
                                  } else if (selectedType === "destination") {
                                    openRuleModal({ type: "destination", rule: rule as DestinationNATRule });
                                  } else {
                                    openRuleModal({ type: "static", rule: rule as StaticNATRule });
                                  }
                                }}
                                onDelete={() => openConfirm({ type: selectedType, number: rule.rule_number })}
                                isDragging={activeId === rule.rule_number}
                                canWrite={hasWrite}
                                actionsDisabled={writeBusy}
                                editDisabled={ruleDialogBlocked}
                                dragDisabled={loading || savingReorder || !!searchQuery}
                                groups={groupsConfig}
                              />
                            ))
                          )}
                        </SortableContext>
                      </TableBody>
                    </Table>
                    <DragOverlay dropAnimation={{
                      duration: 200,
                      easing: 'cubic-bezier(0.18, 0.67, 0.6, 1.22)',
                    }}>
                      {activeId !== null ? (
                        <div className="bg-card border-2 border-primary shadow-2xl rounded-lg overflow-hidden">
                          <Table>
                            <TableBody>
                              {(() => {
                                const draggedRule = currentRules.find(r => r.rule_number === activeId);
                                if (!draggedRule) return null;
                                return (
                                  <TableRow className="hover:bg-transparent">
                                    <TableCell className="w-[40px]">
                                      <GripVertical className="h-4 w-4 text-primary" />
                                    </TableCell>
                                    <TableCell className="font-mono font-semibold text-base">
                                      {draggedRule.rule_number}
                                    </TableCell>
                                    {selectedType === "source" && (() => {
                                      const sRule = draggedRule as SourceNATRule;
                                      const isMasquerade = sRule.translation?.address === "masquerade";
                                      return (
                                        <>
                                          <TableCell>
                                            <span className="text-sm font-medium uppercase">
                                              {sRule.protocol || tc("shown.all")}
                                            </span>
                                          </TableCell>
                                          <TableCell>
                                            <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                                              {sRule.source?.address || tc("shown.any")}
                                            </code>
                                          </TableCell>
                                          <TableCell>
                                            <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                                              {sRule.destination?.address || tc("shown.any")}
                                            </code>
                                          </TableCell>
                                          <TableCell>
                                            {isMasquerade ? (
                                              <Badge variant="outline" className="bg-blue-500/10 text-blue-500 border-blue-500/20">
                                                {tc("shown.masquerade")}
                                              </Badge>
                                            ) : (
                                              <code className="text-xs bg-green-500/10 text-green-600 dark:text-green-400 px-2 py-1 rounded font-mono">
                                                {natTranslationText(sRule.translation, t("fields.redirect"))}
                                              </code>
                                            )}
                                          </TableCell>
                                        </>
                                      );
                                    })()}
                                    {selectedType === "destination" && (() => {
                                      const dRule = draggedRule as DestinationNATRule;
                                      return (
                                        <>
                                          <TableCell>
                                            <span className="text-sm font-medium uppercase">
                                              {dRule.protocol || tc("shown.all")}
                                            </span>
                                          </TableCell>
                                          <TableCell>
                                            <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                                              {dRule.source?.address || tc("shown.any")}
                                            </code>
                                          </TableCell>
                                          <TableCell>
                                            <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                                              {dRule.destination?.address || tc("shown.any")}
                                            </code>
                                          </TableCell>
                                          <TableCell>
                                            <code className="text-xs bg-green-500/10 text-green-600 dark:text-green-400 px-2 py-1 rounded font-mono">
                                              {natTranslationText(dRule.translation, t("fields.redirect"))}
                                            </code>
                                          </TableCell>
                                        </>
                                      );
                                    })()}
                                    {selectedType === "static" && (() => {
                                      const stRule = draggedRule as StaticNATRule;
                                      return (
                                        <>
                                          <TableCell>
                                            <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                                              {stRule.destination?.address || "-"}
                                            </code>
                                          </TableCell>
                                          <TableCell>
                                            <code className="text-xs bg-green-500/10 text-green-600 dark:text-green-400 px-2 py-1 rounded font-mono">
                                              {stRule.translation?.address || "-"}
                                            </code>
                                          </TableCell>
                                        </>
                                      );
                                    })()}
                                  </TableRow>
                                );
                              })()}
                            </TableBody>
                          </Table>
                        </div>
                      ) : null}
                    </DragOverlay>
                  </DndContext>
                </div>
              </div>
            )}
          </div>
          </>
          )}
        </SplitPageContent>
      </SplitPage>

      {/* Modals: mounted for writers only, remounted on every open */}
      {hasWrite && capabilities && ruleModal?.type === "source" && (
        <SourceNATModal
          key={modalKey}
          open={ruleModalOpen}
          onOpenChange={setRuleModalOpen}
          existing={ruleModal.rule}
          ruleNumber={nextNATRuleNumber(rulesOf("source"), capabilities.ranges.rule_number)}
          capabilities={capabilities}
          groups={groupsConfig}
          onSuccess={() => void reload()}
          fqdnSupported={fqdnSupported}
        />
      )}
      {hasWrite && capabilities && ruleModal?.type === "destination" && (
        <DestinationNATModal
          key={modalKey}
          open={ruleModalOpen}
          onOpenChange={setRuleModalOpen}
          existing={ruleModal.rule}
          ruleNumber={nextNATRuleNumber(rulesOf("destination"), capabilities.ranges.rule_number)}
          capabilities={capabilities}
          groups={groupsConfig}
          onSuccess={() => void reload()}
          fqdnSupported={fqdnSupported}
        />
      )}
      {hasWrite && capabilities && ruleModal?.type === "static" && (
        <StaticNATModal
          key={modalKey}
          open={ruleModalOpen}
          onOpenChange={setRuleModalOpen}
          existing={ruleModal.rule}
          ruleNumber={nextNATRuleNumber(rulesOf("static"), capabilities.ranges.rule_number)}
          ranges={capabilities.ranges}
          onSuccess={() => void reload()}
        />
      )}
      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </AppLayout>
  );
}

function NATPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.NAT} page={navTitle("NAT")}>
      {({ hasWrite, canRead }) => <NATScreen hasWrite={hasWrite} canReadGroups={canRead(FeatureGroup.FIREWALL_GROUPS)} />}
    </ReadGate>
  );
}

export default function NATPage() {
  return (
    <Suspense>
      <NATPageInner />
    </Suspense>
  );
}
