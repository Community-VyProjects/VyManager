"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { FolderOpen, Plus, Trash2 } from "lucide-react";
import {
  systemSettingsService,
  type SystemConfig,
} from "@/lib/api/system-settings";
import { configManagementOps, configManagementValues, maskArchiveLocation, SECRET_MASK } from "@/lib/api/system-save-ops";
import { ArchiveRestoreModal } from "./ArchiveRestoreModal";
import { EditableCard, TextField, useCardDraft, useSettingsSave } from "./EditableCard";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import { rangeProblem, type NumberBounds } from "./settings-ranges";

interface Props {
  config: SystemConfig;
  /** `config-management commit-revisions` bounds (capabilities `ranges`). */
  commitRevisionsRange: NumberBounds;
  canEdit: boolean;
  onRefresh: () => void;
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
      const range = rangeProblem([[t("cm.commitRevisions"), draft.commitRevisions, commitRevisionsRange]]);
      return range ? tc("rangeError", { ...range }) : null;
    },
    savedToast: t("cm.saved"),
    onRefresh,
  });

  const { busy: archiveBusy, run } = useSettingsSave(onRefresh);
  const [archiveInput, setArchiveInput] = useState("");
  const [archiveError, setArchiveError] = useState<string | null>(null);
  // One location, or null for the whole commit-archive node.
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [browseTarget, setBrowseTarget] = useState<string | null>(null);

  const askRemove = (location: string | null) => {
    setRemoveTarget(location);
    setRemoveError(null);
    setRemoveOpen(true);
  };

  const handleAddArchive = async () => {
    const url = archiveInput.trim();
    if (!url) {
      setArchiveError(t("errors.required", { field: t("cm.archiveLocation") }));
      return;
    }
    // The router needs the real URL; a masked one would store the mask as the password.
    if (url.includes(SECRET_MASK)) {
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

  const handleRemoveArchive = async () => {
    const location = removeTarget;
    setRemoveError(null);
    const send = () =>
      location === null ? systemSettingsService.deleteCommitArchive() : systemSettingsService.deleteArchiveLocation(location);
    const done = location === null ? t("cm.archivesRemoved") : t("cm.archiveRemoved");
    if (await run(send, done, setRemoveError, tc("deleteFailed"))) setRemoveOpen(false);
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
      <SettingsConfirmDialog
        open={removeOpen}
        title={removeTarget === null ? t("cm.removeAllArchives") : t("cm.removeArchiveTitle")}
        description={
          removeTarget === null
            ? t("cm.removeAllArchivesConfirm")
            : t.rich("cm.removeArchiveConfirm", { location: removeTarget, strong: (chunks) => <strong>{chunks}</strong> })
        }
        actionLabel={tc("remove")}
        busyLabel={tc("removing")}
        busy={archiveBusy}
        error={removeError}
        onCancel={() => setRemoveOpen(false)}
        onConfirm={() => void handleRemoveArchive()}
      />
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
