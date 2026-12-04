"use client";

import { useState, useEffect } from "react";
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
import { AlertCircle, Loader2, Server } from "lucide-react";
import { l2tpService, L2TPRadiusServer } from "@/lib/api/l2tp";
import { ApiError } from "@/lib/types/api";

interface RadiusServerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingServer: L2TPRadiusServer | null;
}

export function RadiusServerModal({
  open,
  onOpenChange,
  onSuccess,
  existingServer,
}: RadiusServerModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const isEdit = !!existingServer;

  const [address, setAddress] = useState("");
  const [key, setKey] = useState("");
  const [port, setPort] = useState("");
  const [acctPort, setAcctPort] = useState("");
  const [priority, setPriority] = useState("");
  const [failTime, setFailTime] = useState("");
  const [disabled, setDisabled] = useState(false);
  const [backup, setBackup] = useState(false);
  const [disableAccounting, setDisableAccounting] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      if (existingServer) {
        setAddress(existingServer.address);
        setKey("");
        setPort(existingServer.port || "");
        setAcctPort(existingServer.acct_port || "");
        setPriority(existingServer.priority || "");
        setFailTime(existingServer.fail_time || "");
        setDisabled(existingServer.disabled || false);
        setBackup(existingServer.backup || false);
        setDisableAccounting(existingServer.disable_accounting || false);
      } else {
        setAddress("");
        setKey("");
        setPort("");
        setAcctPort("");
        setPriority("");
        setFailTime("");
        setDisabled(false);
        setBackup(false);
        setDisableAccounting(false);
      }
      setError(null);
    }
  }, [open, existingServer]);

  const handleSubmit = async () => {
    if (!address.trim()) { setError(t("radiusServer.addressRequired")); return; }

    setLoading(true);
    setError(null);

    try {
      const config = {
        key: key || undefined,
        port: port.trim() || undefined,
        acct_port: acctPort.trim() || undefined,
        priority: priority.trim() || undefined,
        fail_time: failTime.trim() || undefined,
        disabled,
        backup,
        disable_accounting: disableAccounting,
      };
      const result = isEdit
        ? await l2tpService.updateRadiusServer(existingServer!, config)
        : await l2tpService.createRadiusServer(address.trim(), config);

      if (result.success) {
        onOpenChange(false);
        onSuccess();
      } else {
        setError(result.error || t("radiusServer.saveFailed"));
      }
    } catch (err) {
      setError((err as ApiError).message || t("radiusServer.saveFailed"));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Server className="h-5 w-5 text-primary" />
            {isEdit ? t("radiusServer.titleEdit") : t("radiusServer.titleAdd")}
          </DialogTitle>
          <DialogDescription>{t("radiusServer.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("radiusServer.serverAddress")}</Label>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="10.0.0.100" disabled={isEdit} />
          </div>
          <div className="space-y-2">
            <Label>{t("radiusServer.sharedKey")}</Label>
            <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={isEdit ? t("shared.keepCurrentBlank") : t("radiusServer.enterSharedKey")} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>{t("radiusServer.authPort")}</Label>
              <Input value={port} onChange={(e) => setPort(e.target.value)} placeholder="1812" />
            </div>
            <div className="space-y-2">
              <Label>{t("radiusServer.accountingPort")}</Label>
              <Input value={acctPort} onChange={(e) => setAcctPort(e.target.value)} placeholder="1813" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>{t("radiusServer.priority")}</Label>
              <Input value={priority} onChange={(e) => setPriority(e.target.value)} placeholder="1" />
            </div>
            <div className="space-y-2">
              <Label>{t("radiusServer.failTime")}</Label>
              <Input value={failTime} onChange={(e) => setFailTime(e.target.value)} placeholder="60" />
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox id="srv-disabled" checked={disabled} onCheckedChange={(v) => setDisabled(!!v)} />
              <Label htmlFor="srv-disabled" className="cursor-pointer">{t("shared.disabledOption")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="srv-backup" checked={backup} onCheckedChange={(v) => setBackup(!!v)} />
              <Label htmlFor="srv-backup" className="cursor-pointer">{t("radiusServer.backupServer")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="srv-no-acct" checked={disableAccounting} onCheckedChange={(v) => setDisableAccounting(!!v)} />
              <Label htmlFor="srv-no-acct" className="cursor-pointer">{t("radiusServer.disableAccounting")}</Label>
            </div>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive whitespace-pre-wrap">{error}</p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : t("radiusServer.adding")}</> : isEdit ? tc("saveChanges") : t("radiusServer.addServer")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
