"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { caughtMessage } from "@/lib/api-error";
import {
  firewallService,
  offeredChainNodes,
  type FirewallCapabilitiesResponse,
  type FirewallChain,
} from "@/lib/api/firewall-family";
import {
  chainDraftFrom,
  chainKey,
  chainNameProblem,
  chainProblem,
  type ChainDraft,
} from "@/lib/api/firewall-rule-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";

interface FirewallChainModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the saved chain's name. */
  onSuccess: (name: string) => void;
  capabilities: FirewallCapabilitiesResponse;
  /** The chain whose settings are edited; null creates a custom chain. */
  existing: { chain: FirewallChain; isCustom: boolean; label: string } | null;
  customChainNames: string[];
}

/** Settings of a chain, or a new custom chain. Mount with a new key per opening. */
export function FirewallChainModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  existing,
  customChainNames,
}: FirewallChainModalProps) {
  const t = useTranslations("firewallPolicies");
  const td = useTranslations("firewallCommon");
  const tc = useTranslations("common");
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<ChainDraft>(() =>
    existing ? chainDraftFrom(existing.chain) : { ...chainDraftFrom(null), default_action: "drop" },
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ref = { name: existing?.chain.name ?? name.trim(), isCustom: existing?.isCustom ?? true };
  const offered = offeredChainNodes(capabilities, ref);
  const set = (patch: Partial<ChainDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem =
      (existing ? null : chainNameProblem(name, customChainNames, capabilities)) ??
      chainProblem(existing?.chain ?? null, draft);
    if (problem) {
      const { problem: key, params } = problem;
      setError(isDescriptionProblem(key) ? td(`description.${key}`, params) : t(`chainProblems.${key}`, params));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await firewallService(capabilities.family).saveChain(ref, existing?.chain ?? null, draft, capabilities);
      onSuccess(ref.name);
    } catch (err) {
      setError(caughtMessage(err, existing ? t("chainModal.saveFailed") : t("chainModal.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  const flag = (field: "default_log" | "disable_conntrack", label: string) => (
    <div className="flex items-center gap-2">
      <Checkbox
        id={`chain-${field}`}
        checked={draft[field]}
        disabled={saving}
        onCheckedChange={(checked) => set({ [field]: checked === true })}
      />
      <Label htmlFor={`chain-${field}`} className="font-normal">
        {label}
      </Label>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {existing ? t("chainModal.settingsTitle", { chain: existing.label }) : t("chainModal.createTitle")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {existing ? t("chainModal.settingsTitle", { chain: existing.label }) : t("chainModal.createTitle")}
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={handleSubmit}>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <FormErrorLine message={error} />
            {!existing && (
              <div className="space-y-2">
                <Label htmlFor="chain-name">{t("chainModal.name")}</Label>
                <Input id="chain-name" value={name} onChange={(e) => setName(e.target.value)} className="font-mono" />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="chain-default_action">{t("chainModal.defaultAction")}</Label>
              <NamedListSelect
                id="chain-default_action"
                value={draft.default_action}
                names={capabilities.default_actions[chainKey(ref.name, ref.isCustom)] ?? []}
                onValueChange={(value) => set({ default_action: value })}
                noneLabel={tc("notSet")}
                disabled={saving}
              />
            </div>
            {offered.includes("default-jump-target") && draft.default_action === "jump" && (
              <div className="space-y-2">
                <Label htmlFor="chain-default_jump_target">{t("chainModal.defaultJumpTarget")}</Label>
                <NamedListSelect
                  id="chain-default_jump_target"
                  value={draft.default_jump_target}
                  names={customChainNames.filter((chain) => chain !== ref.name)}
                  onValueChange={(value) => set({ default_jump_target: value })}
                  disabled={saving}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="chain-description">{tc("description")}</Label>
              <Input
                id="chain-description"
                value={draft.description}
                onChange={(e) => set({ description: e.target.value })}
              />
            </div>
            {offered.includes("default-log") && flag("default_log", t("chainModal.defaultLog"))}
            {offered.includes("disable-conntrack") && flag("disable_conntrack", t("chainModal.disableConntrack"))}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit">
                {saving && <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />}
                {existing ? tc("saveChanges") : t("chainModal.create")}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
