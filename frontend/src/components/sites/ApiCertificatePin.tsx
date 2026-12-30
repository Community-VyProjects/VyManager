"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import { sessionService } from "@/lib/api/session";
import { answeredMessage, answeredRun } from "@/lib/api-error";
import { OwnCertificateOffer } from "./OwnCertificateOffer";

interface ApiCertificatePinProps {
  instanceId: string;
  /** Named in the reset question. */
  instanceName: string;
  /** Why the router cannot be set up now (a translated line), or null. */
  setupBlocked: string | null;
}

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

/**
 * The certificate pinned for an instance's API, with its reset. The backend pins the certificate
 * the router presents on the first connection and refuses another one until the pin is reset.
 */
export function ApiCertificatePin({ instanceId, instanceName, setupBlocked }: ApiCertificatePinProps) {
  const t = useTranslations("sites");
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  // Counts the reads: the certificate offer below can move the pin, and a read begun before a reset is about the old one.
  const [reads, setReads] = useState(0);
  // Counts the resets: what the offer below said was of the certificate pinned before.
  const [resets, setResets] = useState(0);

  // The caller mounts one of these per instance, so `loading` starts true for it.
  useEffect(() => {
    let stale = false;
    sessionService
      .getApiCertificate(instanceId)
      .then((pinned) => {
        if (stale) return;
        setFingerprint(pinned.fingerprint);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!stale) setError(answeredMessage(err, t("apiCertificate.loadFailed")));
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [instanceId, t, reads]);

  if (loading) {
    return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;
  }

  return (
    <div className="space-y-3">
      <FormErrorLine message={error} />
      {fingerprint ? (
        <pre className="rounded-lg bg-muted p-3 text-xs font-mono whitespace-pre-wrap break-all">{fingerprint}</pre>
      ) : (
        !error && <p className="text-sm text-muted-foreground">{t("apiCertificate.notPinned")}</p>
      )}
      {/* Also after a failed read: what is pinned is not known then, and the reset does not need it. */}
      {(fingerprint || error) && (
        <Button type="button" variant="outline" onClick={() => setResetOpen(true)}>
          {t("apiCertificate.reset")}
        </Button>
      )}

      <OwnCertificateOffer
        key={resets}
        instanceId={instanceId}
        instanceName={instanceName}
        blocked={setupBlocked}
        onPinChange={() => setReads((count) => count + 1)}
      />

      <PageConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        action={{
          title: t("apiCertificate.reset"),
          description: t.rich("apiCertificate.resetConfirm", { name: instanceName, strong }),
          confirmLabel: t("apiCertificate.reset"),
          failedMessage: t("apiCertificate.resetFailed"),
          run: answeredRun(() => sessionService.resetApiCertificate(instanceId), t("apiCertificate.resetFailed")),
          onSuccess: () => {
            setError(null);
            setFingerprint(null);
            setReads((count) => count + 1);
            setResets((count) => count + 1);
          },
        }}
      />
    </div>
  );
}
