"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { AlertCircle, Power } from "lucide-react";
import { powerService } from "@/lib/api/power";
import { SCHEDULE_MINUTES_RANGE, scheduleRequest } from "@/lib/api/power-schedule";
import { caughtMessage } from "@/lib/api-error";
import { OptionalText } from "@/components/ui/optional-text";

interface RebootModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function RebootModal({ open, onOpenChange, onSuccess }: RebootModalProps) {
  const t = useTranslations("power");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<"now" | "at" | "in">("now");
  const [timeValue, setTimeValue] = useState("");
  const [dateValue, setDateValue] = useState("");
  const [minutesValue, setMinutesValue] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const check = scheduleRequest({
        action,
        time: timeValue,
        date: dateValue,
        minutes: minutesValue,
      });
      if (check.problem) {
        setError(
          check.problem === "invalidMinutes"
            ? tc("rangeError", { field: t("modal.minutesLabel"), ...SCHEDULE_MINUTES_RANGE })
            : t(`modal.${check.problem}`),
        );
        setLoading(false);
        return;
      }

      await powerService.reboot(check.request);

      handleClose();
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("reboot.failed")));
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setAction("now");
    setTimeValue("");
    setDateValue("");
    setMinutesValue("");
    setError(null);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !loading) handleClose(); }}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Power className="h-5 w-5 text-orange-500" />
            {t("reboot.title")}
          </DialogTitle>
          <DialogDescription>
            {t("reboot.description")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Reboot Options */}
          <div className="space-y-4">
            <Label>{t("reboot.options")}</Label>
            <RadioGroup value={action} disabled={loading} onValueChange={(value) => setAction(value as "now" | "at" | "in")}>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="now" id="now" />
                <Label htmlFor="now" className="font-normal cursor-pointer">
                  {t("reboot.now")}
                </Label>
              </div>

              <div className="flex items-center space-x-2">
                <RadioGroupItem value="at" id="at" />
                <Label htmlFor="at" className="font-normal cursor-pointer">
                  {t("reboot.at")}
                </Label>
              </div>

              {action === "at" && (
                <div className="ml-6 mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="time" className="text-sm text-muted-foreground">
                      {t("modal.timeLabel")}
                    </Label>
                    <Input
                      id="time"
                      disabled={loading}
                      value={timeValue}
                      onChange={(e) => setTimeValue(e.target.value)}
                      placeholder="19:30"
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor="date" className="text-sm text-muted-foreground">
                      <OptionalText label={t("modal.dateLabel")} />
                    </Label>
                    <Input
                      id="date"
                      type="date"
                      max="9999-12-31"
                      disabled={loading}
                      value={dateValue}
                      onChange={(e) => setDateValue(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center space-x-2">
                <RadioGroupItem value="in" id="in" />
                <Label htmlFor="in" className="font-normal cursor-pointer">
                  {t("reboot.in")}
                </Label>
              </div>

              {action === "in" && (
                <NumberField
                  id="minutes"
                  className="ml-6 mt-2"
                  labelClassName="text-sm text-muted-foreground"
                  inputClassName="mt-1"
                  disabled={loading}
                  label={t("modal.minutesLabel")}
                  value={minutesValue}
                  onChange={setMinutesValue}
                  range={SCHEDULE_MINUTES_RANGE}
                  placeholder="5"
                />
              )}
            </RadioGroup>
          </div>

          {/* Warning */}
          <div className="rounded-lg border border-orange-200 bg-orange-50 dark:bg-orange-950/20 dark:border-orange-900 p-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-5 w-5 text-orange-500 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-orange-800 dark:text-orange-200">
                <p className="font-medium">{t("reboot.warning")}</p>
                <p className="mt-1">
                  {action === "now"
                    ? t("reboot.warningNow")
                    : t("reboot.warningScheduled")}
                </p>
              </div>
            </div>
          </div>

          <FormErrorLine message={error} />

          {/* Actions */}
          <div className="flex gap-3 justify-end">
            <Button type="button" variant="outline" onClick={handleClose} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={loading}>
              {loading ? t("modal.scheduling") : action === "now" ? t("reboot.submitNow") : t("reboot.submitSchedule")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
