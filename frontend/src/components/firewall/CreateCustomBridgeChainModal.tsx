"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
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
  bridgeChainProblem,
  chainDraftFrom,
  chainNameProblem,
  type BridgeChainDraft,
} from "@/lib/api/firewall-bridge-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";
import { isActionOption } from "./bridge-firewall-form";

interface CreateCustomBridgeChainModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  capabilities: BridgeCapabilities;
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
  const td = useTranslations("firewallCommon");
  const tc = useTranslations("common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chainName, setChainName] = useState("");
  const [draft, setDraft] = useState<BridgeChainDraft>(() => chainDraftFrom(null));

  const actions = capabilities.custom_default_actions;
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
      const { problem: key, params } = nameProblem;
      setError(key === "alreadyConfigured" ? tc(key, params) : t(`createChain.${key}`, params));
      return;
    }
    const name = chainName.trim();
    const problem = bridgeChainProblem(name, null, draft);
    if (problem) {
      const { key, values } = problem;
      setError(isDescriptionProblem(key) ? td(`description.${key}`, values) : t(`problems.${key}`, values));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await bridgeFirewallService.createChain(name, draft);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("createChain.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("createChain.title")}</DialogTitle>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit}>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <FormErrorLine message={error} />

            <div className="space-y-2">
              <Label htmlFor="bridge-chain-name">{t("createChain.chainName")}</Label>
              <Input
                id="bridge-chain-name"
                placeholder={t("createChain.chainNamePlaceholder")}
                value={chainName}
                onChange={(e) => setChainName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="bridge-chain-description">{tc("description")}</Label>
              <Input
                id="bridge-chain-description"
                value={draft.description}
                onChange={(e) => setDraft((current) => ({ ...current, description: e.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="bridge-chain-default-action">{t("createChain.defaultAction")}</Label>
              <NamedListSelect
                disabled={saving}
                id="bridge-chain-default-action"
                value={draft.default_action}
                names={actions}
                labels={actionLabels}
                noneLabel={tc("notSet")}
                onValueChange={(value) => setDraft((current) => ({ ...current, default_action: value }))}
              />
            </div>

            {showJumpTarget && (
              <div className="space-y-2">
                <Label htmlFor="bridge-chain-jump-target">{t("page.defaultJumpTarget")}</Label>
                <NamedListSelect
                  disabled={saving}
                  id="bridge-chain-jump-target"
                  value={draft.default_jump_target}
                  names={customChainNames}
                  onValueChange={(value) => setDraft((current) => ({ ...current, default_jump_target: value }))}
                />
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit">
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
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
