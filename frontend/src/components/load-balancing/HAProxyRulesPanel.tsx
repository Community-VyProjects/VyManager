"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { lbService, type LBCapabilities } from "@/lib/api/load-balancing";
import { ruleTarget, type HaproxyRule, type HaproxyRuleContext } from "@/lib/api/load-balancing-save-ops";
import { parseWhole } from "@/lib/validators/number-range";
import { HAProxyRuleModal } from "./HAProxyRuleModal";

interface Props {
  /** The service or backend the rules are in. */
  owner: string;
  context: HaproxyRuleContext;
  capabilities: LBCapabilities;
  canEdit: boolean;
  /** The config is being read again, so what is shown may be stale. */
  refreshing: boolean;
  emptyHint: string;
  onChanged: () => void;
}

/** The rules of a service or a backend, on its detail page. */
export function HAProxyRulesPanel({ owner, context, capabilities, canEdit, refreshing, emptyHint, onChanged }: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  // Null while closed; a null rule inside adds one.
  const [editing, setEditing] = useState<{ rule: HaproxyRule | null } | null>(null);
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const rules = [...context.rules].sort((a, b) => (parseWhole(a.rule_id) ?? 0) - (parseWhole(b.rule_id) ?? 0));

  const matchSummary = (rule: HaproxyRule): string => [
    rule.domain_name.join(", "),
    rule.wildcard_domain ? t("ruleModal.matchSubdomains") : "",
    rule.ssl ? `ssl:${rule.ssl}` : "",
    rule.url_path.begin.map((path) => `${path}*`).join(", "),
    rule.url_path.end.map((path) => `*${path}`).join(", "),
    rule.url_path.exact.map((path) => `=${path}`).join(", "),
  ].filter(Boolean).join("  ·  ") || "—";

  const confirmDelete = (rule: HaproxyRule) => {
    setConfirm({
      title: t("deleteRuleTitle", { id: rule.rule_id }),
      description: t("deleteRuleDescription"),
      confirmLabel: tc("delete"),
      failedMessage: tc("deleteFailed"),
      destructive: true,
      run: () => lbService.deleteProxyRule(context.kind, owner, rule.rule_id),
      onSuccess: onChanged,
    });
    setConfirmOpen(true);
  };

  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between p-4 border-b border-border">
        <div>
          <p className="text-sm font-semibold">{t("routingRules")}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{t("rulesEvaluatedInOrder")}</p>
        </div>
        {canEdit && (
          <Button size="sm" disabled={refreshing} onClick={() => setEditing({ rule: null })}>
            <Plus className="h-3.5 w-3.5 mr-1" /> {t("addRule")}
          </Button>
        )}
      </div>

      {rules.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 text-center">
          <p className="text-sm font-medium">{t("noRoutingRules")}</p>
          <p className="text-xs text-muted-foreground mt-1">{emptyHint}</p>
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-24">{t("ruleNumber")}</TableHead>
              <TableHead>{t("matchConditions")}</TableHead>
              <TableHead className="w-56">{t("action")}</TableHead>
              {canEdit && <TableHead className="w-20" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rules.map((rule) => {
              const target = ruleTarget(rule);
              const redirect = rule.set.redirect_location;
              return (
                <TableRow key={rule.rule_id}>
                  <TableCell>
                    <span className="font-mono text-sm font-medium">{rule.rule_id}</span>
                  </TableCell>
                  <TableCell>
                    <span className="text-sm text-muted-foreground">{matchSummary(rule)}</span>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {target && <Badge variant="secondary" className="text-xs font-mono">→ {target}</Badge>}
                      {redirect && <Badge variant="outline" className="text-xs font-mono">↪ {redirect}</Badge>}
                      {!target && !redirect && <Badge variant="outline" className="text-xs">{t("noAction")}</Badge>}
                    </div>
                  </TableCell>
                  {canEdit && (
                    <TableCell>
                      <div className="flex gap-1">
                        <Button
                          variant="ghost" size="sm" className="h-7 w-7 p-0"
                          disabled={refreshing}
                          aria-label={tc("edit")}
                          onClick={() => setEditing({ rule })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost" size="sm"
                          className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                          disabled={refreshing}
                          aria-label={tc("delete")}
                          onClick={() => confirmDelete(rule)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {editing && (
        <HAProxyRuleModal
          owner={owner}
          context={context}
          rule={editing.rule}
          capabilities={capabilities}
          onOpenChange={(open) => { if (!open) setEditing(null); }}
          onSuccess={onChanged}
        />
      )}
      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </div>
  );
}
