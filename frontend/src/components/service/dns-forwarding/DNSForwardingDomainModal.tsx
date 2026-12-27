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
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Plus, Trash2 } from "lucide-react";
import {
  dnsForwardingService,
  type DNSForwardingCapabilities,
  type DomainForwarder,
} from "@/lib/api/dns-forwarding";
import {
  domainDraftFromConfig,
  domainProblem,
  emptyNameServerRow,
  type DomainDraft,
  type NameServerRowDraft,
} from "@/lib/api/dns-forwarding-save-ops";
import type { ApiError } from "@/lib/types/api";
import { useProblemText } from "./DNSForwardingFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored forwarder being edited; null adds one. */
  domain: DomainForwarder | null;
  /** Every configured forwarder domain (Add may not reuse one). */
  existingDomains: string[];
  capabilities: DNSForwardingCapabilities;
  onSuccess: () => void;
}

export function DNSForwardingDomainModal({
  open,
  onOpenChange,
  domain,
  existingDomains,
  capabilities,
  onSuccess,
}: Props) {
  const t = useTranslations("dnsForwarding");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const isEdit = domain !== null;
  const [draft, setDraft] = useState<DomainDraft>(() => {
    const seeded = domainDraftFromConfig(domain);
    return seeded.nameServers.length > 0 ? seeded : { ...seeded, nameServers: [emptyNameServerRow()] };
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<DomainDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const updateServer = (index: number, patch: Partial<NameServerRowDraft>) =>
    update({ nameServers: draft.nameServers.map((ns, i) => (i === index ? { ...ns, ...patch } : ns)) });

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = domainProblem(domain, draft, existingDomains, capabilities.ranges);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dnsForwardingService.saveDomain(domain, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("domain.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const portRange = capabilities.ranges.name_server_port;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("domain.editTitle") : t("domain.addTitle")}</DialogTitle>
          <DialogDescription>{t("domain.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="dnsf-domain">{t("labels.domain")}</Label>
            <Input
              id="dnsf-domain"
              value={draft.domain}
              onChange={(e) => update({ domain: e.target.value })}
              disabled={isEdit}
              className="font-mono"
            />
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">{t("labels.nameServers")}</p>
            {draft.nameServers.map((ns, index) => (
              <div key={ns.id} className="flex gap-2">
                <Input
                  aria-label={t("labels.ipAddress")}
                  placeholder={t("labels.ipAddress")}
                  value={ns.ip}
                  onChange={(e) => updateServer(index, { ip: e.target.value })}
                  className="flex-1 font-mono"
                />
                <Input
                  aria-label={t("labels.port")}
                  inputMode="numeric"
                  placeholder={portRange ? tc("rangePlaceholder", { min: portRange.min, max: portRange.max }) : t("labels.port")}
                  value={ns.port}
                  onChange={(e) => updateServer(index, { port: e.target.value })}
                  className="w-32 font-mono"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-destructive hover:text-destructive"
                  aria-label={tc("removeValue", { value: ns.ip || t("labels.ipAddress") })}
                  onClick={() => update({ nameServers: draft.nameServers.filter((_, i) => i !== index) })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => update({ nameServers: [...draft.nameServers, emptyNameServerRow()] })}
            >
              <Plus className="h-4 w-4 mr-2" />
              {t("content.addNameServer")}
            </Button>
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Checkbox
                id="dnsf-domain-addnta"
                checked={draft.addnta}
                onCheckedChange={(c) => update({ addnta: c === true })}
              />
              <Label htmlFor="dnsf-domain-addnta" className="cursor-pointer">{t("labels.addnta")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="dnsf-domain-rd"
                checked={draft.recursionDesired}
                onCheckedChange={(c) => update({ recursionDesired: c === true })}
              />
              <Label htmlFor="dnsf-domain-rd" className="cursor-pointer">{t("labels.recursionDesired")}</Label>
            </div>
          </div>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? tc("saveChanges") : t("content.addDomain")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
