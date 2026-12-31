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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Loader2 } from "lucide-react";
import { snmpService, SNMPCapabilities, SNMPv3TrapTarget } from "@/lib/api/snmp";
import {
  isSnmpMaskProblem,
  isSnmpSharedProblem,
  normalizeV3TrapTargetDraft,
  snmpV3TrapTargetDraft,
  snmpV3TrapTargetProblem,
  snmpV3TrapTargetRekeys,
  snmpV3TrapTargetSaveOps,
  storedSecretMode,
  type SNMPv3TrapTargetDraft,
} from "@/lib/api/snmp-save-ops";
import { useSnmpMaskText } from "./useSnmpMaskText";
import { caughtMessage } from "@/lib/api-error";
import { SNMPv3CredentialFields } from "./SNMPv3CredentialFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  entry: SNMPv3TrapTarget | null;
  /** The configured v3 trap targets (Add rejects a taken one). */
  existingAddresses: string[];
  /** The configured v3 user names. */
  userNames: string[];
  capabilities: SNMPCapabilities;
  onSuccess: () => void;
}

export function SNMPv3TrapTargetModal({
  open,
  onOpenChange,
  entry,
  existingAddresses,
  userNames,
  capabilities,
  onSuccess,
}: Props) {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const maskText = useSnmpMaskText();
  const isEdit = entry !== null;
  const v3 = capabilities.features.v3;
  const typeLabels: Record<string, string> = { inform: t("values.inform"), trap: t("values.trap") };
  const protocolLabels = Object.fromEntries((v3.trap_protocol_values || []).map((p) => [p, p.toUpperCase()]));
  const [draft, setDraft] = useState<SNMPv3TrapTargetDraft>(() => snmpV3TrapTargetDraft(entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SNMPv3TrapTargetDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const issue = snmpV3TrapTargetProblem(entry, draft, existingAddresses, capabilities);
  const problemText = issue && (isSnmpMaskProblem(issue)
    ? maskText(issue)
    : issue.problem === "portRange" ? tc("rangeError", { field: tc("port"), ...issue.params })
    : t(isSnmpSharedProblem(issue.problem) ? `errors.${issue.problem}` : `v3Trap.errors.${issue.problem}`, issue.params));
  const normalized = normalizeV3TrapTargetDraft(draft);
  const hasChanges = snmpV3TrapTargetSaveOps(entry, normalized).length > 0;
  // A changed auth type invalidates a stored encrypted key: it cannot be kept.
  const rekeys = snmpV3TrapTargetRekeys(entry, normalized.auth.type, capabilities);
  const authStored = storedSecretMode(entry?.auth);
  const privacyStored = storedSecretMode(entry?.privacy);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (issue || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await snmpService.saveV3TrapTarget(entry, normalizeV3TrapTargetDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("v3Trap.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("v3Trap.editTitle") : t("v3Trap.addTitle")}</DialogTitle>
          <DialogDescription>{t("v3Trap.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="space-y-5 py-1 min-w-0">
          <div className="space-y-1.5">
            <Label htmlFor="v3trap-address">{t("trap.targetAddress")}</Label>
            <Input
              id="v3trap-address"
              placeholder={t("trap.addressPlaceholder")}
              value={draft.address}
              onChange={(e) => update({ address: e.target.value })}
              disabled={isEdit}
              className={isEdit ? "font-mono bg-muted" : "font-mono"}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="v3trap-user">{t("content.user")}</Label>
            <NamedListSelect
              id="v3trap-user"
              value={draft.user}
              names={userNames}
              onValueChange={(user) => update({ user })}
              disabled={saving}
            />
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="v3trap-type">{t("content.type")}</Label>
              <NamedListSelect
                id="v3trap-type"
                value={draft.type}
                names={v3.trap_type_values || []}
                labels={typeLabels}
                onValueChange={(type) => update({ type })}
                noneLabel={tc("defaultPlaceholder", {
                  value: typeLabels[v3.default_trap_type] ?? v3.default_trap_type,
                })}
                disabled={saving}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="v3trap-protocol">{t("content.protocol")}</Label>
              <NamedListSelect
                id="v3trap-protocol"
                value={draft.protocol}
                names={v3.trap_protocol_values || []}
                labels={protocolLabels}
                onValueChange={(protocol) => update({ protocol })}
                noneLabel={tc("defaultPlaceholder", { value: v3.default_trap_protocol.toUpperCase() })}
                disabled={saving}
              />
            </div>
            <NumberField
              id="v3trap-port"
              className="space-y-1.5"
              label={tc("port")}
              range={capabilities.ranges.v3_trap_port}
              placeholder={tc("defaultPlaceholder", { value: v3.default_trap_port })}
              value={draft.port}
              onChange={(port) => update({ port })}
            />
          </div>

          <SNMPv3CredentialFields
            idPrefix="v3trap-auth"
            title={t("credential.authTitle")}
            types={v3.auth_types || []}
            defaultType={v3.default_auth_type}
            value={draft.auth}
            onChange={(auth) => update({ auth })}
            stored={!rekeys.auth && authStored !== null && authStored === draft.auth.secret.mode}
            minLength={v3.password_min_length}
            disabled={saving}
          />

          <SNMPv3CredentialFields
            idPrefix="v3trap-privacy"
            title={t("credential.privacyTitle")}
            types={v3.privacy_types || []}
            defaultType={v3.default_privacy_type}
            value={draft.privacy}
            onChange={(privacy) => update({ privacy })}
            stored={!rekeys.privacy && privacyStored !== null && privacyStored === draft.privacy.secret.mode}
            minLength={v3.password_min_length}
            disabled={saving}
          />
        </fieldset>

        <FormErrorLine message={problemText ?? error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!issue || !hasChanges}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
