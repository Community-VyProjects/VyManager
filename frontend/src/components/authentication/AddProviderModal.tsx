"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ArrowLeft } from "lucide-react";
import type { WellKnownProvider } from "@/lib/api/oauth";
import { ProviderIcon, useProviderDescription } from "./ProviderIcon";
import { ProviderConfigForm } from "./ProviderConfigForm";
import { addableProviders } from "./authentication-form";
import { cn } from "@/lib/utils";

interface AddProviderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The providers already configured: they are not offered again. */
  existingProviderIds: string[];
  onSaved: () => void;
}

/** The panel mounts this dialog anew per open, so every open starts at the provider list. */
export function AddProviderModal({
  open,
  onOpenChange,
  existingProviderIds,
  onSaved,
}: AddProviderModalProps) {
  const t = useTranslations("authentication");
  const describe = useProviderDescription();
  // The provider picked from the list; its form is shown while one is picked.
  const [selected, setSelected] = useState<WellKnownProvider | null>(null);
  const [busy, setBusy] = useState(false);

  const availableProviders = addableProviders(existingProviderIds);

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
      <DialogContent className={cn("max-h-[85vh] overflow-y-auto", selected ? "sm:max-w-lg" : "sm:max-w-3xl")}>
        {selected ? (
          <>
            <DialogHeader>
              <div className="flex items-center gap-3 mb-1">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  disabled={busy}
                  aria-label={t("backToProviders")}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted">
                  <ProviderIcon iconKey={selected.iconKey} className="h-6 w-6" />
                </div>
                <div>
                  <DialogTitle>{t("form.configureTitle", { name: selected.displayName })}</DialogTitle>
                  <DialogDescription className="mt-0.5">{describe(selected)}</DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <ProviderConfigForm
              key={selected.providerId}
              provider={selected}
              existing={null}
              onSaved={handleSaved}
              onCancel={() => handleOpenChange(false)}
              onBusyChange={setBusy}
            />
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t("form.addTitle")}</DialogTitle>
              <DialogDescription>
                {t("form.addDescription")}
              </DialogDescription>
            </DialogHeader>

            {availableProviders.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t("form.allConfigured")}
              </p>
            ) : (
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {availableProviders.map((provider) => (
                  <button
                    key={provider.providerId}
                    type="button"
                    onClick={() => setSelected(provider)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg border border-border px-4 py-3",
                      "text-left transition-all hover:border-primary/50 hover:bg-accent/50",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    )}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted">
                      <ProviderIcon iconKey={provider.iconKey} className="h-5 w-5" />
                    </span>
                    <span className="block min-w-0">
                      <span className="block text-sm font-medium text-foreground">{provider.displayName}</span>
                      <span className="block text-xs text-muted-foreground truncate">{describe(provider)}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
