"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { caughtMessage } from "@/lib/api-error";
import { bridgeFirewallService, type BridgeChain } from "@/lib/api/firewall-bridge";
import { bridgeChainProblem, type BridgeChainDraft } from "@/lib/api/firewall-bridge-save-ops";
import { useChainLabel } from "./bridge-firewall-form";

interface BridgeChainModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chain: string;
  /** The loaded chain the save is compared with; null for a base chain that holds nothing yet. */
  current: BridgeChain | null;
  /** The chain's settings with the change the page asked for. */
  initial: BridgeChainDraft;
  /** What the dialog asks for: the target a jump needs, or the description. */
  field: "jumpTarget" | "description";
  /** Named chains a jump can go to. */
  jumpTargets: string[];
  onSuccess: () => void;
}

/** The chain settings that need an input. Mount with a key per opening: the form is seeded once. */
export function BridgeChainModal({
  open,
  onOpenChange,
  chain,
  current,
  initial,
  field,
  jumpTargets,
  onSuccess,
}: BridgeChainModalProps) {
  const t = useTranslations("firewallBridge");
  const tc = useTranslations("common");
  const chainLabel = useChainLabel();
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = bridgeChainProblem(chain, draft);
    if (problem) {
      setError(t(`problems.${problem.key}`, problem.values));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await bridgeFirewallService.updateChain(chain, current, draft);
    } catch (err) {
      const failed = field === "description" ? t("page.updateDescriptionFailed") : t("page.updateDefaultActionFailed");
      setError(caughtMessage(err, failed));
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{field === "description" ? tc("description") : t("page.defaultJumpTarget")}</DialogTitle>
          <DialogDescription>{t("page.chainChangeFor", { chain: chainLabel(chain) })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit}>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            {field === "description" ? (
              <div className="space-y-2">
                <Label htmlFor="bridge-chain-change-description">{tc("description")}</Label>
                <Input
                  id="bridge-chain-change-description"
                  value={draft.description}
                  onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                />
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="bridge-chain-change-target">{t("page.defaultJumpTarget")}</Label>
                <NamedListSelect
                  id="bridge-chain-change-target"
                  value={draft.default_jump_target}
                  names={jumpTargets}
                  disabled={saving}
                  onValueChange={(value) => setDraft({ ...draft, default_jump_target: value })}
                />
              </div>
            )}

            <FormErrorLine message={error} />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit">
                {saving && <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />}
                {tc("apply")}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
