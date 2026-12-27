"use client";

import { Save, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormErrorLine } from "@/components/ui/form-error-line";

interface NATReorderBannerProps {
  /** Rules whose position the unsaved order changes. */
  changesCount: number;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  /** A rejected reorder, shown with the order kept so it can be saved again. */
  error?: string | null;
}

export function NATReorderBanner({ changesCount, onSave, onCancel, saving, error = null }: NATReorderBannerProps) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-max max-w-[calc(100vw-2rem)] animate-in slide-in-from-bottom duration-300">
      <Card className="shadow-lg border-2 border-primary bg-card">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
              <span className="text-lg font-bold text-primary">{changesCount}</span>
            </div>
            <div>
              <p className="font-semibold text-foreground">
                {t("reorder.title")}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("reorder.count", { count: changesCount })}
              </p>
            </div>
          </div>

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
              disabled={saving}
              className="gap-2 bg-primary hover:bg-primary/90"
            >
              <Save className="h-4 w-4" />
              {saving ? tc("saving") : tc("saveChanges")}
            </Button>
          </div>
        </div>
        {error && (
          <div className="px-6 pb-4">
            <FormErrorLine message={error} />
          </div>
        )}
      </Card>
    </div>
  );
}
