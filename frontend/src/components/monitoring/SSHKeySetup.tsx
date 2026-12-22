"use client";

import { useState, useEffect, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Check, Copy, Key, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import { monitoringService, SSHKeyStatus } from "@/lib/api/monitoring";
import { systemSettingsService } from "@/lib/api/system-settings";
import { answeredMessage, answeredRun, caughtMessage } from "@/lib/api-error";
import { copyText } from "@/lib/clipboard";
import { opensshPublicKeyParts } from "@/lib/ssh-public-key";
import { KEY_NAME, installGenerated } from "./ssh-key-install";

interface SSHKeySetupProps {
  instanceId: string;
  /** Named in the host key reset question. */
  instanceName: string;
  /** The saved SSH username: the manual commands and a generated key are for this user. */
  sshUsername?: string | null;
  /**
   * Why a key cannot be generated here (a translated line), or null. A generated key is installed
   * through the session's active instance; everything else in the setup is per instance and stays.
   */
  generationBlocked: string | null;
  /** Told while a key is being generated, installed, marked or deleted, so the dialog around it stays open. */
  onBusyChange?: (busy: boolean) => void;
}

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

export function SSHKeySetup({
  instanceId,
  instanceName,
  sshUsername,
  generationBlocked,
  onBusyChange,
}: SSHKeySetupProps) {
  const t = useTranslations("monitoring");
  const tc = useTranslations("common");
  const [status, setStatus] = useState<SSHKeyStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [marking, setMarking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [hostKeyReset, setHostKeyReset] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = async () => {
    const data = await monitoringService.getSSHKeyStatus(instanceId);
    setStatus(data);
  };

  const loadStatus = async () => {
    try {
      setLoading(true);
      setError(null);
      await refreshStatus();
    } catch (err: unknown) {
      setError(answeredMessage(err, t("sshKey.loadFailed")));
    } finally {
      setLoading(false);
    }
  };

  // The first read. The caller mounts one setup per instance, so `loading` starts true for it.
  useEffect(() => {
    let stale = false;
    monitoringService
      .getSSHKeyStatus(instanceId)
      .then((data) => {
        if (!stale) setStatus(data);
      })
      .catch((err: unknown) => {
        if (!stale) setError(answeredMessage(err, t("sshKey.loadFailed")));
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [instanceId, t]);

  // One change at a time: its buttons wait, and each change tells the dialog around the setup when
  // it starts and when it ends. The dialog keeps the setup mounted meanwhile.
  const busy = generating || marking || deleting;

  const handleGenerate = async () => {
    if (busy || generationBlocked) return;
    onBusyChange?.(true);
    try {
      setGenerating(true);
      setError(null);
      const generated = await monitoringService.generateSSHKey(instanceId);
      const parsed = opensshPublicKeyParts(generated.public_key);
      await installGenerated(
        parsed,
        (key) => systemSettingsService.addSshKey(effectiveUsername, KEY_NAME, key.type, key.data),
        () => monitoringService.markKeyConfigured(instanceId, true),
        t("sshKey.installFailed"),
      );
      await loadStatus();
    } catch (err: unknown) {
      const message = caughtMessage(err, t("sshKey.generateFailed"));
      setError(message);
      try {
        await refreshStatus();
      } catch {
        /* keep the generate/install error */
      }
    } finally {
      setGenerating(false);
      onBusyChange?.(false);
    }
  };

  const handleCopy = async () => {
    if (!status?.public_key || !(await copyText(status.public_key))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleMarkConfigured = async () => {
    if (busy) return;
    onBusyChange?.(true);
    try {
      setMarking(true);
      setError(null);
      await monitoringService.markKeyConfigured(instanceId, true);
      await loadStatus();
    } catch (err: unknown) {
      setError(answeredMessage(err, t("sshKey.markFailed")));
    } finally {
      setMarking(false);
      onBusyChange?.(false);
    }
  };

  const handleDelete = async () => {
    if (busy) return;
    onBusyChange?.(true);
    try {
      setDeleting(true);
      setError(null);
      await monitoringService.deleteSSHKey(instanceId);
      await loadStatus();
    } catch (err: unknown) {
      setError(answeredMessage(err, t("sshKey.deleteFailed")));
    } finally {
      setDeleting(false);
      onBusyChange?.(false);
    }
  };

  // The earlier "cleared" line goes only when a reset really runs, not when its question is cancelled.
  const resetHostKey = () => {
    setHostKeyReset(false);
    return monitoringService.resetSSHHostKey(instanceId);
  };

  const effectiveUsername = sshUsername || status?.ssh_username || "vyos";
  const shownKey = status?.public_key ? opensshPublicKeyParts(status.public_key) : null;

  // Shown where Generate or Regenerate would be.
  const generationNote = generationBlocked ? (
    <p className="text-sm text-muted-foreground">{generationBlocked}</p>
  ) : null;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-6">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <FormErrorLine message={error} />

      {/* Status indicator */}
      <div className="flex items-center gap-3 rounded-lg border p-3">
        <div className={`h-3 w-3 rounded-full flex-shrink-0 ${
          status?.configured ? "bg-green-500" :
          status?.has_key ? "bg-yellow-500" :
          "bg-gray-400"
        }`} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium">
            {status?.configured ? t("sshKey.configured") :
             status?.has_key ? t("sshKey.awaitingSetup") :
             t("sshKey.noKey")}
          </p>
          <p className="text-xs text-muted-foreground">
            {status?.configured ? t("sshKey.configuredHelp") :
             status?.has_key ? t("sshKey.awaitingSetupHelp") :
             t("sshKey.noKeyHelp")}
          </p>
        </div>
      </div>

      {/* Step 1: Generate Key */}
      {!status?.has_key && generationNote}
      {!status?.has_key && !generationBlocked && (
        <Button type="button" onClick={handleGenerate} disabled={busy} className="w-full">
          {generating ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              {t("sshKey.generating")}
            </>
          ) : (
            <>
              <Key className="h-4 w-4 mr-2" />
              {t("sshKey.generate")}
            </>
          )}
        </Button>
      )}

      {/* Step 2: Show public key and install instructions */}
      {status?.has_key && !status.configured && (
        <div className="space-y-3">
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("sshKey.publicKey")}</p>
            <div className="relative">
              <pre className="rounded-lg bg-muted p-3 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all pr-10">
                {status.public_key}
              </pre>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="absolute top-2 right-2"
                title={t("sshKey.copyPublicKey")}
                aria-label={t("sshKey.copyPublicKey")}
                onClick={handleCopy}
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              </Button>
            </div>
          </div>

          {/* Always shown: whether a key generated here is still among the pending changes is not known to this dialog. */}
          <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3">
            <p className="text-sm">{t("sshKey.pendingCommit", { button: t("sshKey.markConfigured") })}</p>
          </div>

          <div className="rounded-lg bg-muted/50 border p-3 space-y-2">
            <p className="text-sm font-medium">{t("sshKey.installOnVyos")}</p>
            <p className="text-xs text-muted-foreground">
              {t("sshKey.runCommands")}
            </p>
            <pre className="rounded bg-background p-2 text-xs font-mono overflow-x-auto">
{`configure
set system login user ${effectiveUsername} authentication public-keys ${KEY_NAME} type ${shownKey?.type ?? "ssh-ed25519"}
set system login user ${effectiveUsername} authentication public-keys ${KEY_NAME} key ${shownKey?.data ?? "<KEY>"}
commit
save`}
            </pre>
          </div>

          <div className="flex gap-2">
            <Button type="button" onClick={handleMarkConfigured} disabled={busy} className="flex-1">
              {marking ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {t("sshKey.confirming")}
                </>
              ) : (
                <>
                  <Check className="h-4 w-4 mr-2" />
                  {t("sshKey.markConfigured")}
                </>
              )}
            </Button>
            {!generationBlocked && (
              <Button
                type="button"
                variant="outline"
                onClick={handleGenerate}
                disabled={busy}
                title={t("sshKey.regenerate")}
                aria-label={t("sshKey.regenerate")}
              >
                <RefreshCw className={generating ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              </Button>
            )}
          </div>
          {generationNote}
        </div>
      )}

      {/* Configured: show management options */}
      {status?.configured && generationNote}
      {status?.configured && (
        <div className="flex gap-2">
          {!generationBlocked && (
            <Button type="button" variant="outline" onClick={handleGenerate} disabled={busy} className="flex-1">
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {t("sshKey.regenerating")}
                </>
              ) : (
                <>
                  <RefreshCw className="h-4 w-4 mr-2" />
                  {t("sshKey.regenerate")}
                </>
              )}
            </Button>
          )}
          <Button
            type="button"
            variant="destructive"
            onClick={handleDelete}
            disabled={busy}
            title={tc("delete")}
            aria-label={tc("delete")}
          >
            {deleting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
          </Button>
        </div>
      )}

      <div className="space-y-2 border-t pt-3">
        {hostKeyReset && (
          <p className="text-sm">{t("sshKey.resetHostKeyDone")}</p>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={() => setResetOpen(true)}
          disabled={busy}
        >
          {t("sshKey.resetHostKey")}
        </Button>
      </div>

      <PageConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        action={{
          title: t("sshKey.resetHostKey"),
          description: t.rich("sshKey.resetHostKeyConfirm", { name: instanceName, strong }),
          confirmLabel: t("sshKey.resetHostKey"),
          failedMessage: t("sshKey.resetHostKeyFailed"),
          run: answeredRun(resetHostKey, t("sshKey.resetHostKeyFailed")),
          onSuccess: () => {
            setError(null);
            setHostKeyReset(true);
          },
        }}
      />
    </div>
  );
}
