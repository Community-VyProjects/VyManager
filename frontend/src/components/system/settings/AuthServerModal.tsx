"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  leafText,
  systemSettingsService,
  type AuthServerValues,
  type RadiusServer,
  type TacacsServer,
} from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { failedSaveMessage } from "./save-results";
import {
  AUTH_PORT_BOUNDS,
  AUTH_TIMEOUT_BOUNDS,
  RADIUS_PRIORITY_BOUNDS,
  authServerProblem,
} from "./login-form";
import { rangeProblem } from "./settings-ranges";

export type AuthProtocol = "radius" | "tacacs";

interface Props {
  protocol: AuthProtocol;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = add a server */
  server: RadiusServer | TacacsServer | null;
  /** Every configured server of this protocol. */
  servers: (RadiusServer | TacacsServer)[];
  onSuccess: () => void;
}

/** Add or edit one RADIUS / TACACS+ server. The page passes a fresh `key` on every open. */
export function AuthServerModal({ protocol, open, onOpenChange, server, servers, onSuccess }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");
  const isEdit = !!server;
  const isRadius = protocol === "radius";
  const radius = server && "priority" in server ? server : null;
  const [address, setAddress] = useState(server?.server ?? "");
  const [values, setValues] = useState<AuthServerValues>({
    key: "",
    port: leafText(server?.port),
    priority: leafText(radius?.priority),
    timeout: leafText(radius?.timeout),
    disable: server?.disable ?? false,
  });
  const [loading, setLoading] = useState(false);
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
      setError(t(`auth.${problem}`));
      return;
    }
    const out = rangeProblem([
      [tc("port"), values.port, AUTH_PORT_BOUNDS],
      ...(isRadius
        ? ([
            [t("auth.priority"), values.priority, RADIUS_PRIORITY_BOUNDS],
            [tc("timeoutSeconds"), values.timeout, AUTH_TIMEOUT_BOUNDS],
          ] as [string, string, typeof AUTH_PORT_BOUNDS][])
        : []),
    ]);
    if (out) {
      setError(tc("rangeError", { field: out.field, min: out.min, max: out.max }));
      return;
    }

    setLoading(true);
    try {
      const name = server?.server ?? address.trim();
      const result = isRadius
        ? await systemSettingsService.saveRadiusServer(name, server as RadiusServer | null, values)
        : await systemSettingsService.saveTacacsServer(name, server as TacacsServer | null, values);
      const refused = failedSaveMessage(result, isEdit ? tc("operationFailed") : t("auth.addServerFailed"));
      if (refused) {
        setError(refused);
        return;
      }
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setLoading(false);
    }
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
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{isRadius ? t("auth.radiusDescription") : t("auth.tacacsDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <FormErrorLine message={error} />

          <div className="space-y-2">
            <Label htmlFor="auth-server-address">{t("auth.serverHost")}</Label>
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
            <Input
              id="auth-server-key"
              type="password"
              autoComplete="new-password"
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
                placeholder={isRadius ? "1812" : "49"}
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
                    placeholder={`${RADIUS_PRIORITY_BOUNDS.min}-${RADIUS_PRIORITY_BOUNDS.max}`}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="auth-server-timeout">{tc("timeoutSeconds")}</Label>
                  <Input
                    id="auth-server-timeout"
                    inputMode="numeric"
                    value={values.timeout}
                    onChange={(e) => update({ timeout: e.target.value })}
                    placeholder={`${AUTH_TIMEOUT_BOUNDS.min}-${AUTH_TIMEOUT_BOUNDS.max}`}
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
