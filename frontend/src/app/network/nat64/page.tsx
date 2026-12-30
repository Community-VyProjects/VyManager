"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { Card, CardContent } from "@/components/ui/card";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Plus,
  RefreshCw,
  Globe,
  ChevronRight,
  Pencil,
  Trash2,
  Power,
} from "lucide-react";
import {
  nat64Service,
  type NAT64Capabilities,
  type NAT64ConfigResponse,
  type NAT64SourceRule,
  type NAT64TranslationPool,
} from "@/lib/api/nat64";
import {
  NAT64_FIRST_POOL,
  NAT64_FIRST_RULE,
  nextNAT64PoolNumber,
  nextNAT64RuleNumber,
} from "@/lib/api/nat64-save-ops";
import { cn } from "@/lib/utils";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { NAT64RuleDialog } from "@/components/network/NAT64RuleDialog";
import { NAT64PoolDialog } from "@/components/network/NAT64PoolDialog";
import { FeatureGroup } from "@/lib/api/user-management";
import { answeredMessage } from "@/lib/api-error";
import { Loads } from "@/lib/overlapping-reads";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

/** What a page confirm was opened for: a rule delete, a pool delete, or a rule enable/disable. */
type ConfirmSubject =
  | { kind: "rule"; rule: number }
  | { kind: "pool"; rule: number; pool: number }
  | { kind: "toggle"; rule: number; disable: boolean };

function NAT64Screen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("nat64");
  const tc = useTranslations("common");
  const [config, setConfig] = useState<NAT64ConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<NAT64Capabilities | null>(null);
  const [selectedNumber, setSelectedNumber] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Dialogs: the subject stays after close, the key remounts the dialog on every open.
  const [ruleDialogOpen, setRuleDialogOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<NAT64SourceRule | null>(null);
  const [poolDialogOpen, setPoolDialogOpen] = useState(false);
  const [editingPool, setEditingPool] = useState<NAT64TranslationPool | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [loads] = useState(() => new Loads());
  const fetchConfig = useCallback(async (refresh: boolean) => {
    const overtaken = loads.begin();
    try {
      const [data, caps] = await Promise.all([
        nat64Service.getConfig(refresh),
        nat64Service.getCapabilities(),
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
  }, [t, loads]);

  /** Reload after a change or on Refresh; the page stays mounted behind the spinner. */
  const reload = () => {
    setLoading(true);
    return fetchConfig(true);
  };

  useEffect(() => {
    void fetchConfig(false);
  }, [fetchConfig]);

  const rules = config?.source_rules ?? [];
  // The rule on screen comes from the config each render, so a reload shows its new pools.
  const selectedRule = rules.find((r) => r.rule_number === selectedNumber) ?? null;
  const ranges = capabilities?.ranges;
  const nextRuleNumber = ranges ? nextNAT64RuleNumber(rules, ranges.rule_number) : null;
  const nextPoolNumber = ranges && selectedRule ? nextNAT64PoolNumber(selectedRule, ranges.pool_number) : null;

  const openRuleDialog = (rule: NAT64SourceRule | null) => {
    if (!hasWrite) return;
    setEditingRule(rule);
    setDialogKey((key) => key + 1);
    setRuleDialogOpen(true);
  };

  const openPoolDialog = (pool: NAT64TranslationPool | null) => {
    if (!hasWrite) return;
    setEditingPool(pool);
    setDialogKey((key) => key + 1);
    setPoolDialogOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  /** The change the confirm runs, built each render from the config on screen. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const rule = rules.find((r) => r.rule_number === subject.rule);
    const number = String(subject.rule);
    if (subject.kind === "toggle") {
      return {
        title: subject.disable ? t("toggleDialog.disableTitle", { number }) : t("toggleDialog.enableTitle", { number }),
        description: subject.disable ? t("toggleDialog.disableMessage", { number }) : t("toggleDialog.enableMessage", { number }),
        confirmLabel: subject.disable ? t("page.disable") : t("page.enable"),
        failedMessage: t("page.toggleFailed"),
        run: () => nat64Service.toggleRuleDisable(subject.rule, !subject.disable),
        onSuccess: () => void reload(),
      };
    }
    if (subject.kind === "pool") {
      return {
        title: t("deleteDialog.poolTitle", { number: String(subject.pool) }),
        description: t("deleteDialog.poolMessage", { pool: String(subject.pool), rule: number }),
        confirmLabel: tc("delete"),
        failedMessage: tc("deleteFailed"),
        destructive: true,
        run: () => nat64Service.deletePool(subject.rule, subject.pool),
        onSuccess: () => void reload(),
      };
    }
    return {
      title: t("deleteDialog.ruleTitle", { number }),
      description: t("deleteDialog.ruleMessage", { rule: number, pools: rule?.translation_pools.length ?? 0 }),
      confirmLabel: tc("delete"),
      failedMessage: tc("deleteFailed"),
      destructive: true,
      // Delete and renumber the rest from 100 in one commit.
      run: () => nat64Service.deleteAndCompactRules(subject.rule),
      // Renumbering moves another rule into the deleted number: show none rather than that one.
      onSuccess: () => {
        setSelectedNumber(null);
        void reload();
      },
    };
  };

  // The page stays mounted across a reload: one that drops the subject (or applies the toggle) closes the confirm.
  const confirmRule = confirmSubject && rules.find((r) => r.rule_number === confirmSubject.rule);
  const subjectPresent =
    !!confirmRule &&
    (confirmSubject?.kind !== "pool" || confirmRule.translation_pools.some((p) => p.pool_number === confirmSubject.pool)) &&
    (confirmSubject?.kind !== "toggle" || confirmRule.disable !== confirmSubject.disable);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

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
        {/* Left Sidebar - Rule List */}
        <SplitPageSide className="w-80 bg-card">
          <div className="p-6 pb-4">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-semibold text-foreground">NAT64</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {t("page.ruleCount", { count: rules.length })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => void reload()}
                  disabled={loading}
                  className="h-8 w-8"
                >
                  <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
                </Button>
              </div>
            </div>
            {hasWrite && (
              <Button
                className="w-full gap-2"
                size="sm"
                onClick={() => openRuleDialog(null)}
                disabled={loading || nextRuleNumber === null}
              >
                <Plus className="h-4 w-4" />
                {t("page.addRule")}
              </Button>
            )}
            {hasWrite && ranges && nextRuleNumber === null && (
              <div className="mt-2">
                <FormErrorLine
                  message={t("page.ruleNumbersExhausted", { min: NAT64_FIRST_RULE, max: ranges.rule_number.max })}
                />
              </div>
            )}
          </div>

          <Separator />

          <ScrollArea className="flex-1 px-3 min-h-0">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <LoadingSpinner message="" size="sm" />
              </div>
            ) : error ? (
              <div className="p-4">
                <FormErrorLine message={error} />
              </div>
            ) : rules.length === 0 ? (
              <div className="p-6 text-center text-muted-foreground text-sm">
                {t("page.noRulesSidebar")}
              </div>
            ) : (
              <div className="space-y-1 py-3">
                {rules.map((rule) => (
                  <button
                    key={rule.rule_number}
                    onClick={() => setSelectedNumber(rule.rule_number)}
                    className={cn(
                      "w-full text-left rounded-lg px-3 py-3 transition-all",
                      selectedRule?.rule_number === rule.rule_number
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={cn(
                          "mt-0.5 rounded-md p-1.5",
                          selectedRule?.rule_number === rule.rule_number
                            ? "bg-primary/10"
                            : "bg-muted"
                        )}
                      >
                        <Globe
                          className={cn(
                            "h-4 w-4",
                            selectedRule?.rule_number === rule.rule_number
                              ? "text-primary"
                              : "text-muted-foreground"
                          )}
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-medium text-sm">
                            {t("page.ruleTitle", { number: String(rule.rule_number) })}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {rule.disable && (
                              <Badge
                                variant="outline"
                                className="text-xs h-5 bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20"
                              >
                                {tc("disabled")}
                              </Badge>
                            )}
                            {selectedRule?.rule_number === rule.rule_number && (
                              <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                            )}
                          </div>
                        </div>
                        <div className="flex flex-col gap-1">
                          {rule.description && (
                            <span className="text-xs text-muted-foreground truncate block">
                              {rule.description}
                            </span>
                          )}
                          <span className="text-xs text-muted-foreground">
                            {t("page.poolCount", { count: rule.translation_pools.length })}
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </ScrollArea>
        </SplitPageSide>

        {/* Right Main Area - Rule Detail */}
        <SplitPageContent className="flex flex-col overflow-auto">
          {selectedRule ? (
            <div className="flex-1 flex flex-col">
              {/* Rule Header */}
              <div className="p-6 pb-4 border-b border-border">
                <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                  <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
                    <div className="flex flex-wrap items-center gap-3 mb-2">
                      <h1 className="text-2xl font-bold text-foreground">
                        {t("page.ruleTitle", { number: String(selectedRule.rule_number) })}
                      </h1>
                      {selectedRule.disable && (
                        <Badge
                          variant="outline"
                          className="bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20"
                        >
                          {tc("disabled")}
                        </Badge>
                      )}
                    </div>
                    {selectedRule.description && (
                      <p className="text-sm text-muted-foreground">
                        {selectedRule.description}
                      </p>
                    )}
                  </div>
                  {hasWrite && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-2"
                        disabled={loading}
                        onClick={() =>
                          openConfirm({ kind: "toggle", rule: selectedRule.rule_number, disable: !selectedRule.disable })
                        }
                      >
                        <Power className="h-4 w-4" />
                        {selectedRule.disable ? t("page.enable") : t("page.disable")}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-2"
                        disabled={loading}
                        onClick={() => openRuleDialog(selectedRule)}
                      >
                        <Pencil className="h-4 w-4" />
                        {tc("edit")}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-2 text-destructive hover:text-destructive hover:bg-destructive/10"
                        disabled={loading}
                        onClick={() => openConfirm({ kind: "rule", rule: selectedRule.rule_number })}
                      >
                        <Trash2 className="h-4 w-4" />
                        {tc("delete")}
                      </Button>
                    </div>
                  )}
                </div>

                {/* Rule Info Cards */}
                <div className="grid grid-cols-3 gap-4">
                  <Card>
                    <CardContent className="pt-6">
                      <p className="text-xs text-muted-foreground mb-1">{t("page.sourcePrefix")}</p>
                      <code className="text-sm font-mono bg-muted/50 px-2 py-1 rounded">
                        {selectedRule.source_prefix || tc("notSet")}
                      </code>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-6">
                      <p className="text-xs text-muted-foreground mb-1">{t("page.matchMark")}</p>
                      <code className="text-sm font-mono bg-muted/50 px-2 py-1 rounded">
                        {selectedRule.match_mark || tc("shown.none")}
                      </code>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-6">
                      <p className="text-xs text-muted-foreground mb-1">
                        {t("page.translationPools")}
                      </p>
                      <p className="text-2xl font-bold">
                        {selectedRule.translation_pools.length}
                      </p>
                    </CardContent>
                  </Card>
                </div>
              </div>

              {/* Translation Pools Table */}
              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-base font-semibold">{t("page.translationPools")}</h3>
                  {hasWrite && (
                    <Button
                      size="sm"
                      onClick={() => openPoolDialog(null)}
                      disabled={loading || nextPoolNumber === null}
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      {t("page.addPool")}
                    </Button>
                  )}
                </div>
                {hasWrite && ranges && nextPoolNumber === null && (
                  <div className="mb-4">
                    <FormErrorLine
                      message={t("page.poolNumbersExhausted", { min: NAT64_FIRST_POOL, max: ranges.pool_number.max })}
                    />
                  </div>
                )}
                <div className="rounded-lg border border-border bg-card">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[80px]">{t("page.poolNumber")}</TableHead>
                        <TableHead>{t("page.address")}</TableHead>
                        <TableHead>{tc("port")}</TableHead>
                        <TableHead>{t("page.protocol")}</TableHead>
                        <TableHead>{tc("description")}</TableHead>
                        <TableHead className="w-[100px]">{tc("status")}</TableHead>
                        {hasWrite && (
                          <TableHead className="w-[100px]">
                            <span className="sr-only">{tc("actions")}</span>
                          </TableHead>
                        )}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selectedRule.translation_pools.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={hasWrite ? 7 : 6}
                            className="text-center text-muted-foreground py-8"
                          >
                            {t("page.noPools")}
                          </TableCell>
                        </TableRow>
                      ) : (
                        selectedRule.translation_pools.map((pool) => (
                          <TableRow key={pool.pool_number} className="group">
                            <TableCell className="font-mono font-semibold">
                              {pool.pool_number}
                            </TableCell>
                            <TableCell>
                              <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                                {pool.address || "-"}
                              </code>
                            </TableCell>
                            <TableCell>
                              <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                                {pool.port || "-"}
                              </code>
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1">
                                {pool.protocol?.tcp && (
                                  <Badge variant="outline" className="text-xs">
                                    TCP
                                  </Badge>
                                )}
                                {pool.protocol?.udp && (
                                  <Badge variant="outline" className="text-xs">
                                    UDP
                                  </Badge>
                                )}
                                {pool.protocol?.icmp && (
                                  <Badge variant="outline" className="text-xs">
                                    ICMP
                                  </Badge>
                                )}
                                {!pool.protocol?.tcp &&
                                  !pool.protocol?.udp &&
                                  !pool.protocol?.icmp && (
                                    <span className="text-muted-foreground text-sm">
                                      {tc("shown.all")}
                                    </span>
                                  )}
                              </div>
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground max-w-[200px] truncate">
                              {pool.description || "-"}
                            </TableCell>
                            <TableCell>
                              {pool.disable ? (
                                <Badge
                                  variant="outline"
                                  className="bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20"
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
                            </TableCell>
                            {hasWrite && (
                              <TableCell>
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={t("page.editPool", { number: String(pool.pool_number) })}
                                    disabled={loading}
                                    onClick={() => openPoolDialog(pool)}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                    aria-label={t("page.deletePool", { number: String(pool.pool_number) })}
                                    disabled={loading}
                                    onClick={() =>
                                      openConfirm({ kind: "pool", rule: selectedRule.rule_number, pool: pool.pool_number })
                                    }
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center max-w-sm">
                <Globe className="h-12 w-12 text-muted-foreground/50 mx-auto mb-4" />
                <h3 className="text-lg font-medium text-foreground mb-2">
                  {t("page.emptyTitle")}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {rules.length === 0
                    ? t("page.emptyNoRules")
                    : t("page.emptySelect")}
                </p>
              </div>
            </div>
          )}
        </SplitPageContent>
      </SplitPage>

      {/* Dialogs: mounted for writers only, remounted on every open */}
      {hasWrite && ranges && (
        <NAT64RuleDialog
          key={`rule-${dialogKey}`}
          open={ruleDialogOpen}
          onOpenChange={setRuleDialogOpen}
          rule={editingRule}
          nextRuleNumber={nextRuleNumber}
          ranges={ranges}
          onSuccess={() => void reload()}
        />
      )}
      {hasWrite && ranges && selectedRule && (
        <NAT64PoolDialog
          key={`pool-${dialogKey}`}
          open={poolDialogOpen}
          onOpenChange={setPoolDialogOpen}
          ruleNumber={selectedRule.rule_number}
          pool={editingPool}
          nextPoolNumber={nextPoolNumber}
          ranges={ranges}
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

export default function NAT64Page() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.NAT64} page={navTitle("NAT64")}>
      {({ hasWrite }) => <NAT64Screen hasWrite={hasWrite} />}
    </ReadGate>
  );
}
