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
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { VrfSelect } from "@/components/ui/vrf-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { caughtMessage } from "@/lib/api-error";
import type { BfdCapabilities, BfdPeer } from "@/lib/api/bfd";
import {
  bfdPeerFields,
  bfdPeerMinimumTtl,
  bfdPeerProblem,
  type BfdPeerFields,
} from "@/lib/api/bfd-save-ops";
import { BfdCheck, BfdNumberField, BfdTimerInputs } from "./BfdTimerInputs";
import { useBfdProblemText } from "./useBfdProblemText";

interface BfdPeerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Commits the save; a rejection keeps the dialog open with the device error. */
  onSubmit: (fields: BfdPeerFields) => Promise<void>;
  existingPeer: BfdPeer | null;
  /** Every configured peer address (duplicate check). */
  peerAddresses: string[];
  /** `protocols bfd profile` names. */
  profiles: string[];
  capabilities: BfdCapabilities;
}

export function BfdPeerModal({
  open,
  onOpenChange,
  onSubmit,
  existingPeer,
  peerAddresses,
  profiles,
  capabilities,
}: BfdPeerModalProps) {
  const t = useTranslations("bfd");
  const tc = useTranslations("common");
  const isEditMode = existingPeer !== null;
  const echoSupported = capabilities.features.echo_mode.supported;
  const multihopSupported = capabilities.features.multihop.supported;
  const vrfSupported = capabilities.features.vrf.supported;

  // The page remounts this dialog on every open, so the draft starts from the loaded peer.
  const [fields, setFields] = useState<BfdPeerFields>(() => bfdPeerFields(existingPeer));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (next: Partial<BfdPeerFields>) => setFields((prev) => ({ ...prev, ...next }));
  const problemText = useBfdProblemText();

  const handleOpenChange = (next: boolean) => {
    // A close while the commit runs would drop its error.
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const problem = bfdPeerProblem(existingPeer, fields, capabilities.ranges, peerAddresses);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(fields);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("errors.savePeer")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("peerModal.editTitle") : t("peerModal.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("peerModal.editDescription", { address: existingPeer.address })
              : t("peerModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pb-2">
          <div className="space-y-2">
            <Label htmlFor="bfd-peer-address">{t("content.peerAddress")}</Label>
            <Input
              id="bfd-peer-address"
              value={fields.address}
              onChange={(e) => patch({ address: e.target.value })}
              placeholder={t("peerModal.addressPlaceholder")}
              disabled={isEditMode || loading}
              className={isEditMode ? "bg-muted" : ""}
            />
          </div>

          <div className="space-y-3">
            <h4 className="text-sm font-medium">{t("form.statusAndMode")}</h4>
            <div className="space-y-3 rounded-lg border p-3">
              <BfdCheck
                id="bfd-peer-shutdown"
                label={t("content.shutdown")}
                checked={fields.shutdown}
                onChange={(shutdown) => patch({ shutdown })}
                disabled={loading}
              />
              <BfdCheck
                id="bfd-peer-passive"
                label={t("form.passiveMode")}
                checked={fields.passive}
                onChange={(passive) => patch({ passive })}
                disabled={loading}
              />
              {echoSupported && (
                <BfdCheck
                  id="bfd-peer-echo-mode"
                  label={t("form.echoMode")}
                  checked={fields.echoMode}
                  onChange={(echoMode) => patch({ echoMode })}
                  disabled={loading}
                />
              )}
              {multihopSupported && (
                <BfdCheck
                  id="bfd-peer-multihop"
                  label={t("content.multihop")}
                  checked={fields.multihop}
                  onChange={(multihop) => patch({ multihop })}
                  disabled={loading}
                />
              )}
            </div>
          </div>

          <BfdTimerInputs idPrefix="bfd-peer" fields={fields} ranges={capabilities.ranges} onChange={patch} disabled={loading} />

          <div className="space-y-3">
            <h4 className="text-sm font-medium">{t("form.advanced")}</h4>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="bfd-peer-profile">{t("content.profile")}</Label>
                <NamedListSelect
                  id="bfd-peer-profile"
                  value={fields.profile}
                  names={profiles}
                  onValueChange={(profile) => patch({ profile })}
                  disabled={loading}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="bfd-peer-source-address">{tc("sourceAddress")}</Label>
                <Input
                  id="bfd-peer-source-address"
                  value={fields.sourceAddress}
                  onChange={(e) => patch({ sourceAddress: e.target.value })}
                  placeholder={t("peerModal.sourceAddressPlaceholder")}
                  disabled={loading}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="bfd-peer-source-interface">{tc("sourceInterface")}</Label>
                <InterfaceSelect
                  id="bfd-peer-source-interface"
                  value={fields.sourceInterface}
                  onValueChange={(sourceInterface) => patch({ sourceInterface })}
                  noneOption={{ label: tc("none"), value: "" }}
                  disabled={loading}
                />
              </div>

              {multihopSupported && (
                <BfdNumberField
                  idPrefix="bfd-peer"
                  field="minimumTtl"
                  ranges={capabilities.ranges}
                  value={bfdPeerMinimumTtl(fields)}
                  onChange={(minimumTtl) => patch({ minimumTtl })}
                  disabled={loading || !fields.multihop}
                />
              )}

              {vrfSupported && (
                <div className="space-y-2">
                  <Label htmlFor="bfd-peer-vrf">{tc("vrf")}</Label>
                  <VrfSelect
                    id="bfd-peer-vrf"
                    value={fields.vrf}
                    onValueChange={(vrf) => patch({ vrf })}
                    noneLabel={tc("none")}
                    disabled={loading}
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditMode ? tc("saving") : tc("creating")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              t("content.addPeer")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
