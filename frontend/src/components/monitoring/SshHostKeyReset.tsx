"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import { monitoringService } from "@/lib/api/monitoring";
import { answeredRun } from "@/lib/api-error";

interface SshHostKeyResetProps {
  instanceId: string;
  /** Named in the reset question. */
  instanceName: string;
  disabled?: boolean;
  /** Told after a reset that worked. */
  onReset?: () => void;
}

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

/**
 * Forgets the SSH host key pinned for an instance, after a question. The backend pins the key the
 * router presents on the first connection and refuses another one until the pin is reset.
 */
export function SshHostKeyReset({ instanceId, instanceName, disabled, onReset }: SshHostKeyResetProps) {
  const t = useTranslations("monitoring");
  const [resetOpen, setResetOpen] = useState(false);
  const [hostKeyReset, setHostKeyReset] = useState(false);

  // The earlier "cleared" line goes only when a reset really runs, not when its question is cancelled.
  const resetHostKey = () => {
    setHostKeyReset(false);
    return monitoringService.resetSSHHostKey(instanceId);
  };

  return (
    <div className="space-y-2">
      {hostKeyReset && (
        <p className="text-sm">{t("sshKey.resetHostKeyDone")}</p>
      )}
      <Button
        type="button"
        variant="outline"
        onClick={() => setResetOpen(true)}
        disabled={disabled}
      >
        {t("sshKey.resetHostKey")}
      </Button>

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
            setHostKeyReset(true);
            onReset?.();
          },
        }}
      />
    </div>
  );
}
