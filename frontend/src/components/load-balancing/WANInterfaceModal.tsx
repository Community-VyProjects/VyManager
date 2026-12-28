"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { caughtMessage } from "@/lib/api-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { lbService, LBCapabilities, WANInterfaceHealth, WANHealthTest } from "@/lib/api/load-balancing";
import { nextWanTestId, wanInterfaceRangeProblem } from "@/lib/api/load-balancing-wan-ops";

// ============================================================================
// Form types
// ============================================================================

interface TestForm {
  test_id: string;
  type: string;
  target: string;
}

interface FormState {
  interface: string;
  nexthop: string;
  failure_count: string;
  success_count: string;
  tests: TestForm[];
}

const emptyTest = (id: number): TestForm => ({
  test_id: String(id), type: "ping", target: "",
});

const emptyForm = (): FormState => ({
  interface: "", nexthop: "", failure_count: "", success_count: "",
  tests: [emptyTest(1)],
});

function ifaceToForm(i: WANInterfaceHealth): FormState {
  return {
    interface: i.interface,
    nexthop: i.nexthop ?? "",
    failure_count: i.failure_count ?? "",
    success_count: i.success_count ?? "",
    tests: i.tests.length > 0
      ? i.tests.map((t) => ({ test_id: t.test_id, type: t.type ?? "ping", target: t.target ?? "" }))
      : [emptyTest(1)],
  };
}

function formToIface(f: FormState): WANInterfaceHealth {
  return {
    interface: f.interface.trim(),
    nexthop: f.nexthop || null,
    failure_count: f.failure_count || null,
    success_count: f.success_count || null,
    tests: f.tests
      .filter((t) => t.test_id.trim())
      .map((t): WANHealthTest => ({
        test_id: t.test_id,
        type: t.type || null,
        target: t.target || null,
        resp_time: null, ttl_limit: null, test_script: null,
      })),
  };
}

const COUNT_LABELS = {
  failure_count: "interfaceModal.failureCount",
  success_count: "interfaceModal.successCount",
} as const;

// ============================================================================
// Props
// ============================================================================

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  iface?: WANInterfaceHealth | null;
  capabilities: LBCapabilities | null;
  onSuccess: () => void;
}

// ============================================================================
// Component
// ============================================================================

export function WANInterfaceModal({ open, onOpenChange, iface, capabilities, onSuccess }: Props) {
  const t = useTranslations("wanLoadBalancing");
  const tc = useTranslations("common");
  const isEdit = !!iface;

  const [form, setForm] = useState<FormState>(emptyForm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(iface ? ifaceToForm(iface) : emptyForm());
      setError(null);
    }
  }, [open, iface]);

  const set = <K extends keyof FormState>(key: K, val: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: val }));

  const setTest = <K extends keyof TestForm>(idx: number, key: K, val: TestForm[K]) =>
    setForm((f) => {
      const tests = [...f.tests];
      tests[idx] = { ...tests[idx], [key]: val };
      return { ...f, tests };
    });

  const addTest = () => {
    if (!capabilities) {
      setError(tc("capabilitiesMissing"));
      return;
    }
    const nextId = nextWanTestId(form.tests.map((test) => test.test_id), capabilities.ranges.wan_test_id);
    if (nextId === null) return;
    setForm((f) => ({ ...f, tests: [...f.tests, emptyTest(nextId)] }));
  };

  const removeTest = (idx: number) =>
    setForm((f) => ({ ...f, tests: f.tests.filter((_, i) => i !== idx) }));

  const handleSubmit = async () => {
    if (!form.interface.trim()) { setError(tc("interfaceNameRequired")); return; }
    if (!form.nexthop.trim()) { setError(t("interfaceModal.nexthopRequired")); return; }
    const data = formToIface(form);
    const problem = wanInterfaceRangeProblem(data, capabilities?.ranges);
    if (problem?.problem === "capabilitiesMissing") {
      setError(tc("capabilitiesMissing"));
      return;
    }
    if (problem) {
      setError(tc("rangeError", { field: t(COUNT_LABELS[problem.field]), ...problem.params }));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (isEdit && iface) {
        await lbService.updateInterfaceHealth(iface, data);
      } else {
        await lbService.createInterfaceHealth(data);
      }
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next || !loading) onOpenChange(next); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("interfaceModal.editTitle") : t("interfaceModal.addTitle")}</DialogTitle>
          <DialogDescription>
            {t("interfaceModal.description")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="min-w-0">
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>{t("interface")} <span className="text-destructive">*</span></Label>
                <InterfaceSelect
                  value={form.interface}
                  onValueChange={(v) => set("interface", v)}
                  disabled={isEdit || loading}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("nexthopGateway")} <span className="text-destructive">*</span></Label>
                <Input
                  value={form.nexthop}
                  onChange={(e) => set("nexthop", e.target.value)}
                  placeholder="203.0.113.1"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <NumberField
                id="wan-failure-count"
                className="space-y-1.5"
                label={t(COUNT_LABELS.failure_count)}
                value={form.failure_count}
                onChange={(value) => set("failure_count", value)}
                range={capabilities?.ranges.wan_failure_count}
                placeholder="5"
              />
              <NumberField
                id="wan-success-count"
                className="space-y-1.5"
                label={t(COUNT_LABELS.success_count)}
                value={form.success_count}
                onChange={(value) => set("success_count", value)}
                range={capabilities?.ranges.wan_success_count}
                placeholder="5"
              />
            </div>

            <Separator />

            {/* Tests */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold">{t("healthTests")}</Label>
                <Button type="button" variant="outline" size="sm" onClick={addTest}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> {t("interfaceModal.addTest")}
                </Button>
              </div>

              {form.tests.map((test, idx) => (
                <div key={idx} className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">{t("interfaceModal.testN", { id: test.test_id })}</span>
                    {form.tests.length > 1 && (
                      <Button
                        type="button" variant="ghost" size="sm"
                        className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                        onClick={() => removeTest(idx)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs">{t("interfaceModal.type")}</Label>
                      <Select
                        disabled={loading}
                        value={test.type}
                        onValueChange={(v) => setTest(idx, "type", v)}
                      >
                        <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ping">{t("interfaceModal.testPing")}</SelectItem>
                          <SelectItem value="ttl">TTL</SelectItem>
                          <SelectItem value="user-defined">{t("interfaceModal.userDefined")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">
                        {test.type === "user-defined" ? t("interfaceModal.script") : t("interfaceModal.target")}
                      </Label>
                      <Input
                        className="h-8 text-sm"
                        value={test.target}
                        onChange={(e) => setTest(idx, "target", e.target.value)}
                        placeholder={test.type === "user-defined" ? "/etc/check.sh" : "8.8.8.8"}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEdit ? tc("saveChanges") : tc("addInterface")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
