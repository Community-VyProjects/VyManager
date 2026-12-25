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
import { isDescriptionProblem } from "@/lib/validators/description";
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
  /** The setting that changes. A default action asks for the target its jump needs. */
  field: "action" | "jumpTarget" | "description";
  failedMessage: string;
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
  failedMessage,
  jumpTargets,
  onSuccess,
}: BridgeChainModalProps) {
  const t = useTranslations("firewallBridge");
  const td = useTranslations("firewallCommon");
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
    const problem = bridgeChainProblem(chain, current, draft);
    if (problem) {
      const { key, values } = problem;
      setError(isDescriptionProblem(key) ? td(`description.${key}`, values) : t(`problems.${key}`, values));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await bridgeFirewallService.updateChain(chain, current, draft);
    } catch (err) {
      setError(caughtMessage(err, failedMessage));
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
