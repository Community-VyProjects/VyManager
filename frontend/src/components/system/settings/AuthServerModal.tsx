"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { systemSettingsService, type RadiusServer, type SystemRanges, type TacacsServer } from "@/lib/api/system-settings";
import { type AuthServerValues } from "@/lib/api/system-save-ops";
import { useSettingsSave } from "./EditableCard";
import { authServerProblem } from "./login-form";
import { firstRangeProblem } from "@/lib/validators/number-range";
import { isSecretMaskProblem, text } from "@/lib/save-ops";

export type AuthProtocol = "radius" | "tacacs";

interface Props {
  protocol: AuthProtocol;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = add a server */
  server: RadiusServer | TacacsServer | null;
  /** Every configured server of this protocol. */
  servers: (RadiusServer | TacacsServer)[];
  /** Capabilities `ranges` (port, priority and timeout bounds). */
  ranges: SystemRanges;
  onSuccess: () => Promise<void>;
}

/** Add or edit one RADIUS / TACACS+ server. The page passes a fresh `key` on every open. */
export function AuthServerModal({ protocol, open, onOpenChange, server, servers, ranges, onSuccess }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");
  const isEdit = !!server;
  const isRadius = protocol === "radius";
  const portRange = isRadius ? ranges.radius_server_port : ranges.tacacs_server_port;
  const radius = server && "priority" in server ? server : null;
  const [address, setAddress] = useState(server?.server ?? "");
  const [values, setValues] = useState<AuthServerValues>({
    key: "",
    port: text(server?.port),
    priority: text(radius?.priority),
    timeout: text(radius?.timeout),
    disable: server?.disable ?? false,
  });
  const { busy: loading, run } = useSettingsSave(onSuccess);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<AuthServerValues>) => setValues((prev) => ({ ...prev, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const problem = authServerProblem(
      { server: address, key: values.key, disable: values.disable },
      servers,
      server?.server ?? null,
    );
    if (problem) {
      if (problem === "exists") setError(tc("alreadyConfigured", { name: address.trim() }));
      else if (isSecretMaskProblem(problem)) setError(tc(problem, { field: t("auth.sharedKey") }));
      else setError(t(`auth.${problem}`));
      return;
    }
    const bad = firstRangeProblem(
      { port: values.port, priority: values.priority, timeout: values.timeout },
      {
        port: portRange,
        priority: isRadius ? ranges.radius_server_priority : undefined,
        timeout: isRadius ? ranges.radius_server_timeout : undefined,
      },
    );
    if (bad) {
      const labels = { port: tc("port"), priority: t("auth.priority"), timeout: tc("timeoutSeconds") };
      setError(tc("rangeError", { field: labels[bad.field], ...bad.range }));
      return;
    }

    const name = server?.server ?? address.trim();
    const send = () =>
      isRadius
        ? systemSettingsService.saveRadiusServer(name, server as RadiusServer | null, values)
        : systemSettingsService.saveTacacsServer(name, server as TacacsServer | null, values);
    if (await run(send, t("auth.serverSaved", { name }), setError)) onOpenChange(false);
  };

  const title = isRadius
    ? isEdit
      ? t("auth.editRadiusServer", { name: server.server })
      : t("auth.addRadiusServer")
    : isEdit
      ? t("auth.editTacacsServer", { name: server.server })
      : t("auth.addTacacsServer");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[480px] max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="auth-server-address">{t("auth.serverAddress")}</Label>
            <Input
              id="auth-server-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              disabled={isEdit}
              placeholder="192.0.2.10"
              autoComplete="off"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="auth-server-key">{t("auth.sharedKey")}</Label>
            <SecretInput
              id="auth-server-key"
              value={values.key}
              onChange={(e) => update({ key: e.target.value })}
              placeholder={isEdit ? t("leaveBlankToKeep") : t("auth.secretPlaceholder")}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-2">
              <Label htmlFor="auth-server-port">{tc("port")}</Label>
              <Input
                id="auth-server-port"
                inputMode="numeric"
                value={values.port}
                onChange={(e) => update({ port: e.target.value })}
                placeholder={tc("rangePlaceholder", { ...portRange })}
              />
            </div>
            {isRadius && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="auth-server-priority">{t("auth.priority")}</Label>
                  <Input
                    id="auth-server-priority"
                    inputMode="numeric"
                    value={values.priority}
                    onChange={(e) => update({ priority: e.target.value })}
                    placeholder={tc("rangePlaceholder", { ...ranges.radius_server_priority })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="auth-server-timeout">{tc("timeoutSeconds")}</Label>
                  <Input
                    id="auth-server-timeout"
                    inputMode="numeric"
                    value={values.timeout}
                    onChange={(e) => update({ timeout: e.target.value })}
                    placeholder={tc("rangePlaceholder", { ...ranges.radius_server_timeout })}
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="auth-server-disable"
              checked={values.disable}
              onCheckedChange={(v) => update({ disable: v === true })}
            />
            <Label htmlFor="auth-server-disable">{t("auth.disableServer")}</Label>
          </div>

          <FormErrorLine message={error} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? tc("saving") : isEdit ? tc("saveChanges") : tc("addServer")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
