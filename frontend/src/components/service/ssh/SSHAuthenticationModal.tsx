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
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { sshService, type SSHCapabilities, type SSHConfig } from "@/lib/api/ssh";
import { sshProblem, type SSHRanges } from "@/lib/api/ssh-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { errorLines } from "@/lib/pick-lists";
import { usePickLists } from "@/hooks/usePickLists";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import { useSSHProblemMessage } from "./ssh-form";

interface SSHAuthenticationModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SSHConfig;
  capabilities: SSHCapabilities;
  ranges: SSHRanges;
  onSuccess: () => void;
}

/** `trusted-user-ca` names a `pki openssh` key. */
const PICKS = ["pki"] as const;

type AccessList = "allow_users" | "allow_groups" | "deny_users" | "deny_groups";

const EMPTY_DRAFTS: Record<AccessList, string> = {
  allow_users: "",
  allow_groups: "",
  deny_users: "",
  deny_groups: "",
};

export function SSHAuthenticationModal({
  open,
  onOpenChange,
  config,
  capabilities,
  ranges,
  onSuccess,
}: SSHAuthenticationModalProps) {
  const t = useTranslations("ssh");
  const tc = useTranslations("common");
  const problemMessage = useSSHProblemMessage();
  const fidoSupported = capabilities.features.fido;
  const caSupported = capabilities.features.trusted_user_ca;

  const { lists: { pki }, error: pkiError } = usePickLists(PICKS, open && caSupported);

  const [disablePassword, setDisablePassword] = useState(config.disable_password_authentication);
  const [access, setAccess] = useState<Record<AccessList, string[]>>({ ...config.access_control });
  const [drafts, setDrafts] = useState<Record<AccessList, string>>(EMPTY_DRAFTS);
  const [trustedCa, setTrustedCa] = useState(config.trusted_user_ca ?? "");
  const [pinRequired, setPinRequired] = useState(config.fido.pin_required);
  const [touchRequired, setTouchRequired] = useState(config.fido.touch_required);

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
      disable_password_authentication: disablePassword,
      access_control: {
        allow_users: withPendingValue(access.allow_users, drafts.allow_users),
        allow_groups: withPendingValue(access.allow_groups, drafts.allow_groups),
        deny_users: withPendingValue(access.deny_users, drafts.deny_users),
        deny_groups: withPendingValue(access.deny_groups, drafts.deny_groups),
      },
      trusted_user_ca: caSupported ? trustedCa || null : config.trusted_user_ca,
      fido: fidoSupported ? { pin_required: pinRequired, touch_required: touchRequired } : config.fido,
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
      setError(caughtMessage(err, t("auth.saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  const accessField = (key: AccessList, label: string, placeholder: string) => (
    <MultiValueInput
      id={`ssh-${key}`}
      label={label}
      placeholder={placeholder}
      values={access[key]}
      onChange={editList((values: string[]) => setAccess((prev) => ({ ...prev, [key]: values })))}
      draft={drafts[key]}
      onDraftChange={editList((text: string) => setDrafts((prev) => ({ ...prev, [key]: text })))}
      addLabel={tc("addValue", { label })}
      removeLabel={(value) => tc("removeValue", { value })}
    />
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("content.authAccess")}</DialogTitle>
          <DialogDescription>{t("auth.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-5 py-1 min-w-0">
          <div className="flex items-center gap-3">
            <Checkbox
              id="ssh-disable-password"
              checked={disablePassword}
              onCheckedChange={(checked) => {
                setDisablePassword(checked === true);
                setError(null);
              }}
            />
            <Label htmlFor="ssh-disable-password" className="cursor-pointer">
              {t("auth.disablePassword")}
            </Label>
          </div>

          <Separator />

          <div className="space-y-4">
            <p className="text-sm font-medium">{t("auth.accessControl")}</p>
            {accessField("allow_users", t("content.allowUsers"), t("auth.allowUsersPlaceholder"))}
            {accessField("allow_groups", t("content.allowGroups"), t("auth.allowGroupsPlaceholder"))}
            {accessField("deny_users", t("content.denyUsers"), t("auth.denyUsersPlaceholder"))}
            {accessField("deny_groups", t("content.denyGroups"), t("auth.denyGroupsPlaceholder"))}
          </div>

          {caSupported && (
            <>
              <Separator />
              <div className="space-y-1.5">
                <Label htmlFor="ssh-trusted-ca" className="text-sm font-medium">
                  {t("content.trustedUserCa")}
                </Label>
                <NamedListSelect
                  id="ssh-trusted-ca"
                  value={trustedCa}
                  names={pki.openssh}
                  onValueChange={(name) => {
                    setTrustedCa(name);
                    setError(null);
                  }}
                  disabled={submitting}
                />
              </div>
            </>
          )}

          {fidoSupported && (
            <>
              <Separator />
              <div className="space-y-3">
                <p className="text-sm font-medium">{t("auth.fidoKeys")}</p>
                <div className="flex items-center gap-3">
                  <Checkbox
                    id="ssh-fido-pin"
                    checked={pinRequired}
                    onCheckedChange={(checked) => {
                      setPinRequired(checked === true);
                      setError(null);
                    }}
                  />
                  <Label htmlFor="ssh-fido-pin" className="cursor-pointer">
                    {t("auth.requirePin")}
                  </Label>
                </div>
                <div className="flex items-center gap-3">
                  <Checkbox
                    id="ssh-fido-touch"
                    checked={touchRequired}
                    onCheckedChange={(checked) => {
                      setTouchRequired(checked === true);
                      setError(null);
                    }}
                  />
                  <Label htmlFor="ssh-fido-touch" className="cursor-pointer">
                    {t("auth.requireTouch")}
                  </Label>
                </div>
              </div>
            </>
          )}
        </fieldset>

        <FormErrorLine message={errorLines(pkiError, error)} />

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
