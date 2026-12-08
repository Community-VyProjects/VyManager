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
  configManagementOps,
  configManagementValues,
  type SystemConfig,
} from "@/lib/api/system-settings";
import { useToast } from "@/hooks/useToast";
import { beginSave } from "@/lib/pending-signal";
import { thrownMessage } from "@/lib/api-error";
import { ArchiveRestoreModal } from "./ArchiveRestoreModal";
import { EditableCard, TextField, useCardDraft } from "./EditableCard";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import { failedSaveMessage } from "./save-results";
import { COMMIT_REVISIONS_BOUNDS } from "./advanced-form";
import { rangeProblem } from "./settings-ranges";

interface Props {
  config: SystemConfig;
  canEdit: boolean;
  isReadOnly: boolean;
  onRefresh: () => void;
}

/** Hide the password of an archive URL on screen. */
function maskCredentials(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.password) parsed.password = "***";
    return parsed.toString();
  } catch {
    return url.replace(/:([^@/]+)@/, ":***@");
  }
}

export function ConfigManagementCard({ config, canEdit, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemAdvanced");
  const tc = useTranslations("common");
  const { toast } = useToast();
  const locations = config.config_management.archive_locations;

  const card = useCardDraft({
    loaded: configManagementValues(config),
    opsOf: configManagementOps,
    save: (before, after) => systemSettingsService.saveConfigManagement(before, after),
    check: (draft) => {
      const range = rangeProblem([[t("cm.commitRevisions"), draft.commitRevisions, COMMIT_REVISIONS_BOUNDS]]);
      return range ? tc("rangeError", { ...range }) : null;
    },
    savedToast: t("cm.saved"),
    onRefresh,
  });

  const [archiveInput, setArchiveInput] = useState("");
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [browseTarget, setBrowseTarget] = useState<string | null>(null);

  const handleAddArchive = async () => {
    const staged = beginSave();
    const url = archiveInput.trim();
    if (!url) {
      setArchiveError(t("errors.required", { field: t("cm.archiveLocation") }));
      return;
    }
    if (locations.includes(url)) {
      setArchiveError(tc("alreadyConfigured", { name: maskCredentials(url) }));
      return;
    }
    setArchiveBusy(true);
    setArchiveError(null);
    try {
      const result = await systemSettingsService.addArchiveLocation(url);
      const failed = failedSaveMessage(result, tc("saveFailed"));
      if (failed) {
        setArchiveError(failed);
        return;
      }
      if (staged()) toast.staged(t("cm.archiveAdded"));
      setArchiveInput("");
      onRefresh();
    } catch (err) {
      setArchiveError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setArchiveBusy(false);
    }
  };

  const handleRemoveArchive = async () => {
    const staged = beginSave();
    if (!removeTarget) return;
    setArchiveBusy(true);
    setRemoveError(null);
    try {
      const last = locations.length === 1 && locations[0] === removeTarget;
      const result = await systemSettingsService.deleteArchiveLocation(removeTarget, last);
      const failed = failedSaveMessage(result, tc("deleteFailed"));
      if (failed) {
        setRemoveError(failed);
        return;
      }
      if (staged()) toast.staged(t("cm.archiveRemoved"));
      setRemoveOpen(false);
      onRefresh();
    } catch (err) {
      setRemoveError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setArchiveBusy(false);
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
          numeric
          placeholder={t("rangePlaceholder", { ...COMMIT_REVISIONS_BOUNDS })}
          onChange={(commitRevisions) => card.update({ commitRevisions })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="cm-archive-location">{t("cm.archiveLocations")}</Label>
        {locations.length === 0 && <p className="text-sm text-muted-foreground">{t("cm.noArchives")}</p>}
        {locations.map((location) => (
          <div key={location} className="flex items-center justify-between bg-muted/30 rounded px-3 py-2">
            <span className="font-mono text-sm truncate flex-1 mr-2">{maskCredentials(location)}</span>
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
                  onClick={() => {
                    setRemoveTarget(location);
                    setRemoveError(null);
                    setRemoveOpen(true);
                  }}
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
        title={t("cm.removeArchiveTitle")}
        description={t.rich("cm.removeArchiveConfirm", {
          location: maskCredentials(removeTarget ?? ""),
          strong: (chunks) => <strong>{chunks}</strong>,
        })}
        actionLabel={tc("remove")}
        busyLabel={tc("removing")}
        busy={archiveBusy}
        error={removeError}
        onCancel={() => setRemoveOpen(false)}
        onConfirm={() => void handleRemoveArchive()}
      />
      <ArchiveRestoreModal
        location={browseTarget}
        onClose={() => setBrowseTarget(null)}
        onRestored={onRefresh}
        isReadOnly={isReadOnly}
      />
    </EditableCard>
  );
}
