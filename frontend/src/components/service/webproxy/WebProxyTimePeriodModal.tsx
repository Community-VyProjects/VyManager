"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { SquidGuardTimePeriod, TimePeriodDay, WebProxyCapabilities } from "@/lib/api/webproxy";
import { timePeriodProblem, withTypedTimes } from "@/lib/api/webproxy-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";
import { timePeriodDayKey } from "./time-period-days";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  timePeriod: SquidGuardTimePeriod | null;
  caps: WebProxyCapabilities;
  existingNames: string[];
  onSubmit: (period: SquidGuardTimePeriod) => Promise<void>;
}

export function WebProxyTimePeriodModal({ open, onOpenChange, timePeriod, caps, existingNames, onSubmit }: Props) {
  const t = useTranslations("webproxy");
  const tc = useTranslations("common");
  const isEdit = !!timePeriod;
  const [name, setName] = useState(() => timePeriod?.name ?? "");
  const [description, setDescription] = useState(() => timePeriod?.description ?? "");
  const [days, setDays] = useState<TimePeriodDay[]>(() => (timePeriod ? timePeriod.days.map((d) => ({ ...d })) : []));
  const [newDay, setNewDay] = useState("all");
  // The time typed into each day row, keyed by day: Save sends it, so nothing needs an Add first.
  const [typedTimes, setTypedTimes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dayOptions = caps.options.time_period_days;

  const dayLabel = (day: string) => {
    const key = timePeriodDayKey(day);
    return key ? t(`period.days.${key}`) : day;
  };

  const addDay = () => {
    if (days.some((d) => d.day === newDay)) {
      setError(t("period.dayExists", { day: dayLabel(newDay) }));
      return;
    }
    setDays([...days, { day: newDay, time: null }]);
    setError(null);
  };

  const removeDay = (day: string) => {
    setDays(days.filter((d) => d.day !== day));
    // A removed day's typed time goes with it, so a re-added day starts from its own.
    setTypedTimes((prev) => {
      const next = { ...prev };
      delete next[day];
      return next;
    });
    setError(null);
  };

  const dayTime = (d: TimePeriodDay) => (Object.hasOwn(typedTimes, d.day) ? typedTimes[d.day] : d.time ?? "");

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    // The check and the save read each day with the time typed into its row.
    const period: SquidGuardTimePeriod = {
      name: name.trim(),
      description: description.trim() || null,
      days: withTypedTimes(days, typedTimes),
    };
    const problem = timePeriodProblem(period, existingNames, isEdit);
    if (problem) {
      const { day, ...values } = problem.values;
      setError(
        isDescriptionProblem(problem.key)
          ? tc(problem.key, values)
          : t(`errors.${problem.key}`, {
              ...values,
              day: day === undefined ? "" : dayLabel(String(day)),
              field: { name: tc("name"), description: tc("description"), time: t("period.time") }[problem.field],
            }),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(period);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("period.editTitle", { name: timePeriod?.name ?? "" }) : t("period.addTitle")}</DialogTitle>
          <DialogDescription>{t("period.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-5 pb-2 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="tp-name">{tc("name")}</Label>
            <Input
              id="tp-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="work-hours"
              disabled={isEdit}
              className={isEdit ? "bg-muted font-mono" : "font-mono"}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tp-desc">{tc("description")}</Label>
            <Input
              id="tp-desc"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setError(null);
              }}
              placeholder={tc("optionalDescription")}
            />
          </div>

          <div role="group" aria-labelledby="tp-days-heading" className="space-y-3">
            <p id="tp-days-heading" className="text-sm font-medium">{t("content.days")}</p>
            {days.length > 0 && (
              <div className="space-y-2">
                {days.map((d) => (
                  <div key={d.day} className="flex items-center gap-2 rounded-md border p-2">
                    <span className="font-mono text-sm w-24">{dayLabel(d.day)}</span>
                    <Input
                      aria-label={t("period.dayTime", { day: dayLabel(d.day) })}
                      value={dayTime(d)}
                      onChange={(e) => {
                        const time = e.target.value;
                        setTypedTimes((prev) => ({ ...prev, [d.day]: time }));
                        setError(null);
                      }}
                      placeholder={t("period.timePlaceholder")}
                      className="h-8 flex-1 font-mono"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      aria-label={tc("removeValue", { value: dayLabel(d.day) })}
                      onClick={() => removeDay(d.day)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <Select
                value={newDay}
                onValueChange={(day) => {
                  setNewDay(day);
                  setError(null);
                }}
                disabled={loading}
              >
                <SelectTrigger className="w-32" aria-label={t("content.days")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {dayOptions.map((d) => (
                    <SelectItem key={d} value={d}>{dayLabel(d)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" onClick={addDay}>
                <Plus className="mr-2 h-4 w-4" />
                {t("period.addDay")}
              </Button>
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : isEdit ? tc("saveChanges") : t("content.addPeriod")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
