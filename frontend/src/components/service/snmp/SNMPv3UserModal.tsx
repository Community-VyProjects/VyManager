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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { AlertCircle, Loader2 } from "lucide-react";
import { snmpService, SNMPCapabilities, SNMPv3User } from "@/lib/api/snmp";
import {
  normalizeV3UserDraft,
  snmpV3UserDraft,
  snmpV3UserProblem,
  snmpV3UserAuthRetyped,
  snmpV3UserSaveOps,
  storedSecretMode,
  type SNMPv3UserDraft,
} from "@/lib/api/snmp-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { SNMPv3CredentialFields } from "./SNMPv3CredentialFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  entry: SNMPv3User | null;
  /** The configured user names (Add rejects a taken one). */
  existingNames: string[];
  /** The configured v3 group names. */
  groupNames: string[];
  /** The configured engine id (a user needs one). */
  engineid: string | null;
  capabilities: SNMPCapabilities;
  onSuccess: () => void;
}

export function SNMPv3UserModal({
  open,
  onOpenChange,
  entry,
  existingNames,
  groupNames,
  engineid,
  capabilities,
  onSuccess,
}: Props) {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const isEdit = entry !== null;
  const v3 = capabilities.features.v3;
  const accessLabels: Record<string, string> = { ro: t("values.ro"), rw: t("values.rw") };
  const [draft, setDraft] = useState<SNMPv3UserDraft>(() => snmpV3UserDraft(entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SNMPv3UserDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const problem = snmpV3UserProblem(entry, draft, existingNames, engineid, capabilities);
  const normalized = normalizeV3UserDraft(draft);
  const hasChanges = snmpV3UserSaveOps(entry, normalized).length > 0;
  // A changed auth type re-derives both keys: neither stored one is kept.
  const retyped = snmpV3UserAuthRetyped(entry, normalized.auth.type, capabilities);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await snmpService.saveV3User(entry, normalizeV3UserDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("user.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("user.editTitle") : t("user.addTitle")}</DialogTitle>
          <DialogDescription>{t("user.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="user-name">{t("content.username")}</Label>
            <Input
              id="user-name"
              placeholder={t("user.namePlaceholder")}
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
              disabled={isEdit}
              className={isEdit ? "font-mono bg-muted" : "font-mono"}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="user-group">{t("content.group")}</Label>
              <NamedListSelect
                id="user-group"
                value={draft.group}
                names={groupNames}
                onValueChange={(group) => update({ group })}
                noneLabel={t("user.selectGroup")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="user-mode">{t("group.accessMode")}</Label>
              <NamedListSelect
                id="user-mode"
                value={draft.mode}
                names={v3.mode_values || []}
                labels={accessLabels}
                onValueChange={(mode) => update({ mode })}
                noneLabel={t("general.defaultValue", { value: accessLabels[v3.default_mode] ?? v3.default_mode })}
              />
            </div>
          </div>

          <SNMPv3CredentialFields
            idPrefix="user-auth"
            title={t("credential.authTitle")}
            types={v3.auth_types || []}
            defaultType={v3.default_auth_type}
            value={draft.auth}
            onChange={(auth) => update({ auth })}
            stored={!retyped && storedSecretMode(entry?.auth) !== null}
            minLength={v3.password_min_length}
          />

          <SNMPv3CredentialFields
            idPrefix="user-privacy"
            title={t("credential.privacyTitle")}
            types={v3.privacy_types || []}
            defaultType={v3.default_privacy_type}
            value={draft.privacy}
            onChange={(privacy) => update({ privacy })}
            stored={!retyped && storedSecretMode(entry?.privacy) !== null}
            minLength={v3.password_min_length}
          />
        </div>

        {(problem || error) && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">
              {problem ? t(`user.errors.${problem.key}`, problem.values) : error}
            </span>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
