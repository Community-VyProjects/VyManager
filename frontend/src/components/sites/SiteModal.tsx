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
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Building2 } from "lucide-react";
import type { Site } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import { modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import {
  emptySiteDraft,
  siteDraftFrom,
  submitSiteCreate,
  submitSiteUpdate,
  validateSiteDraft,
  type SiteDraft,
} from "./sites-form";
import { useSitesProblemText } from "./useSitesProblemText";
import { OptionalText } from "@/components/ui/optional-text";

interface SiteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existing?: Site | null;
}

/** Create or edit a site. The draft is seeded when the dialog mounts: the page mounts a new one per open. */
export function SiteModal({
  open,
  onOpenChange,
  onSuccess,
  existing,
}: SiteModalProps) {
  const t = useTranslations("sites");
  const tc = useTranslations("common");
  const problemText = useSitesProblemText();
  const isEdit = modalIsEdit(existing);
  const [draft, setDraft] = useState<SiteDraft>(() => (existing ? siteDraftFrom(existing) : emptySiteDraft()));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A save in flight keeps the dialog open, so a failed save still shows its error.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const patch = (fields: Partial<SiteDraft>) => setDraft((d) => ({ ...d, ...fields }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    const issue = validateSiteDraft(draft);
    if (issue) {
      setError(problemText(issue));
      return;
    }

    const write = modalWriteKind(existing ? { name: existing.id } : null);
    setLoading(true);
    setError(null);

    try {
      if (write.kind === "update" && existing) {
        await submitSiteUpdate(existing, draft);
      } else {
        await submitSiteCreate(draft);
      }
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(answeredMessage(err, isEdit ? t("siteModal.updateFailed") : t("siteModal.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-primary/10 p-2">
              <Building2 className="h-5 w-5 text-primary" />
            </div>
            <div>
              <DialogTitle>{isEdit ? t("editSite") : t("siteModal.createTitle")}</DialogTitle>
              <DialogDescription>
                {isEdit
                  ? t("siteModal.editDescription")
                  : t("siteModal.createDescription")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={loading} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="site-name" className="required">
                {t("siteModal.nameLabel")}
              </Label>
              <Input
                id="site-name"
                value={draft.name}
                onChange={(e) => patch({ name: e.target.value })}
                placeholder={t("siteModal.namePlaceholder")}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="site-description"><OptionalText label={tc("description")} /></Label>
              <Textarea
                id="site-description"
                value={draft.description}
                onChange={(e) => patch({ description: e.target.value })}
                rows={3}
              />
            </div>
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={loading}
            >
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {isEdit ? tc("saving") : tc("creating")}
                </>
              ) : isEdit ? (
                tc("saveChanges")
              ) : (
                t("siteModal.createButton")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
