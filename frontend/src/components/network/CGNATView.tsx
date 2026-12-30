"use client";

import { useState, type ReactNode } from "react";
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
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Label } from "@/components/ui/label";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { Plus, Pencil, Trash2, Server, Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import {
  natService,
  type CGNATConfig,
  type CGNATExternalPool,
  type CGNATInternalPool,
  type CGNATRanges,
  type CGNATRule,
} from "@/lib/api/nat";
import {
  poolDeleteProblem,
  ruleDeleteProblem,
  type CGNATPoolKind,
  type CGNATProblem,
} from "@/lib/api/cgnat-save-ops";
import { CGNATExternalPoolDialog } from "./CGNATExternalPoolDialog";
import { CGNATInternalPoolDialog } from "./CGNATInternalPoolDialog";
import { CGNATRuleDialog } from "./CGNATRuleDialog";
import { useLinkedSection } from "@/hooks/useLinkedSection";
import { CGNAT_TABS } from "@/lib/query-tabs";
import { useCgnatProblemText } from "./useCgnatProblemText";

// ==================== Props ====================

interface CGNATViewProps {
  /** Parsed `nat cgnat`: null when the node is absent, undefined before the config loaded. */
  config: CGNATConfig | null | undefined;
  /** Numeric bounds, from capabilities. */
  ranges: CGNATRanges;
  onRefresh: () => void;
  canWrite: boolean;
  loading: boolean;
}

/** Which dialog is open and for which stored object (null creates one). */
type DialogState =
  | { kind: "external"; pool: CGNATExternalPool | null }
  | { kind: "internal"; pool: CGNATInternalPool | null }
  | { kind: "rule"; rule: CGNATRule | null };

const NO_CGNAT: CGNATConfig = { log_allocation: false, external_pools: [], internal_pools: [], rules: [] };

// ==================== Component ====================

export function CGNATView({ config, ranges, onRefresh, canWrite, loading }: CGNATViewProps) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const problemText = useCgnatProblemText();
  const [activeTab, setActiveTab] = useLinkedSection(CGNAT_TABS, { of: { type: "cgnat" } });

  // The subject stays set after close, so a dialog does not change while it animates out.
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  // Bumped on every open so the dialog remounts and seeds its fields from the subject.
  const [dialogKey, setDialogKey] = useState(0);
  const [confirmAction, setConfirmAction] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const current = config ?? NO_CGNAT;
  const { external_pools: externalPools, internal_pools: internalPools, rules } = current;
  const logAllocation = current.log_allocation;
  // Write controls wait for the config and for the reload after a save.
  const writable = canWrite && !loading && config !== undefined;

  // ==================== Helpers ====================

  const openDialog = (next: DialogState) => {
    setDialog(next);
    setDialogKey((key) => key + 1);
    setDialogOpen(true);
  };

  const confirm = (action: PageConfirmAction) => {
    setConfirmAction(action);
    setConfirmOpen(true);
  };

  /** A save check the dialog shows instead of sending a commit the lab rejects. */
  const refuse = (problem: CGNATProblem): never => {
    throw new Error(problemText(problem));
  };

  const strong = (chunks: ReactNode) => <span className="font-semibold text-foreground">{chunks}</span>;

  const confirmDelete = (name: string, run: () => Promise<unknown>) =>
    confirm({
      title: t("cgnat.confirmDeletion"),
      description: t.rich("cgnat.deleteConfirm", { name, strong }),
      confirmLabel: tc("delete"),
      failedMessage: tc("operationFailed"),
      destructive: true,
      run,
      onSuccess: onRefresh,
    });

  const deletePool = (kind: CGNATPoolKind, name: string) =>
    confirmDelete(name, async () => {
      const problem = poolDeleteProblem(current, kind, name);
      if (problem) refuse(problem);
      await natService.deleteCGNATPool(kind, name);
    });

  const deleteRule = (rule: CGNATRule) =>
    confirmDelete(t("cgnat.ruleName", { number: String(rule.rule_number) }), async () => {
      const problem = ruleDeleteProblem(current, rule.rule_number);
      if (problem) refuse(problem);
      await natService.deleteAndCompactCGNATRules(rule.rule_number);
    });

  const toggleLogAllocation = (enable: boolean) =>
    confirm({
      title: enable ? t("cgnat.logAllocationOnTitle") : t("cgnat.logAllocationOffTitle"),
      description: enable ? t("cgnat.logAllocationOnConfirm") : t("cgnat.logAllocationOffConfirm"),
      confirmLabel: tc("apply"),
      failedMessage: tc("operationFailed"),
      run: () => natService.setCGNATLogAllocation(logAllocation, enable),
      onSuccess: onRefresh,
    });

  const removeCGNAT = () =>
    confirm({
      title: t("cgnat.removeCgnatTitle"),
      description: t("cgnat.removeCgnatConfirm"),
      confirmLabel: t("cgnat.removeCgnat"),
      failedMessage: tc("operationFailed"),
      destructive: true,
      run: () => natService.removeCGNAT(),
      onSuccess: onRefresh,
    });

  const rowActions = (editLabel: string, deleteLabel: string, onEdit: () => void, onDelete: () => void) =>
    canWrite && (
      <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={editLabel} disabled={!writable} onClick={onEdit}>
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
          aria-label={deleteLabel}
          disabled={!writable}
          onClick={onDelete}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    );

  // ==================== Render ====================

  return (
    <div className="space-y-4">
      {/* Header: Tabs + Log Allocation + Remove CGNAT */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
          <button
            onClick={() => setActiveTab("pools")}
            className={cn(
              "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "pools"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Server className="h-4 w-4" />
            {t("cgnat.pools")}
          </button>
          <button
            onClick={() => setActiveTab("rules")}
            className={cn(
              "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "rules"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Layers className="h-4 w-4" />
            {t("cgnat.rules")}
          </button>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <Checkbox
              id="cgnat-log-allocation"
              checked={logAllocation}
              onCheckedChange={(checked) => toggleLogAllocation(checked === true)}
              disabled={!writable}
            />
            <Label
              htmlFor="cgnat-log-allocation"
              className="text-sm font-medium cursor-pointer select-none"
            >
              {t("cgnat.logAllocation")}
            </Label>
          </div>
          {canWrite && config && (
            <Button variant="destructive" size="sm" onClick={removeCGNAT} disabled={!writable}>
              <Trash2 className="h-4 w-4 mr-1" />
              {t("cgnat.removeCgnat")}
            </Button>
          )}
        </div>
      </div>

      {/* Pools Tab */}
      {activeTab === "pools" && (
        <div className="space-y-6">
          {/* External Pools */}
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-semibold">{t("cgnat.externalPools")}</h3>
                {canWrite && (
                  <Button size="sm" onClick={() => openDialog({ kind: "external", pool: null })} disabled={!writable}>
                    <Plus className="h-4 w-4 mr-1" />
                    {t("cgnat.addPool")}
                  </Button>
                )}
              </div>
              <ScrollArea className={externalPools.length > 5 ? "h-[320px]" : undefined}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("cgnat.ipRanges")}</TableHead>
                      <TableHead>{t("cgnat.portRange")}</TableHead>
                      <TableHead>{t("cgnat.perUserPortLimit")}</TableHead>
                      <TableHead className="w-[80px]" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {externalPools.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                          {t("cgnat.noExternalPools")}
                        </TableCell>
                      </TableRow>
                    ) : (
                      externalPools.map((pool) => (
                        <TableRow key={pool.name} className="group">
                          <TableCell className="font-medium">{pool.name}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {pool.ranges.map((r) => (
                                <Badge key={r.range} variant="outline" className="font-mono text-xs">
                                  {r.range}
                                  {r.seq && (
                                    <span className="text-muted-foreground ml-1">
                                      {t("cgnat.seq")} {r.seq}
                                    </span>
                                  )}
                                </Badge>
                              ))}
                              {pool.ranges.length === 0 && (
                                <span className="text-muted-foreground text-sm">-</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                              {pool.external_port_range || "-"}
                            </code>
                          </TableCell>
                          <TableCell>
                            <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
                              {pool.per_user_limit_port || "-"}
                            </code>
                          </TableCell>
                          <TableCell>
                            {rowActions(
                              t("cgnat.editPool", { name: pool.name }),
                              t("cgnat.deletePool", { name: pool.name }),
                              () => openDialog({ kind: "external", pool }),
                              () => deletePool("external", pool.name),
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </ScrollArea>
            </CardContent>
          </Card>

          {/* Internal Pools */}
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-semibold">{t("cgnat.internalPools")}</h3>
                {canWrite && (
                  <Button size="sm" onClick={() => openDialog({ kind: "internal", pool: null })} disabled={!writable}>
                    <Plus className="h-4 w-4 mr-1" />
                    {t("cgnat.addPool")}
                  </Button>
                )}
              </div>
              <ScrollArea className={internalPools.length > 5 ? "h-[320px]" : undefined}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("cgnat.ipRanges")}</TableHead>
                      <TableHead className="w-[80px]" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {internalPools.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={3} className="text-center text-muted-foreground py-8">
                          {t("cgnat.noInternalPools")}
                        </TableCell>
                      </TableRow>
                    ) : (
                      internalPools.map((pool) => (
                        <TableRow key={pool.name} className="group">
                          <TableCell className="font-medium">{pool.name}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {pool.ranges.map((r) => (
                                <Badge key={r} variant="outline" className="font-mono text-xs">
                                  {r}
                                </Badge>
                              ))}
                              {pool.ranges.length === 0 && (
                                <span className="text-muted-foreground text-sm">-</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            {rowActions(
                              t("cgnat.editPool", { name: pool.name }),
                              t("cgnat.deletePool", { name: pool.name }),
                              () => openDialog({ kind: "internal", pool }),
                              () => deletePool("internal", pool.name),
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </ScrollArea>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Rules Tab */}
      {activeTab === "rules" && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">{t("cgnat.rulesTitle")}</h3>
              {canWrite && (
                <Button size="sm" onClick={() => openDialog({ kind: "rule", rule: null })} disabled={!writable}>
                  <Plus className="h-4 w-4 mr-1" />
                  {t("page.addRule")}
                </Button>
              )}
            </div>
            <ScrollArea className={rules.length > 8 ? "h-[400px]" : undefined}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[100px]">{t("table.ruleNumber")}</TableHead>
                    <TableHead>{t("cgnat.sourcePool")}</TableHead>
                    <TableHead>{t("cgnat.translationPool")}</TableHead>
                    <TableHead className="w-[80px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rules.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                        {t("cgnat.noRules")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    rules.map((rule) => (
                      <TableRow key={rule.rule_number} className="group">
                        <TableCell className="font-mono font-semibold text-base">
                          {rule.rule_number}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="font-mono text-xs">
                            {rule.source_pool || "-"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="font-mono text-xs bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20">
                            {rule.translation_pool || "-"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {rowActions(
                            t("ruleRow.edit", { number: String(rule.rule_number) }),
                            t("ruleRow.delete", { number: String(rule.rule_number) }),
                            () => openDialog({ kind: "rule", rule }),
                            () => deleteRule(rule),
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </ScrollArea>
          </CardContent>
        </Card>
      )}

      {dialog?.kind === "external" && (
        <CGNATExternalPoolDialog
          key={dialogKey}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          pool={dialog.pool}
          existingNames={externalPools.map((pool) => pool.name)}
          ranges={ranges}
          onSuccess={onRefresh}
        />
      )}
      {dialog?.kind === "internal" && (
        <CGNATInternalPoolDialog
          key={dialogKey}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          pool={dialog.pool}
          existingNames={internalPools.map((pool) => pool.name)}
          onSuccess={onRefresh}
        />
      )}
      {dialog?.kind === "rule" && (
        <CGNATRuleDialog
          key={dialogKey}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          rule={dialog.rule}
          config={current}
          ranges={ranges}
          onSuccess={onRefresh}
        />
      )}

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirmAction} />
    </div>
  );
}
