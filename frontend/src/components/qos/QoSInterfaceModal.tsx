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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Loader2 } from "lucide-react";
import { qosService, type QoSCapabilities, type QoSInterface, type QoSPolicy } from "@/lib/api/qos";
import {
  qosBindingDraft,
  qosBindingHasChanges,
  qosBindingProblem,
  type QoSBindingDraft,
} from "@/lib/api/qos-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useQoSText } from "./QoSFieldForm";

interface QoSInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  capabilities: QoSCapabilities;
  /** null for Add. */
  existing: QoSInterface | null;
  /** Interfaces that already have a binding (Add does not offer them). */
  boundNames: string[];
  policies: QoSPolicy[];
  onSuccess: () => void;
}

export function QoSInterfaceModal({
  open,
  onOpenChange,
  capabilities: caps,
  existing,
  boundNames,
  policies,
  onSuccess,
}: QoSInterfaceModalProps) {
  const t = useTranslations("qos");
  const tc = useTranslations("common");
  const { problemText } = useQoSText();
  const isEdit = existing !== null;
  const [draft, setDraft] = useState<QoSBindingDraft>(() => qosBindingDraft(existing));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // `qos interface <if> ingress` takes only the ingress types (limiter); egress takes the others.
  const namesOf = (types: string[]) => policies.filter((p) => types.includes(p.type)).map((p) => p.name);
  const ingressNames = namesOf(caps.values.ingress_policy_types);
  const egressNames = namesOf(caps.values.egress_policy_types);

  const problem = qosBindingProblem(existing, draft);
  const hasChanges = qosBindingHasChanges(existing, draft);

  const update = (patch: Partial<QoSBindingDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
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
      await qosService.saveBinding(existing, draft);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("errors.saveBinding")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("interfaceModal.editTitle") : t("interfaceModal.addTitle")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="qos-binding-interface">{t("fields.interface")}</Label>
            {isEdit ? (
              <Input id="qos-binding-interface" value={existing.name} disabled className="font-mono" />
            ) : (
              <InterfaceSelect
                id="qos-binding-interface"
                value={draft.name}
                onValueChange={(name) => update({ name })}
                filter={(iface) => !boundNames.includes(iface.name)}
                placeholder={tc("selectInterface")}
                disabled={saving}
              />
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="qos-binding-egress">{t("interfaceModal.egressPolicy")}</Label>
            <NamedListSelect
              id="qos-binding-egress"
              value={draft.egress}
              names={egressNames}
              onValueChange={(egress) => update({ egress })}
              disabled={saving}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="qos-binding-ingress">{t("interfaceModal.ingressPolicy")}</Label>
            <NamedListSelect
              id="qos-binding-ingress"
              value={draft.ingress}
              names={ingressNames}
              onValueChange={(ingress) => update({ ingress })}
              disabled={saving}
            />
          </div>
        </div>

        <FormErrorLine message={problem ? problemText(problem) : error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
