"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { caughtMessage } from "@/lib/api-error";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import type { BgpCapabilities, BgpNeighbor } from "@/lib/api/bgp";
import { bgpRange, remoteAsWords, type PeerGroupMember } from "@/lib/api/bgp-ranges";
import {
  bgpNeighborDraft,
  bgpNeighborProblem,
  type BgpNeighborDraft,
  type BgpNeighborInterfaceMode,
} from "@/lib/api/bgp-save-ops";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import { BgpPeerFields } from "./BgpPeerFields";
import type { BgpPolicyNames } from "./BgpPeerAfFields";
import { bgpProblemText } from "./bgp-problem-text";

interface BgpNeighborModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Commits the form; a refused commit throws. */
  onSubmit: (draft: BgpNeighborDraft) => Promise<void>;
  /** The page remounts the modal per open (`key`), so this seeds the form once. */
  existingNeighbor: BgpNeighbor | null;
  peerGroups: string[];
  /** Remote-as each configured peer group sets, by name (null when it sets none). */
  peerGroupRemoteAs: Record<string, string | null>;
  /** Configured neighbors of each peer group, by peer-group name. */
  peerGroupMembers: Record<string, PeerGroupMember[]>;
  systemAs: string | null;
  configuredAddresses: string[];
  policyNames: BgpPolicyNames;
  /** `parameters deterministic-med` is set (addpath-tx-per-as needs it). */
  deterministicMed: boolean;
  bfdProfileNames: string[];
  /** The router's own addresses, for an update-source address. */
  localAddresses: string[];
  /** The catalog name of an address family. */
  formatAfi: (afi: string) => string;
  capabilities: BgpCapabilities | null;
}

/** Interface-node modes offered on create (the node is required) and on edit. */
// No "remove the session" mode: an interface neighbor without its session is
// refused (remote-as must be set); deleting the neighbor removes it.
const INTERFACE_MODES = ["standard", "v6only"] as const satisfies readonly BgpNeighborInterfaceMode[];

const INTERFACE_MODE_LABEL_KEYS = {
  standard: "neighborModal.interfaceModeStandard",
  v6only: "neighborModal.interfaceModeV6only",
} as const satisfies Record<(typeof INTERFACE_MODES)[number], string>;

const NEIGHBOR_FLAG_LABEL_KEYS = {
  enforce_first_as: "neighborModal.enforceFirstAs",
  strict_capability_match: "form.strictCapabilityMatch",
} as const;

const TIMER_FIELDS = [
  ["connect", "neighborModal.connectTimer", "timers_connect"],
  ["keepalive", "neighborModal.keepalive", "timers_keepalive"],
  ["holdtime", "neighborModal.holdtime", "timers_holdtime"],
] as const;

export function BgpNeighborModal({
  open,
  onOpenChange,
  onSubmit,
  existingNeighbor,
  peerGroups,
  peerGroupRemoteAs,
  peerGroupMembers,
  systemAs,
  configuredAddresses,
  policyNames,
  deterministicMed,
  bfdProfileNames,
  localAddresses,
  formatAfi,
  capabilities,
}: BgpNeighborModalProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const isEditMode = existingNeighbor !== null;
  const [draft, setDraft] = useState<BgpNeighborDraft>(() => bgpNeighborDraft(existingNeighbor));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Partial<BgpNeighborDraft>) => setDraft((prev) => ({ ...prev, ...patch }));
  const ranges = capabilities?.ranges;
  const words = remoteAsWords(
    capabilities?.features.remote_as?.values,
    Boolean(capabilities?.features.remote_as_auto?.supported),
  );
  const byInterface = draft.by_interface;

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = bgpNeighborProblem(existingNeighbor, draft, {
      ranges,
      remoteAsWords: words,
      systemAs,
      deterministicMed,
      configuredAddresses,
      peerGroupRemoteAs,
      peerGroupMembers,
    });
    if (issue) {
      setError(isSecretMaskProblem(issue.problem)
        ? tc(issue.problem, { field: tc("password") })
        : isDescriptionProblem(issue.problem)
          ? tc(issue.problem, issue.params)
          : bgpProblemText(t, tc, { ...issue, problem: issue.problem }));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(draft);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("content.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  const basicTop = (
    <>
      {/* Neighbor kind: an address, or an interface (unnumbered) */}
      {!isEditMode && (
        <div className="space-y-2">
          <Label htmlFor="bgp-neighbor-kind">{t("neighborModal.kind")}</Label>
          <Select
            value={byInterface ? "interface" : "address"}
            disabled={loading}
            onValueChange={(v) => update({ by_interface: v === "interface", address: "" })}
          >
            <SelectTrigger id="bgp-neighbor-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="address">{t("neighborModal.kindAddress")}</SelectItem>
              <SelectItem value="interface">{t("neighborModal.kindInterface")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="bgp-neighbor-address">
          {byInterface ? t("neighborModal.interface") : t("neighborModal.address")}
        </Label>
        {byInterface && !isEditMode ? (
          <InterfaceSelect
            id="bgp-neighbor-address"
            value={draft.address}
            disabled={loading}
            onValueChange={(address) => update({ address })}
            filter={(iface) => !configuredAddresses.includes(iface.name)}
          />
        ) : (
          <Input
            id="bgp-neighbor-address"
            value={draft.address}
            onChange={(e) => update({ address: e.target.value })}
            placeholder={t("neighborModal.addressPlaceholder")}
            disabled={isEditMode || loading}
            className={isEditMode ? "bg-muted" : ""}
          />
        )}
      </div>
      {/* Interface node: the session of an unnumbered neighbor */}
      {byInterface ? (
        <div className="space-y-3 rounded-md border p-3">
          <div className="space-y-2">
            <Label htmlFor="bgp-neighbor-iface-mode">{t("neighborModal.interfaceMode")}</Label>
            <Select
              value={draft.iface.mode}
              disabled={loading}
              onValueChange={(mode) => update({ iface: { ...draft.iface, mode: mode as BgpNeighborInterfaceMode } })}
            >
              <SelectTrigger id="bgp-neighbor-iface-mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INTERFACE_MODES.map((mode) => (
                  <SelectItem key={mode} value={mode}>{t(INTERFACE_MODE_LABEL_KEYS[mode])}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="bgp-neighbor-iface-remote-as">{t("form.remoteAs")}</Label>
              <Input
                id="bgp-neighbor-iface-remote-as"
                value={draft.iface.remoteAs}
                disabled={loading}
                onChange={(e) => update({ iface: { ...draft.iface, remoteAs: e.target.value } })}
                placeholder={t("form.remoteAsPlaceholder", { words: words.join(t("listSeparator")) })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="bgp-neighbor-iface-peer-group">{t("form.peerGroup")}</Label>
              <NamedListSelect
                id="bgp-neighbor-iface-peer-group"
                value={draft.iface.peerGroup}
                names={peerGroups}
                disabled={loading}
                onValueChange={(peerGroup) => update({ iface: { ...draft.iface, peerGroup } })}
              />
            </div>
          </div>
        </div>
      ) : (
        // Lab: only a neighbor named by an address takes `interface source-interface`.
        <div className="space-y-2">
          <Label htmlFor="bgp-neighbor-source-interface">{tc("sourceInterface")}</Label>
          <InterfaceSelect
            id="bgp-neighbor-source-interface"
            value={draft.source_interface}
            disabled={loading}
            noneOption={{ label: tc("none"), value: "" }}
            onValueChange={(value) => update({ source_interface: value })}
          />
        </div>
      )}
    </>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("neighborModal.editTitle") : t("neighborModal.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("neighborModal.editDescription", { address: existingNeighbor.address })
              : t("neighborModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <BgpPeerFields
            kind="neighbor"
            idPrefix="bgp-neighbor"
            draft={draft}
            update={update}
            stored={existingNeighbor}
            capabilities={capabilities}
            policyNames={policyNames}
            bfdProfileNames={bfdProfileNames}
            localAddresses={localAddresses}
            formatAfi={formatAfi}
            disabled={loading}
            // An interface neighbor sets remote-as and peer group under the interface node.
            hideRemoteAs={byInterface && !draft.remote_as}
            basicTop={basicTop}
            basicExtra={(!byInterface || draft.peer_group) && (
              <div className="space-y-2">
                <Label htmlFor="bgp-neighbor-peer-group">{t("form.peerGroup")}</Label>
                <NamedListSelect
                  id="bgp-neighbor-peer-group"
                  value={draft.peer_group}
                  names={peerGroups}
                  disabled={loading}
                  onValueChange={(peer_group) => update({ peer_group })}
                />
              </div>
            )}
            flagsExtra={(["enforce_first_as", "strict_capability_match"] as const).map((flag) => (
              <div key={flag} className="flex items-center space-x-3">
                <Checkbox
                  id={`bgp-neighbor-${flag}`}
                  checked={draft[flag]}
                  disabled={loading}
                  onCheckedChange={(checked) => update({ [flag]: checked === true })}
                />
                <Label htmlFor={`bgp-neighbor-${flag}`} className="cursor-pointer">
                  {t(NEIGHBOR_FLAG_LABEL_KEYS[flag])}
                </Label>
              </div>
            ))}
            timers={(
              <div className="space-y-3">
                <h4 className="text-sm font-medium">{t("neighborModal.timers")}</h4>
                <div className="grid grid-cols-3 gap-4 rounded-lg border p-3">
                  {TIMER_FIELDS.map(([name, label, rangeKey]) => (
                    <NumberField
                      key={name}
                      id={`bgp-neighbor-timer-${name}`}
                      label={t(label)}
                      value={draft.timers[name]}
                      onChange={(value) => update({ timers: { ...draft.timers, [name]: value } })}
                      range={bgpRange(ranges, rangeKey)}
                      disabled={loading}
                    />
                  ))}
                </div>
              </div>
            )}
            advancedExtra={(
              <NumberField
                id="bgp-neighbor-adv-interval"
                label={t("neighborModal.advertisementInterval")}
                value={draft.advertisement_interval}
                onChange={(value) => update({ advertisement_interval: value })}
                range={bgpRange(ranges, "advertisement_interval")}
                disabled={loading}
              />
            )}
          />

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {isEditMode ? tc("saving") : tc("creating")}
                </>
              ) : isEditMode ? (
                tc("saveChanges")
              ) : (
                t("content.neighborsTab.add")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
