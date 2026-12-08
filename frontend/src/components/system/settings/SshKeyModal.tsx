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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Key } from "lucide-react";
import { systemSettingsService, type LoginSshKey } from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { failedSaveMessage } from "./save-results";
import { sshKeyProblem } from "./login-form";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  username: string;
  /** null = add a key; otherwise the stored key being edited. */
  sshKey: LoginSshKey | null;
  /** The user's configured key names, refused on add. */
  existingNames: string[];
  /** Lab ``public-keys <k> type`` values (capabilities.values.ssh_key_types). */
  keyTypes: string[];
  onSuccess: () => void;
}

/** The page passes a fresh `key` on every open, so the fields seed from the props. */
export function SshKeyModal({ open, onOpenChange, username, sshKey, existingNames, keyTypes, onSuccess }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");
  const isEdit = !!sshKey;
  const [keyName, setKeyName] = useState(sshKey?.key_name ?? "");
  const [keyType, setKeyType] = useState(sshKey?.key_type ?? "");
  const [keyData, setKeyData] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const problem = sshKeyProblem({ keyName, keyType, keyData }, isEdit ? null : existingNames);
    if (problem) {
      setError(t(`sshModal.${problem}`));
      return;
    }

    setLoading(true);
    try {
      const result = sshKey
        ? await systemSettingsService.updateSshKey(username, sshKey, keyType, keyData)
        : await systemSettingsService.addSshKey(username, keyName.trim(), keyType, keyData.trim());
      const refused = failedSaveMessage(result, isEdit ? tc("operationFailed") : t("sshModal.addFailed"));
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

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Key className="h-5 w-5" />
            {isEdit ? t("sshModal.editTitle", { key: sshKey.key_name, name: username }) : t("sshModal.title", { name: username })}
          </DialogTitle>
          <DialogDescription>{t("sshModal.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <FormErrorLine message={error} />

          <div className="space-y-2">
            <Label htmlFor="ssh-keyname">{t("sshModal.keyName")}</Label>
            <Input
              id="ssh-keyname"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              disabled={isEdit}
              placeholder="my-laptop"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="ssh-keytype">{t("sshModal.keyType")}</Label>
            <Select value={keyType} onValueChange={setKeyType}>
              <SelectTrigger id="ssh-keytype">
                <SelectValue placeholder={t("sshModal.selectKeyType")} />
              </SelectTrigger>
              <SelectContent>
                {keyTypes.map((kt) => (
                  <SelectItem key={kt} value={kt} className="font-mono">
                    {kt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ssh-keydata">{t("sshModal.keyData")}</Label>
            <Textarea
              id="ssh-keydata"
              value={keyData}
              onChange={(e) => setKeyData(e.target.value)}
              placeholder={isEdit ? t("leaveBlankToKeep") : "AAAA..."}
              rows={4}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">{t("sshModal.keyDataHint")}</p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? tc("saving") : isEdit ? tc("saveChanges") : t("sshModal.addKey")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
