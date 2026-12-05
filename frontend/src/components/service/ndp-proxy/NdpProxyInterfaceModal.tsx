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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { AlertCircle, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  ndpProxyService,
  NdpProxyInterface,
  NumericLeafFlag,
} from "@/lib/api/ndp-proxy";
import {
  PREFIX_MODES,
  interfaceDraft,
  interfaceProblem,
  normalizeInterfaceDraft,
  prefixDraft,
  prefixProblem,
  type InterfaceDraft,
  type PrefixDraft,
  type PrefixMode,
} from "@/lib/api/ndp-proxy-save-ops";
import type { ApiError } from "@/lib/types/api";
import { InterfaceSelect } from "@/components/ui/interface-select";

interface NdpProxyInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing: NdpProxyInterface | null;
  existingNames: string[];
  timeout: NumericLeafFlag;
  ttl: NumericLeafFlag;
  onSuccess: () => void;
}

export function NdpProxyInterfaceModal({
  open,
  onOpenChange,
  existing,
  existingNames,
  timeout: timeoutFlag,
  ttl: ttlFlag,
  onSuccess,
}: NdpProxyInterfaceModalProps) {
  const t = useTranslations("ndpProxy");
  const tc = useTranslations("common");
  const isEdit = existing !== null;

  const [draft, setDraft] = useState<InterfaceDraft>(() => interfaceDraft(existing));
  const [editingPrefixIdx, setEditingPrefixIdx] = useState<number | null>(null);
  const [editingPrefixForm, setEditingPrefixForm] = useState<PrefixDraft>(() => prefixDraft(null));
  const [addingPrefix, setAddingPrefix] = useState(false);
  const [newPrefix, setNewPrefix] = useState<PrefixDraft>(() => prefixDraft(null));

  const [prefixError, setPrefixError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<InterfaceDraft>) => setDraft((prev) => ({ ...prev, ...patch }));
  const setPrefixes = (next: (prev: PrefixDraft[]) => PrefixDraft[]) =>
    setDraft((prev) => ({ ...prev, prefixes: next(prev.prefixes) }));

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  /** A row's problem against every other row, as a translated message. */
  const rowError = (row: PrefixDraft, selfIdx: number | null): string | null => {
    const others = draft.prefixes.filter((_, i) => i !== selfIdx).map((p) => p.prefix);
    const problem = prefixProblem(row, others);
    return problem ? t(`validation.${problem.key}`, problem.values) : null;
  };

  const startEditPrefix = (idx: number) => {
    setEditingPrefixIdx(idx);
    setEditingPrefixForm({ ...draft.prefixes[idx] });
    setAddingPrefix(false);
    setPrefixError(null);
  };

  const cancelEditPrefix = () => {
    setEditingPrefixIdx(null);
    setPrefixError(null);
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
    if (editingPrefixIdx === idx) setEditingPrefixIdx(null);
    setPrefixes((prev) => prev.filter((_, i) => i !== idx));
  };

  const startAddPrefix = () => {
    setAddingPrefix(true);
    setEditingPrefixIdx(null);
    setNewPrefix(prefixDraft(null));
    setPrefixError(null);
  };

  const cancelAddPrefix = () => {
    setAddingPrefix(false);
    setPrefixError(null);
  };

  const confirmAddPrefix = () => {
    const err = rowError(newPrefix, null);
    if (err) { setPrefixError(err); return; }
    setPrefixes((prev) => [...prev, { ...newPrefix }]);
    setAddingPrefix(false);
    setNewPrefix(prefixDraft(null));
    setPrefixError(null);
  };

  const handleSubmit = async () => {
    if (editingPrefixIdx !== null || addingPrefix) {
      setError(t("validation.prefixFormOpen"));
      return;
    }
    const problem = interfaceProblem(draft, isEdit ? null : existingNames, {
      timeout: timeoutFlag.range,
      ttl: ttlFlag.range,
    });
    if (problem) {
      setError(
        problem.key === "interfaceRequired"
          ? tc("interfaceNameRequired")
          : t(`validation.${problem.key}`, problem.values)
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
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("modal.editTitle") : tc("addInterface")}
          </DialogTitle>
          <DialogDescription>
            {t("modal.description")}
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[65vh] pr-4">
          <div className="space-y-5 py-1">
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
            <div className="space-y-1.5">
              <Label htmlFor="iface-timeout">{t("modal.timeout")}</Label>
              <Input
                id="iface-timeout"
                type="number"
                min={timeoutFlag.range.min}
                max={timeoutFlag.range.max}
                placeholder={t("content.defaultValue", { value: String(timeoutFlag.default) })}
                value={draft.timeout}
                onChange={(e) => update({ timeout: e.target.value })}
              />
            </div>

            {/* TTL */}
            <div className="space-y-1.5">
              <Label htmlFor="iface-ttl">{t("modal.ttl")}</Label>
              <Input
                id="iface-ttl"
                type="number"
                min={ttlFlag.range.min}
                max={ttlFlag.range.max}
                placeholder={t("content.defaultValue", { value: String(ttlFlag.default) })}
                value={draft.ttl}
                onChange={(e) => update({ ttl: e.target.value })}
              />
            </div>

            <Separator />

            {/* Prefixes */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-medium">{t("modal.prefixes")}</Label>
                {!addingPrefix && editingPrefixIdx === null && (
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
                        onChange={setEditingPrefixForm}
                        onSave={saveEditPrefix}
                        onCancel={cancelEditPrefix}
                        error={prefixError}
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
                          {tc(`shown.${p.mode}`)}
                        </Badge>
                        {p.mode === "interface" && p.interface && (
                          <span className="text-muted-foreground font-mono text-xs shrink-0">
                            → {p.interface}
                          </span>
                        )}
                        <div className="flex items-center gap-1 ml-1 shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={() => startEditPrefix(idx)}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-destructive hover:text-destructive"
                            onClick={() => deletePrefix(idx)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {/* Add form */}
                {addingPrefix && (
                  <PrefixInlineForm
                    form={newPrefix}
                    onChange={setNewPrefix}
                    onSave={confirmAddPrefix}
                    onCancel={cancelAddPrefix}
                    error={prefixError}
                    isNew
                  />
                )}
              </div>
            </div>
          </div>
        </ScrollArea>

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">{error}</span>
          </div>
        )}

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
  onChange: (form: PrefixDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  error: string | null;
  isNew?: boolean;
}

function PrefixInlineForm({
  form,
  onChange,
  onSave,
  onCancel,
  error,
  isNew = false,
}: PrefixInlineFormProps) {
  const t = useTranslations("ndpProxy");
  const tc = useTranslations("common");
  return (
    <div className="rounded-md border bg-muted/30 p-3 space-y-3">
      <div className="space-y-1.5">
        <Label className="text-xs">{t("modal.ipv6Prefix")}</Label>
        <Input
          placeholder={t("modal.ipv6PrefixPlaceholder")}
          value={form.prefix}
          onChange={(e) => onChange({ ...form, prefix: e.target.value })}
          disabled={!isNew}
          className={!isNew ? "font-mono" : ""}
        />
      </div>

      <div className="flex items-center gap-2">
        <Checkbox
          id={`prefix-disable-${isNew ? "new" : form.prefix}`}
          checked={form.disabled}
          onCheckedChange={(checked) => onChange({ ...form, disabled: !!checked })}
        />
        <Label
          htmlFor={`prefix-disable-${isNew ? "new" : form.prefix}`}
          className="text-xs cursor-pointer"
        >
          {t("modal.disablePrefix")}
        </Label>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">{t("modal.mode")}</Label>
        <Select
          value={form.mode}
          onValueChange={(v) => {
            const mode = v as PrefixMode;
            onChange({ ...form, mode, interface: mode !== "interface" ? "" : form.interface });
          }}
        >
          <SelectTrigger className="h-8 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PREFIX_MODES.map((mode) => (
              <SelectItem key={mode} value={mode}>
                {tc(`shown.${mode}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {form.mode === "interface" && (
        <div className="space-y-1.5">
          <Label className="text-xs">{t("modal.fwdInterface")}</Label>
          <InterfaceSelect
            value={form.interface}
            onValueChange={(v) => onChange({ ...form, interface: v })}
            placeholder={tc("selectInterface")}
          />
        </div>
      )}

      {error && (
        <p className="text-xs text-destructive flex items-center gap-1">
          <AlertCircle className="h-3 w-3 shrink-0" />
          {error}
        </p>
      )}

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
