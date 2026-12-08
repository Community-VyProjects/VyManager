"use client";

import { useState, type FormEvent } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { RefreshCw } from "lucide-react";
import { bridgeFirewallService, type BridgeCapabilities } from "@/lib/api/firewall-bridge";
import {
  CHAIN_NAME_MAX,
  DESCRIPTION_MAX_BYTES,
  bridgeChainProblem,
  chainDraftFrom,
  chainNameProblem,
  type BridgeChainDraft,
} from "@/lib/api/firewall-bridge-save-ops";
import { firewallFeatureSupported } from "@/lib/api/firewall-capability-gates";
import { thrownMessage } from "@/lib/api-error";
import { isActionOption } from "./bridge-firewall-form";

interface CreateCustomBridgeChainModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  capabilities: BridgeCapabilities | null;
  /** Named chains already configured (duplicate check and jump targets). */
  customChainNames: string[];
  onSuccess: () => void;
}

export function CreateCustomBridgeChainModal({
  open,
  onOpenChange,
  capabilities,
  customChainNames,
  onSuccess,
}: CreateCustomBridgeChainModalProps) {
  const t = useTranslations("firewallBridge");
  const tc = useTranslations("common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chainName, setChainName] = useState("");
  const [draft, setDraft] = useState<BridgeChainDraft>(() => chainDraftFrom(null));

  // jump needs the target control, which the device may not offer.
  const actions = (capabilities?.custom_default_actions || []).filter(
    (action) => action !== "jump" || firewallFeatureSupported(capabilities, "default_jump_target"),
  );
  const actionLabels = Object.fromEntries(
    actions.map((action) => [action, isActionOption(action) ? t(`actionOptions.${action}`) : action]),
  );
  const showJumpTarget = draft.default_action === "jump";

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nameProblem = chainNameProblem(chainName, customChainNames);
    if (nameProblem) {
      setError(t(`createChain.${nameProblem}`, { max: CHAIN_NAME_MAX }));
      return;
    }
    const name = chainName.trim();
    const problem = bridgeChainProblem(name, draft);
    if (problem) {
      setError(t(`problems.${problem.key}`, problem.values));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await bridgeFirewallService.createChain(name, draft);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, t("createChain.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("createChain.title")}</DialogTitle>
          <DialogDescription>{t("createChain.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error} />

          <div className="space-y-2">
            <Label htmlFor="bridge-chain-name">{t("createChain.chainName")}</Label>
            <Input
              id="bridge-chain-name"
              placeholder={t("createChain.chainNamePlaceholder")}
              value={chainName}
              maxLength={CHAIN_NAME_MAX}
              onChange={(e) => setChainName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="bridge-chain-description">{tc("description")}</Label>
            <Input
              id="bridge-chain-description"
              placeholder={tc("optionalDescription")}
              value={draft.description}
              maxLength={DESCRIPTION_MAX_BYTES}
              onChange={(e) => setDraft((current) => ({ ...current, description: e.target.value }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="bridge-chain-default-action">{t("createChain.defaultAction")}</Label>
            <NamedListSelect
              id="bridge-chain-default-action"
              value={draft.default_action}
              names={actions}
              labels={actionLabels}
              noneLabel={t("actionOptions.notSet")}
              onValueChange={(value) => setDraft((current) => ({ ...current, default_action: value }))}
            />
          </div>

          {showJumpTarget && (
            <div className="space-y-2">
              <Label htmlFor="bridge-chain-jump-target">{t("page.defaultJumpTarget")}</Label>
              <NamedListSelect
                id="bridge-chain-jump-target"
                value={draft.default_jump_target}
                names={customChainNames}
                onValueChange={(value) => setDraft((current) => ({ ...current, default_jump_target: value }))}
              />
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />
                  {tc("creating")}
                </>
              ) : (
                t("createChain.createChain")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
