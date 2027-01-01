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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Key, Loader2 } from "lucide-react";
import { ipoeServerService, IPoECapabilities, IPoEConfigResponse } from "@/lib/api/ipoe-server";
import { authModeProblem } from "@/lib/api/ipoe-server-save-ops";
import { isModeProblem } from "@/lib/api/accel-ppp-rules";
import { caughtMessage } from "@/lib/api-error";

interface AuthSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  config: IPoEConfigResponse;
  capabilities: IPoECapabilities | null;
}

/** Mounted with a fresh key on every open, so the mode starts from the config on screen. */
export function AuthSettingsModal({
  open,
  onOpenChange,
  onSuccess,
  config,
  capabilities,
}: AuthSettingsModalProps) {
  const t = useTranslations("ipoeServer");
  const ta = useTranslations("accelPpp");
  const tc = useTranslations("common");
  const currentMode = config.authentication.mode;
  // Empty is the unset leaf (the lab default); choosing it deletes the mode.
  const [mode, setMode] = useState(currentMode || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    setError(null);
    const issue = authModeProblem(config, mode);
    if (issue) {
      const { problem, params } = issue;
      setError(isModeProblem(problem) ? ta(problem, params) : t(`authModal.${problem}`, params));
      return;
    }
    setLoading(true);
    try {
      await ipoeServerService.updateAuthMode(currentMode, mode);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("authModal.updateFailed")));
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
            {t("authModal.title")}
          </DialogTitle>
          <DialogDescription>{t("authModal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ipoe-auth-mode">{t("authModal.mode")}</Label>
            <NamedListSelect
              id="ipoe-auth-mode"
              value={mode}
              names={capabilities?.values.auth_modes || []}
              onValueChange={setMode}
              noneLabel={tc("default")}
              disabled={loading}
            />
          </div>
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
