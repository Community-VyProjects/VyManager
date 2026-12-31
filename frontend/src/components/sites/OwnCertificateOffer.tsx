"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import { sessionService } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import {
  failureText,
  installOwnCertificate,
  ownCertificateOffer,
  type OwnCertificateView,
  type RouterAccessReasonKey,
} from "./router-access";

interface OwnCertificateOfferProps {
  instanceId: string;
  /** Named in the question. */
  instanceName: string;
  /**
   * Read the router at once and show nothing unless the certificate is missing there. Without it
   * the button is always shown, and the router is read when it is pressed.
   */
  readAtOnce?: boolean;
  /** Why the router cannot be set up now (a translated line), or null. */
  blocked?: string | null;
  /** Told after the router was read or changed: what is pinned may be another certificate now. */
  onPinChange?: () => void;
}

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

/**
 * Gives a router's API a certificate of its own, which an image upgrade keeps, so the pin outlives
 * it. The commands are shown in the question before anything is sent.
 */
export function OwnCertificateOffer({
  instanceId,
  instanceName,
  readAtOnce = false,
  blocked = null,
  onPinChange,
}: OwnCertificateOfferProps) {
  const t = useTranslations("sites");
  const [view, setView] = useState<OwnCertificateView | null>(null);
  // Where it is read at once: that read found the certificate missing. What a later one says is shown.
  const [offered, setOffered] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [installed, setInstalled] = useState(false);
  const reasonText = (key: RouterAccessReasonKey) => t(`routerAccess.reasons.${key}`);

  useEffect(() => {
    if (!readAtOnce) return;
    let stale = false;
    sessionService
      .getRouterAccess(instanceId)
      .then((plan) => {
        if (!stale) setOffered(ownCertificateOffer(plan).kind === "offered");
      })
      // An extra where it is read at once: without an answer it is not offered.
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [instanceId, readAtOnce]);

  const read = async () => {
    const found = ownCertificateOffer(await sessionService.getRouterAccess(instanceId));
    setView(found);
    return found;
  };

  const ask = async () => {
    setError(null);
    setInstalled(false);
    setReading(true);
    try {
      setOpen((await read()).kind === "offered");
      onPinChange?.();
    } catch (err: unknown) {
      setError(answeredMessage(err, t("routerAccess.loadFailed")));
    } finally {
      setReading(false);
    }
  };

  const install = async () => {
    const done = await installOwnCertificate(instanceId, { reason: reasonText, failed: t("routerAccess.applyFailed") });
    if (done) setInstalled(true);
    else await read();
  };

  if (readAtOnce && !offered) return null;

  return (
    <div className="space-y-2">
      <FormErrorLine message={error ?? (view?.kind === "apiFailed" ? failureText(view.failure, reasonText) : null)} />
      {installed && <p className="text-sm">{t("ownCertificate.installed")}</p>}
      {!installed && view?.kind === "inPlace" && <p className="text-sm">{t("ownCertificate.inPlace")}</p>}
      {!installed && view?.kind === "notPinned" && <p className="text-sm">{t("ownCertificate.notOffered")}</p>}
      {!installed && (
        <Button type="button" variant="outline" onClick={ask} disabled={blocked !== null || reading}>
          {reading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t("ownCertificate.install")}
        </Button>
      )}

      {blocked && <p className="text-sm text-muted-foreground">{blocked}</p>}

      <PageConfirmDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          // Also after a failed run: the router may present the new certificate already.
          if (!next) onPinChange?.();
        }}
        action={{
          title: t("ownCertificate.install"),
          description: (
            <>
              <span className="block">{t.rich("ownCertificate.confirm", { name: instanceName, strong })}</span>
              {view?.kind === "offered" && view.commands.length > 0 && (
                <code className="mt-3 block rounded bg-muted p-2 text-xs whitespace-pre-wrap break-all">
                  {view.commands.join("\n")}
                </code>
              )}
            </>
          ),
          confirmLabel: t("ownCertificate.install"),
          failedMessage: t("routerAccess.applyFailed"),
          run: install,
        }}
      />
    </div>
  );
}
