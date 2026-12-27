"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { RefreshCw, X, Check } from "lucide-react";

interface FirewallReorderBannerProps {
  changesCount: number;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  /** Disables Save (for example when the new order changes no rule number). */
  saveDisabled?: boolean;
  /** Device error of the last failed save, shown under the banner. */
  error?: string | null;
}

export function FirewallReorderBanner({
  changesCount,
  onSave,
  onCancel,
  saving,
  saveDisabled = false,
  error = null,
}: FirewallReorderBannerProps) {
  const t = useTranslations("firewallCommon");
  const tc = useTranslations("common");
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-max max-w-[calc(100vw-2rem)] animate-in slide-in-from-bottom-5 duration-300">
      <div className="bg-card border-2 border-primary shadow-2xl rounded-lg px-6 py-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
            <span className="text-lg font-bold text-primary">{changesCount}</span>
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">
              {t("reorderBanner.title")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("reorderBanner.count", { count: changesCount })}
            </p>
          </div>
        </div>

        <div className="h-8 w-px bg-border" />

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onCancel}
            disabled={saving}
            className="gap-2"
          >
            <X className="h-4 w-4" />
            {tc("cancel")}
          </Button>
          <Button
            size="sm"
            onClick={onSave}
            disabled={saving || saveDisabled}
            className="gap-2 bg-primary hover:bg-primary/90"
          >
            {saving ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                {tc("saving")}
              </>
            ) : (
              <>
                <Check className="h-4 w-4" />
                {t("reorderBanner.saveOrder")}
              </>
            )}
          </Button>
        </div>
      </div>
      {error && (
        <div className="mt-2 bg-card border border-border shadow-lg rounded-lg px-4 py-2">
          <FormErrorLine message={error} />
        </div>
      )}
    </div>
  );
}
