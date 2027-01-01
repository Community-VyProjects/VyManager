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
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Key, Loader2 } from "lucide-react";
import { pppoeServerService, PPPoECapabilities, PPPoEConfigResponse } from "@/lib/api/pppoe-server";
import type { PPPoEAuthDraft } from "@/lib/api/pppoe-server-save-ops";
import { authModeProblem } from "@/lib/api/accel-ppp-rules";
import { caughtMessage } from "@/lib/api-error";

interface AuthSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  config: PPPoEConfigResponse;
  capabilities: PPPoECapabilities | null;
}

/** Labels for the `authentication mode` values; the page badge reads the same map. */
export function authModeLabels(
  t: (key: "auth.modeLocal" | "auth.modeRadius" | "auth.modeNoauth") => string,
): Record<string, string> {
  return {
    local: t("auth.modeLocal"),
    radius: t("auth.modeRadius"),
    noauth: t("auth.modeNoauth"),
  };
}

/** Mounted with a fresh key on every open, so the fields start from the config on screen. */
export function AuthSettingsModal({ open, onOpenChange, onSuccess, config, capabilities }: AuthSettingsModalProps) {
  const t = useTranslations("pppoeServerSettings");
  const ta = useTranslations("accelPpp");
  const tc = useTranslations("common");
  const currentAuth = config.authentication;
  // An empty mode is the unset leaf (the lab default); choosing it deletes the mode.
  const [draft, setDraft] = useState<PPPoEAuthDraft>(() => ({
    mode: currentAuth.mode || "",
    protocols: currentAuth.protocols,
    any_login: currentAuth.any_login,
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showAnyLogin = capabilities?.features.auth_any_login ?? false;
  const modeLabels = authModeLabels(t);

  const toggleProtocol = (protocol: string) => {
    setDraft((current) => ({
      ...current,
      protocols: current.protocols.includes(protocol)
        ? current.protocols.filter((p) => p !== protocol)
        : [...current.protocols, protocol],
    }));
  };

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = authModeProblem(config, draft.mode);
    if (issue) {
      setError(ta(issue.problem, issue.params));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await pppoeServerService.updateAuthSettings(currentAuth, draft, showAnyLogin);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("auth.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Key className="h-5 w-5 text-primary" />
            {t("auth.title")}
          </DialogTitle>
          <DialogDescription>{t("auth.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="pppoe-auth-mode">{t("auth.mode")}</Label>
            <NamedListSelect
              id="pppoe-auth-mode"
              value={draft.mode}
              names={capabilities?.values.auth_modes || []}
              labels={modeLabels}
              onValueChange={(mode) => setDraft((current) => ({ ...current, mode }))}
              noneLabel={tc("default")}
              disabled={loading}
            />
          </div>

          <div role="group" aria-labelledby="pppoe-auth-protocols" className="space-y-2">
            <p id="pppoe-auth-protocols" className="text-sm font-medium">{t("auth.protocols")}</p>
            <div className="space-y-1">
              {(capabilities?.values.auth_protocols || []).map((protocol) => (
                <div key={protocol} className="flex items-center gap-2">
                  <Checkbox
                    id={`proto-${protocol}`}
                    checked={draft.protocols.includes(protocol)}
                    onCheckedChange={() => toggleProtocol(protocol)}
                  />
                  <Label htmlFor={`proto-${protocol}`} className="cursor-pointer font-mono text-sm">{protocol}</Label>
                </div>
              ))}
            </div>
          </div>

          {showAnyLogin && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="pppoe-auth-any-login"
                checked={draft.any_login}
                onCheckedChange={(checked) => setDraft((current) => ({ ...current, any_login: checked === true }))}
              />
              <Label htmlFor="pppoe-auth-any-login" className="cursor-pointer text-sm">
                {t("auth.anyLogin")}
              </Label>
            </div>
          )}
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
