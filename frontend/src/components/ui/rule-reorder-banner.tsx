"use client";

import { AlertCircle, Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";

interface RuleReorderBannerProps {
  /** How many rules the new order renumbers. */
  count: number;
  saving: boolean;
  /** The rejected reorder's device error, if any. */
  error: string | null;
  onSave: () => void;
  onCancel: () => void;
}

/** The unsaved drag order of a rule list: what Save renumbers, with Save and Cancel. */
export function RuleReorderBanner({ count, saving, error, onSave, onCancel }: RuleReorderBannerProps) {
  const t = useTranslations("common");
  return (
    <div className="bg-blue-500/10 border-y border-blue-500/20 px-6 py-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-48 wrap-anywhere items-center gap-3">
          <AlertCircle className="h-5 w-5 shrink-0 text-blue-500" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{t("ruleReorder.title")}</p>
            <p className="text-xs text-muted-foreground">{t("ruleReorder.renumbered", { count })}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={onCancel} disabled={saving}>
            <X className="h-4 w-4 mr-2" />
            {t("cancel")}
          </Button>
          <Button size="sm" onClick={onSave} disabled={saving} className="bg-blue-500 hover:bg-blue-600">
            <Check className="h-4 w-4 mr-2" />
            {saving ? t("ruleReorder.saving") : t("ruleReorder.save")}
          </Button>
        </div>
      </div>
      <FormErrorLine message={error} />
    </div>
  );
}
