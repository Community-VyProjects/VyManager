"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight, RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { FirewallRuleForm } from "@/components/firewall/FirewallRuleForm";
import { useFirewallRuleEditor } from "@/components/firewall/use-firewall-rule-editor";
import { caughtMessage } from "@/lib/api-error";
import {
  deleteRuleMoves,
  firewallService,
  type FirewallCapabilitiesResponse,
  type FirewallRule,
  type ReorderRuleItem,
} from "@/lib/api/firewall-family";
import { resolveChainName } from "@/lib/api/firewall-zones";
import type { FirewallZone } from "@/lib/api/types/firewall-zones";

interface ZoneRulePanelProps {
  onOpenChange: (open: boolean) => void;
  /** After a committed save. A delete renumbers the chain: `renumbered` carries the moves for its separators. */
  onSuccess: (renumbered?: { chain: string; moves: ReorderRuleItem[] }) => void;
  /** The rule being edited; null adds one. */
  existing: FirewallRule | null;
  /** The rule a new one copies. */
  cloned: FirewallRule | null;
  /** The pair, when the page already names one. */
  sourceZone?: string;
  destZone?: string;
  chainName?: string;
  zones: FirewallZone[];
  getChainRules: (chainName: string) => FirewallRule[];
  customChains: string[];
  capabilities: FirewallCapabilitiesResponse;
  canEdit: boolean;
}

/** Mount with a new key per opening: the form seeds once. */
export function ZoneRulePanel({
  onOpenChange,
  onSuccess,
  existing,
  cloned,
  sourceZone,
  destZone,
  chainName,
  zones,
  getChainRules,
  customChains,
  capabilities,
  canEdit,
}: ZoneRulePanelProps) {
  const t = useTranslations("firewallZones");
  const tr = useTranslations("firewallRuleModal");
  const tp = useTranslations("firewallPolicies");
  const tc = useTranslations("common");
  const { family } = capabilities;
  const [pickedSource, setPickedSource] = useState(sourceZone ?? "");
  const [pickedDest, setPickedDest] = useState(destZone ?? "");
  const chain = chainName ?? resolveChainName(pickedSource, pickedDest, family, zones);
  const rules = chain ? getChainRules(chain) : [];

  const editor = useFirewallRuleEditor({
    chain: chain ? { name: chain, isCustom: true } : null,
    capabilities,
    rules,
    existing,
    cloned: cloned?.nodes ?? null,
    customChains,
  });
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const busy = editor.saving || deleting;

  const handleSave = async () => {
    if (!(await editor.save())) return;
    onOpenChange(false);
    onSuccess();
  };

  const handleDelete = async () => {
    if (!existing || !chain) return;
    setDeleting(true);
    editor.setError(null);
    try {
      const moves = deleteRuleMoves(rules, existing.rule_number);
      await firewallService(family).reorderRules({ name: chain, isCustom: true }, moves);
      onOpenChange(false);
      onSuccess({ chain, moves });
    } catch (err) {
      editor.setError(caughtMessage(err, tp("deleteRule.failed")));
      setConfirmingDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  const title = existing
    ? t("rulePanel.editTitle", { number: String(existing.rule_number) })
    : cloned
      ? tp("rule.clone", { number: String(cloned.rule_number) })
      : t("rulePanel.newTitle");
  const zoneNames = zones.map((zone) => zone.name);
  const pairFixed = !!sourceZone && !!destZone;

  return (
    <Sheet open onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <SheetContent side="right" aria-describedby={undefined} className="flex w-full flex-col overflow-hidden p-0 sm:max-w-[540px]">
        <div className="shrink-0 space-y-2 border-b bg-background px-6 py-4">
          <SheetHeader>
            <SheetTitle className="text-base">{title}</SheetTitle>
          </SheetHeader>
          <div className="flex items-center gap-2">
            {pairFixed ? (
              <>
                <Badge variant="outline" className="font-mono text-xs">{sourceZone}</Badge>
                <ArrowRight className="h-3 w-3 text-muted-foreground" />
                <Badge variant="outline" className="font-mono text-xs">{destZone}</Badge>
              </>
            ) : (
              <>
                <div className="flex-1">
                  <Label htmlFor="rule-source-zone" className="sr-only">{t("rulePanel.sourceZone")}</Label>
                  <NamedListSelect
                    id="rule-source-zone"
                    value={pickedSource}
                    names={zoneNames}
                    onValueChange={setPickedSource}
                    noneLabel={t("rulePanel.sourceZone")}
                    disabled={busy}
                  />
                </div>
                <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                <div className="flex-1">
                  <Label htmlFor="rule-dest-zone" className="sr-only">{t("rulePanel.destZone")}</Label>
                  <NamedListSelect
                    id="rule-dest-zone"
                    value={pickedDest}
                    names={zoneNames}
                    onValueChange={setPickedDest}
                    noneLabel={t("rulePanel.destZone")}
                    disabled={busy}
                  />
                </div>
              </>
            )}
          </div>
          <p className="font-mono text-xs text-muted-foreground">{chain ?? t("rulePanel.noChain")}</p>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-4 px-6 py-4">
            <FormErrorLine message={editor.listsError} />
            {chain && (
              <form
                id="zone-rule-form"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  if (canEdit && !busy) void handleSave();
                }}
              >
                <FirewallRuleForm {...editor.form} disabled={busy || !canEdit} narrow />
              </form>
            )}
          </div>
        </ScrollArea>

        <div className="shrink-0 px-6 pb-3 empty:hidden">
          <FormErrorLine message={editor.error} />
        </div>
        <div className="flex shrink-0 items-center gap-2 border-t bg-background px-6 py-3">
          {confirmingDelete && existing ? (
            <>
              <span className="flex-1 text-xs text-destructive">
                {t("rulePanel.deleteConfirm", { number: String(existing.rule_number) })}
              </span>
              <Button variant="outline" size="sm" onClick={() => setConfirmingDelete(false)} disabled={busy}>
                {tc("cancel")}
              </Button>
              <Button variant="destructive" size="sm" onClick={() => void handleDelete()} disabled={busy}>
                {deleting && <RefreshCw className="mr-1 h-3 w-3 animate-spin" />}
                {tc("delete")}
              </Button>
            </>
          ) : (
            <>
              {existing && canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setConfirmingDelete(true)}
                  disabled={busy}
                  aria-label={tp("rule.delete", { number: String(existing.rule_number) })}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
              <Button variant="outline" size="sm" className="ml-auto" onClick={() => onOpenChange(false)} disabled={busy}>
                {canEdit ? tc("cancel") : tc("close")}
              </Button>
              {canEdit && (
                <Button type="submit" form="zone-rule-form" size="sm" disabled={busy || !chain}>
                  {editor.saving && <RefreshCw className="mr-1 h-3 w-3 animate-spin" />}
                  {existing ? tc("saveChanges") : tr("dialog.createRule")}
                </Button>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
