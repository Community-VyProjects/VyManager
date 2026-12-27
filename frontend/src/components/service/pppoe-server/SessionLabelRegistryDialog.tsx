"use client";

import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { DEFAULT_LABEL_FACTOR, DEFAULT_LABEL_PRIORITY, PPPOE_LABEL_LIMITS } from "@/lib/api/pppoe-server";
import type { PPPoESessionLabelRule } from "@/lib/api/pppoe-server";
import type { SessionLabelDraft } from "@/lib/pppoe/sessionLabels";

const METRIC_OPTIONS: { value: NonNullable<PPPoESessionLabelRule["numerator"]>; label: "rxBytes" | "txBytes" | "rxRate" | "txRate" }[] = [
  { value: "rx_bytes", label: "rxBytes" },
  { value: "tx_bytes", label: "txBytes" },
  { value: "rxRate", label: "rxRate" },
  { value: "txRate", label: "txRate" },
];

interface SessionLabelRegistryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: SessionLabelDraft[];
  onDraftChange: (next: SessionLabelDraft[]) => void;
  onSave: () => void;
  saving: boolean;
  /** False until the stored catalog loaded: saving replaces it whole. */
  canSave: boolean;
  error: string | null;
}

export function SessionLabelRegistryDialog({
  open,
  onOpenChange,
  draft,
  onDraftChange,
  onSave,
  saving,
  canSave,
  error,
}: SessionLabelRegistryDialogProps) {
  const t = useTranslations("pppoeServer.labelRegistry");
  const tp = useTranslations("pppoeServer");
  const ts = useTranslations("pppoeServerSettings");
  const tc = useTranslations("common");
  const updateAt = (index: number, patch: Partial<SessionLabelDraft>) => {
    onDraftChange(draft.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const updateRuleAt = (index: number, patch: Partial<SessionLabelDraft["rules"]>) => {
    onDraftChange(
      draft.map((item, i) =>
        i === index
          ? { ...item, rules: { type: "ratio", ...item.rules, ...patch } }
          : item
      )
    );
  };

  const addLabel = () => {
    onDraftChange([
      ...draft,
      {
        code: `custom-label-${Date.now()}`,
        name: t("newLabel"),
        description: "",
        severity: "info",
        priority: String(DEFAULT_LABEL_PRIORITY),
        enabled: true,
        rules: {
          type: "ratio",
          numerator: "rx_bytes",
          denominator: "tx_bytes",
          operator: ">",
          factor: String(DEFAULT_LABEL_FACTOR),
        },
      },
    ]);
  };

  const removeAt = (index: number) => {
    onDraftChange(draft.filter((_, i) => i !== index));
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>
            {t("description")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="space-y-4">
          {draft.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              {t("empty")}
            </p>
          ) : (
            draft.map((label, index) => (
              <div
                key={index}
                className="rounded-lg border bg-muted/10 p-4 space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="grid gap-3 sm:grid-cols-2 flex-1">
                    <div className="space-y-1.5">
                      <Label htmlFor={`label-code-${index}`}>{t("code")}</Label>
                      <Input
                        id={`label-code-${index}`}
                        value={label.code ?? ""}
                        onChange={(e) => updateAt(index, { code: e.target.value })}
                        maxLength={PPPOE_LABEL_LIMITS.code}
                        className="font-mono text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`label-name-${index}`}>{t("displayName")}</Label>
                      <Input
                        id={`label-name-${index}`}
                        value={label.name ?? ""}
                        onChange={(e) => updateAt(index, { name: e.target.value })}
                        maxLength={PPPOE_LABEL_LIMITS.name}
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor={`label-desc-${index}`}>{tc("description")}</Label>
                      <Input
                        id={`label-desc-${index}`}
                        value={label.description ?? ""}
                        onChange={(e) => updateAt(index, { description: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`label-priority-${index}`}>{ts("priority")}</Label>
                      {/* Text, so a minus sign can be typed; the save check reads it as a whole number. */}
                      <Input
                        id={`label-priority-${index}`}
                        value={label.priority}
                        onChange={(e) => updateAt(index, { priority: e.target.value })}
                        placeholder={tc("rangePlaceholder", { min: PPPOE_LABEL_LIMITS.priorityMin, max: PPPOE_LABEL_LIMITS.priorityMax })}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor={`label-severity-${index}`}>{t("severity")}</Label>
                        <Select
                          value={label.severity ?? "info"}
                          onValueChange={(value) => updateAt(index, { severity: value })}
                          disabled={saving}
                        >
                          <SelectTrigger id={`label-severity-${index}`} className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="info">{t("severityInfo")}</SelectItem>
                            <SelectItem value="warning">{t("severityWarning")}</SelectItem>
                            <SelectItem value="danger">{t("severityDanger")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`label-enabled-${index}`}>{tc("enabled")}</Label>
                        <Select
                          value={label.enabled === false ? "false" : "true"}
                          onValueChange={(value) => updateAt(index, { enabled: value === "true" })}
                          disabled={saving}
                        >
                          <SelectTrigger id={`label-enabled-${index}`} className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="true">{tp("yes")}</SelectItem>
                            <SelectItem value="false">{tp("no")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0 text-destructive hover:text-destructive"
                    onClick={() => removeAt(index)}
                    aria-label={tc("removeValue", { value: label.code.trim() || label.name.trim() || t("labelRow", { n: index + 1 }) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>

                <div className="rounded-md border border-dashed p-3 space-y-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {t("ratioRule")}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1.5">
                      <Label htmlFor={`label-numerator-${index}`}>{t("numerator")}</Label>
                      <Select
                        value={label.rules.numerator ?? "rx_bytes"}
                        onValueChange={(value) =>
                          updateRuleAt(index, {
                            numerator: value as PPPoESessionLabelRule["numerator"],
                          })
                        }
                        disabled={saving}
                      >
                        <SelectTrigger id={`label-numerator-${index}`} className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {METRIC_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>{t(`metrics.${opt.label}`)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`label-denominator-${index}`}>{t("denominator")}</Label>
                      <Select
                        value={label.rules.denominator ?? "tx_bytes"}
                        onValueChange={(value) =>
                          updateRuleAt(index, {
                            denominator: value as PPPoESessionLabelRule["denominator"],
                          })
                        }
                        disabled={saving}
                      >
                        <SelectTrigger id={`label-denominator-${index}`} className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {METRIC_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>{t(`metrics.${opt.label}`)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`label-operator-${index}`}>{t("operator")}</Label>
                      <Select
                        value={label.rules.operator ?? ">"}
                        onValueChange={(value) =>
                          updateRuleAt(index, {
                            operator: value as PPPoESessionLabelRule["operator"],
                          })
                        }
                        disabled={saving}
                      >
                        <SelectTrigger id={`label-operator-${index}`} className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value=">">&gt;</SelectItem>
                          <SelectItem value=">=">&ge;</SelectItem>
                          <SelectItem value="<">&lt;</SelectItem>
                          <SelectItem value="<=">&le;</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <NumberField
                      id={`label-factor-${index}`}
                      label={t("factor")}
                      value={label.rules.factor}
                      onChange={(factor) => updateRuleAt(index, { factor })}
                      range={null}
                      decimal
                      className="space-y-1.5"
                    />
                  </div>
                </div>
              </div>
            ))
          )}
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter className="sm:justify-between">
          <Button type="button" variant="outline" size="sm" onClick={addLabel} disabled={saving}>
            <Plus className="h-4 w-4 mr-2" /> {t("newLabel")}
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button size="sm" onClick={onSave} disabled={saving || !canSave}>
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Save className="h-4 w-4 mr-2" />
              )}
              {saving ? tc("saving") : t("saveRegistry")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
