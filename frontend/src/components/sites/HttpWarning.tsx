"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

interface HttpWarningProps {
  /** The save waits for the confirmation; a stored instance that already has this choice does not ask again. */
  confirmRequired: boolean;
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
  disabled?: boolean;
}

/** The warning under the protocol of an instance form: plain HTTP to a host that is not a private address. */
export function HttpWarning({ confirmRequired, confirmed, onConfirmedChange, disabled }: HttpWarningProps) {
  const t = useTranslations("sites");

  return (
    <div className="space-y-2 rounded-md border border-amber-500/20 bg-amber-500/10 p-2">
      <div className="flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
        <p className="text-xs text-amber-700 dark:text-amber-400">{t("httpWarning.text")}</p>
      </div>
      {confirmRequired && (
        <div className="flex items-center space-x-2">
          <Checkbox
            id="instance-http-confirm"
            checked={confirmed}
            onCheckedChange={(checked) => onConfirmedChange(checked === true)}
            disabled={disabled}
          />
          <Label htmlFor="instance-http-confirm" className="cursor-pointer text-xs">
            {t("httpWarning.confirm")}
          </Label>
        </div>
      )}
    </div>
  );
}
