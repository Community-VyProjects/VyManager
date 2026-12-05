"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { qosService, type QoSCapabilities, type QoSPolicy } from "@/lib/api/qos";
import {
  QOS_CAKE,
  QOS_RANDOM_DETECT,
  qosClassDraft,
  qosNextId,
  qosPolicyDraft,
  qosPolicyHasChanges,
  qosPolicyProblem,
  type QoSClassDraft,
  type QoSPolicyDraft,
} from "@/lib/api/qos-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { qosOrderedLeaves } from "./qos-form";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { QoSFieldForm, useQoSText, withLeaf } from "./QoSFieldForm";
import { QoSClassEditor } from "./QoSClassEditor";

interface QoSPolicyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  capabilities: QoSCapabilities;
  /** null for Add. */
  existing: QoSPolicy | null;
  /** Every configured policy (names are unique across all types). */
  policies: QoSPolicy[];
  /** Configured traffic-match-group names (1.5 class match-group). */
  groupNames: string[];
  onSuccess: () => void;
}

/** Item labels of a nested valueless leaf picked as one Select (cake ack-filter). */
const FLAG_OPTION_KEYS: Record<string, "ackFilterMode" | "ackAggressive"> = {
  "ack-filter": "ackFilterMode",
  "ack-filter/aggressive": "ackAggressive",
};

export function QoSPolicyModal({
  open,
  onOpenChange,
  capabilities: caps,
  existing,
  policies,
  groupNames,
  onSuccess,
}: QoSPolicyModalProps) {
  const t = useTranslations("qos");
  const tc = useTranslations("common");
  const { leafLabel, typeLabel, problemText } = useQoSText();
  const isEdit = existing !== null;
  const [draft, setDraft] = useState<QoSPolicyDraft>(() => qosPolicyDraft(existing, caps.values.policy_types[0] ?? ""));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const type = draft.type;
  const problem = qosPolicyProblem(existing, draft, caps, policies);
  const hasChanges = qosPolicyHasChanges(existing, draft, caps);
  const stored = existing ? qosPolicyDraft(existing) : null;

  const update = (fn: (d: QoSPolicyDraft) => QoSPolicyDraft) => {
    setDraft(fn);
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await qosService.savePolicy(existing, draft, caps);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("errors.savePolicy")));
    } finally {
      setSaving(false);
    }
  };

  // ------------------------------------------------------------ policy flags
  const policyFlags = caps.leaves.policy_flags[type] ?? [];
  const flagRoots = policyFlags.filter((flag) => !flag.includes("/"));
  const setFlagTree = (tree: string[], value: string) =>
    update((d) => ({ ...d, flags: [...d.flags.filter((f) => !tree.includes(f)), ...(value ? [value] : [])] }));

  // ---------------------------------------------------------- flow isolation
  // 1.4 can load several modes; they show as one item until another is picked.
  const loadedModes = draft.flowIsolationModes.join(" + ");

  // ------------------------------------------------------------- precedences
  const precedenceRange = caps.leaves.precedence_id;
  const addPrecedence = () =>
    update((d) => ({
      ...d,
      precedences: [
        ...d.precedences,
        {
          id: qosNextId(precedenceRange, [
            ...d.precedences.map((p) => p.id.trim()),
            ...(stored?.precedences.map((p) => p.id) ?? []),
          ]),
          values: {},
        },
      ],
    }));

  // ----------------------------------------------------------------- classes
  const classTable = caps.leaves.class[type];
  const defaultTable = caps.leaves.default[type];
  const classRange = caps.leaves.class_id[type];
  const addClass = () =>
    update((d) => ({
      ...d,
      classes: [
        ...d.classes,
        qosClassDraft(
          null,
          classRange
            ? qosNextId(classRange, [...d.classes.map((c) => c.id.trim()), ...(stored?.classes.map((c) => c.id) ?? [])])
            : "",
        ),
      ],
    }));
  const setClass = (index: number, cls: QoSClassDraft) =>
    update((d) => ({ ...d, classes: d.classes.map((c, i) => (i === index ? cls : c)) }));

  const policyTable = caps.leaves.policy[type] ?? {};

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("policyModal.editTitle", { type: typeLabel(existing.type), name: existing.name }) : t("addPolicy")}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 py-1">
          {!isEdit && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="qos-policy-type">{t("type")}</Label>
                <Select
                  value={type}
                  onValueChange={(next) => update((d) => ({ ...qosPolicyDraft(null, next), name: d.name }))}
                  disabled={saving}
                >
                  <SelectTrigger id="qos-policy-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {caps.values.policy_types.map((value) => (
                      <SelectItem key={value} value={value}>
                        {typeLabel(value)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="qos-policy-name">{tc("name")}</Label>
                <Input
                  id="qos-policy-name"
                  placeholder={t("example", { value: "wan-shaper" })}
                  value={draft.name}
                  onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
                  className="font-mono"
                  disabled={saving}
                />
              </div>
            </div>
          )}

          {Object.keys(policyTable).length > 0 && (
            <QoSFieldForm
              leaves={qosOrderedLeaves(policyTable)}
              table={policyTable}
              values={draft.values}
              onChange={(leaf, value) => update((d) => ({ ...d, values: withLeaf(d.values, leaf, value) }))}
              capabilities={caps}
              idPrefix="qos-policy"
              disabled={saving}
            />
          )}

          {(type === QOS_CAKE || flagRoots.length > 0) && <Separator />}

          {type === QOS_CAKE && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
              <div className="space-y-1">
                <Label htmlFor="qos-policy-flow-isolation" className="text-xs font-medium">
                  {t("policyModal.flowIsolation")}
                </Label>
                <NamedListSelect
                  id="qos-policy-flow-isolation"
                  value={loadedModes}
                  names={caps.values.flow_isolation_modes}
                  onValueChange={(next) =>
                    update((d) => ({
                      ...d,
                      flowIsolationModes: next === loadedModes ? d.flowIsolationModes : next ? [next] : [],
                    }))
                  }
                  noneLabel={tc("default")}
                  disabled={saving}
                />
              </div>
              <div className="flex items-center gap-2 sm:pt-6">
                <Checkbox
                  id="qos-policy-flow-isolation-nat"
                  checked={draft.flowIsolationNat}
                  onCheckedChange={(on) => update((d) => ({ ...d, flowIsolationNat: !!on }))}
                  disabled={saving}
                />
                <Label htmlFor="qos-policy-flow-isolation-nat" className="text-xs cursor-pointer">
                  {t("policyModal.natLookup")}
                </Label>
              </div>
            </div>
          )}

          {flagRoots.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
              {flagRoots.map((root) => {
                const tree = policyFlags.filter((f) => f === root || f.startsWith(`${root}/`));
                const id = `qos-policy-flag-${root}`;
                if (tree.length > 1) {
                  const current = [...tree].reverse().find((f) => draft.flags.includes(f)) ?? "";
                  const labels = Object.fromEntries(
                    tree.map((f) => [f, FLAG_OPTION_KEYS[f] ? t(`policyModal.${FLAG_OPTION_KEYS[f]}`) : f]),
                  );
                  return (
                    <div key={root} className="space-y-1">
                      <Label htmlFor={id} className="text-xs font-medium">
                        {leafLabel(root)}
                      </Label>
                      <NamedListSelect
                        id={id}
                        value={current}
                        names={tree}
                        labels={labels}
                        onValueChange={(next) => setFlagTree(tree, next)}
                        noneLabel={t("policyModal.ackOff")}
                        disabled={saving}
                      />
                    </div>
                  );
                }
                return (
                  <div key={root} className="flex items-center gap-2 sm:pt-6">
                    <Checkbox
                      id={id}
                      checked={draft.flags.includes(root)}
                      onCheckedChange={(on) => setFlagTree(tree, on ? root : "")}
                      disabled={saving}
                    />
                    <Label htmlFor={id} className="text-xs cursor-pointer">
                      {leafLabel(root)}
                    </Label>
                  </div>
                );
              })}
            </div>
          )}

          {type === QOS_RANDOM_DETECT && (
            <>
              <Separator />
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{t("policyModal.ipPrecedence")}</p>
                  <Button type="button" size="sm" variant="outline" onClick={addPrecedence} disabled={saving}>
                    <Plus className="h-4 w-4 mr-1" />
                    {t("policyModal.addPrecedence")}
                  </Button>
                </div>
                {draft.precedences.map((p, i) => (
                  <div key={i} className="space-y-3 rounded-md border border-border p-3">
                    <div className="flex items-end justify-between gap-2">
                      <div className="flex-1 space-y-1">
                        <Label htmlFor={`qos-prec-${i}`} className="text-xs font-medium">
                          {t("policyModal.precedence")}
                        </Label>
                        <Input
                          id={`qos-prec-${i}`}
                          type="number"
                          inputMode="numeric"
                          min={precedenceRange.min}
                          max={precedenceRange.max}
                          placeholder={t("placeholders.range", { min: precedenceRange.min, max: precedenceRange.max })}
                          value={p.id}
                          onChange={(e) =>
                            update((d) => ({
                              ...d,
                              precedences: d.precedences.map((x, idx) => (idx === i ? { ...x, id: e.target.value } : x)),
                            }))
                          }
                          className="font-mono max-w-[120px]"
                          disabled={saving}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 text-destructive hover:text-destructive"
                        onClick={() => update((d) => ({ ...d, precedences: d.precedences.filter((_, idx) => idx !== i) }))}
                        disabled={saving}
                        aria-label={tc("removeValue", { value: p.id || t("policyModal.precedence") })}
                        title={tc("removeValue", { value: p.id || t("policyModal.precedence") })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    <QoSFieldForm
                      leaves={qosOrderedLeaves(caps.leaves.precedence)}
                      table={caps.leaves.precedence}
                      values={p.values}
                      onChange={(leaf, value) =>
                        update((d) => ({
                          ...d,
                          precedences: d.precedences.map((x, idx) =>
                            idx === i ? { ...x, values: withLeaf(x.values, leaf, value) } : x,
                          ),
                        }))
                      }
                      capabilities={caps}
                      idPrefix={`qos-prec-${i}`}
                      disabled={saving}
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {classTable && (
            <>
              <Separator />
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{t("classes")}</p>
                  <Button type="button" size="sm" variant="outline" onClick={addClass} disabled={saving}>
                    <Plus className="h-4 w-4 mr-1" />
                    {t("policyModal.addClass")}
                  </Button>
                </div>
                {draft.classes.map((cls, i) => (
                  <QoSClassEditor
                    key={i}
                    draft={cls}
                    onChange={(next) => setClass(i, next)}
                    onRemove={() => update((d) => ({ ...d, classes: d.classes.filter((_, idx) => idx !== i) }))}
                    isDefault={false}
                    table={classTable}
                    idRange={classRange}
                    capabilities={caps}
                    groupNames={groupNames}
                    idPrefix={`qos-class-${i}`}
                    disabled={saving}
                  />
                ))}
              </div>
            </>
          )}

          {defaultTable && (
            <>
              <Separator />
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="qos-default-enabled"
                    checked={draft.default !== null}
                    onCheckedChange={(on) =>
                      update((d) => ({
                        ...d,
                        default: on ? (stored?.default ?? qosClassDraft(null, "default")) : null,
                      }))
                    }
                    disabled={saving}
                  />
                  <Label htmlFor="qos-default-enabled" className="text-sm font-medium cursor-pointer">
                    {t("policyModal.configureDefaultClass")}
                  </Label>
                </div>
                {draft.default && (
                  <QoSClassEditor
                    draft={draft.default}
                    onChange={(next) => update((d) => ({ ...d, default: next }))}
                    isDefault
                    table={defaultTable}
                    capabilities={caps}
                    groupNames={groupNames}
                    idPrefix="qos-default"
                    disabled={saving}
                  />
                )}
              </div>
            </>
          )}
        </div>

        <FormErrorLine message={problem ? problemText(problem) : error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : t("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
