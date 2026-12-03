"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { AlertCircle, Check, Copy, Key, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { monitoringService, SSHKeyStatus } from "@/lib/api/monitoring";
import { systemSettingsService } from "@/lib/api/system-settings";
import { opensshPublicKeyParts } from "@/lib/ssh-public-key";
import type { KeyEvent } from "./ssh-key-install";
import { KEY_NAME, awaitingSetup, installGenerated, keepKeyState, keyStateAfter, keyStateOf } from "./ssh-key-install";

interface SSHKeySetupProps {
  instanceId: string;
  sshUsername?: string | null;
  onConfigured?: () => void;
}

export function SSHKeySetup({ instanceId, sshUsername, onConfigured }: SSHKeySetupProps) {
  const t = useTranslations("monitoring");
  const [status, setStatus] = useState<SSHKeyStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [marking, setMarking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [resettingHostKey, setResettingHostKey] = useState(false);
  const [hostKeyReset, setHostKeyReset] = useState(false);
  const [copied, setCopied] = useState(false);
  // What is known of keys staged from here (see KeyState), kept by instance beyond this mount.
  const [keyState, setKeyState] = useState(() => keyStateOf(instanceId));
  const keyEvent = (event: KeyEvent) => setKeyState(keepKeyState(instanceId, keyStateAfter(keyStateOf(instanceId), event)));
  const [error, setError] = useState<string | null>(null);

  const loadStatus = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await monitoringService.getSSHKeyStatus(instanceId);
      setStatus(data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t("sshKey.loadFailed");
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setKeyState(keyStateOf(instanceId));
    loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instanceId]);

  const handleGenerate = async () => {
    try {
      setGenerating(true);
      setError(null);
      const generated = await monitoringService.generateSSHKey(instanceId);
      const parsed = opensshPublicKeyParts(generated.public_key);
      const username = effectiveUsername;
      keyEvent({ kind: "generating" });
      const outcome = await installGenerated(
        parsed,
        (key) => systemSettingsService.addSshKey(username, KEY_NAME, key.type, key.data),
        () => monitoringService.markKeyConfigured(instanceId, true),
        t("sshKey.installFailed"),
      );
      await loadStatus();
      keyEvent({ kind: "generated", outcome, username });
      if (outcome.configured) {
        onConfigured?.();
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t("sshKey.generateFailed");
      setError(message);
      try {
        await loadStatus();
      } catch {
        /* keep generate error */
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!status?.public_key) return;
    try {
      await navigator.clipboard.writeText(status.public_key);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for non-secure contexts
      const textArea = document.createElement("textarea");
      textArea.value = status.public_key;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand("copy");
      document.body.removeChild(textArea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleMarkConfigured = async () => {
    try {
      setMarking(true);
      setError(null);
      await monitoringService.markKeyConfigured(instanceId, true);
      keyEvent({ kind: "marked" });
      await loadStatus();
      onConfigured?.();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t("sshKey.markFailed");
      setError(message);
    } finally {
      setMarking(false);
    }
  };

  const handleDelete = async () => {
    try {
      setDeleting(true);
      setError(null);
      await monitoringService.deleteSSHKey(instanceId);
      await loadStatus();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t("sshKey.deleteFailed");
      setError(message);
    } finally {
      setDeleting(false);
    }
  };

  const handleResetHostKey = async () => {
    if (!window.confirm(t("sshKey.resetHostKeyConfirm"))) return;
    try {
      setResettingHostKey(true);
      setError(null);
      setHostKeyReset(false);
      await monitoringService.resetSSHHostKey(instanceId);
      setHostKeyReset(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t("sshKey.resetHostKeyFailed");
      setError(message);
    } finally {
      setResettingHostKey(false);
    }
  };

  const effectiveUsername = sshUsername || status?.ssh_username || "vyos";
  const setup = awaitingSetup(keyState, effectiveUsername);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-6">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-5 w-5 text-destructive flex-shrink-0 mt-0.5" />
            <p className="text-sm text-destructive">{error}</p>
          </div>
        </div>
      )}

      {setup.stale !== null && (
        <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3">
          <p className="text-sm">{t("sshKey.stalePending", { user: setup.stale })}</p>
        </div>
      )}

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
      {!status?.has_key && (
        <Button onClick={handleGenerate} disabled={generating} className="w-full">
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
                variant="outline"
                size="sm"
                className="absolute top-2 right-2"
                onClick={handleCopy}
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              </Button>
            </div>
          </div>

          {setup.note && (
            <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3">
              <p className="text-sm">{t("sshKey.pendingCommit", { button: t("sshKey.markConfigured") })}</p>
            </div>
          )}

          {setup.commands && (
          <div className="rounded-lg bg-muted/50 border p-3 space-y-2">
            <p className="text-sm font-medium">{t("sshKey.installOnVyos")}</p>
            <p className="text-xs text-muted-foreground">
              {t("sshKey.runCommands")}
            </p>
            <pre className="rounded bg-background p-2 text-xs font-mono overflow-x-auto">
{`configure
set system login user ${effectiveUsername} authentication public-keys ${KEY_NAME} type ssh-ed25519
set system login user ${effectiveUsername} authentication public-keys ${KEY_NAME} key ${status.public_key?.split(" ")[1] || "<KEY>"}
commit
save`}
            </pre>
          </div>
          )}

          <div className="flex gap-2">
            <Button onClick={handleMarkConfigured} disabled={marking} className="flex-1">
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
            <Button variant="outline" onClick={handleGenerate} disabled={generating}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Configured: show management options */}
      {status?.configured && (
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleGenerate} disabled={generating} className="flex-1">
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
          <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
            {deleting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
          </Button>
        </div>
      )}

      <div className="space-y-2 border-t pt-3">
        <p className="text-xs text-muted-foreground">{t("sshKey.resetHostKeyHelp")}</p>
        {hostKeyReset && (
          <p className="text-sm">{t("sshKey.resetHostKeyDone")}</p>
        )}
        <Button
          variant="outline"
          onClick={handleResetHostKey}
          disabled={resettingHostKey}
        >
          {resettingHostKey ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              {t("sshKey.resettingHostKey")}
            </>
          ) : (
            t("sshKey.resetHostKey")
          )}
        </Button>
      </div>
    </div>
  );
}
