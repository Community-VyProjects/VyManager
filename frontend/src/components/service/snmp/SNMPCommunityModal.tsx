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
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import { AlertCircle, Loader2 } from "lucide-react";
import { snmpService, SNMPCapabilities, SNMPCommunity } from "@/lib/api/snmp";
import {
  normalizeCommunityDraft,
  snmpCommunityDraft,
  snmpCommunityProblem,
  snmpCommunitySaveOps,
  type SNMPCommunityDraft,
} from "@/lib/api/snmp-save-ops";
import { thrownMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  entry: SNMPCommunity | null;
  /** The configured community names (Add rejects a taken one). */
  existingNames: string[];
  capabilities: SNMPCapabilities;
  onSuccess: () => void;
}

export function SNMPCommunityModal({ open, onOpenChange, entry, existingNames, capabilities, onSuccess }: Props) {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const isEdit = entry !== null;
  const community = capabilities.features.community;
  const accessLabels: Record<string, string> = { ro: t("values.ro"), rw: t("values.rw") };
  const [draft, setDraft] = useState<SNMPCommunityDraft>(() => snmpCommunityDraft(entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SNMPCommunityDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const problem = snmpCommunityProblem(entry, draft, existingNames, capabilities);
  const hasChanges = snmpCommunitySaveOps(entry, normalizeCommunityDraft(draft)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await snmpService.saveCommunity(entry, normalizeCommunityDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("community.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("community.editTitle") : t("community.addTitle")}</DialogTitle>
          <DialogDescription>{t("community.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="community-name">{t("community.name")}</Label>
            <Input
              id="community-name"
              placeholder={t("community.namePlaceholder")}
              value={draft.name}
              maxLength={community.name_max_length}
              onChange={(e) => update({ name: e.target.value })}
              disabled={isEdit}
              className={isEdit ? "font-mono bg-muted" : "font-mono"}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="community-authorization">{t("content.authorization")}</Label>
            <NamedListSelect
              id="community-authorization"
              value={draft.authorization}
              names={community.authorization_values || []}
              labels={accessLabels}
              onValueChange={(authorization) => update({ authorization })}
              noneLabel={t("general.defaultValue", {
                value: accessLabels[community.default_authorization] ?? community.default_authorization,
              })}
            />
          </div>

          <MultiValueInput
            label={t("community.allowedClients")}
            values={draft.clients}
            onChange={(clients) => update({ clients })}
            placeholder={t("community.clientPlaceholder")}
          />

          <MultiValueInput
            label={t("community.allowedNetworks")}
            values={draft.networks}
            onChange={(networks) => update({ networks })}
            placeholder={t("community.networkPlaceholder")}
          />
        </div>

        {(problem || error) && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">
              {problem ? t(`community.errors.${problem.key}`, problem.values) : error}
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
