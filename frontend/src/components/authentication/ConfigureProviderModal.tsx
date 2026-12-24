"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, RefreshCw } from "lucide-react";
import { oauthConfigService, type OAuthProviderConfig } from "@/lib/api/oauth";
import { answeredMessage } from "@/lib/api-error";
import { ProviderIcon, useProviderDescription } from "./ProviderIcon";
import { ProviderConfigForm } from "./ProviderConfigForm";
import { catalogueEntryFor, withoutSecret } from "./authentication-form";

interface ConfigureProviderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The listed provider to edit. The panel mounts the dialog anew per open. */
  config: OAuthProviderConfig;
  onSaved: () => void;
}

/** The answer of one read of the stored provider, with the request it answers. */
interface ProviderLoad {
  reload: number;
  stored: OAuthProviderConfig | null;
  error: string | null;
}

export function ConfigureProviderModal({ open, onOpenChange, config, onSaved }: ConfigureProviderModalProps) {
  const t = useTranslations("authentication");
  const tc = useTranslations("common");
  const describe = useProviderDescription();
  const [busy, setBusy] = useState(false);

  // The stored provider is read when the dialog opens, so the form is not seeded from a list row
  // that another administrator changed meanwhile.
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<ProviderLoad | null>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    oauthConfigService
      .getProvider(config.providerId)
      .then((stored) => {
        if (!stale) setLoad({ reload, stored: withoutSecret(stored), error: null });
      })
      .catch((err: unknown) => {
        if (!stale) setLoad({ reload, stored: null, error: answeredMessage(err, t("form.loadProviderFailed")) });
      });
    return () => {
      stale = true;
    };
  }, [open, config.providerId, reload, t]);

  const loading = load?.reload !== reload;
  const shown = load?.stored ?? config;
  const provider = catalogueEntryFor(shown, t("customProvider"));

  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return;
    onOpenChange(next);
  };

  const handleSaved = () => {
    onSaved();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-3 mb-1">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
              <ProviderIcon iconKey={provider.iconKey} className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="wrap-anywhere">
                {t("form.configureTitle", { name: shown.displayName })}
              </DialogTitle>
              <DialogDescription className="mt-0.5">
                {describe(provider)}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {load?.stored ? (
          <ProviderConfigForm
            provider={provider}
            existing={load.stored}
            onSaved={handleSaved}
            onCancel={() => handleOpenChange(false)}
            onBusyChange={setBusy}
          />
        ) : load?.error ? (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <FormErrorLine message={load.error} />
            </div>
            <Button variant="ghost" size="sm" onClick={() => setReload((count) => count + 1)} disabled={loading}>
              <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              {tc("retry")}
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
