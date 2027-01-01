"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { KeywordValueField } from "@/components/interfaces/KeywordValueField";
import { SelectField } from "@/components/network/ValueFieldControls";
import { Button } from "@/components/ui/button";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Separator } from "@/components/ui/separator";
import { Plus, Trash2 } from "lucide-react";
import { lbService, type LBCapabilities, type WANInterfaceHealth } from "@/lib/api/load-balancing";
import {
  newWanTest, wanHealthDraft, wanHealthIssue, wanTestTakes, type WanHealthDraft, type WanTestDraft,
} from "@/lib/api/load-balancing-wan-ops";
import { replaceAt } from "@/lib/replace-at";
import { keywordOptions } from "@/lib/keyword-options";
import { useWanIssueText } from "./WANFields";

interface Props extends FormDialogHandlers {
  /** Null adds one. */
  health: WANInterfaceHealth | null;
  /** The configured ones, whose interface a new one may not take. */
  configured: WANInterfaceHealth[];
  capabilities: LBCapabilities;
}

export function WANInterfaceModal({ health, configured, capabilities, ...dialog }: Props) {
  const t = useTranslations("wanLoadBalancing");
  const tc = useTranslations("common");
  const isEdit = health !== null;
  const { defaults, ranges, values } = capabilities;
  const [form, setForm] = useState<WanHealthDraft>(() => wanHealthDraft(health, capabilities));
  const { saving, error, save } = useFormSave(dialog, useWanIssueText());

  const set = <K extends keyof WanHealthDraft>(key: K, value: WanHealthDraft[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const setTest = (index: number, change: Partial<WanTestDraft>) =>
    setForm((prev) => ({ ...prev, tests: replaceAt(prev.tests, index, change) }));

  return (
    <FormDialog
      className="sm:max-w-2xl"
      onOpenChange={dialog.onOpenChange}
      title={isEdit ? t("interfaceModal.editTitle") : t("interfaceModal.addTitle")}
      description={t("interfaceModal.description")}
      submitLabel={isEdit ? tc("saveChanges") : tc("addInterface")}
      saving={saving}
      error={error}
      onSubmit={() => save(
        wanHealthIssue(health, form, configured, capabilities),
        () => lbService.saveInterfaceHealth(health, form, capabilities),
      )}
    >
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="wan-health-interface">{t("interface")} <span className="text-destructive">*</span></Label>
          <InterfaceSelect
            id="wan-health-interface"
            value={form.interface}
            onValueChange={(name) => set("interface", name)}
            filter={(iface) => !configured.some((item) => item.interface === iface.name)}
            disabled={isEdit || saving}
          />
        </div>
        <KeywordValueField
          id="wan-health-nexthop"
          label={t("nexthopGateway")}
          required
          keywords={keywordOptions(capabilities.values.wan_nexthop_keywords)}
          labels={{ none: tc("notSet"), custom: t("interfaceModal.nexthopAddress") }}
          placeholder="203.0.113.1"
          value={form.nexthop}
          onChange={(nexthop) => set("nexthop", nexthop)}
          inputClassName="font-mono"
          disabled={saving}
        />
        <NumberField
          id="wan-failure-count"
          label={t("interfaceModal.failureCount")}
          value={form.failure_count}
          onChange={(count) => set("failure_count", count)}
          range={ranges.wan_failure_count}
          placeholder={tc("defaultPlaceholder", { value: defaults.wan_failure_count })}
        />
        <NumberField
          id="wan-success-count"
          label={t("interfaceModal.successCount")}
          value={form.success_count}
          onChange={(count) => set("success_count", count)}
          range={ranges.wan_success_count}
          placeholder={tc("defaultPlaceholder", { value: defaults.wan_success_count })}
        />
      </div>

      <Separator />

      <div className="space-y-3" role="group" aria-labelledby="wan-health-tests">
        <div className="flex items-center justify-between">
          <p id="wan-health-tests" className="text-sm font-semibold">{t("healthTests")}</p>
          <Button
            type="button" variant="outline" size="sm" disabled={saving}
            onClick={() => set("tests", [...form.tests, newWanTest(health, form.tests, ranges.wan_test_id)])}
          >
            <Plus className="h-3.5 w-3.5 mr-1" /> {t("interfaceModal.addTest")}
          </Button>
        </div>

        {form.tests.map((test, index) => (
          <div key={index} className="rounded-lg border border-border bg-muted/30 p-3 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">{t("interfaceModal.testN", { id: test.test_id })}</span>
              <Button
                type="button" variant="ghost" size="sm"
                className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                disabled={saving}
                onClick={() => set("tests", form.tests.filter((_, i) => i !== index))}
                aria-label={tc("removeValue", { value: t("interfaceModal.testN", { id: test.test_id }) })}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <SelectField
                id={`wan-test-type-${index}`}
                label={t("interfaceModal.type")}
                value={test.type}
                names={values.wan_test_types}
                onChange={(type) => setTest(index, { type })}
                noneLabel={tc("defaultPlaceholder", { value: defaults.wan_test_type })}
                disabled={saving}
              />
              {wanTestTakes("target", test.type, capabilities) && (
                <div className="space-y-2">
                  <Label htmlFor={`wan-test-target-${index}`}>{t("interfaceModal.target")}</Label>
                  <Input
                    id={`wan-test-target-${index}`}
                    value={test.target}
                    onChange={(e) => setTest(index, { target: e.target.value })}
                    placeholder="192.0.2.1"
                    className="font-mono"
                  />
                </div>
              )}
              {wanTestTakes("resp_time", test.type, capabilities) && (
                <NumberField
                  id={`wan-test-resp-time-${index}`}
                  label={t("interfaceModal.respTime")}
                  value={test.resp_time}
                  onChange={(resp_time) => setTest(index, { resp_time })}
                  range={ranges.wan_resp_time}
                  placeholder={tc("defaultPlaceholder", { value: defaults.wan_resp_time })}
                />
              )}
              {wanTestTakes("ttl_limit", test.type, capabilities) && (
                <NumberField
                  id={`wan-test-ttl-limit-${index}`}
                  label={t("interfaceModal.ttlLimit")}
                  value={test.ttl_limit}
                  onChange={(ttl_limit) => setTest(index, { ttl_limit })}
                  range={ranges.wan_ttl_limit}
                  placeholder={tc("defaultPlaceholder", { value: defaults.wan_ttl_limit })}
                />
              )}
              {wanTestTakes("test_script", test.type, capabilities) && (
                <div className="space-y-2">
                  <Label htmlFor={`wan-test-script-${index}`}>{t("interfaceModal.script")} <span className="text-destructive">*</span></Label>
                  <Input
                    id={`wan-test-script-${index}`}
                    value={test.test_script}
                    onChange={(e) => setTest(index, { test_script: e.target.value })}
                    placeholder="/config/scripts/check-wan"
                    className="font-mono"
                  />
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </FormDialog>
  );
}
