"use client";

import { useState, type FormEvent } from "react";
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
import { Loader2 } from "lucide-react";
import type { BabelInterface, BabelCapabilities } from "@/lib/api/babel";
import {
  BABEL_INTERFACE_NUMBERS,
  babelInterfaceProblem,
  babelRange,
  type BabelInterfaceDraft,
  type BabelInterfaceNumberField,
} from "@/lib/api/babel-save-ops";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { useTranslations } from "next-intl";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useBabelProblemText } from "./useBabelProblemText";
import { text } from "@/lib/save-ops";

/** Select item that switches the channel to a number entry. */
const CHANNEL_NUMBER = "__number__";

interface BabelInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (config: BabelInterfaceDraft) => Promise<void>;
  existingInterface?: BabelInterface | null;
  /** Interfaces that already have a Babel node; Add offers only the others. */
  configuredInterfaces: string[];
  capabilities?: BabelCapabilities | null;
}

/** Input id and label key of each numeric leaf, in the order the form shows them. */
const NUMBER_INPUTS = {
  hello_interval: { id: "babel-iface-hello", label: "interfaceModal.helloInterval" },
  update_interval: { id: "babel-iface-update", label: "interfaceModal.updateInterval" },
  rxcost: { id: "babel-iface-rxcost", label: "interfaces.rxCost" },
  max_rtt_penalty: { id: "babel-iface-max-rtt", label: "interfaceModal.maxRttPenalty" },
  rtt_decay: { id: "babel-iface-rtt-decay", label: "interfaceModal.rttDecay" },
  rtt_min: { id: "babel-iface-rtt-min", label: "interfaceModal.rttMin" },
  rtt_max: { id: "babel-iface-rtt-max", label: "interfaceModal.rttMax" },
} as const satisfies Record<BabelInterfaceNumberField, { id: string; label: string }>;

/** The timing and cost leaves; the rest are the RTT leaves. */
const TIMING_FIELDS: readonly BabelInterfaceNumberField[] = ["hello_interval", "update_interval", "rxcost"];

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function BabelInterfaceModal({
  open,
  onOpenChange,
  onSubmit,
  existingInterface,
  configuredInterfaces,
  capabilities,
}: BabelInterfaceModalProps) {
  const t = useTranslations("babel");
  const tc = useTranslations("common");
  const problemText = useBabelProblemText();
  const isEditMode = !!existingInterface;

  const loadedChannel = existingInterface?.channel ?? "";
  const loadedNumber = /^\d+$/.test(loadedChannel);

  const [name, setName] = useState(existingInterface?.name ?? "");
  const [type, setType] = useState(existingInterface?.type ?? "");
  // "" (not set), a channel keyword, or CHANNEL_NUMBER with channelNumber.
  const [channelChoice, setChannelChoice] = useState(loadedNumber ? CHANNEL_NUMBER : loadedChannel);
  const [channelNumber, setChannelNumber] = useState(loadedNumber ? loadedChannel : "");
  const [splitHorizon, setSplitHorizon] = useState(existingInterface?.split_horizon ?? "");
  const [enableTimestamps, setEnableTimestamps] = useState(existingInterface?.enable_timestamps ?? false);
  const [numbers, setNumbers] = useState(
    () => Object.fromEntries(
      BABEL_INTERFACE_NUMBERS.map(({ field }) => [field, text(existingInterface?.[field])]),
    ) as Record<BabelInterfaceNumberField, string>,
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const channelRange = babelRange(capabilities, "channel");

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const draft: BabelInterfaceDraft = {
      name,
      type,
      channel: channelChoice === CHANNEL_NUMBER ? channelNumber : channelChoice,
      split_horizon: splitHorizon,
      enable_timestamps: enableTimestamps,
      ...numbers,
    };
    // "Channel number" picked with an empty box is a missing number, not a cleared channel.
    if (channelChoice === CHANNEL_NUMBER && !channelNumber.trim() && channelRange) {
      setError(problemText({ key: "channelRange", ...channelRange }));
      return;
    }
    const problem = babelInterfaceProblem(existingInterface ?? null, draft, capabilities, configuredInterfaces);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    try {
      setLoading(true);
      setError(null);
      await onSubmit(draft);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  const numberField = ({ field, range: rangeKey }: (typeof BABEL_INTERFACE_NUMBERS)[number]) => {
    const range = babelRange(capabilities, rangeKey);
    const { id, label } = NUMBER_INPUTS[field];
    return (
      <div key={field} className="space-y-2">
        <Label htmlFor={id}>{t(label)}</Label>
        <Input
          id={id}
          type="text"
          inputMode="numeric"
          value={numbers[field]}
          onChange={(e) => setNumbers((prev) => ({ ...prev, [field]: e.target.value }))}
          placeholder={range ? tc("rangePlaceholder", range) : ""}
          disabled={loading}
        />
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("interfaceModal.titleEdit") : t("interfaceModal.titleAdd")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("interfaceModal.descriptionEdit", { name: existingInterface?.name ?? "" })
              : t("interfaceModal.descriptionAdd")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-6 pb-2">
            {/* Basic Settings */}
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="babel-iface-name">{t("fields.interface")}</Label>
                <InterfaceSelect
                  id="babel-iface-name"
                  value={name}
                  onValueChange={setName}
                  disabled={isEditMode || loading}
                  className={isEditMode ? "bg-muted" : ""}
                  placeholder={tc("selectInterface")}
                  filter={(item) => isEditMode || !configuredInterfaces.includes(item.name)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="babel-iface-type">{t("fields.type")}</Label>
                <NamedListSelect
                  id="babel-iface-type"
                  value={type}
                  names={capabilities?.features.interfaces.type_values || []}
                  onValueChange={setType}
                  disabled={loading}
                  noneLabel={tc("notSet")}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="babel-iface-channel">{t("fields.channel")}</Label>
                <NamedListSelect
                  id="babel-iface-channel"
                  value={channelChoice}
                  names={[
                    ...(capabilities?.features.interfaces.channel_keywords || []),
                    CHANNEL_NUMBER,
                  ]}
                  onValueChange={setChannelChoice}
                  disabled={loading}
                  noneLabel={tc("notSet")}
                  labels={{ [CHANNEL_NUMBER]: t("interfaceModal.channelNumber") }}
                />
                {channelChoice === CHANNEL_NUMBER && (
                  <Input
                    id="babel-iface-channel-number"
                    type="text"
                    inputMode="numeric"
                    aria-label={t("interfaceModal.channelNumber")}
                    value={channelNumber}
                    onChange={(e) => setChannelNumber(e.target.value)}
                    placeholder={channelRange ? tc("rangePlaceholder", channelRange) : ""}
                    disabled={loading}
                  />
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="babel-iface-split-horizon">{t("fields.splitHorizon")}</Label>
                <NamedListSelect
                  id="babel-iface-split-horizon"
                  value={splitHorizon}
                  names={capabilities?.features.interfaces.split_horizon_values || []}
                  onValueChange={setSplitHorizon}
                  disabled={loading}
                  noneLabel={tc("notSet")}
                />
              </div>

              <div className="flex items-center space-x-3 rounded-lg border p-3">
                <Checkbox
                  id="babel-iface-timestamps"
                  checked={enableTimestamps}
                  disabled={loading}
                  onCheckedChange={(checked) => setEnableTimestamps(checked === true)}
                />
                <Label htmlFor="babel-iface-timestamps" className="cursor-pointer">
                  {t("interfaceModal.enableTimestamps")}
                </Label>
              </div>
            </div>

            {/* Timing & Cost */}
            <div className="space-y-3">
              <p className="text-sm font-medium">{t("interfaceModal.timingCost")}</p>
              <div className="grid grid-cols-2 gap-4">
                {BABEL_INTERFACE_NUMBERS.filter(({ field }) => TIMING_FIELDS.includes(field)).map(numberField)}
              </div>
            </div>

            {/* RTT Settings */}
            <div className="space-y-3">
              <p className="text-sm font-medium">{t("interfaceModal.rttSettings")}</p>
              <div className="grid grid-cols-2 gap-4">
                {BABEL_INTERFACE_NUMBERS.filter(({ field }) => !TIMING_FIELDS.includes(field)).map(numberField)}
              </div>
            </div>
          </div>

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
                tc("addInterface")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
