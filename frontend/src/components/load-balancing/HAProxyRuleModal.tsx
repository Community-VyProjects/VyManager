"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import {
  lbService, LBServiceRule, LBBackendRule, LBCapabilities,
} from "@/lib/api/load-balancing";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import type { ApiError } from "@/lib/types/api";

// ============================================================================
// Shared form type (covers both service and backend rules)
// ============================================================================

interface RuleForm {
  rule_id: string;
  domain_names: string[];
  wildcard_domain: boolean;
  ssl: string;
  url_path_begin: string[];
  url_path_end: string[];
  url_path_exact: string[];
  set_action: "" | "backend" | "server" | "redirect";
  set_value: string;  // backend name, server name, or redirect URL
}

/** Text in each chip list's add box; a save merges it into its list. */
interface PendingValues {
  domain: string;
  begin: string;
  end: string;
  exact: string;
}

// Example paths shown in the empty add boxes; path text, the same in every locale.
const URL_PATH_EXAMPLES = { begin: "/api", end: ".php", exact: "/login" } as const;

const NO_PENDING: PendingValues = { domain: "", begin: "", end: "", exact: "" };

const emptyForm = (): RuleForm => ({
  rule_id: "", domain_names: [], wildcard_domain: false, ssl: "",
  url_path_begin: [], url_path_end: [], url_path_exact: [],
  set_action: "", set_value: "",
});

function serviceRuleToForm(r: LBServiceRule): RuleForm {
  return {
    rule_id: r.rule_id,
    domain_names: [...r.domain_name],
    wildcard_domain: r.wildcard_domain,
    ssl: r.ssl ?? "",
    url_path_begin: [...r.url_path.begin],
    url_path_end: [...r.url_path.end],
    url_path_exact: [...r.url_path.exact],
    set_action: r.set.backend ? "backend" : r.set.redirect_location ? "redirect" : "",
    set_value: r.set.backend ?? r.set.redirect_location ?? "",
  };
}

function backendRuleToForm(r: LBBackendRule): RuleForm {
  return {
    rule_id: r.rule_id,
    domain_names: [...r.domain_name],
    wildcard_domain: r.wildcard_domain,
    ssl: r.ssl ?? "",
    url_path_begin: [...r.url_path.begin],
    url_path_end: [...r.url_path.end],
    url_path_exact: [...r.url_path.exact],
    set_action: r.set.server ? "server" : r.set.redirect_location ? "redirect" : "",
    set_value: r.set.server ?? r.set.redirect_location ?? "",
  };
}

function formToServiceRule(f: RuleForm): LBServiceRule {
  return {
    rule_id: f.rule_id,
    domain_name: [...f.domain_names],
    wildcard_domain: f.wildcard_domain,
    ssl: f.ssl || null,
    url_path: { begin: [...f.url_path_begin], end: [...f.url_path_end], exact: [...f.url_path_exact] },
    set: {
      backend: f.set_action === "backend" ? f.set_value || null : null,
      redirect_location: f.set_action === "redirect" ? f.set_value || null : null,
    },
  };
}

function formToBackendRule(f: RuleForm): LBBackendRule {
  return {
    rule_id: f.rule_id,
    domain_name: [...f.domain_names],
    wildcard_domain: f.wildcard_domain,
    ssl: f.ssl || null,
    url_path: { begin: [...f.url_path_begin], end: [...f.url_path_end], exact: [...f.url_path_exact] },
    set: {
      server: f.set_action === "server" ? f.set_value || null : null,
      redirect_location: f.set_action === "redirect" ? f.set_value || null : null,
    },
  };
}

// ============================================================================
// Props
// ============================================================================

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** "service" for service rules (set backend), "backend" for backend rules (set server) */
  type: "service" | "backend";
  entityName: string;
  /** The rule being edited, or null/undefined for add mode */
  rule?: LBServiceRule | LBBackendRule | null;
  /** Available backend names (for service) or server names (for backend) to populate action dropdown */
  entityOptions: string[];
  capabilities: LBCapabilities | null;
  /** Auto-assigned rule ID for new rules (ignored in edit mode) */
  nextRuleId: number;
  onSuccess: () => void;
}

// ============================================================================
// Component
// ============================================================================

export function HAProxyRuleModal({
  open, onOpenChange, type, entityName, rule, entityOptions, capabilities, nextRuleId, onSuccess,
}: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const isEdit = !!rule;
  const wildcardSupported = capabilities?.features.backend_rule_wildcard_domain.supported ?? false;

  const [form, setForm] = useState<RuleForm>(emptyForm);
  const [pending, setPending] = useState<PendingValues>(NO_PENDING);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      if (rule) {
        setForm(type === "service"
          ? serviceRuleToForm(rule as LBServiceRule)
          : backendRuleToForm(rule as LBBackendRule)
        );
      } else {
        setForm({ ...emptyForm(), rule_id: String(nextRuleId) });
      }
      setPending(NO_PENDING);
      setError(null);
    }
  }, [open, rule, type, nextRuleId]);

  const set = <K extends keyof RuleForm>(key: K, val: RuleForm[K]) =>
    setForm((f) => ({ ...f, [key]: val }));

  /** A list edit (chip added or removed, add-box text typed) clears the last save error. */
  const editList = listEditor(() => setError(null));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  // ---- Submit ----
  const handleSubmit = async () => {
    // A value typed but not added with + is saved too, not dropped.
    const saved: RuleForm = {
      ...form,
      domain_names: withPendingValue(form.domain_names, pending.domain),
      url_path_begin: withPendingValue(form.url_path_begin, pending.begin),
      url_path_end: withPendingValue(form.url_path_end, pending.end),
      url_path_exact: withPendingValue(form.url_path_exact, pending.exact),
    };
    setLoading(true);
    setError(null);
    setForm(saved);
    setPending(NO_PENDING);
    try {
      if (type === "service") {
        const newRule = formToServiceRule(saved);
        if (isEdit) {
          await lbService.updateServiceRule(entityName, rule as LBServiceRule, newRule);
        } else {
          await lbService.addServiceRule(entityName, newRule);
        }
      } else {
        const newRule = formToBackendRule(saved);
        if (isEdit) {
          await lbService.updateBackendRule(entityName, rule as LBBackendRule, newRule);
        } else {
          await lbService.addBackendRule(entityName, newRule);
        }
      }
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setLoading(false);
    }
  };

  const actionLabel = type === "service" ? t("ruleModal.routeToBackend") : t("ruleModal.routeToServer");
  const actionPlaceholder = type === "service" ? t("ruleModal.backendName") : t("ruleModal.serverName");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("ruleModal.editTitle", { id: String(rule?.rule_id) }) : t("ruleModal.addTitle")}</DialogTitle>
          <DialogDescription>
            {t("ruleModal.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Match Conditions */}
          <div className="space-y-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("matchConditions")}</p>

            <MultiValueInput
              id="haproxy-rule-domain"
              label={t("ruleModal.domainNames")}
              values={form.domain_names}
              onChange={editList((values: string[]) => set("domain_names", values))}
              draft={pending.domain}
              onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, domain: text })))}
              placeholder="example.com"
              disabled={loading}
            />

            {wildcardSupported && (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox
                  checked={form.wildcard_domain}
                  disabled={loading}
                  onCheckedChange={(c) => set("wildcard_domain", !!c)}
                />
                {t("ruleModal.matchSubdomains")}
              </label>
            )}

            {/* SSL Match */}
            <div className="space-y-1.5">
              <Label htmlFor="haproxy-rule-ssl" className="text-sm">{t("ruleModal.sslMatch")}</Label>
              <Select
                value={form.ssl || "_none"}
                onValueChange={(v) => set("ssl", v === "_none" ? "" : v)}
                disabled={loading}
              >
                <SelectTrigger id="haproxy-rule-ssl"><SelectValue placeholder={tc("none")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="_none">{tc("none")}</SelectItem>
                  <SelectItem value="hello">{t("ruleModal.sslHello")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* URL Path */}
            <div className="space-y-3" role="group" aria-labelledby="haproxy-rule-url-path">
              <p id="haproxy-rule-url-path" className="text-sm font-medium leading-none">{t("ruleModal.urlPath")}</p>
              <MultiValueInput
                id="haproxy-rule-url-begin"
                label={t("ruleModal.beginsWith")}
                values={form.url_path_begin}
                onChange={editList((values: string[]) => set("url_path_begin", values))}
                draft={pending.begin}
                onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, begin: text })))}
                placeholder={URL_PATH_EXAMPLES.begin}
                disabled={loading}
              />
              <MultiValueInput
                id="haproxy-rule-url-end"
                label={t("ruleModal.endsWith")}
                values={form.url_path_end}
                onChange={editList((values: string[]) => set("url_path_end", values))}
                draft={pending.end}
                onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, end: text })))}
                placeholder={URL_PATH_EXAMPLES.end}
                disabled={loading}
              />
              <MultiValueInput
                id="haproxy-rule-url-exact"
                label={t("ruleModal.exactMatch")}
                values={form.url_path_exact}
                onChange={editList((values: string[]) => set("url_path_exact", values))}
                draft={pending.exact}
                onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, exact: text })))}
                placeholder={URL_PATH_EXAMPLES.exact}
                disabled={loading}
              />
            </div>
          </div>

          <Separator />

          {/* Action */}
          <div className="space-y-3" role="group" aria-labelledby="haproxy-rule-action">
            <p id="haproxy-rule-action" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("action")}</p>
            <Select
              disabled={loading}
              value={form.set_action || "_none"}
              onValueChange={(v) => setForm((f) => ({
                ...f,
                set_action: v === "_none" ? "" : v as RuleForm["set_action"],
                set_value: "",
              }))}
            >
              <SelectTrigger aria-labelledby="haproxy-rule-action"><SelectValue placeholder={t("noAction")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="_none">{t("noAction")}</SelectItem>
                <SelectItem value={type === "service" ? "backend" : "server"}>{actionLabel}</SelectItem>
                <SelectItem value="redirect">{t("ruleModal.redirectToUrl")}</SelectItem>
              </SelectContent>
            </Select>

            {(form.set_action === "backend" || form.set_action === "server") && (
              entityOptions.length > 0 ? (
                <Select
                  disabled={loading}
                  value={form.set_value || "_none"}
                  onValueChange={(v) => set("set_value", v === "_none" ? "" : v)}
                >
                  <SelectTrigger aria-label={actionPlaceholder}><SelectValue placeholder={t("ruleModal.selectEntity", { name: actionPlaceholder })} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_none">{t("ruleModal.selectEntityEllipsis", { name: actionPlaceholder })}</SelectItem>
                    {entityOptions.map((opt) => (
                      <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={form.set_value}
                  onChange={(e) => set("set_value", e.target.value)}
                  placeholder={actionPlaceholder}
                  aria-label={actionPlaceholder}
                  disabled={loading}
                />
              )
            )}

            {form.set_action === "redirect" && (
              <Input
                value={form.set_value}
                onChange={(e) => set("set_value", e.target.value)}
                placeholder="https://new-location.example.com"
                aria-label={t("ruleModal.redirectToUrl")}
                disabled={loading}
              />
            )}
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEdit ? t("ruleModal.saveRule") : t("addRule")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
