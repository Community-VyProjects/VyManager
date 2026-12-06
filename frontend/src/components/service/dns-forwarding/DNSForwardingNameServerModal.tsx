"use client";

import { useState, type FormEvent } from "react";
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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import {
  dnsForwardingService,
  type DNSForwardingCapabilities,
  type DNSForwardingConfig,
  type NameServerEntry,
} from "@/lib/api/dns-forwarding";
import {
  nameServerDraftFromConfig,
  nameServerProblem,
  type NameServerDraft,
} from "@/lib/api/dns-forwarding-save-ops";
import type { ApiError } from "@/lib/types/api";
import { NumberField, useProblemText } from "./DNSForwardingFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored name server being edited; null adds one. */
  nameServer: NameServerEntry | null;
  config: DNSForwardingConfig;
  capabilities: DNSForwardingCapabilities;
  onSuccess: () => void;
}

export function DNSForwardingNameServerModal({
  open,
  onOpenChange,
  nameServer,
  config,
  capabilities,
  onSuccess,
}: Props) {
  const t = useTranslations("dnsForwarding");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const isEdit = nameServer !== null;
  const [draft, setDraft] = useState<NameServerDraft>(() => nameServerDraftFromConfig(nameServer));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<NameServerDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = nameServerProblem(nameServer, draft, config, capabilities.ranges);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dnsForwardingService.saveNameServer(nameServer, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("nameServer.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("nameServer.editTitle") : t("content.addNameServer")}</DialogTitle>
          <DialogDescription>{t("nameServer.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="dnsf-ns-ip">{t("labels.ipAddress")}</Label>
            <Input
              id="dnsf-ns-ip"
              value={draft.ip}
              onChange={(e) => update({ ip: e.target.value })}
              disabled={isEdit}
              className="font-mono"
            />
          </div>
          <NumberField
            id="dnsf-ns-port"
            label={t("labels.port")}
            value={draft.port}
            onChange={(port) => update({ port })}
            range={capabilities.ranges.name_server_port}
          />

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? tc("saveChanges") : tc("add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
