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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Shield } from "lucide-react";
import { ipsecService, IKEGroup, IPSecCapabilities } from "@/lib/api/ipsec";
import {
  ikeGroupProblem,
  ikeModeShown,
  proposalRow,
  type GroupUsers,
  type IKEGroupDraft,
} from "@/lib/api/ipsec-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { ProposalRows, useProposalMessage } from "./ProposalRows";

interface IKEGroupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPSecCapabilities;
  existingGroup: IKEGroup | null;
  /** Configured IKE group names; Add rejects them. */
  groupNames: string[];
  /** The peers and connections: a group one of them needs at ikev2 cannot move off it. */
  users: GroupUsers;
}

/** Add's starting values: IKEv2 with one AES-256 / SHA-256 / group 14 proposal. */
const ADD_DEFAULTS = {
  key_exchange: "ikev2",
  lifetime: "28800",
  proposal: { number: "1", encryption: "aes256", hash: "sha256", dh_group: "14", prf: "", esn: "" },
};

/** Mounted with a fresh key on every open, so the fields start from the group on screen. */
export function IKEGroupModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  existingGroup,
  groupNames,
  users,
}: IKEGroupModalProps) {
  const t = useTranslations("ipsecSettings");
  const tm = useTranslations("ipsec");
  const tc = useTranslations("common");
  const proposalMessage = useProposalMessage();
  const isEdit = !!existingGroup;
  const ike = capabilities.features.ike_groups;
  const [draft, setDraft] = useState<IKEGroupDraft>(() => ({
    name: existingGroup?.name || "",
    key_exchange: existingGroup ? existingGroup.key_exchange || "" : ADD_DEFAULTS.key_exchange,
    lifetime: existingGroup ? existingGroup.lifetime || "" : ADD_DEFAULTS.lifetime,
    mode: existingGroup?.mode || "",
    close_action: existingGroup?.close_action || "",
    dpd_action: existingGroup?.dpd_action || "",
    dpd_interval: existingGroup?.dpd_interval || "",
    dpd_timeout: existingGroup?.dpd_timeout || "",
    disable_mobike: !!existingGroup?.disable_mobike,
    ikev2_reauth: !!existingGroup?.ikev2_reauth,
    proposals: existingGroup ? existingGroup.proposals.map(proposalRow) : [ADD_DEFAULTS.proposal],
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<IKEGroupDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = ikeGroupProblem(existingGroup, draft, capabilities.ranges, groupNames, users);
    if (issue) {
      const { problem, params } = issue;
      switch (problem) {
        case "nameRequired": setError(t("shared.nameRequired")); break;
        case "nameExists": setError(tc("alreadyConfigured", { name: params.name })); break;
        case "lifetimeRange": setError(tc("rangeError", { field: t("shared.lifetimeSeconds"), ...params })); break;
        case "dpdIntervalRange":
          setError(tc("rowError", { name: t("ike.dpd"), error: tc("rangeError", { field: t("ike.dpdInterval"), ...params }) }));
          break;
        case "dpdTimeoutRange":
          setError(tc("rowError", { name: t("ike.dpd"), error: tc("rangeError", { field: tc("timeoutSeconds"), ...params }) }));
          break;
        case "ikev2InUse": setError(tm("modal.ikev2InUse", params)); break;
        default: setError(proposalMessage(problem, params));
      }
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await ipsecService.saveIKEGroup(existingGroup, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("ike.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            {isEdit ? t("ike.titleEdit") : t("ike.titleCreate")}
          </DialogTitle>
          <DialogDescription>{t("ike.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={(e) => e.preventDefault()}>
          <fieldset disabled={loading} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ike-name">{tc("name")}</Label>
              <Input
                id="ike-name"
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
                placeholder={tm("modal.examplePlaceholder", { example: "IKE-GROUP-1" })}
                disabled={isEdit}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ike-key-exchange">{tm("page.ike.keyExchange")}</Label>
                <NamedListSelect
                  id="ike-key-exchange"
                  value={draft.key_exchange}
                  names={ike.key_exchange}
                  onValueChange={(key_exchange) => update({ key_exchange })}
                  noneLabel={tc("default")}
                  disabled={loading}
                />
              </div>
              <NumberField
                id="ike-lifetime"
                label={t("shared.lifetimeSeconds")}
                value={draft.lifetime}
                onChange={(lifetime) => update({ lifetime })}
                range={capabilities.ranges.ike_lifetime}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              {/* Mode is an IKEv1 setting: hidden at ikev2 (the save then sends none) unless a stored mode is left to clear. */}
              {ikeModeShown(existingGroup ?? null, draft) && (
                <div className="space-y-2">
                  <Label htmlFor="ike-mode">{t("shared.mode")}</Label>
                  <NamedListSelect
                    id="ike-mode"
                    value={draft.mode}
                    names={ike.mode}
                    onValueChange={(mode) => update({ mode })}
                    noneLabel={tc("default")}
                    disabled={loading}
                  />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="ike-close-action">{t("ike.closeAction")}</Label>
                <NamedListSelect
                  id="ike-close-action"
                  value={draft.close_action}
                  names={ike.close_action}
                  onValueChange={(close_action) => update({ close_action })}
                  noneLabel={tc("default")}
                  disabled={loading}
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">{t("ike.dpd")}</p>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="ike-dpd-action">{t("ike.dpdAction")}</Label>
                  <NamedListSelect
                    id="ike-dpd-action"
                    value={draft.dpd_action}
                    names={ike.dpd_action}
                    onValueChange={(dpd_action) => update({ dpd_action })}
                    noneLabel={tc("default")}
                    disabled={loading}
                  />
                </div>
                <NumberField
                  id="ike-dpd-interval"
                  label={t("ike.dpdInterval")}
                  value={draft.dpd_interval}
                  onChange={(dpd_interval) => update({ dpd_interval })}
                  range={capabilities.ranges.dpd_interval}
                />
                <NumberField
                  id="ike-dpd-timeout"
                  label={tc("timeoutSeconds")}
                  value={draft.dpd_timeout}
                  onChange={(dpd_timeout) => update({ dpd_timeout })}
                  range={capabilities.ranges.dpd_timeout}
                />
              </div>
            </div>

            <div className="flex gap-6">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="ike-disable-mobike"
                  checked={draft.disable_mobike}
                  onCheckedChange={(c) => update({ disable_mobike: c === true })}
                />
                <Label htmlFor="ike-disable-mobike" className="cursor-pointer text-sm">{t("ike.disableMobike")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="ike-ikev2-reauth"
                  checked={draft.ikev2_reauth}
                  onCheckedChange={(c) => update({ ikev2_reauth: c === true })}
                />
                <Label htmlFor="ike-ikev2-reauth" className="cursor-pointer text-sm">{t("ike.ikev2Reauth")}</Label>
              </div>
            </div>

            <ProposalRows
              idPrefix="ike-proposal"
              rows={draft.proposals}
              onChange={(proposals) => update({ proposals })}
              storedNumbers={(existingGroup?.proposals ?? []).map((p) => p.number)}
              range={capabilities.ranges.proposal}
              values={{
                encryption: ike.encryption,
                hash: ike.hash,
                dh_group: ike.dh_group,
                prf: ike.prf,
                esn: ike.esn,
              }}
              disabled={loading}
            />
          </fieldset>
        </form>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : t("ike.titleCreate")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
