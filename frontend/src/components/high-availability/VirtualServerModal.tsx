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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Separator } from "@/components/ui/separator";
import { Loader2, Plus, Trash2 } from "lucide-react";
import type { HACapabilities, VirtualServer } from "@/lib/api/high-availability";
import {
  HA_RANGES,
  virtualServerDraft,
  virtualServerProblem,
  type HAProblem,
  type HARealServerDraft,
  type VirtualServerDraft,
  type VirtualServerProblemKey,
} from "@/lib/api/high-availability-save-ops";
import { HA_FIELD_LABELS } from "./ha-field-labels";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";

interface VirtualServerModalProps {
  onOpenChange: (open: boolean) => void;
  existingServer?: VirtualServer | null;
  existingNames: string[];
  capabilities?: HACapabilities | null;
  onSubmit: (draft: VirtualServerDraft) => Promise<void>;
}

const emptyRealServer = (): HARealServerDraft => ({
  address: "",
  port: "",
  connection_timeout: "",
  health_check_script: "",
});

/** Rendered only while open, so the draft starts from the server each time. */
export function VirtualServerModal({
  onOpenChange,
  existingServer,
  existingNames,
  capabilities,
  onSubmit,
}: VirtualServerModalProps) {
  const t = useTranslations("highAvailability");
  const tc = useTranslations("common");
  const isEdit = !!existingServer;
  const persistence = capabilities?.persistence_timeout ?? { min: 1, max: 86400 };
  const [draft, setDraft] = useState<VirtualServerDraft>(() => virtualServerDraft(existingServer));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof VirtualServerDraft>(field: K) => (value: VirtualServerDraft[K]) =>
    setDraft((prev) => ({ ...prev, [field]: value }));

  const setRealServer = (idx: number, field: keyof HARealServerDraft, value: string) => {
    setDraft((prev) => {
      const real_servers = [...prev.real_servers];
      real_servers[idx] = { ...real_servers[idx], [field]: value };
      return { ...prev, real_servers };
    });
  };

  const problemText = (problem: HAProblem<VirtualServerProblemKey>): string => {
    if (problem.key === "outOfRange") {
      const values = {
        field: t(HA_FIELD_LABELS[problem.field!]),
        min: problem.min!,
        max: problem.max!,
      };
      return problem.address
        ? t("realServerOutOfRange", { ...values, address: problem.address })
        : t("outOfRange", values);
    }
    return t(`vsModal.${problem.key}`, { address: problem.address ?? "" });
  };

  const close = (open: boolean) => {
    if (!loading) onOpenChange(open);
  };

  const handleSubmit = async () => {
    setError(null);
    const problem = virtualServerProblem(existingServer ?? null, draft, existingNames, persistence);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setLoading(true);
    try {
      await onSubmit(draft);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>{isEdit ? t("vsModal.editTitle") : t("vs.add")}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("vsModal.editingDescription", { name: existingServer!.name })
              : t("vsModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto -mx-6 px-6">
          <div className="space-y-5 py-2">
            <FormErrorLine message={error} />

            <div className="space-y-1.5">
              <Label htmlFor="vs-name">{t("vsModal.serverName")} <span className="text-destructive">*</span></Label>
              <Input
                id="vs-name"
                value={draft.name}
                onChange={(e) => set("name")(e.target.value)}
                disabled={isEdit || loading}
                placeholder={t("example", { value: "web-lb" })}
                className={isEdit ? "opacity-60" : ""}
              />
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="vs-address">{t("vsModal.virtualIpAddress")}</Label>
                <Input
                  id="vs-address"
                  disabled={loading}
                  value={draft.address}
                  onChange={(e) => set("address")(e.target.value)}
                  placeholder="10.0.0.100"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vs-port">{t("port")}</Label>
                <Input
                  id="vs-port"
                  disabled={loading}
                  type="number"
                  {...HA_RANGES.port}
                  value={draft.port}
                  onChange={(e) => set("port")(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vs-fwmark">{t("vsModal.fwMark")}</Label>
                <Input
                  id="vs-fwmark"
                  disabled={loading}
                  type="number"
                  {...HA_RANGES.fwmark}
                  value={draft.fwmark}
                  onChange={(e) => set("fwmark")(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="vs-protocol">{t("protocol")}</Label>
                <NamedListSelect
                  id="vs-protocol"
                  value={draft.protocol}
                  disabled={loading}
                  onValueChange={set("protocol")}
                  names={capabilities?.protocols || []}
                  noneLabel={tc("default")}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vs-algorithm">{t("algorithm")}</Label>
                <NamedListSelect
                  id="vs-algorithm"
                  value={draft.algorithm}
                  disabled={loading}
                  onValueChange={set("algorithm")}
                  names={capabilities?.algorithms || []}
                  noneLabel={tc("default")}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vs-forward-method">{t("vsModal.forwardMethod")}</Label>
                <NamedListSelect
                  id="vs-forward-method"
                  value={draft.forward_method}
                  disabled={loading}
                  onValueChange={set("forward_method")}
                  names={capabilities?.forward_methods || []}
                  noneLabel={tc("default")}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="vs-delay-loop">{t("vsModal.delayLoop")}</Label>
                <Input
                  id="vs-delay-loop"
                  disabled={loading}
                  type="number"
                  {...HA_RANGES.delay_loop}
                  value={draft.delay_loop}
                  onChange={(e) => set("delay_loop")(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vs-persistence-timeout">{t("vsModal.persistenceTimeout")}</Label>
                <Input
                  id="vs-persistence-timeout"
                  disabled={loading}
                  type="number"
                  min={persistence.min}
                  max={persistence.max}
                  value={draft.persistence_timeout}
                  onChange={(e) => set("persistence_timeout")(e.target.value)}
                />
              </div>
            </div>

            <Separator />

            <div className="space-y-3" role="group" aria-labelledby="vs-real-servers">
              <div className="flex items-center justify-between">
                <p id="vs-real-servers" className="text-sm font-medium leading-none">{t("realServers")} <span className="text-destructive">*</span></p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading}
                  onClick={() => set("real_servers")([...draft.real_servers, emptyRealServer()])}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> {t("vsModal.addServer")}
                </Button>
              </div>

              {draft.real_servers.length === 0 ? (
                <div className="border border-dashed rounded-lg p-4 text-center text-sm text-muted-foreground">
                  {t("vsModal.noRealServers")}
                </div>
              ) : (
                <div className="space-y-3">
                  {draft.real_servers.map((rs, idx) => (
                    <div key={idx} className="rounded-lg border p-3 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">
                          {t("vsModal.serverN", { n: idx + 1 })}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          disabled={loading}
                          onClick={() => set("real_servers")(draft.real_servers.filter((_, i) => i !== idx))}
                          aria-label={t("remove")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label htmlFor={`vs-rs-${idx}-address`} className="text-xs text-muted-foreground">
                            {t("vsModal.ipAddress")} <span className="text-destructive">*</span>
                          </Label>
                          <Input
                            id={`vs-rs-${idx}-address`}
                            disabled={loading}
                            value={rs.address}
                            onChange={(e) => setRealServer(idx, "address", e.target.value)}
                            placeholder="10.0.0.10"
                            className="font-mono"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor={`vs-rs-${idx}-port`} className="text-xs text-muted-foreground">
                            {t("port")} <span className="text-destructive">*</span>
                          </Label>
                          <Input
                            id={`vs-rs-${idx}-port`}
                            disabled={loading}
                            type="number"
                            {...HA_RANGES.port}
                            value={rs.port}
                            onChange={(e) => setRealServer(idx, "port", e.target.value)}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor={`vs-rs-${idx}-connection-timeout`} className="text-xs text-muted-foreground">{t("vsModal.connectionTimeout")}</Label>
                          <Input
                            id={`vs-rs-${idx}-connection-timeout`}
                            disabled={loading}
                            type="number"
                            {...HA_RANGES.connection_timeout}
                            value={rs.connection_timeout}
                            onChange={(e) => setRealServer(idx, "connection_timeout", e.target.value)}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor={`vs-rs-${idx}-health-check-script`} className="text-xs text-muted-foreground">{t("vsModal.healthCheckScript")}</Label>
                          <Input
                            id={`vs-rs-${idx}-health-check-script`}
                            disabled={loading}
                            value={rs.health_check_script}
                            onChange={(e) => setRealServer(idx, "health_check_script", e.target.value)}
                            className="font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="shrink-0">
          <Button variant="outline" onClick={() => close(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEdit ? tc("saveChanges") : t("vsModal.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
