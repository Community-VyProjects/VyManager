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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Repeat, Loader2 } from "lucide-react";
import { loopbackService, type LoopbackInterface, type LoopbackCapabilities } from "@/lib/api/loopback";
import {
  LOOPBACK_NAME,
  NO_DRAFTS,
  loopbackForm,
  loopbackProblem,
  withDrafts,
  type LoopbackDrafts,
  type LoopbackForm,
  type LoopbackProblem,
  type LoopbackProblemKey,
} from "@/lib/api/loopback-save-ops";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { caughtMessage } from "@/lib/api-error";
import { usePickLists } from "@/hooks/usePickLists";
import { DESCRIPTION_MAX_BYTES } from "@/lib/validators/description";
import { canonicalPrefix } from "@/lib/validators/ip-address";

const PICKS = ["interfaces"] as const;

type LoopbackTab = "general" | "advanced";

/** The tab holding the field a save problem names. */
const PROBLEM_TAB: Record<LoopbackProblemKey, LoopbackTab> = {
  capabilitiesMissing: "general",
  descriptionQuote: "general",
  descriptionTooLong: "general",
  descriptionMultiline: "general",
  addressInvalid: "general",
  mirrorSelf: "advanced",
  mirrorWithRedirect: "advanced",
};

interface LoopbackModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: LoopbackCapabilities | null;
  existing?: LoopbackInterface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function LoopbackModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  existing,
}: LoopbackModalProps) {
  const t = useTranslations("loopback");
  const te = useTranslations("ethernet");
  const tc = useTranslations("common");
  const isEdit = !!existing;
  const original = existing ?? null;

  const [form, setForm] = useState<LoopbackForm>(() => loopbackForm(original));
  const [drafts, setDrafts] = useState<LoopbackDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<LoopbackTab>("general");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { lists: { interfaces: availableInterfaces }, error: listError } = usePickLists(PICKS, open);
  // An interface cannot mirror to itself.
  const notSelf = (iface: { name: string }) => iface.name !== LOOPBACK_NAME;
  const none = { label: tc("none"), value: "" };

  const update = (patch: Partial<LoopbackForm>) => setForm((f) => ({ ...f, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const problemText = (p: LoopbackProblem) =>
    p.problem === "addressInvalid" ? te("errors.addressInvalid", { value: p.params.value ?? "" }) : tc(p.problem, p.params);

  const handleSubmit = async () => {
    const saved = withDrafts(form, drafts);
    const issue = loopbackProblem(original, saved, capabilities);
    if (issue) {
      setTab(PROBLEM_TAB[issue.problem]);
      setError(problemText(issue));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (original) await loopbackService.updateInterface(original, saved);
      else await loopbackService.createInterface(saved);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t(isEdit ? "modal.errors.updateFailed" : "modal.errors.configureFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Repeat className="h-5 w-5" />
            {isEdit ? t("modal.editTitle") : t("modal.configureTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? (
              <>
                {t.rich("modal.editingInterface", {
                  name: existing.name,
                  code: (chunks) => (
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-sm">
                      {chunks}
                    </code>
                  ),
                })}
              </>
            ) : (
              t("modal.configureDescription")
            )}
          </DialogDescription>
        </DialogHeader>

        <FormErrorLine message={listError} />

        <fieldset disabled={loading} className="min-w-0">
          <Tabs value={tab} onValueChange={(v) => setTab(v as LoopbackTab)} className="mt-2">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="general">{t("modal.tabs.general")}</TabsTrigger>
              <TabsTrigger value="advanced">{t("modal.tabs.advanced")}</TabsTrigger>
            </TabsList>

            {/* General Tab */}
            <TabsContent value="general" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="loopback-name">{t("modal.interfaceName")}</Label>
                <Input id="loopback-name" value={LOOPBACK_NAME} disabled className="bg-muted" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">{tc("description")}</Label>
                <Input
                  id="description"
                  value={form.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={tc("optionalDescription")}
                  maxLength={DESCRIPTION_MAX_BYTES}
                />
              </div>

              <MultiValueInput
                id="addresses"
                label={t("modal.ipAddresses")}
                values={form.addresses}
                onChange={(addresses) => update({ addresses })}
                draft={drafts.addresses}
                onDraftChange={(addresses) => setDrafts({ addresses })}
                compareKey={canonicalPrefix}
                placeholder="192.0.2.1/32"
                addLabel={tc("addValue", { label: t("modal.ipAddresses") })}
                removeLabel={(value) => tc("removeValue", { value })}
                disabled={loading}
              />
            </TabsContent>

            {/* Advanced Tab */}
            <TabsContent value="advanced" className="space-y-4 mt-4">
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("modal.ipSettings")}</h4>
                <div className="space-y-2">
                  <Label htmlFor="sourceValidation">{t("modal.sourceValidation")}</Label>
                  <NamedListSelect
                    disabled={loading}
                    id="sourceValidation"
                    value={form.ip_source_validation}
                    names={capabilities?.values.source_validation ?? []}
                    labels={{
                      strict: t("modal.sourceValidationStrict"),
                      loose: t("modal.sourceValidationLoose"),
                      disable: t("modal.sourceValidationDisable"),
                    }}
                    onValueChange={(ip_source_validation) => update({ ip_source_validation })}
                  />
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("modal.trafficMirroring")}</h4>
                <div className="space-y-2">
                  <Label htmlFor="mirrorIngress">{t("modal.mirrorIngress")}</Label>
                  <InterfaceSelect
                    disabled={loading}
                    id="mirrorIngress"
                    value={form.mirror_ingress}
                    onValueChange={(mirror_ingress) => update({ mirror_ingress })}
                    interfaces={availableInterfaces}
                    filter={notSelf}
                    noneOption={none}
                    placeholder={tc("none")}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="mirrorEgress">{t("modal.mirrorEgress")}</Label>
                  <InterfaceSelect
                    disabled={loading}
                    id="mirrorEgress"
                    value={form.mirror_egress}
                    onValueChange={(mirror_egress) => update({ mirror_egress })}
                    interfaces={availableInterfaces}
                    filter={notSelf}
                    noneOption={none}
                    placeholder={tc("none")}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="redirect">{t("modal.redirectTo")}</Label>
                  <InterfaceSelect
                    disabled={loading}
                    id="redirect"
                    value={form.redirect}
                    onValueChange={(redirect) => update({ redirect })}
                    interfaces={availableInterfaces}
                    noneOption={none}
                    placeholder={tc("none")}
                  />
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEdit ? tc("saving") : t("modal.configuring")}
              </>
            ) : isEdit ? (
              tc("saveChanges")
            ) : (
              t("modal.configureLoopback")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
