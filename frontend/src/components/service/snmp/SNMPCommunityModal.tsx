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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { canonicalPrefix } from "@/lib/validators/ip-address";
import { listEditor } from "@/lib/multi-value-drafts";
import { Loader2 } from "lucide-react";
import { snmpService, SNMPCapabilities, SNMPCommunity } from "@/lib/api/snmp";
import {
  normalizeCommunityDraft,
  snmpCommunityDraft,
  snmpCommunitySaveOps,
  snmpCommunityTypedCheck,
  type SNMPCommunityDraft,
  NO_COMMUNITY_DRAFTS,
  type SNMPCommunityDrafts,
} from "@/lib/api/snmp-save-ops";
import { caughtMessage } from "@/lib/api-error";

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
  // A client or network typed into its add box but not added is saved too.
  const [drafts, setDrafts] = useState<SNMPCommunityDrafts>(NO_COMMUNITY_DRAFTS);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SNMPCommunityDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const editList = listEditor(() => setError(null));

  // An error only the unfinished add-box text causes waits for Save.
  const { submitted, onSave, shown: problem } = snmpCommunityTypedCheck(entry, draft, drafts, existingNames, capabilities);
  const hasChanges = snmpCommunitySaveOps(entry, normalizeCommunityDraft(submitted)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    if (onSave) {
      setError(t(`community.errors.${onSave.key}`, onSave.values));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await snmpService.saveCommunity(entry, normalizeCommunityDraft(submitted));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("community.saveFailed")));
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

        <fieldset disabled={saving} className="space-y-5 py-1 min-w-0">
          <div className="space-y-1.5">
            <Label htmlFor="community-name">{t("community.name")}</Label>
            <Input
              id="community-name"
              placeholder={t("community.namePlaceholder")}
              value={draft.name}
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
              noneLabel={tc("defaultPlaceholder", {
                value: accessLabels[community.default_authorization] ?? community.default_authorization,
              })}
              disabled={saving}
            />
          </div>

          <MultiValueInput
            label={t("community.allowedClients")}
            values={draft.clients}
            onChange={(clients) => update({ clients })}
            draft={drafts.clients}
            onDraftChange={editList((clients: string) => setDrafts((prev) => ({ ...prev, clients })))}
            compareKey={canonicalPrefix}
            placeholder={t("community.clientPlaceholder")}
            disabled={saving}
          />

          <MultiValueInput
            label={t("community.allowedNetworks")}
            values={draft.networks}
            onChange={(networks) => update({ networks })}
            draft={drafts.networks}
            onDraftChange={editList((networks: string) => setDrafts((prev) => ({ ...prev, networks })))}
            compareKey={canonicalPrefix}
            placeholder={t("community.networkPlaceholder")}
            disabled={saving}
          />
        </fieldset>

        <FormErrorLine message={problem ? t(`community.errors.${problem.key}`, problem.values) : error} />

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
