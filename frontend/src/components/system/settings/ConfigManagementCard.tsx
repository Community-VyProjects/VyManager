"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { FolderOpen, Plus, Trash2 } from "lucide-react";
import {
  systemSettingsService,
  type SystemConfig,
} from "@/lib/api/system-settings";
import { configManagementOps, configManagementValues, maskArchiveLocation } from "@/lib/api/system-save-ops";
import { ArchiveRestoreModal } from "./ArchiveRestoreModal";
import { EditableCard, TextField, useCardDraft, useSettingsSave } from "./EditableCard";
import { firstRangeProblem, type NumberRange } from "@/lib/validators/number-range";
import { MASKED_SECRET } from "@/lib/save-ops";

interface Props {
  config: SystemConfig;
  /** `config-management commit-revisions` bounds (capabilities `ranges`). */
  commitRevisionsRange: NumberRange;
  canEdit: boolean;
  onRefresh: () => Promise<void>;
}

/**
 * Commit revisions and the commit-archive locations. A location comes back with its password masked
 * (`user:***@`); that masked string names it to the delete op, the file list, the diff and the
 * restore, and the router resolves it.
 */
export function ConfigManagementCard({ config, commitRevisionsRange, canEdit, onRefresh }: Props) {
  const t = useTranslations("systemAdvanced");
  const tc = useTranslations("common");
  const locations = config.config_management.archive_locations;

  const card = useCardDraft({
    loaded: configManagementValues(config),
    opsOf: configManagementOps,
    save: (before, after) => systemSettingsService.saveConfigManagement(before, after),
    check: (draft) => {
      const bad = firstRangeProblem({ commitRevisions: draft.commitRevisions }, { commitRevisions: commitRevisionsRange });
      return bad ? tc("rangeError", { field: t("cm.commitRevisions"), ...bad.range }) : null;
    },
    savedToast: t("cm.saved"),
    onRefresh,
  });

  const { busy: archiveBusy, run, confirmRun } = useSettingsSave(onRefresh);
  const [archiveInput, setArchiveInput] = useState("");
  const [archiveError, setArchiveError] = useState<string | null>(null);
  // The action outlives close so the dialog text does not flip during the animation.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [browseTarget, setBrowseTarget] = useState<string | null>(null);

  /** One location, or null for the whole commit-archive node. */
  const askRemove = (location: string | null) => {
    const send = () =>
      location === null ? systemSettingsService.deleteCommitArchive() : systemSettingsService.deleteArchiveLocation(location);
    const done = location === null ? t("cm.archivesRemoved") : t("cm.archiveRemoved");
    setConfirm({
      title: location === null ? t("cm.removeAllArchives") : t("cm.removeArchiveTitle"),
      description:
        location === null
          ? t("cm.removeAllArchivesConfirm")
          : t.rich("cm.removeArchiveConfirm", { location, strong: (chunks) => <strong>{chunks}</strong> }),
      confirmLabel: tc("remove"),
      failedMessage: tc("deleteFailed"),
      destructive: true,
      run: () => confirmRun(send, done, tc("deleteFailed")),
    });
    setConfirmOpen(true);
  };

  const handleAddArchive = async () => {
    const url = archiveInput.trim();
    if (!url) {
      setArchiveError(t("errors.required", { field: t("cm.archiveLocation") }));
      return;
    }
    // The router needs the real URL; a masked one would store the mask as the password.
    if (url.includes(MASKED_SECRET)) {
      setArchiveError(t("cm.locationMask"));
      return;
    }
    // The list shows each location masked: two URLs with the same masked form could not be told apart.
    const shown = maskArchiveLocation(url);
    if (locations.includes(shown)) {
      setArchiveError(tc("alreadyConfigured", { name: shown }));
      return;
    }
    setArchiveError(null);
    if (await run(() => systemSettingsService.addArchiveLocation(url), t("cm.archiveAdded"), setArchiveError)) {
      setArchiveInput("");
    }
  };

  return (
    <EditableCard title={t("cm.title")} card={card} canEdit={canEdit}>
      <div className="max-w-xs">
        <TextField
          id="cm-commit-revisions"
          label={t("cm.commitRevisions")}
          value={card.shown.commitRevisions}
          editing={card.editing}
          bounds={commitRevisionsRange}
          onChange={(commitRevisions) => card.update({ commitRevisions })}
        />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="cm-archive-location">{t("cm.archiveLocations")}</Label>
          {canEdit && locations.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="text-destructive"
              disabled={archiveBusy}
              onClick={() => askRemove(null)}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              {t("cm.removeAllArchives")}
            </Button>
          )}
        </div>
        {locations.length === 0 && <p className="text-sm text-muted-foreground">{t("cm.noArchives")}</p>}
        {locations.map((location) => (
          <div key={location} className="flex items-center justify-between bg-muted/30 rounded px-3 py-2">
            <span className="font-mono text-sm truncate flex-1 mr-2">{location}</span>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className="h-6 w-6 p-0"
                title={t("cm.browseBackups")}
                aria-label={t("cm.browseBackups")}
                onClick={() => setBrowseTarget(location)}
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </Button>
              {canEdit && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive h-6 w-6 p-0"
                  aria-label={tc("remove")}
                  disabled={archiveBusy}
                  onClick={() => askRemove(location)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        ))}
        {canEdit && (
          <>
            <div className="flex gap-2">
              <Input
                id="cm-archive-location"
                value={archiveInput}
                onChange={(e) => setArchiveInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleAddArchive();
                  }
                }}
                placeholder="scp://user@host/path"
                className="flex-1 font-mono text-sm"
                disabled={archiveBusy}
              />
              <Button variant="outline" size="sm" onClick={() => void handleAddArchive()} disabled={archiveBusy}>
                <Plus className="h-4 w-4 mr-1" />
                {tc("add")}
              </Button>
            </div>
            <FormErrorLine message={archiveError} />
          </>
        )}
      </div>
      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
      <ArchiveRestoreModal
        key={browseTarget ?? ""}
        location={browseTarget}
        onClose={() => setBrowseTarget(null)}
        onRestored={onRefresh}
        isReadOnly={!canEdit}
      />
    </EditableCard>
  );
}
