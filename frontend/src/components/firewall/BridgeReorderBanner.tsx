"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Check, X, AlertCircle } from "lucide-react";

interface BridgeReorderBannerProps {
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  /** Rules whose number the save changes; 0 leaves nothing to save. */
  count: number;
  /** Device error of the last failed save. */
  error: string | null;
}

export function BridgeReorderBanner({
  onSave,
  onCancel,
  saving,
  count,
  error,
}: BridgeReorderBannerProps) {
  const t = useTranslations("firewallBridge");
  const tc = useTranslations("common");
  return (
    <div className="bg-blue-500/10 border-y border-blue-500/20 px-6 py-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <AlertCircle className="h-5 w-5 text-blue-500" />
          <div>
            <p className="text-sm font-medium text-foreground">
              {t("reorderBanner.title")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("reorderBanner.willBeRenumbered", { count })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onCancel}
            disabled={saving}
          >
            <X className="h-4 w-4 mr-2" />
            {tc("cancel")}
          </Button>
          <Button
            size="sm"
            onClick={onSave}
            disabled={saving || count === 0}
            className="bg-blue-500 hover:bg-blue-600"
          >
            <Check className="h-4 w-4 mr-2" />
            {saving ? tc("saving") : t("reorderBanner.saveOrder")}
          </Button>
        </div>
      </div>
      <FormErrorLine message={error} />
    </div>
  );
}
