"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { RefreshCw, AlertTriangle } from "lucide-react";
import { bridgeFirewallService, type BridgeRule } from "@/lib/api/firewall-bridge";
import { thrownMessage } from "@/lib/api-error";
import { isActionOption, useChainLabel } from "./bridge-firewall-form";

interface DeleteBridgeRuleModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chain: string;
  rule: BridgeRule;
  onSuccess: () => void;
}

export function DeleteBridgeRuleModal({
  open,
  onOpenChange,
  chain,
  rule,
  onSuccess,
}: DeleteBridgeRuleModalProps) {
  const t = useTranslations("firewallBridge");
  const tc = useTranslations("common");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chainLabel = useChainLabel();

  const handleOpenChange = (next: boolean) => {
    if (!next && deleting) return;
    onOpenChange(next);
  };

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      await bridgeFirewallService.deleteRule(chain, rule.rule_number);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, t("deleteRule.deleteFailed")));
    } finally {
      setDeleting(false);
    }
  };

  const action = rule.action || "";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            {t("deleteRule.title")}
          </DialogTitle>
          <DialogDescription>{t("deleteRule.confirm")}</DialogDescription>
        </DialogHeader>

        <FormErrorLine message={error} />

        <div className="bg-muted/50 rounded-md p-4 space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">{t("details.ruleNumber")}</span>
            <span className="font-mono">{rule.rule_number}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">{t("details.chain")}</span>
            <span className="font-medium">{chainLabel(chain)}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">{t("details.action")}</span>
            <span className="font-medium">
              {!action ? tc("notSet") : isActionOption(action) ? t(`actionOptions.${action}`) : action}
            </span>
          </div>
          {rule.description && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t("details.description")}</span>
              <span className="truncate max-w-[200px]">{rule.description}</span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={deleting}>
            {tc("cancel")}
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
            {deleting ? (
              <>
                <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />
                {tc("deleting")}
              </>
            ) : (
              t("deleteRule.deleteRule")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
