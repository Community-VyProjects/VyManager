"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { orgManagementService, type Organization, type OrgCreateResult } from "@/lib/api/organizations";
import { answeredMessage } from "@/lib/api-error";
import { orgDraftFrom, orgUpdatePatch, type OrgDraft } from "./org-form";

interface OrgModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The organization to edit, or null to create one. The panel mounts the dialog anew per open. */
  existing: Organization | null;
  /** Called after a save; a create passes the backend's answer, which may carry a warning. */
  onSaved: (created: OrgCreateResult | null) => void;
}

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;
const muted = (chunks: ReactNode) => <span className="text-muted-foreground text-xs">{chunks}</span>;

export function OrgModal({ open, onOpenChange, existing, onSaved }: OrgModalProps) {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<OrgDraft>(() => orgDraftFrom(existing));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const name = draft.name.trim();
    if (!name) {
      setError(t("orgs.nameRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (existing) {
        const patch = orgUpdatePatch(existing, draft);
        if (patch) await orgManagementService.update(existing.id, patch);
        onSaved(null);
      } else {
        onSaved(await orgManagementService.create(name, draft.description.trim() || undefined));
      }
      onOpenChange(false);
    } catch (err) {
      setError(answeredMessage(err, existing ? t("orgs.updateFailed") : t("orgs.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{existing ? t("orgs.edit") : t("orgs.new")}</DialogTitle>
          <DialogDescription>
            {existing ? t.rich("orgs.editDescription", { id: existing.id, strong }) : t("orgs.newDescription")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <FormErrorLine message={error} />
            <div className="space-y-2">
              <Label htmlFor="org-name">{tc("name")}</Label>
              <Input
                id="org-name"
                value={draft.name}
                onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="org-description">{tc.rich("optionalField", { label: tc("description"), muted })}</Label>
              <Input
                id="org-description"
                value={draft.description}
                onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
              />
            </div>
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {existing ? tc("save") : t("orgs.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
