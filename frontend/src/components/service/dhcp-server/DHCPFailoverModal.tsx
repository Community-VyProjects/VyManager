"use client";

import { useEffect, useState } from "react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { pkiService } from "@/lib/api/pki";
import {
  dhcpServerService,
  type DHCPCapabilitiesResponse,
  type DHCPFailoverConfig,
} from "@/lib/api/dhcp-server";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";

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
  const tp = useTranslations("pki");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The page remounts this dialog on every open, so the form starts from the stored config.
  const [form, setForm] = useState<DHCPFailoverConfig>(() => failoverForm(failover));
  const [certs, setCerts] = useState<string[]>([]);
  const [cas, setCas] = useState<string[]>([]);
  const failoverCaps = capabilities?.fields.failover;
  const modes = failoverCaps?.modes || [];
  const statuses = failoverCaps?.statuses || [];
  const canCert = capabilities?.fields.failover_certificate?.supported ?? false;

  // The certificate names come from PKI; state is set only once the read answers.
  useEffect(() => {
    if (!open || !canCert) return;
    pkiService
      .getConfig()
      .then((pki) => {
        setCerts(pki.certificates.map((c) => c.name));
        setCas(pki.ca.map((c) => c.name));
      })
      .catch((err) => {
        setCerts([]);
        setCas([]);
        setError(caughtMessage(err, tp("page.failedToLoad")));
      });
  }, [open, canCert, tp]);

  const set = (field: keyof DHCPFailoverConfig, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value === "__none__" ? "" : value }));
  };

  const handleSubmit = async () => {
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
            <Select value={form.mode || "__none__"} onValueChange={(v) => set("mode", v)} disabled={loading}>
              <SelectTrigger id="failover-mode">
                <SelectValue placeholder={t("unset")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{t("unset")}</SelectItem>
                {modes.map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {mode}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
            <Label htmlFor="failover-source-address">{t("failover.sourceAddress")}</Label>
            <Input
              id="failover-source-address"
              className="font-mono"
              value={form.source_address ?? ""}
              onChange={(e) => set("source_address", e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="failover-status">{tc("status")}</Label>
            <Select value={form.status || "__none__"} onValueChange={(v) => set("status", v)} disabled={loading}>
              <SelectTrigger id="failover-status">
                <SelectValue placeholder={t("unset")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{t("unset")}</SelectItem>
                {statuses.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {canCert && (
            <>
              <div className="space-y-1">
                <Label htmlFor="failover-certificate">{t("failover.certificate")}</Label>
                <Select
                  value={form.certificate || "__none__"}
                  onValueChange={(v) => set("certificate", v)}
                  disabled={loading}
                >
                  <SelectTrigger id="failover-certificate">
                    <SelectValue placeholder={tc("none")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{tc("none")}</SelectItem>
                    {certs.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="failover-ca-certificate">{t("failover.caCertificate")}</Label>
                <Select
                  value={form.ca_certificate || "__none__"}
                  onValueChange={(v) => set("ca_certificate", v)}
                  disabled={loading}
                >
                  <SelectTrigger id="failover-ca-certificate">
                    <SelectValue placeholder={tc("none")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{tc("none")}</SelectItem>
                    {cas.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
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
