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
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { sshService, type SSHCapabilities, type SSHConfig } from "@/lib/api/ssh";
import { sshProblem, type SSHRanges } from "@/lib/api/ssh-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { SSHAlgorithmSelect } from "./SSHAlgorithmSelect";
import { useSSHProblemMessage } from "./ssh-form";
import { listEditor } from "@/lib/multi-value-pending";

interface SSHAlgorithmsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SSHConfig;
  capabilities: SSHCapabilities;
  ranges: SSHRanges;
  onSuccess: () => void;
}

export function SSHAlgorithmsModal({
  open,
  onOpenChange,
  config,
  capabilities,
  ranges,
  onSuccess,
}: SSHAlgorithmsModalProps) {
  const t = useTranslations("ssh");
  const tc = useTranslations("common");
  const problemMessage = useSSHProblemMessage();
  const values = capabilities.values;

  const [ciphers, setCiphers] = useState<string[]>(config.ciphers);
  const [macs, setMacs] = useState<string[]>(config.macs);
  const [keyExchanges, setKeyExchanges] = useState<string[]>(config.key_exchanges);
  const [hostkeyAlgorithms, setHostkeyAlgorithms] = useState<string[]>(config.hostkey_algorithms);
  const [pubkeyAlgorithms, setPubkeyAlgorithms] = useState<string[]>(config.pubkey_accepted_algorithms);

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
      ciphers,
      macs,
      key_exchanges: keyExchanges,
      hostkey_algorithms: hostkeyAlgorithms,
      pubkey_accepted_algorithms: pubkeyAlgorithms,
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
      setError(caughtMessage(err, t("algorithms.saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("content.cryptoAlgorithms")}</DialogTitle>
          <DialogDescription>{t("algorithms.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-5 py-1 min-w-0">
          <SSHAlgorithmSelect
            label={t("content.ciphers")}
            options={values.ciphers || []}
            selected={ciphers}
            onChange={editList(setCiphers)}
            disabled={submitting}
          />
          <Separator />
          <SSHAlgorithmSelect
            label={t("content.macs")}
            options={values.macs || []}
            selected={macs}
            onChange={editList(setMacs)}
            disabled={submitting}
          />
          <Separator />
          <SSHAlgorithmSelect
            label={t("content.keyExchange")}
            options={values.key_exchanges || []}
            selected={keyExchanges}
            onChange={editList(setKeyExchanges)}
            disabled={submitting}
          />
          <Separator />
          <SSHAlgorithmSelect
            label={t("content.hostKeyAlgorithms")}
            options={values.hostkey_algorithms || []}
            selected={hostkeyAlgorithms}
            onChange={editList(setHostkeyAlgorithms)}
            disabled={submitting}
          />
          <Separator />
          <SSHAlgorithmSelect
            label={t("content.pubkeyAlgorithms")}
            options={values.pubkey_accepted_algorithms || []}
            selected={pubkeyAlgorithms}
            onChange={editList(setPubkeyAlgorithms)}
            disabled={submitting}
          />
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
