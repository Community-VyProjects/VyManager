"use client";

import { Suspense, useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoadFailed, PageLoading, PaneLoadFailed, PaneLoading } from "@/components/layout/PageStates";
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
import {
  Plus,
  Search,
  RefreshCw,
  AlertCircle,
  ArrowRightLeft,
  ArrowLeftRight,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  nat66Service,
  type NAT66ConfigResponse,
  type NAT66Capabilities,
  type NAT66SourceRule,
  type NAT66DestinationRule,
  type NAT66RuleMatch,
} from "@/lib/api/nat66";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from "@/components/ui/tooltip";
import { NAT66RuleDialog } from "@/components/network/NAT66RuleDialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { FeatureGroup } from "@/lib/api/user-management";
import { answeredMessage } from "@/lib/api-error";
import { readPickLists } from "@/lib/pick-lists";
import { usePickListText } from "@/hooks/usePickLists";
import { NAT66_FIRST_RULE, nextNAT66RuleNumber, type NAT66RuleType } from "@/lib/api/nat66-save-ops";
import { Loads } from "@/lib/overlapping-reads";
import { useLinkedSection } from "@/hooks/useLinkedSection";
import { NAT66_TYPES } from "@/lib/query-tabs";
import { useSectionFilter } from "@/hooks/useSectionFilter";

/** The rule the dialog edits (null for a new one), and the list it belongs to: a link can switch the list under it. */
interface RuleSubject {
  type: NAT66RuleType;
  rule: NAT66SourceRule | NAT66DestinationRule | null;
}

/** The rule a page confirm deletes. */
interface ConfirmSubject {
  type: NAT66RuleType;
  number: number;
}

function NAT66Screen({ hasWrite, canReadGroups }: { hasWrite: boolean; canReadGroups: boolean }) {
  const t = useTranslations("nat66");
  const tc = useTranslations("common");
  const [selectedType, setSelectedType] = useLinkedSection(NAT66_TYPES, { param: "type" });
  const [config, setConfig] = useState<NAT66ConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<NAT66Capabilities | null>(null);
  const [groupsConfig, setGroupsConfig] = useState<GroupsConfigResponse | null>(null);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useSectionFilter(selectedType);

  // Rule dialog: the subject stays after close, the key remounts the dialog on every open.
  const [ruleDialogOpen, setRuleDialogOpen] = useState(false);
  const [ruleSubject, setRuleSubject] = useState<RuleSubject>({ type: "source", rule: null });
  const [dialogKey, setDialogKey] = useState(0);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const pickListText = usePickListText();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [loads] = useState(() => new Loads());
  const fetchConfig = useCallback(async (refresh: boolean) => {
    const overtaken = loads.begin();
    try {
      // Capabilities come with every (re)load so a failed first read is retried too.
      const [data, caps] = await Promise.all([
        nat66Service.getConfig(refresh),
        nat66Service.getCapabilities(),
      ]);
      if (overtaken()) return;
      setConfig(data);
      setCapabilities(caps);
      setError(null);
    } catch (err) {
      if (!overtaken()) setError(answeredMessage(err, t("page.loadFailed")));
    } finally {
      if (!overtaken()) setLoading(false);
    }
    // Without firewall-group read access the group pickers list no names (stored values still show).
    if (!canReadGroups) return;
    const { lists, errors } = await readPickLists(["firewallGroups"], pickListText);
    if (overtaken()) return;
    // A failed re-read keeps the groups on screen.
    if (lists.firewallGroups) setGroupsConfig(lists.firewallGroups);
    setGroupsError(errors.join("\n") || null);
  }, [t, canReadGroups, pickListText, loads]);

  /** Reload after a change or on Refresh; the page stays mounted behind the spinner. */
  const reload = () => {
    setLoading(true);
    return fetchConfig(true);
  };

  useEffect(() => {
    void fetchConfig(false);
  }, [fetchConfig]);

  const sourceRules = config?.source_rules ?? [];
  const destinationRules = config?.destination_rules ?? [];
  const groupsSupported = capabilities?.features?.groups?.supported ?? false;
  const rulesOf = (type: NAT66RuleType): (NAT66SourceRule | NAT66DestinationRule)[] =>
    type === "source" ? sourceRules : destinationRules;

  const currentRules = rulesOf(selectedType);

  const ruleRange = capabilities?.ranges.rule_number;
  const nextNumber = (type: NAT66RuleType) => (ruleRange ? nextNAT66RuleNumber(rulesOf(type), ruleRange) : null);
  const numbersTaken = nextNumber(selectedType) === null;

  const openRuleDialog = (rule: NAT66SourceRule | NAT66DestinationRule | null) => {
    if (!hasWrite) return;
    setRuleSubject({ type: selectedType, rule });
    setDialogKey((key) => key + 1);
    setRuleDialogOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  /** The delete the confirm runs, built each render from the rules on screen. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const rule = rulesOf(subject.type).find((r) => r.rule_number === subject.number);
    const number = String(subject.number);
    return {
      title: t("deleteDialog.title", { type: subject.type, number }),
      description: rule?.description
        ? t("deleteDialog.messageWithDescription", { number, description: rule.description })
        : t("deleteDialog.message", { number }),
      confirmLabel: tc("delete"),
      failedMessage: tc("deleteFailed"),
      destructive: true,
      // Delete and renumber the rest from 100 in one commit.
      run: () => nat66Service.deleteAndCompactRules(subject.type, subject.number),
      onSuccess: () => void reload(),
    };
  };

  // The page stays mounted across a reload: one that drops the subject closes the confirm.
  const subjectPresent =
    confirmSubject !== null && rulesOf(confirmSubject.type).some((r) => r.rule_number === confirmSubject.number);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // Filter rules
  const filteredRules = currentRules.filter((rule) => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();

    if (selectedType === "source") {
      const r = rule as NAT66SourceRule;
      return (
        r.rule_number.toString().includes(query) ||
        r.description?.toLowerCase().includes(query) ||
        r.protocol?.toLowerCase().includes(query) ||
        r.outbound_interface?.toLowerCase().includes(query) ||
        r.source?.prefix?.toLowerCase().includes(query) ||
        r.destination?.prefix?.toLowerCase().includes(query) ||
        r.translation?.address?.toLowerCase().includes(query)
      );
    } else {
      const r = rule as NAT66DestinationRule;
      return (
        r.rule_number.toString().includes(query) ||
        r.description?.toLowerCase().includes(query) ||
        r.protocol?.toLowerCase().includes(query) ||
        r.inbound_interface?.toLowerCase().includes(query) ||
        r.source?.address?.toLowerCase().includes(query) ||
        r.destination?.address?.toLowerCase().includes(query) ||
        r.translation?.address?.toLowerCase().includes(query)
      );
    }
  });


  // Look up firewall group members by name and type prefix
  const getGroupMembers = (groupName: string, groupType: "net" | "addr" | "port" | "mac" | "domain"): string[] => {
    if (!groupsConfig) return [];
    const typeToField: Record<string, keyof GroupsConfigResponse> = {
      net: "ipv6_network_groups",
      addr: "ipv6_address_groups",
      port: "port_groups",
      mac: "mac_groups",
      domain: "domain_groups",
    };
    const field = typeToField[groupType];
    if (!field) return [];
    const groups = groupsConfig[field];
    if (!Array.isArray(groups)) return [];
    const group = groups.find((g: { name: string; members: string[] }) => g.name === groupName);
    return group?.members ?? [];
  };

  const GroupBadgeWithTooltip = ({ label, groupName, groupType }: { label: string; groupName: string; groupType: "net" | "addr" | "port" | "mac" | "domain" }) => {
    const members = getGroupMembers(groupName, groupType);
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant="outline" className="text-xs h-5 cursor-help">
            {tc("inlineLabel", { label })} {groupName}
          </Badge>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs">
          <div className="text-xs">
            <p className="font-semibold mb-1">{groupName}</p>
            {members.length > 0 ? (
              <ul className="space-y-0.5">
                {members.map((m, i) => (
                  <li key={i} className="font-mono">{m}</li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground whitespace-pre-wrap">
                {groupsError ?? t("page.noMembers")}
              </p>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    );
  };

  // Address, network, MAC and domain group badges of one rule side
  const renderAddressGroups = (side: NAT66RuleMatch | null | undefined) => {
    const group = side?.group;
    if (!groupsSupported || !group) return null;
    if (!group.network_group && !group.address_group && !group.mac_group && !group.domain_group) return null;
    return (
      <div className="flex flex-wrap gap-1 mt-1">
        {group.network_group && (
          <GroupBadgeWithTooltip label={t("page.groupLabels.net")} groupName={group.network_group} groupType="net" />
        )}
        {group.address_group && (
          <GroupBadgeWithTooltip label={t("page.groupLabels.addr")} groupName={group.address_group} groupType="addr" />
        )}
        {group.mac_group && (
          <GroupBadgeWithTooltip label={t("page.groupLabels.mac")} groupName={group.mac_group} groupType="mac" />
        )}
        {group.domain_group && (
          <GroupBadgeWithTooltip label={t("page.groupLabels.domain")} groupName={group.domain_group} groupType="domain" />
        )}
      </div>
    );
  };

  // Port and port group of one rule side
  const renderPort = (side: NAT66RuleMatch | null | undefined) => {
    const portGroup = groupsSupported ? side?.group?.port_group : null;
    if (!side?.port && !portGroup) {
      return <span className="text-xs text-muted-foreground">-</span>;
    }
    return (
      <div className="flex flex-wrap gap-1">
        {side?.port && (
          <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
            {side.port}
          </code>
        )}
        {portGroup && (
          <GroupBadgeWithTooltip label={tc("shown.port")} groupName={portGroup} groupType="port" />
        )}
      </div>
    );
  };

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
      <div className="flex-1 flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-start justify-between mb-4">
            <div className="flex-1">
              <h1 className="text-2xl font-bold text-foreground">NAT66</h1>
              <p className="text-sm text-muted-foreground mt-1">
                {t("page.subtitle")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void reload()}
                disabled={loading}
                className="gap-2"
              >
                <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
                {tc("refresh")}
              </Button>
              {hasWrite && (
                <Button
                  size="sm"
                  className="gap-2"
                  disabled={loading || numbersTaken}
                  onClick={() => openRuleDialog(null)}
                >
                  <Plus className="h-4 w-4" />
                  {t("page.addRule")}
                </Button>
              )}
            </div>
          </div>

          {/* Tabs */}
          <div className="flex items-center gap-1 mb-4">
            <button
              onClick={() => setSelectedType("source")}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
                selectedType === "source"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <ArrowRightLeft className="h-4 w-4" />
              {t("page.tabSource")}
              <Badge
                variant="outline"
                className={cn(
                  "ml-1 h-5 text-xs",
                  selectedType === "source"
                    ? "bg-primary-foreground/20 text-primary-foreground border-primary-foreground/30"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {sourceRules.length}
              </Badge>
            </button>
            <button
              onClick={() => setSelectedType("destination")}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
                selectedType === "destination"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <ArrowLeftRight className="h-4 w-4" />
              {t("page.tabDestination")}
              <Badge
                variant="outline"
                className={cn(
                  "ml-1 h-5 text-xs",
                  selectedType === "destination"
                    ? "bg-primary-foreground/20 text-primary-foreground border-primary-foreground/30"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {destinationRules.length}
              </Badge>
            </button>
          </div>

          {groupsSupported && groupsError && (
            <div className="mb-4">
              <FormErrorLine message={groupsError} />
            </div>
          )}
          {hasWrite && ruleRange && numbersTaken && (
            <div className="mb-4">
              <FormErrorLine message={t("page.ruleNumbersExhausted", { min: NAT66_FIRST_RULE, max: ruleRange.max })} />
            </div>
          )}

          {/* Search */}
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

        {/* Table */}
        <div className="flex-1 overflow-auto">
          {loading ? (
            <PaneLoading />
          ) : error ? (
            <PaneLoadFailed message={error} onRetry={() => void reload()} />
          ) : (
            <div className="p-6 pt-4">
              <TooltipProvider delayDuration={200}>
              <div className="rounded-lg border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-[80px]">{t("page.ruleNumber")}</TableHead>
                      <TableHead className="w-[200px]">{tc("description")}</TableHead>
                      <TableHead>
                        {selectedType === "source" ? t("page.sourcePrefix") : tc("sourceAddress")}
                      </TableHead>
                      <TableHead className="w-[90px]">{t("page.srcPort")}</TableHead>
                      <TableHead>
                        {selectedType === "source" ? t("page.destPrefix") : t("page.destAddress")}
                      </TableHead>
                      <TableHead className="w-[90px]">{t("page.destPort")}</TableHead>
                      <TableHead>{t("page.translation")}</TableHead>
                      <TableHead className="w-[140px]">
                        {selectedType === "source" ? t("page.outboundIface") : t("page.inboundIface")}
                      </TableHead>
                      <TableHead className="w-[90px]">{t("page.protocol")}</TableHead>
                      <TableHead className="w-[140px]">{tc("status")}</TableHead>
                      <TableHead className="w-[100px] text-right">{tc("actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRules.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={11} className="h-32">
                          <div className="flex flex-col items-center justify-center text-center">
                            <AlertCircle className="h-8 w-8 text-muted-foreground mb-2" />
                            <p className="text-sm font-medium text-foreground">
                              {searchQuery
                                ? t("page.noMatchingRules")
                                : t("page.noRules", { type: selectedType })}
                            </p>
                            <p className="text-xs text-muted-foreground mt-1">
                              {searchQuery
                                ? t("page.tryAdjustingSearch")
                                : t("page.addRuleToStart")}
                            </p>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredRules.map((rule) => {
                        const isMasquerade =
                          selectedType === "source" &&
                          rule.translation?.address === "masquerade";

                        let sourceDisplay: string;
                        let destDisplay: string;
                        let ifaceDisplay: string;

                        if (selectedType === "source") {
                          const r = rule as NAT66SourceRule;
                          sourceDisplay = r.source?.prefix || tc("shown.any");
                          destDisplay = r.destination?.prefix || tc("shown.any");
                          ifaceDisplay = r.outbound_interface || "-";
                        } else {
                          const r = rule as NAT66DestinationRule;
                          sourceDisplay = r.source?.address || tc("shown.any");
                          destDisplay = r.destination?.address || tc("shown.any");
                          ifaceDisplay = r.inbound_interface || "-";
                        }

                        return (
                          <TableRow key={rule.rule_number} className="group">
                            <TableCell className="font-mono font-semibold">
                              {rule.rule_number}
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground max-w-[200px] truncate">
                              {rule.description || "-"}
                            </TableCell>
                            <TableCell>
                              <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                                {sourceDisplay}
                              </code>
                              {renderAddressGroups(rule.source)}
                            </TableCell>
                            <TableCell>{renderPort(rule.source)}</TableCell>
                            <TableCell>
                              <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                                {destDisplay}
                              </code>
                              {renderAddressGroups(rule.destination)}
                            </TableCell>
                            <TableCell>{renderPort(rule.destination)}</TableCell>
                            <TableCell>
                              {isMasquerade ? (
                                <Badge
                                  variant="outline"
                                  className="bg-blue-500/10 text-blue-500 border-blue-500/20"
                                >
                                  {tc("shown.masquerade")}
                                </Badge>
                              ) : (
                                <div>
                                  <code className="text-xs bg-green-500/10 text-green-600 dark:text-green-400 px-2 py-1 rounded font-mono">
                                    {rule.translation?.address || "-"}
                                  </code>
                                  {rule.translation?.port && (
                                    <span className="text-xs text-muted-foreground ml-1">
                                      :{rule.translation.port}
                                    </span>
                                  )}
                                </div>
                              )}
                            </TableCell>
                            <TableCell>
                              <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                                {ifaceDisplay}
                              </code>
                            </TableCell>
                            <TableCell>
                              <span className="text-sm font-medium uppercase">
                                {rule.protocol || tc("shown.all")}
                              </span>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {rule.disable ? (
                                  <Badge
                                    variant="outline"
                                    className="bg-gray-500/10 text-gray-500 border-gray-500/20"
                                  >
                                    {tc("disabled")}
                                  </Badge>
                                ) : (
                                  <Badge
                                    variant="outline"
                                    className="bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20"
                                  >
                                    {tc("enabled")}
                                  </Badge>
                                )}
                                {rule.exclude && (
                                  <Badge
                                    variant="outline"
                                    className="bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20"
                                  >
                                    {t("page.exclude")}
                                  </Badge>
                                )}
                                {rule.log && (
                                  <Badge
                                    variant="outline"
                                    className="bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
                                  >
                                    {t("page.log")}
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              {hasWrite && (
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("page.editRule", { number: String(rule.rule_number) })}
                                    disabled={loading}
                                    onClick={() => openRuleDialog(rule)}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                    aria-label={t("page.deleteRule", { number: String(rule.rule_number) })}
                                    disabled={loading}
                                    onClick={() => openConfirm({ type: selectedType, number: rule.rule_number })}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
              </TooltipProvider>
            </div>
          )}
        </div>
      </div>

      {/* Rule Dialog: mounted for writers only, remounted on every open */}
      {hasWrite && capabilities && (
        <NAT66RuleDialog
          key={dialogKey}
          open={ruleDialogOpen}
          onOpenChange={setRuleDialogOpen}
          ruleType={ruleSubject.type}
          editingRule={ruleSubject.rule}
          capabilities={capabilities}
          groupsConfig={groupsConfig}
          nextRuleNumber={nextNumber(ruleSubject.type)}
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

function NAT66PageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.NAT66} page={navTitle("NAT66")}>
      {({ hasWrite, canRead }) => <NAT66Screen hasWrite={hasWrite} canReadGroups={canRead(FeatureGroup.FIREWALL_GROUPS)} />}
    </ReadGate>
  );
}

export default function NAT66Page() {
  return (
    <Suspense>
      <NAT66PageInner />
    </Suspense>
  );
}
