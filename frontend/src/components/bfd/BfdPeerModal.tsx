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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { VrfSelect } from "@/components/ui/vrf-select";
import { AlertCircle, Loader2 } from "lucide-react";
import { thrownMessage } from "@/lib/api-error";
import type { BfdCapabilities, BfdPeer } from "@/lib/api/bfd";
import {
  bfdPeerFields,
  bfdPeerMinimumTtl,
  bfdPeerProblem,
  type BfdPeerFields,
} from "@/lib/api/bfd-save-ops";
import { BfdNumberField, BfdTimerInputs } from "./BfdTimerInputs";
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
  capabilities: BfdCapabilities | null;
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
  const echoSupported = capabilities?.features.echo_mode.supported ?? false;
  const multihopSupported = capabilities?.features.multihop.supported ?? false;
  const vrfSupported = capabilities?.features.vrf.supported ?? false;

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
    const problem = bfdPeerProblem(existingPeer, fields, peerAddresses);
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
      setError(thrownMessage(err, t("errors.savePeer")));
    } finally {
      setLoading(false);
    }
  };

  const check = (id: string, label: string, checked: boolean, onChange: (value: boolean) => void) => (
    <div className="flex items-center space-x-3">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onChange(value === true)}
        disabled={loading}
      />
      <Label htmlFor={id} className="cursor-pointer">
        {label}
      </Label>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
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

        <ScrollArea className="flex-1 min-h-0 pr-4">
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
                {check("bfd-peer-shutdown", t("content.shutdown"), fields.shutdown, (shutdown) => patch({ shutdown }))}
                {check("bfd-peer-passive", t("form.passiveMode"), fields.passive, (passive) => patch({ passive }))}
                {echoSupported &&
                  check("bfd-peer-echo-mode", t("form.echoMode"), fields.echoMode, (echoMode) => patch({ echoMode }))}
                {multihopSupported &&
                  check("bfd-peer-multihop", t("content.multihop"), fields.multihop, (multihop) => patch({ multihop }))}
              </div>
            </div>

            <BfdTimerInputs idPrefix="bfd-peer" fields={fields} onChange={patch} disabled={loading} />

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
                    value={bfdPeerMinimumTtl(fields)}
                    onChange={(minimumTtl) => patch({ minimumTtl })}
                    disabled={loading || !fields.multihop}
                  />
                )}

                {vrfSupported && (
                  <div className="space-y-2">
                    <Label htmlFor="bfd-peer-vrf">{t("content.vrf")}</Label>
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
        </ScrollArea>

        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive whitespace-pre-wrap">{error}</p>
          </div>
        )}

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
