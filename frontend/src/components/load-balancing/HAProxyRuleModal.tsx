"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CheckField } from "@/components/network/EthernetSubInterfaceFields";
import { SelectField } from "@/components/network/ValueFieldControls";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NumberField } from "@/components/ui/number-field";
import { Separator } from "@/components/ui/separator";
import { lbService, type LBCapabilities } from "@/lib/api/load-balancing";
import {
  FIRST_RULE, haproxyRuleDraft, haproxyRuleIssue, ruleTargetNames,
  type HaproxyRule, type HaproxyRuleAction, type HaproxyRuleContext, type HaproxyRuleDraft,
} from "@/lib/api/load-balancing-save-ops";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import { idPastHighest } from "@/lib/validators/number-range";
import { useHaproxyIssueText } from "./HAProxyFields";

/** Text in each chip list's add box; a save merges it into its list. */
interface PendingValues {
  domain: string;
  begin: string;
  end: string;
  exact: string;
}

// Example paths shown in the empty add boxes; path text, the same in every locale.
const URL_PATH_EXAMPLES = { begin: "/api", end: "/index.php", exact: "/login" } as const;

const NO_PENDING: PendingValues = { domain: "", begin: "", end: "", exact: "" };

const ACTIONS: HaproxyRuleAction[] = ["target", "redirect"];

interface Props extends FormDialogHandlers {
  /** The service or backend the rule is in. */
  owner: string;
  context: HaproxyRuleContext;
  /** Null adds one. */
  rule: HaproxyRule | null;
  capabilities: LBCapabilities;
}

export function HAProxyRuleModal({ owner, context, rule, capabilities, ...dialog }: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const isEdit = rule !== null;
  const { ranges, values, features } = capabilities;
  const [form, setForm] = useState<HaproxyRuleDraft>(() =>
    haproxyRuleDraft(rule, idPastHighest(context.rules.map((item) => item.rule_id), FIRST_RULE, ranges.rp_rule_id)));
  const [pending, setPending] = useState<PendingValues>(NO_PENDING);
  const { saving, error, clearError, save } = useFormSave(dialog, useHaproxyIssueText());

  const set = <K extends keyof HaproxyRuleDraft>(key: K, value: HaproxyRuleDraft[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  /** A list edit (chip added or removed, add-box text typed) clears the last save error. */
  const editList = listEditor(clearError);

  const handleSave = () => {
    // A value typed but not added with + is saved too, not dropped.
    const saved: HaproxyRuleDraft = {
      ...form,
      domain_names: withPendingValue(form.domain_names, pending.domain),
      url_path_begin: withPendingValue(form.url_path_begin, pending.begin),
      url_path_end: withPendingValue(form.url_path_end, pending.end),
      url_path_exact: withPendingValue(form.url_path_exact, pending.exact),
    };
    setForm(saved);
    setPending(NO_PENDING);
    return save(
      haproxyRuleIssue(rule, saved, context, capabilities),
      () => lbService.saveProxyRule(context.kind, owner, rule, saved, capabilities),
    );
  };

  const routed = context.kind === "service";

  return (
    <FormDialog
      className="sm:max-w-2xl"
      onOpenChange={dialog.onOpenChange}
      title={rule ? t("ruleModal.editTitle", { id: rule.rule_id }) : t("addRule")}
      description={t("ruleModal.description")}
      submitLabel={isEdit ? tc("saveChanges") : t("addRule")}
      saving={saving}
      error={error}
      onSubmit={handleSave}
    >
      {!isEdit && (
        <NumberField
          id="haproxy-rule-number"
          label={t("ruleNumber")}
          required
          value={form.rule_id}
          onChange={(id) => set("rule_id", id)}
          range={ranges.rp_rule_id}
        />
      )}

      <div className="space-y-4" role="group" aria-labelledby="haproxy-rule-match">
        <p id="haproxy-rule-match" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("matchConditions")}</p>

        <MultiValueInput
          id="haproxy-rule-domain"
          label={t("ruleModal.domainNames")}
          values={form.domain_names}
          onChange={editList((domains: string[]) => set("domain_names", domains))}
          draft={pending.domain}
          onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, domain: text })))}
          placeholder="example.com"
          disabled={saving}
        />

        {features.backend_rule_wildcard_domain.supported && (
          <CheckField
            id="haproxy-rule-wildcard"
            label={t("ruleModal.matchSubdomains")}
            checked={form.wildcard_domain}
            onChange={(on) => set("wildcard_domain", on)}
            disabled={saving}
          />
        )}

        <SelectField
          id="haproxy-rule-ssl"
          label={t("ruleModal.sslMatch")}
          value={form.ssl}
          names={values.ssl_matches}
          onChange={(ssl) => set("ssl", ssl)}
          noneLabel={tc("none")}
          disabled={saving}
        />

        <div className="space-y-3" role="group" aria-labelledby="haproxy-rule-url-path">
          <p id="haproxy-rule-url-path" className="text-sm font-medium leading-none">{t("ruleModal.urlPath")}</p>
          <MultiValueInput
            id="haproxy-rule-url-begin"
            label={t("ruleModal.beginsWith")}
            values={form.url_path_begin}
            onChange={editList((paths: string[]) => set("url_path_begin", paths))}
            draft={pending.begin}
            onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, begin: text })))}
            placeholder={URL_PATH_EXAMPLES.begin}
            disabled={saving}
          />
          <MultiValueInput
            id="haproxy-rule-url-end"
            label={t("ruleModal.endsWith")}
            values={form.url_path_end}
            onChange={editList((paths: string[]) => set("url_path_end", paths))}
            draft={pending.end}
            onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, end: text })))}
            placeholder={URL_PATH_EXAMPLES.end}
            disabled={saving}
          />
          <MultiValueInput
            id="haproxy-rule-url-exact"
            label={t("ruleModal.exactMatch")}
            values={form.url_path_exact}
            onChange={editList((paths: string[]) => set("url_path_exact", paths))}
            draft={pending.exact}
            onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, exact: text })))}
            placeholder={URL_PATH_EXAMPLES.exact}
            disabled={saving}
          />
        </div>
      </div>

      <Separator />

      <div className="space-y-4">
        <SelectField
          id="haproxy-rule-action"
          label={t("action")}
          value={form.action}
          names={ACTIONS}
          labels={{ target: routed ? t("ruleModal.routeToBackend") : t("ruleModal.routeToServer"), redirect: t("ruleModal.redirect") }}
          onChange={(action) => set("action", action as HaproxyRuleAction)}
          noneLabel={t("noAction")}
          disabled={saving}
        />
        {form.action === "target" && (
          <SelectField
            id="haproxy-rule-target"
            label={routed ? t("backend") : tc("server")}
            required
            value={form.target}
            names={ruleTargetNames(context)}
            onChange={(target) => set("target", target)}
            noneLabel={tc("notSet")}
            disabled={saving}
          />
        )}
        {form.action === "redirect" && (
          <div className="space-y-2">
            <Label htmlFor="haproxy-rule-redirect">{t("ruleModal.redirectPath")} <span className="text-destructive">*</span></Label>
            <Input
              id="haproxy-rule-redirect"
              value={form.redirect_location}
              onChange={(e) => set("redirect_location", e.target.value)}
              placeholder="/new-location"
              className="font-mono"
            />
          </div>
        )}
      </div>
    </FormDialog>
  );
}
