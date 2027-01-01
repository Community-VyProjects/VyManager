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
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import {
  ndpProxyService,
  NdpProxyCapabilities,
  NdpProxyInterface,
} from "@/lib/api/ndp-proxy";
import {
  INTERFACE_PREFIX_MODE,
  interfaceDraft,
  interfaceProblem,
  normalizeInterfaceDraft,
  prefixDraft,
  prefixProblem,
  withPrefixMode,
  type InterfaceDraft,
  type PrefixDraft,
} from "@/lib/api/ndp-proxy-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { listedNames } from "@/lib/named-list-select-options";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { isFieldRange } from "@/lib/save-issue";
import { usePrefixModeText } from "./usePrefixModeText";

interface NdpProxyInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing: NdpProxyInterface | null;
  existingNames: string[];
  capabilities: NdpProxyCapabilities;
  onSuccess: () => void;
}

export function NdpProxyInterfaceModal({
  open,
  onOpenChange,
  existing,
  existingNames,
  capabilities,
  onSuccess,
}: NdpProxyInterfaceModalProps) {
  const t = useTranslations("ndpProxy");
  const tc = useTranslations("common");
  const modeText = usePrefixModeText();
  const rangeLabels = {
    timeoutRange: t("modal.timeout"),
    ttlRange: t("modal.ttl"),
  };
  const isEdit = existing !== null;

  const [draft, setDraft] = useState<InterfaceDraft>(() => interfaceDraft(existing));
  const [editingPrefixIdx, setEditingPrefixIdx] = useState<number | null>(null);
  const [editingPrefixForm, setEditingPrefixForm] = useState<PrefixDraft>(() => prefixDraft(null));
  const [addingPrefix, setAddingPrefix] = useState(false);
  const [addedPrefixDraft, setAddedPrefixDraft] = useState<PrefixDraft>(() => prefixDraft(null));

  const [prefixError, setPrefixError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<InterfaceDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };
  const setPrefixes = (next: (prev: PrefixDraft[]) => PrefixDraft[]) => {
    setDraft((prev) => ({ ...prev, prefixes: next(prev.prefixes) }));
    setError(null);
  };
  /** Row actions are hidden while a prefix form is open, so a row index never shifts under the form. */
  const prefixFormOpen = addingPrefix || editingPrefixIdx !== null;

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  /** A row's problem against every other row, as a translated message. */
  const rowError = (row: PrefixDraft, selfIdx: number | null): string | null => {
    const others = draft.prefixes.filter((_, i) => i !== selfIdx).map((p) => p.prefix);
    const issue = prefixProblem(row, others);
    return issue ? t(`validation.${issue.problem}`, issue.params) : null;
  };

  const changeEditingPrefix = (next: PrefixDraft) => {
    setEditingPrefixForm(next);
    setPrefixError(null);
  };
  const changeAddedPrefixDraft = (next: PrefixDraft) => {
    setAddedPrefixDraft(next);
    setPrefixError(null);
  };

  const startEditPrefix = (idx: number) => {
    setEditingPrefixIdx(idx);
    setEditingPrefixForm({ ...draft.prefixes[idx] });
    setPrefixError(null);
  };

  const cancelEditPrefix = () => {
    setEditingPrefixIdx(null);
    setPrefixError(null);
    setError(null);
  };

  const saveEditPrefix = () => {
    if (editingPrefixIdx === null) return;
    const err = rowError(editingPrefixForm, editingPrefixIdx);
    if (err) { setPrefixError(err); return; }
    const idx = editingPrefixIdx;
    setPrefixes((prev) => prev.map((p, i) => (i === idx ? { ...editingPrefixForm } : p)));
    setEditingPrefixIdx(null);
    setPrefixError(null);
  };

  const deletePrefix = (idx: number) => {
    setPrefixes((prev) => prev.filter((_, i) => i !== idx));
  };

  const startAddPrefix = () => {
    setAddingPrefix(true);
    setAddedPrefixDraft(prefixDraft(null));
    setPrefixError(null);
  };

  const cancelAddPrefix = () => {
    setAddingPrefix(false);
    setPrefixError(null);
    setError(null);
  };

  const confirmAddPrefix = () => {
    const err = rowError(addedPrefixDraft, null);
    if (err) { setPrefixError(err); return; }
    setPrefixes((prev) => [...prev, { ...addedPrefixDraft }]);
    setAddingPrefix(false);
    setAddedPrefixDraft(prefixDraft(null));
    setPrefixError(null);
  };

  const handleSubmit = async () => {
    if (prefixFormOpen) {
      setError(t("validation.prefixFormOpen"));
      return;
    }
    const issue = interfaceProblem(draft, isEdit ? null : existingNames, {
      timeout: capabilities.ranges.interface_timeout,
      ttl: capabilities.ranges.interface_ttl,
    });
    if (issue) {
      setError(
        issue.problem === "interfaceRequired"
          ? tc("interfaceNameRequired")
          : isFieldRange(rangeLabels, issue.problem)
            ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
            : t(`validation.${issue.problem}`, issue.params)
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await ndpProxyService.saveInterface(existing, normalizeInterfaceDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("modal.editTitle") : tc("addInterface")}
          </DialogTitle>
          <DialogDescription>
            {t("modal.description")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-5 py-1 min-w-0">
          {/* Interface name */}
          <div className="space-y-1.5">
            <Label htmlFor="iface-name">{t("modal.interfaceName")}</Label>
            {isEdit ? (
              <Input id="iface-name" value={draft.name} disabled />
            ) : (
              <InterfaceSelect
                value={draft.name}
                onValueChange={(name) => update({ name })}
                id="iface-name"
                filter={(i) => !existingNames.includes(i.name)}
                placeholder={tc("selectInterface")}
                disabled={submitting}
              />
            )}
          </div>

          {/* Disable */}
          <div className="flex items-center gap-3">
            <Checkbox
              id="iface-disable"
              checked={draft.disabled}
              onCheckedChange={(checked) => update({ disabled: !!checked })}
            />
            <Label htmlFor="iface-disable" className="cursor-pointer">
              {t("modal.disableInterface")}
            </Label>
          </div>

          {/* Enable router bit */}
          <div className="flex items-center gap-3">
            <Checkbox
              id="router-bit"
              checked={draft.enableRouterBit}
              onCheckedChange={(checked) => update({ enableRouterBit: !!checked })}
            />
            <Label htmlFor="router-bit" className="cursor-pointer">
              {t("modal.routerBit")}
            </Label>
          </div>

          {/* Timeout */}
          <NumberField
            id="iface-timeout"
            className="space-y-1.5"
            label={t("modal.timeout")}
            range={capabilities.ranges.interface_timeout}
            placeholder={tc("defaultPlaceholder", { value: String(capabilities.features.interface_timeout.default) })}
            value={draft.timeout}
            onChange={(value) => update({ timeout: value })}
          />

          {/* TTL */}
          <NumberField
            id="iface-ttl"
            className="space-y-1.5"
            label={t("modal.ttl")}
            range={capabilities.ranges.interface_ttl}
            placeholder={tc("defaultPlaceholder", { value: String(capabilities.features.interface_ttl.default) })}
            value={draft.ttl}
            onChange={(value) => update({ ttl: value })}
          />

          <Separator />

          {/* Prefixes */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">{t("modal.prefixes")}</p>
              {!prefixFormOpen && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={startAddPrefix}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  {t("modal.addPrefix")}
                </Button>
              )}
            </div>

            {draft.prefixes.length === 0 && !addingPrefix && (
              <p className="text-sm text-muted-foreground">
                {t("modal.noPrefixes")}
              </p>
            )}

            {/* Prefix list */}
            <div className="space-y-2">
              {draft.prefixes.map((p, idx) => (
                <div key={idx}>
                  {editingPrefixIdx === idx ? (
                    <PrefixInlineForm
                      form={editingPrefixForm}
                      modes={capabilities.values.prefix_mode}
                      onChange={changeEditingPrefix}
                      onSave={saveEditPrefix}
                      onCancel={cancelEditPrefix}
                      error={prefixError}
                      submitting={submitting}
                    />
                  ) : (
                    <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                      <span className="font-mono font-medium flex-1 truncate">{p.prefix}</span>
                      {p.disabled && (
                        <Badge variant="secondary" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0">
                          {tc("disabled")}
                        </Badge>
                      )}
                      <Badge variant="secondary" className="shrink-0">
                        {modeText(p.mode)}
                      </Badge>
                      {p.mode === INTERFACE_PREFIX_MODE && p.interface && (
                        <span className="text-muted-foreground font-mono text-xs shrink-0">
                          → {p.interface}
                        </span>
                      )}
                      {!prefixFormOpen && (
                        <div className="flex items-center gap-1 ml-1 shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            aria-label={tc("edit")}
                            onClick={() => startEditPrefix(idx)}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-destructive hover:text-destructive"
                            aria-label={tc("delete")}
                            onClick={() => deletePrefix(idx)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {/* Add form */}
              {addingPrefix && (
                <PrefixInlineForm
                  form={addedPrefixDraft}
                  modes={capabilities.values.prefix_mode}
                  onChange={changeAddedPrefixDraft}
                  onSave={confirmAddPrefix}
                  onCancel={cancelAddPrefix}
                  error={prefixError}
                  submitting={submitting}
                  isNew
                />
              )}
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface PrefixInlineFormProps {
  form: PrefixDraft;
  /** Values of the mode leaf, from capabilities. */
  modes: string[];
  onChange: (form: PrefixDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  error: string | null;
  /** The dialog's save flag. Save is refused while this form is open, but every Radix select in the dialog takes the flag. */
  submitting: boolean;
  isNew?: boolean;
}

function PrefixInlineForm({
  form,
  modes,
  onChange,
  onSave,
  onCancel,
  error,
  submitting,
  isNew = false,
}: PrefixInlineFormProps) {
  const t = useTranslations("ndpProxy");
  const tc = useTranslations("common");
  const modeText = usePrefixModeText();
  const idBase = `prefix-${isNew ? "new" : form.prefix}`;
  return (
    <div className="rounded-md border bg-muted/30 p-3 space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${idBase}-prefix`} className="text-xs">{t("modal.ipv6Prefix")}</Label>
        <Input
          id={`${idBase}-prefix`}
          placeholder={t("modal.ipv6PrefixPlaceholder")}
          value={form.prefix}
          onChange={(e) => onChange({ ...form, prefix: e.target.value })}
          disabled={!isNew}
          className={!isNew ? "font-mono" : ""}
        />
      </div>

      <div className="flex items-center gap-2">
        <Checkbox
          id={`${idBase}-disable`}
          checked={form.disabled}
          onCheckedChange={(checked) => onChange({ ...form, disabled: !!checked })}
        />
        <Label
          htmlFor={`${idBase}-disable`}
          className="text-xs cursor-pointer"
        >
          {t("modal.disablePrefix")}
        </Label>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idBase}-mode`} className="text-xs">{t("modal.mode")}</Label>
        <Select
          value={form.mode}
          onValueChange={(v) => onChange(withPrefixMode(form, v))}
          disabled={submitting}
        >
          <SelectTrigger id={`${idBase}-mode`} className="h-8 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {listedNames(modes, form.mode).map((mode) => (
              <SelectItem key={mode} value={mode}>
                {modeText(mode)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {form.mode === INTERFACE_PREFIX_MODE && (
        <div className="space-y-1.5">
          <Label htmlFor={`${idBase}-interface`} className="text-xs">{t("modal.fwdInterface")}</Label>
          <InterfaceSelect
            id={`${idBase}-interface`}
            value={form.interface}
            onValueChange={(v) => onChange({ ...form, interface: v })}
            placeholder={tc("selectInterface")}
            disabled={submitting}
          />
        </div>
      )}

      <FormErrorLine message={error} />

      <div className="flex items-center gap-2 pt-1">
        <Button type="button" size="sm" onClick={onSave}>
          {isNew ? tc("add") : tc("save")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          <X className="h-3.5 w-3.5 mr-1" />
          {tc("cancel")}
        </Button>
      </div>
    </div>
  );
}
