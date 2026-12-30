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
import { ipsecService, ESPGroup, IPSecCapabilities, SiteToSitePeer } from "@/lib/api/ipsec";
import {
  espGroupProblem,
  proposalRow,
  type ESPGroupDraft,
} from "@/lib/api/ipsec-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { ProposalRows, useProposalMessage } from "./ProposalRows";

interface ESPGroupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPSecCapabilities;
  existingGroup: ESPGroup | null;
  /** Configured ESP group names; Add rejects them. */
  groupNames: string[];
  /** The site-to-site peers: a group a tunnel cannot run in transport mode stays out of it. */
  peers: SiteToSitePeer[];
}

/** Add's starting values: tunnel mode, PFS group 14, one AES-256 / SHA-256 proposal. */
const ADD_DEFAULTS = {
  lifetime: "3600",
  mode: "tunnel",
  pfs: "dh-group14",
  proposal: { number: "1", encryption: "aes256", hash: "sha256", dh_group: "", prf: "", esn: "" },
};

/** Mounted with a fresh key on every open, so the fields start from the group on screen. */
export function ESPGroupModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  existingGroup,
  groupNames,
  peers,
}: ESPGroupModalProps) {
  const t = useTranslations("ipsecSettings");
  const tm = useTranslations("ipsec");
  const tc = useTranslations("common");
  const proposalMessage = useProposalMessage();
  const isEdit = !!existingGroup;
  const esp = capabilities.features.esp_groups;
  const [draft, setDraft] = useState<ESPGroupDraft>(() => ({
    name: existingGroup?.name || "",
    lifetime: existingGroup ? existingGroup.lifetime || "" : ADD_DEFAULTS.lifetime,
    mode: existingGroup ? existingGroup.mode || "" : ADD_DEFAULTS.mode,
    pfs: existingGroup ? existingGroup.pfs || "" : ADD_DEFAULTS.pfs,
    compression: !!existingGroup?.compression,
    disable_rekey: !!existingGroup?.disable_rekey,
    life_bytes: existingGroup?.life_bytes || "",
    life_packets: existingGroup?.life_packets || "",
    proposals: existingGroup ? existingGroup.proposals.map(proposalRow) : [ADD_DEFAULTS.proposal],
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<ESPGroupDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = espGroupProblem(existingGroup, draft, capabilities.ranges, groupNames, peers);
    if (issue) {
      const { problem, params } = issue;
      switch (problem) {
        case "nameRequired": setError(t("shared.nameRequired")); break;
        case "nameExists": setError(tc("alreadyConfigured", { name: params.name })); break;
        case "lifetimeRange": setError(tc("rangeError", { field: t("shared.lifetimeSeconds"), ...params })); break;
        case "lifeBytesRange": setError(tc("rangeError", { field: t("esp.lifeBytes"), ...params })); break;
        case "lifePacketsRange": setError(tc("rangeError", { field: t("esp.lifePackets"), ...params })); break;
        case "transportInUse": setError(tm("modal.transportInUse", params)); break;
        default: setError(proposalMessage(problem, params));
      }
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await ipsecService.saveESPGroup(existingGroup, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("esp.saveFailed")));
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
            {isEdit ? t("esp.titleEdit") : t("esp.titleCreate")}
          </DialogTitle>
          <DialogDescription>{t("esp.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={(e) => e.preventDefault()}>
          <fieldset disabled={loading} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="esp-name">{tc("name")}</Label>
              <Input
                id="esp-name"
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
                placeholder={tm("modal.examplePlaceholder", { example: "ESP-GROUP-1" })}
                disabled={isEdit}
              />
            </div>

            <div className="grid grid-cols-3 gap-4">
              <NumberField
                id="esp-lifetime"
                label={t("shared.lifetimeSeconds")}
                value={draft.lifetime}
                onChange={(lifetime) => update({ lifetime })}
                range={capabilities.ranges.esp_lifetime}
              />
              <div className="space-y-2">
                <Label htmlFor="esp-mode">{t("shared.mode")}</Label>
                <NamedListSelect
                  id="esp-mode"
                  value={draft.mode}
                  names={esp.mode}
                  onValueChange={(mode) => update({ mode })}
                  noneLabel={tc("default")}
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="esp-pfs">{tm("page.esp.pfs")}</Label>
                <NamedListSelect
                  id="esp-pfs"
                  value={draft.pfs}
                  names={esp.pfs}
                  onValueChange={(pfs) => update({ pfs })}
                  noneLabel={tc("default")}
                  disabled={loading}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <NumberField
                id="esp-life-bytes"
                label={t("esp.lifeBytes")}
                optional
                value={draft.life_bytes}
                onChange={(life_bytes) => update({ life_bytes })}
                range={capabilities.ranges.life_bytes}
              />
              <NumberField
                id="esp-life-packets"
                label={t("esp.lifePackets")}
                optional
                value={draft.life_packets}
                onChange={(life_packets) => update({ life_packets })}
                range={capabilities.ranges.life_packets}
              />
            </div>

            <div className="flex gap-6">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="esp-compression"
                  checked={draft.compression}
                  onCheckedChange={(c) => update({ compression: c === true })}
                />
                <Label htmlFor="esp-compression" className="cursor-pointer text-sm">{t("esp.compression")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="esp-disable-rekey"
                  checked={draft.disable_rekey}
                  onCheckedChange={(c) => update({ disable_rekey: c === true })}
                />
                <Label htmlFor="esp-disable-rekey" className="cursor-pointer text-sm">{t("esp.disableRekey")}</Label>
              </div>
            </div>

            <ProposalRows
              idPrefix="esp-proposal"
              rows={draft.proposals}
              onChange={(proposals) => update({ proposals })}
              storedNumbers={(existingGroup?.proposals ?? []).map((p) => p.number)}
              range={capabilities.ranges.proposal}
              values={{ encryption: esp.encryption, hash: esp.hash, esn: esp.esn }}
              disabled={loading}
            />
          </fieldset>
        </form>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : t("esp.titleCreate")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
