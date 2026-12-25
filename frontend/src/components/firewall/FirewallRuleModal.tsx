"use client";

import type { FormEvent } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { ChainRef, FirewallCapabilitiesResponse, FirewallRule } from "@/lib/api/firewall-family";
import { FirewallRuleForm } from "./FirewallRuleForm";
import { useFirewallRuleEditor } from "./use-firewall-rule-editor";

interface FirewallRuleModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  chain: ChainRef;
  chainLabel: string;
  /** Rules of the chain: a new rule takes the next number. */
  rules: FirewallRule[];
  capabilities: FirewallCapabilitiesResponse;
  /** The rule being edited; null adds one. */
  existing: FirewallRule | null;
  /** The rule a new one copies. */
  cloned: FirewallRule | null;
}

/** Mount with a new key per opening: the form seeds once. */
export function FirewallRuleModal({
  open,
  onOpenChange,
  onSuccess,
  chain,
  chainLabel,
  rules,
  capabilities,
  existing,
  cloned,
}: FirewallRuleModalProps) {
  const t = useTranslations("firewallRuleModal");
  const tc = useTranslations("common");
  const editor = useFirewallRuleEditor({ chain, capabilities, rules, existing, cloned: cloned?.nodes ?? null });
  const { saving, ruleNumber } = editor;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (await editor.save()) onSuccess();
  };

  const title = existing ? t("dialog.titleEdit") : cloned ? t("dialog.titleClone") : t("dialog.titleCreate");
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t("dialog.ruleInChain", { number: ruleNumber === null ? "" : String(ruleNumber), chain: chainLabel })}
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={handleSubmit}>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <FormErrorLine message={editor.listsError} />
            <FormErrorLine message={editor.error} />
            <FirewallRuleForm {...editor.form} disabled={saving} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit">
                {saving && <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />}
                {existing ? tc("saveChanges") : t("dialog.createRule")}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
