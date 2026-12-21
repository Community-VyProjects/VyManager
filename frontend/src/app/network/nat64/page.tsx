"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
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
  AlertCircle,
  Globe,
  ChevronRight,
  Pencil,
  Trash2,
  Power,
} from "lucide-react";
import {
  nat64Service,
  type NAT64ConfigResponse,
  type NAT64SourceRule,
  type NAT64TranslationPool,
} from "@/lib/api/nat64";
import {
  NAT64_FIRST_POOL,
  NAT64_FIRST_RULE,
  NAT64_NUMBER_RANGE,
  nextNAT64PoolNumber,
  nextNAT64RuleNumber,
} from "@/lib/api/nat64-save-ops";
import { cn } from "@/lib/utils";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { NAT64RuleDialog } from "@/components/network/NAT64RuleDialog";
import { NAT64PoolDialog } from "@/components/network/NAT64PoolDialog";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { answeredMessage } from "@/lib/api-error";

/** What a page confirm was opened for: a rule delete, a pool delete, or a rule enable/disable. */
type ConfirmSubject =
  | { kind: "rule"; rule: number }
  | { kind: "pool"; rule: number; pool: number }
  | { kind: "toggle"; rule: number; disable: boolean };

export default function NAT64Page() {
  const { canRead, canWrite, isLoading: permissionsLoading } = usePermissions();
  const t = useTranslations("nat64");
  const tc = useTranslations("common");
  const [config, setConfig] = useState<NAT64ConfigResponse | null>(null);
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

  const fetchConfig = useCallback(async (refresh: boolean) => {
    try {
      setConfig(await nat64Service.getConfig(refresh));
      setError(null);
    } catch (err) {
      setError(answeredMessage(err, t("page.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  /** Reload after a change or on Refresh; the page stays mounted behind the spinner. */
  const reload = () => {
    setLoading(true);
    return fetchConfig(true);
  };

  useEffect(() => {
    void fetchConfig(false);
  }, [fetchConfig]);

  const rules = config?.source_rules ?? [];
  const hasWriteAccess = canWrite(FeatureGroup.NAT64);
  // The rule on screen comes from the config each render, so a reload shows its new pools.
  const selectedRule = rules.find((r) => r.rule_number === selectedNumber) ?? null;
  const nextRuleNumber = nextNAT64RuleNumber(rules);
  const nextPoolNumber = selectedRule ? nextNAT64PoolNumber(selectedRule) : null;

  const openRuleDialog = (rule: NAT64SourceRule | null) => {
    if (!hasWriteAccess) return;
    setEditingRule(rule);
    setDialogKey((key) => key + 1);
    setRuleDialogOpen(true);
  };

  const openPoolDialog = (pool: NAT64TranslationPool | null) => {
    if (!hasWriteAccess) return;
    setEditingPool(pool);
    setDialogKey((key) => key + 1);
    setPoolDialogOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWriteAccess) return;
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

  // Permission checks
  if (permissionsLoading) {
    return (
      <AppLayout>
        <div className="flex h-full items-center justify-center">
          <LoadingSpinner />
        </div>
      </AppLayout>
    );
  }

  if (!canRead(FeatureGroup.NAT64)) {
    return (
      <AppLayout>
        <div className="flex h-full items-center justify-center">
          <div className="text-center max-w-md">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
            <h2 className="text-xl font-semibold mb-2">{t("page.accessDenied")}</h2>
            <p className="text-muted-foreground">
              {t("page.accessDeniedMessage")}
            </p>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="flex h-full">
        {/* Left Sidebar - Rule List */}
        <div className="w-80 border-r border-border bg-card flex flex-col h-full">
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
            {hasWriteAccess && (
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
            {hasWriteAccess && config && nextRuleNumber === null && (
              <div className="mt-2">
                <FormErrorLine
                  message={t("page.ruleNumbersExhausted", { min: NAT64_FIRST_RULE, max: NAT64_NUMBER_RANGE.max })}
                />
              </div>
            )}
          </div>

          <Separator />

          <ScrollArea className="flex-1 px-3">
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
        </div>

        {/* Right Main Area - Rule Detail */}
        <div className="flex-1 flex flex-col overflow-auto">
          {selectedRule ? (
            <div className="flex-1 flex flex-col">
              {/* Rule Header */}
              <div className="p-6 pb-4 border-b border-border">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <div className="flex items-center gap-3 mb-2">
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
                  {hasWriteAccess && (
                    <div className="flex items-center gap-2">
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
                  {hasWriteAccess && (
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
                {hasWriteAccess && nextPoolNumber === null && (
                  <div className="mb-4">
                    <FormErrorLine
                      message={t("page.poolNumbersExhausted", { min: NAT64_FIRST_POOL, max: NAT64_NUMBER_RANGE.max })}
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
                        {hasWriteAccess && (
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
                            colSpan={hasWriteAccess ? 7 : 6}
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
                            {hasWriteAccess && (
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
        </div>
      </div>

      {/* Dialogs: mounted for writers only, remounted on every open */}
      {hasWriteAccess && (editingRule || nextRuleNumber !== null) && (
        <NAT64RuleDialog
          key={`rule-${dialogKey}`}
          open={ruleDialogOpen}
          onOpenChange={setRuleDialogOpen}
          rule={editingRule}
          nextRuleNumber={nextRuleNumber ?? NAT64_FIRST_RULE}
          onSuccess={() => void reload()}
        />
      )}
      {hasWriteAccess && selectedRule && (editingPool || nextPoolNumber !== null) && (
        <NAT64PoolDialog
          key={`pool-${dialogKey}`}
          open={poolDialogOpen}
          onOpenChange={setPoolDialogOpen}
          ruleNumber={selectedRule.rule_number}
          pool={editingPool}
          nextPoolNumber={nextPoolNumber ?? NAT64_FIRST_POOL}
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
