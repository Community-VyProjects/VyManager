"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { routeMapService, type RouteMapCapabilities } from "@/lib/api/route-map";
import {
  NO_DRAFTS,
  normalizeMapForm,
  normalizeRuleForm,
  routeMapProblem,
  routeMapRuleProblem,
  withDrafts,
  type RouteMapForm,
  type RouteMapRuleDrafts,
  type RouteMapRuleForm,
} from "@/lib/api/route-map-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";
import { RouteMapRuleFields } from "./RouteMapRuleFields";
import {
  problemTab,
  ruleIssueParams,
  startingRuleForm,
  type RouteMapPickers,
  type RouteMapRuleTab,
} from "./route-map-rule-form";

const NAME_EXAMPLE = "RM-IN";

interface CreateRouteMapModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the name of the route-map the device now has. */
  onSuccess: (name: string) => void;
  /** Route-maps already configured (a new one may not reuse a name). */
  existingNames: string[];
  capabilities: RouteMapCapabilities;
  pickers: RouteMapPickers;
  /** One message per picker list the page could not load. */
  pickerErrors: string[];
}

/**
 * Create a route-map and its first rule. The batch route refuses a route-map
 * op in a request that carries a rule number, so with a description the
 * route-map commit runs first; when the rule commit then fails, the route-map
 * stays created and a retry sends only the rule. Without a description the
 * rule commit alone creates the route-map (`set_rule`).
 */
export function CreateRouteMapModal({
  open,
  onOpenChange,
  onSuccess,
  existingNames,
  capabilities,
  pickers,
  pickerErrors,
}: CreateRouteMapModalProps) {
  const t = useTranslations("routeMap");
  const tr = useTranslations("routeMapRuleModal");
  const tc = useTranslations("common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<"map" | "rule">("map");
  const [ruleTab, setRuleTab] = useState<RouteMapRuleTab>("basic");
  const [mapForm, setMapForm] = useState<RouteMapForm>({ name: "", description: "" });
  const [ruleForm, setRuleForm] = useState<RouteMapRuleForm>(() => startingRuleForm([], capabilities));
  const [drafts, setDrafts] = useState<RouteMapRuleDrafts>(NO_DRAFTS);
  /** The route-map name once its commit succeeded. */
  const [created, setCreated] = useState<string | null>(null);
  const name = created ?? normalizeMapForm(mapForm).name;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const mapIssue = routeMapProblem(mapForm, created ? null : existingNames, capabilities);
    if (mapIssue) {
      const { problem: key, params } = mapIssue;
      setError(isDescriptionProblem(key) ? tc(key, params) : t(`mapErrors.${key}`, params));
      setStep("map");
      return;
    }
    const saved = withDrafts(ruleForm, drafts);
    const ruleIssue = routeMapRuleProblem(null, saved, capabilities, []);
    if (ruleIssue) {
      const { problem: key } = ruleIssue;
      const params = ruleIssueParams(ruleIssue, (label) => tr(label));
      setError(isDescriptionProblem(key) ? tc(key, params) : tr(`errors.${key}`, params));
      setStep("rule");
      setRuleTab(problemTab(ruleIssue));
      return;
    }
    setSaving(true);
    setError(null);
    // The route-map commit may succeed in this call; `created` is the value at the click.
    let mapCreated = created !== null;
    try {
      if (!mapCreated && normalizeMapForm(mapForm).description) {
        await routeMapService.createRouteMap(mapForm);
        mapCreated = true;
        setCreated(name);
      }
      await routeMapService.saveRule(name, Number(normalizeRuleForm(saved).rule_number), null, saved, capabilities);
    } catch (err) {
      const reason = caughtMessage(err, mapCreated ? tr("addFailed") : t("create.failed"));
      // The route-map is on the device: say so above the device's reason for the rule.
      setError(mapCreated ? `${t("create.ruleFailed", { name })}\n${reason}` : reason);
      if (mapCreated) setStep("rule");
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSuccess(name);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
    // A route-map committed without its rule is on the device: show it.
    if (!next && created) onSuccess(created);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("page.createRouteMap")}</DialogTitle>
          <DialogDescription>{t("create.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <FormErrorLine message={pickerErrors.length > 0 ? pickerErrors.join("\n") : null} />

          <Tabs value={step} onValueChange={(v) => setStep(v as "map" | "rule")} className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="map" disabled={saving}>
                {t("create.routeMapStep")}
              </TabsTrigger>
              <TabsTrigger value="rule" disabled={saving}>
                {t("create.firstRuleStep")}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="map" className="mt-4">
              <fieldset disabled={saving || created !== null} className="space-y-4 min-w-0">
                <div className="space-y-2">
                  <Label htmlFor="route-map-create-name">{tc("name")} <span className="text-destructive">*</span></Label>
                  <Input
                    id="route-map-create-name"
                    value={mapForm.name}
                    onChange={(e) => setMapForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder={tr("example", { value: NAME_EXAMPLE })}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="route-map-create-description">{tc("description")}</Label>
                  <Input
                    id="route-map-create-description"
                    value={mapForm.description}
                    maxLength={capabilities.description_max_length}
                    onChange={(e) => setMapForm((prev) => ({ ...prev, description: e.target.value }))}
                  />
                </div>
              </fieldset>
            </TabsContent>

            <TabsContent value="rule" className="mt-4">
              <RouteMapRuleFields
                idPrefix="route-map-create"
                form={ruleForm}
                onChange={setRuleForm}
                drafts={drafts}
                onDraftsChange={setDrafts}
                ruleNumberLocked={false}
                saving={saving}
                capabilities={capabilities}
                pickers={{ ...pickers, routeMaps: pickers.routeMaps.filter((n) => n !== name) }}
                tab={ruleTab}
                onTabChange={setRuleTab}
              />
            </TabsContent>
          </Tabs>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("creating") : t("page.createRouteMap")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
