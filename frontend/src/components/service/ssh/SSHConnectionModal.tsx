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
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { VrfMultiSelect } from "@/components/ui/vrf-multi-select";
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import { sshService, type SSHCapabilities, type SSHConfig } from "@/lib/api/ssh";
import { sshProblem, type SSHRanges } from "@/lib/api/ssh-save-ops";
import type { ApiError } from "@/lib/types/api";
import { useSSHProblemMessage, withPending } from "./ssh-form";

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

  const edit = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const next: SSHConfig = {
      ...config,
      ports: withPending(ports, portDraft),
      listen_addresses: withPending(listenAddresses, listenDraft),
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
      setError((err as ApiError).message || t("connection.saveFailed"));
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

        <div className="space-y-5 py-1">
          <MultiValueInput
            id="ssh-ports"
            type="number"
            label={t("content.ports")}
            placeholder={t("content.defaultValue", { value: defaults.port ?? "" })}
            values={ports}
            onChange={edit(setPorts)}
            draft={portDraft}
            onDraftChange={edit(setPortDraft)}
          />

          <Separator />

          <MultiValueInput
            id="ssh-listen-addresses"
            label={t("content.listenAddresses")}
            placeholder={t("connection.listenPlaceholder")}
            values={listenAddresses}
            onChange={edit(setListenAddresses)}
            draft={listenDraft}
            onDraftChange={edit(setListenDraft)}
          />

          <Separator />

          <div className="space-y-2">
            <Label htmlFor="ssh-vrfs" className="text-sm font-medium">
              {t("content.vrfs")}
            </Label>
            <VrfMultiSelect
              id="ssh-vrfs"
              values={vrfs}
              onChange={edit(setVrfs)}
              placeholder={t("connection.selectVrf")}
              extraOptions={[{ label: tc("default"), value: "default" }]}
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
              onValueChange={edit(setLoglevel)}
              noneLabel={t("content.defaultValue", { value: defaults.loglevel ?? "" })}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ssh-keepalive" className="text-sm font-medium">
              {t("connection.keepaliveInterval")}
            </Label>
            <Input
              id="ssh-keepalive"
              type="number"
              min={ranges.client_keepalive_interval.min}
              max={ranges.client_keepalive_interval.max}
              value={keepalive}
              onChange={(e) => edit(setKeepalive)(e.target.value)}
            />
          </div>

          <Separator />

          <div className="space-y-2">
            <Label className="text-sm font-medium">{t("connection.rekeyLimits")}</Label>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="ssh-rekey-data" className="text-xs font-medium">
                  {t("connection.dataMb")}
                </Label>
                <Input
                  id="ssh-rekey-data"
                  type="number"
                  min={ranges.rekey_data.min}
                  max={ranges.rekey_data.max}
                  value={rekeyData}
                  onChange={(e) => edit(setRekeyData)(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ssh-rekey-time" className="text-xs font-medium">
                  {t("connection.timeMinutes")}
                </Label>
                <Input
                  id="ssh-rekey-time"
                  type="number"
                  min={ranges.rekey_time.min}
                  max={ranges.rekey_time.max}
                  value={rekeyTime}
                  onChange={(e) => edit(setRekeyTime)(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>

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
