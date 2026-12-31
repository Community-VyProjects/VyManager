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
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { VrfMultiSelect } from "@/components/ui/vrf-multi-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NumberField } from "@/components/ui/number-field";
import { sshService, type SSHCapabilities, type SSHConfig } from "@/lib/api/ssh";
import { sshProblem, type SSHRanges } from "@/lib/api/ssh-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { listEditor, withDraftValue } from "@/lib/multi-value-drafts";
import { canonicalAddress } from "@/lib/validators/ip-address";
import { wholeText } from "@/lib/validators/number-range";
import { keywordOptions } from "@/lib/keyword-options";
import { useSSHProblemMessage } from "./ssh-form";

interface SSHConnectionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SSHConfig;
  capabilities: SSHCapabilities;
  ranges: SSHRanges;
  onSuccess: () => void;
}

export function SSHConnectionModal({
  open,
  onOpenChange,
  config,
  capabilities,
  ranges,
  onSuccess,
}: SSHConnectionModalProps) {
  const t = useTranslations("ssh");
  const tc = useTranslations("common");
  const problemMessage = useSSHProblemMessage();
  const defaults = capabilities.defaults;

  const [ports, setPorts] = useState<string[]>(config.ports);
  const [portDraft, setPortDraft] = useState("");
  const [listenAddresses, setListenAddresses] = useState<string[]>(config.listen_addresses);
  const [listenDraft, setListenDraft] = useState("");
  const [vrfs, setVrfs] = useState<string[]>(config.vrfs);
  const [loglevel, setLoglevel] = useState(config.loglevel ?? "");
  const [keepalive, setKeepalive] = useState(config.client_keepalive_interval ?? "");
  const [rekeyData, setRekeyData] = useState(config.rekey.data ?? "");
  const [rekeyTime, setRekeyTime] = useState(config.rekey.time ?? "");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editList = listEditor(() => setError(null));

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const next: SSHConfig = {
      ...config,
      // Compared by the keys the save check's duplicate test uses.
      ports: withDraftValue(ports, portDraft, wholeText),
      listen_addresses: withDraftValue(listenAddresses, listenDraft, canonicalAddress),
      vrfs,
      loglevel: loglevel || null,
      client_keepalive_interval: keepalive,
      rekey: { data: rekeyData, time: rekeyTime },
    };
    const problem = sshProblem(next, ranges);
    if (problem) {
      setError(problemMessage(problem));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await sshService.updateConfig(config, next, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("connection.saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("connection.title")}</DialogTitle>
          <DialogDescription>{t("connection.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-5 py-1 min-w-0">
          <MultiValueInput
            id="ssh-ports"
            label={t("content.ports")}
            placeholder={tc("defaultPlaceholder", { value: defaults.port ?? "" })}
            values={ports}
            onChange={editList(setPorts)}
            draft={portDraft}
            onDraftChange={editList(setPortDraft)}
            compareKey={wholeText}
            addLabel={tc("addValue", { label: t("content.ports") })}
            removeLabel={(value) => tc("removeValue", { value })}
          />

          <Separator />

          <MultiValueInput
            id="ssh-listen-addresses"
            label={t("content.listenAddresses")}
            placeholder={t("connection.listenPlaceholder")}
            values={listenAddresses}
            onChange={editList(setListenAddresses)}
            draft={listenDraft}
            onDraftChange={editList(setListenDraft)}
            compareKey={canonicalAddress}
            addLabel={tc("addValue", { label: t("content.listenAddresses") })}
            removeLabel={(value) => tc("removeValue", { value })}
          />

          <Separator />

          <div className="space-y-2">
            <Label htmlFor="ssh-vrfs" className="text-sm font-medium">
              {t("content.vrfs")}
            </Label>
            <VrfMultiSelect
              id="ssh-vrfs"
              values={vrfs}
              onChange={editList(setVrfs)}
              placeholder={t("connection.selectVrf")}
              extraOptions={keywordOptions(capabilities.values.vrf_keywords, { default: tc("default") })}
              disabled={submitting}
            />
          </div>

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="ssh-loglevel" className="text-sm font-medium">
              {t("content.logLevel")}
            </Label>
            <NamedListSelect
              id="ssh-loglevel"
              value={loglevel}
              names={capabilities.values.loglevels || []}
              onValueChange={editList(setLoglevel)}
              noneLabel={tc("defaultPlaceholder", { value: defaults.loglevel ?? "" })}
              disabled={submitting}
            />
          </div>

          <NumberField
            id="ssh-keepalive"
            className="space-y-1.5"
            labelClassName="text-sm font-medium"
            label={t("connection.keepaliveInterval")}
            range={ranges.client_keepalive_interval}
            value={keepalive}
            onChange={editList(setKeepalive)}
          />

          <Separator />

          <div className="space-y-2">
            <Label className="text-sm font-medium">{t("connection.rekeyLimits")}</Label>
            <div className="grid grid-cols-2 gap-4">
              <NumberField
                id="ssh-rekey-data"
                className="space-y-1.5"
                labelClassName="text-xs font-medium"
                label={t("connection.dataMb")}
                range={ranges.rekey_data}
                value={rekeyData}
                onChange={editList(setRekeyData)}
              />
              <NumberField
                id="ssh-rekey-time"
                className="space-y-1.5"
                labelClassName="text-xs font-medium"
                label={t("connection.timeMinutes")}
                range={ranges.rekey_time}
                value={rekeyTime}
                onChange={editList(setRekeyTime)}
              />
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
