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
import {
  dhcpServerService,
  failoverProblem,
  failoverValueProblem,
  type DHCPCapabilitiesResponse,
  type DHCPFailoverConfig,
} from "@/lib/api/dhcp-server";
import { caughtMessage } from "@/lib/api-error";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { usePickLists } from "@/hooks/usePickLists";
import { FormErrorLine } from "@/components/ui/form-error-line";

const PICKS = ["pki"] as const;

interface DHCPFailoverModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  failover?: DHCPFailoverConfig;
  capabilities: DHCPCapabilitiesResponse | null;
}

const failoverForm = (failover?: DHCPFailoverConfig): DHCPFailoverConfig => ({
  mode: failover?.mode ?? "",
  name: failover?.name ?? "",
  remote: failover?.remote ?? "",
  source_address: failover?.source_address ?? "",
  status: failover?.status ?? "",
  certificate: failover?.certificate ?? "",
  ca_certificate: failover?.ca_certificate ?? "",
});

export function DHCPFailoverModal({
  open,
  onOpenChange,
  onSuccess,
  failover,
  capabilities,
}: DHCPFailoverModalProps) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  const tp = useTranslations("dhcpv6Server.problems");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The page remounts this dialog on every open, so the form starts from the stored config.
  const [form, setForm] = useState<DHCPFailoverConfig>(() => failoverForm(failover));
  const failoverCaps = capabilities?.fields.failover;
  const modes = failoverCaps?.modes || [];
  const statuses = failoverCaps?.statuses || [];
  const canCert = capabilities?.fields.failover_certificate?.supported ?? false;

  const { lists: { pki }, error: pkiError } = usePickLists(PICKS, open && canCert);

  const set = (field: keyof DHCPFailoverConfig, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async () => {
    const labels = {
      name: tc("name"),
      remote: t("failover.remote"),
      source_address: tc("sourceAddress"),
      status: tc("status"),
    };
    const problem = failoverProblem(form);
    if (problem) {
      setError(problem.field ? tp("required", { label: labels[problem.field] }) : t("failover.certificatePair"));
      return;
    }
    const badValue = failoverValueProblem(form, failoverCaps?.address_families ?? []);
    if (badValue) {
      setError(t("catalog.valueInvalid", { field: labels[badValue.field], value: badValue.value }));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await dhcpServerService.saveFailover(failover, form, canCert);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("failover.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[480px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("failover.title")}</DialogTitle>
          <DialogDescription>{t("failover.description")}</DialogDescription>
        </DialogHeader>
        <fieldset disabled={loading} className="space-y-3 py-2 min-w-0">
          <div className="space-y-1">
            <Label htmlFor="failover-mode">{t("failover.mode")}</Label>
            <NamedListSelect
              id="failover-mode"
              value={form.mode ?? ""}
              names={modes}
              noneLabel={tc("notSet")}
              onValueChange={(v) => set("mode", v)}
              disabled={loading}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="failover-name">{tc("name")}</Label>
            <Input id="failover-name" value={form.name ?? ""} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="failover-remote">{t("failover.remote")}</Label>
            <Input
              id="failover-remote"
              className="font-mono"
              value={form.remote ?? ""}
              onChange={(e) => set("remote", e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="failover-source-address">{tc("sourceAddress")}</Label>
            <Input
              id="failover-source-address"
              className="font-mono"
              value={form.source_address ?? ""}
              onChange={(e) => set("source_address", e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="failover-status">{tc("status")}</Label>
            <NamedListSelect
              id="failover-status"
              value={form.status ?? ""}
              names={statuses}
              noneLabel={tc("notSet")}
              onValueChange={(v) => set("status", v)}
              disabled={loading}
            />
          </div>
          {canCert && (
            <>
              <div className="space-y-1">
                <Label htmlFor="failover-certificate">{t("failover.certificate")}</Label>
                <NamedListSelect
                  id="failover-certificate"
                  value={form.certificate ?? ""}
                  names={pki.storedCertificates}
                  onValueChange={(v) => set("certificate", v)}
                  disabled={loading}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="failover-ca-certificate">{t("failover.caCertificate")}</Label>
                <NamedListSelect
                  id="failover-ca-certificate"
                  value={form.ca_certificate ?? ""}
                  names={pki.cas}
                  onValueChange={(v) => set("ca_certificate", v)}
                  disabled={loading}
                />
              </div>
            </>
          )}
          <FormErrorLine message={pkiError} />
          <FormErrorLine message={error} />
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
