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
import { RefreshCw, AlertTriangle, ArrowRight } from "lucide-react";
import { bridgeFirewallService, type BridgeChain } from "@/lib/api/firewall-bridge";
import { thrownMessage } from "@/lib/api-error";
import { isActionOption } from "./bridge-firewall-form";

interface DeleteCustomBridgeChainModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chain: BridgeChain;
  onSuccess: () => void;
}

export function DeleteCustomBridgeChainModal({
  open,
  onOpenChange,
  chain,
  onSuccess,
}: DeleteCustomBridgeChainModalProps) {
  const t = useTranslations("firewallBridge");
  const tc = useTranslations("common");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && deleting) return;
    onOpenChange(next);
  };

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      await bridgeFirewallService.deleteChain(chain.name);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, t("deleteChain.deleteFailed")));
    } finally {
      setDeleting(false);
    }
  };

  const action = chain.default_action || "";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            {t("deleteChain.title")}
          </DialogTitle>
          <DialogDescription>{t("deleteChain.confirm")}</DialogDescription>
        </DialogHeader>

        <FormErrorLine message={error} />

        <div className="bg-muted/50 rounded-md p-4 space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">{t("details.chainName")}</span>
            <span className="font-medium">{chain.name}</span>
          </div>
          {chain.description && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t("details.description")}</span>
              <span className="truncate max-w-[200px]">{chain.description}</span>
            </div>
          )}
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">{t("details.rules")}</span>
            <span className="font-medium">{chain.rule_count}</span>
          </div>
          {action && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t("page.defaultActionLabel")}</span>
              <span className="font-medium inline-flex items-center gap-1">
                {isActionOption(action) ? t(`actionOptions.${action}`) : action}
                {action === "jump" && chain.default_jump_target && (
                  <>
                    <ArrowRight className="h-3 w-3 shrink-0" />
                    {chain.default_jump_target}
                  </>
                )}
              </span>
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
              t("deleteChain.deleteChain")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
