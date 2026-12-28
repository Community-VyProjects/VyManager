"use client";

import { useEffect, useState } from "react";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { FileJson, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { systemSettingsService, type ArchiveFile } from "@/lib/api/system-settings";
import type { ConfigDiff } from "@/lib/api/config";
import { ConfigDiffView } from "@/components/config/ConfigDiffView";
import { caughtMessage } from "@/lib/api-error";
import { useToast } from "@/hooks/useToast";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { failedSaveMessage } from "@/lib/failed-save-message";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

/** Sentinel for the diff-load fallback error, translated at render time. */
const DIFF_LOAD_FAILED = "__diff_load_failed__";

interface ArchiveRestoreModalProps {
  location: string | null;
  onClose: () => void;
  /** The page reload; the restore confirm stays running until it landed. */
  onRestored: () => Promise<void>;
  isReadOnly?: boolean;
}

export function ArchiveRestoreModal({
  location,
  onClose,
  onRestored,
  isReadOnly = false,
}: ArchiveRestoreModalProps) {
  const t = useTranslations("systemFlowArchive");
  const tc = useTranslations("common");
  const { toast } = useToast();
  // The diff carries the whole config (CONFIGURATION read) and the restore
  // commits one (CONFIGURATION write), on top of this screen's SYSTEM rights.
  const { canRead, canWrite } = usePermissions();
  const canSeeDiff = canRead(FeatureGroup.CONFIGURATION);
  const cannotRestore = isReadOnly || !canWrite(FeatureGroup.CONFIGURATION);

  // The parent keys this modal by location, so every location starts from fresh state.
  const [filesLoading, setFilesLoading] = useState(location !== null);
  const [files, setFiles] = useState<ArchiveFile[]>([]);
  const [filesError, setFilesError] = useState<"archive.noFiles" | "archive.listFailed" | null>(null);
  // The backend's reason when the list failed (a changed SSH host key, say).
  const [filesErrorDetail, setFilesErrorDetail] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [selected, setSelected] = useState<string | null>(null);
  // The typed name, and the name the user committed with Enter or by leaving the field: only the
  // committed one is diffed and restored, so typing does not fetch a diff per keystroke.
  const [manualInput, setManualInput] = useState("");
  const [manualFilename, setManualFilename] = useState("");

  // The last diff answer and the file it is for; a different file reads as still loading.
  const [diffResult, setDiffResult] = useState<{ filename: string; diff: ConfigDiff | null; error: string | null } | null>(null);

  // The action outlives close so the confirm text does not flip during the animation.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const activeFilename = selected ?? (manualFilename.trim() || null);
  const diffFilename = location && activeFilename && canSeeDiff ? activeFilename : null;
  const currentDiff = diffResult && diffResult.filename === diffFilename ? diffResult : null;
  const diff = currentDiff?.diff ?? null;
  const diffError = currentDiff?.error ?? null;
  const diffLoading = diffFilename !== null && currentDiff === null;

  // Load the file list once for this location.
  useEffect(() => {
    if (!location) return;
    // A list that answers after the modal closed must not land.
    const token = { cancelled: false };
    systemSettingsService
      .listArchiveFiles(location)
      .then((r) => {
        if (token.cancelled) return;
        setFiles(r.files);
        if (r.files.length === 0) {
          setFilesError("archive.noFiles");
        }
      })
      .catch((err: unknown) => {
        if (token.cancelled) return;
        setFilesError("archive.listFailed");
        setFilesErrorDetail(caughtMessage(err, "") || null);
      })
      .finally(() => {
        if (!token.cancelled) setFilesLoading(false);
      });
    return () => {
      token.cancelled = true;
    };
  }, [location]);

  // Fetch the diff of the active file.
  useEffect(() => {
    if (!location || !diffFilename) return;
    const token = { cancelled: false };
    systemSettingsService
      .getArchiveDiff(location, diffFilename)
      .then((d) => {
        if (!token.cancelled) setDiffResult({ filename: diffFilename, diff: d, error: null });
      })
      .catch((err: unknown) => {
        if (!token.cancelled) {
          // The backend's reason, or the fallback for a transport failure.
          setDiffResult({ filename: diffFilename, diff: null, error: caughtMessage(err, DIFF_LOAD_FAILED) });
        }
      });

    return () => {
      token.cancelled = true;
    };
  }, [location, diffFilename]);

  /** Restores the file; a refused or failed restore throws, so the confirm stays open with the reason. */
  const restore = async (archive: string, filename: string) => {
    const r = await systemSettingsService.restoreFromArchive(archive, filename).catch((err: unknown) => {
      // Keep the backend's reason, e.g. the 409 naming who started a
      // pending commit-confirm on this router.
      throw new Error(caughtMessage(err, t("archive.restoreUnexpected")));
    });
    const refused = failedSaveMessage(r, t("archive.restoreFailedDetail"));
    if (refused) throw new Error(refused);
    toast.success(t("archive.restored"));
  };

  const askRestore = () => {
    if (!location || !activeFilename) return;
    const archive = location;
    const filename = activeFilename;
    const summary = diff?.summary;
    setConfirm({
      title: t("archive.confirmRestore"),
      description: (
        <>
          {t("archive.confirmDescription")}
          <span className="mt-3 block rounded border px-3 py-2 bg-muted/30">
            <span className="block text-xs text-muted-foreground">{t("archive.restoringFile")}</span>
            <span className="block font-mono text-sm font-medium break-all text-foreground">{filename}</span>
          </span>
          {summary && (summary.added > 0 || summary.removed > 0 || summary.modified > 0) && (
            <span className="mt-3 flex items-center gap-2 text-sm">
              {summary.added > 0 && (
                <span className="text-green-600 font-medium">{t("archive.addedInline", { count: summary.added })}</span>
              )}
              {summary.removed > 0 && (
                <span className="text-red-600 font-medium">{t("archive.removedInline", { count: summary.removed })}</span>
              )}
              {summary.modified > 0 && (
                <span className="text-yellow-600 font-medium">{t("archive.modifiedInline", { count: summary.modified })}</span>
              )}
            </span>
          )}
        </>
      ),
      confirmLabel: t("archive.confirmRestore"),
      failedMessage: t("archive.restoreFailedDetail"),
      destructive: true,
      run: async () => {
        await restore(archive, filename);
        await onRestored();
      },
      onSuccess: onClose,
    });
    setConfirmOpen(true);
  };

  const filteredFiles = search
    ? files.filter((f) => f.filename.toLowerCase().includes(search.toLowerCase()))
    : files;

  return (
    <>
      <Dialog
        open={!!location}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent className="w-[85vw] max-w-[1100px] sm:max-w-[1100px] h-[85vh] overflow-hidden flex flex-col p-0">
          <DialogHeader className="px-6 pt-6 pb-0 flex-shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <FileJson className="h-5 w-5" />
              {t("archive.title")}
            </DialogTitle>
            <DialogDescription>{location}</DialogDescription>
          </DialogHeader>

          {/* Split panel body */}
          <SplitPage className="h-auto min-h-0 flex-1 overflow-y-hidden px-6 pt-4">
            {/* Left panel — file list */}
            <SplitPageSide className="w-96 gap-2 overflow-hidden pr-4">
              <div className="relative flex-shrink-0">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("archive.filterPlaceholder")}
                  className="pl-8 text-xs h-8"
                />
              </div>

              {filesLoading && (
                <div className="flex items-center justify-center py-6 text-muted-foreground text-sm gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {tc("loading")}
                </div>
              )}

              {!filesLoading && filesError && files.length === 0 && (
                filesError === "archive.noFiles" ? (
                  <p className="text-xs text-muted-foreground px-1">{t(filesError)}</p>
                ) : (
                  <FormErrorLine message={[t(filesError), filesErrorDetail].filter(Boolean).join("\n")} />
                )
              )}

              {!filesLoading && files.length > 0 && (
                <ScrollArea className="flex-1 min-h-0">
                  <div className="space-y-0.5 pr-1">
                    {filteredFiles.length === 0 ? (
                      <p className="text-xs text-muted-foreground px-2 py-4">{t("archive.noMatching")}</p>
                    ) : (
                      filteredFiles.map((f) => (
                        <button
                          key={f.filename}
                          type="button"
                          className={cn(
                            "w-full text-left rounded px-2 py-2 transition-colors",
                            selected === f.filename
                              ? "bg-accent"
                              : "hover:bg-muted/60"
                          )}
                          onClick={() => {
                            setSelected(f.filename);
                            setManualInput("");
                            setManualFilename("");
                          }}
                        >
                          <div className="font-mono text-xs truncate">{f.filename}</div>
                          {(f.modified || f.size != null) && (
                            <div className="text-xs text-muted-foreground mt-0.5">
                              {f.modified && new Date(f.modified).toLocaleString()}
                              {f.modified && f.size != null && " · "}
                              {f.size != null && `${(f.size / 1024).toFixed(1)} KB`}
                            </div>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                </ScrollArea>
              )}

              {/* Manual filename entry */}
              <div className="flex-shrink-0 space-y-1 pt-2 border-t">
                <p className="text-xs text-muted-foreground">{t("archive.manualEntry")}</p>
                <Input
                  value={manualInput}
                  onChange={(e) => {
                    setManualInput(e.target.value);
                    setManualFilename("");
                    setSelected(null);
                  }}
                  onBlur={() => setManualFilename(manualInput)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setManualFilename(manualInput);
                  }}
                  placeholder="config.boot-hostname.20250101_120000"
                  className="font-mono text-xs h-8"
                />
              </div>
            </SplitPageSide>

            {/* Right panel — diff viewer */}
            <SplitPageContent className="flex flex-col overflow-hidden pl-4">
              {!activeFilename && (
                <div className="flex flex-col items-center justify-center h-full text-center gap-2">
                  <FileJson className="h-8 w-8 text-muted-foreground/40" />
                  <p className="text-sm text-muted-foreground">
                    {t("archive.selectPrompt")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("archive.selectHint")}
                  </p>
                </div>
              )}

              {activeFilename && diffLoading && (
                <div className="flex items-center justify-center h-full gap-2 text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span className="text-sm">{t("archive.loadingDiff")}</span>
                </div>
              )}

              {activeFilename && !diffLoading && diffError && (
                <div className="flex flex-col items-center justify-center h-full text-center gap-2">
                  <FormErrorLine message={diffError === DIFF_LOAD_FAILED ? t("archive.diffFailed") : diffError} />
                  <p className="text-xs text-muted-foreground">
                    {t("archive.diffUnavailableHint")}
                  </p>
                </div>
              )}

              {activeFilename && !diffLoading && diff && (
                <ConfigDiffView diff={diff} />
              )}

              {activeFilename && !canSeeDiff && (
                <div className="flex flex-col items-center justify-center h-full text-center gap-2">
                  <p className="text-sm text-muted-foreground">{t("archive.diffNeedsConfigurationRead")}</p>
                </div>
              )}
            </SplitPageContent>
          </SplitPage>

          <DialogFooter className="px-6 py-4 flex-shrink-0 border-t mt-0">
            <Button variant="outline" onClick={onClose}>
              {tc("cancel")}
            </Button>
            {!cannotRestore && (
              <Button disabled={!activeFilename || diffLoading} onClick={askRestore}>
                {t("archive.restoreSelected")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </>
  );
}
