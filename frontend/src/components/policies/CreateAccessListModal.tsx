"use client";

import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import {
  accessListService,
  type AccessListCapabilitiesResponse,
  type AccessListType,
} from "@/lib/api/access-list";
import {
  accessListProblem,
  accessListRuleProblem,
  isExtendedList,
  normalizeListForm,
  normalizeRuleForm,
  type AccessListForm,
  type AccessListRuleForm,
} from "@/lib/api/access-list-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";
import { AccessListRuleFields } from "./AccessListRuleFields";
import { startingRuleForm } from "./access-list-rule-form";
import { familyLabel } from "@/lib/rule-list";

const NAME_EXAMPLE = { ipv6: "MY-ACL" };

interface CreateAccessListModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the name of the list the device now has. */
  onSuccess: (name: string) => void;
  listType: AccessListType;
  /** Names this family already has. */
  existingNames: string[];
  capabilities: AccessListCapabilitiesResponse;
}

/**
 * Create a list and its first rule. The batch route refuses a list op in a
 * request that carries a rule number, so the list commit runs first; when the
 * rule commit then fails, the list stays created and a retry sends only the rule.
 */
export function CreateAccessListModal({
  open,
  onOpenChange,
  onSuccess,
  listType,
  existingNames,
  capabilities,
}: CreateAccessListModalProps) {
  const t = useTranslations("accessList");
  const tc = useTranslations("common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("basic");
  const [listForm, setListForm] = useState<AccessListForm>({ name: "", description: "" });
  const [ruleForm, setRuleForm] = useState<AccessListRuleForm>(() => startingRuleForm([], capabilities));
  /** The list name once its commit succeeded. */
  const [created, setCreated] = useState<string | null>(null);
  const ipv4 = listType === "ipv4";
  const extended = isExtendedList(capabilities, listType, created ?? listForm.name);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const listIssue = accessListProblem(listType, listForm, created ? null : existingNames, capabilities);
    if (listIssue) {
      const { problem: key, params } = listIssue;
      setError(isDescriptionProblem(key) ? tc(key, params) : t(`errors.${key}`, params));
      setActiveTab("basic");
      return;
    }
    const ruleIssue = accessListRuleProblem(listType, extended, null, ruleForm, capabilities, []);
    if (ruleIssue) {
      const { problem: key, params } = ruleIssue;
      setError(isDescriptionProblem(key) ? tc(key, params) : t(`errors.${key}`, params));
      setActiveTab("rule");
      return;
    }
    setSaving(true);
    setError(null);
    const name = created ?? normalizeListForm(listForm, listType).name;
    // The list commit may succeed in this call; `created` is the value at the click.
    let listCreated = created !== null;
    try {
      if (!listCreated) {
        await accessListService.createAccessList(listType, listForm);
        listCreated = true;
        setCreated(name);
      }
      await accessListService.saveRule(listType, name, Number(normalizeRuleForm(listType, ruleForm).rule_number), null, ruleForm);
    } catch (err) {
      const reason = caughtMessage(err, listCreated ? t("ruleModal.addFailed") : t("create.failed"));
      // The list is on the device: say so above the device's reason for the rule.
      setError(listCreated ? `${t("create.ruleFailed", { name })}\n${reason}` : reason);
      if (listCreated) setActiveTab("rule");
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
    // A list committed without its rule is on the device: show it.
    if (!next && created) onSuccess(created);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("create.title", { type: familyLabel(listType) })}</DialogTitle>
          <DialogDescription>{t("create.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0">
            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="basic">{t("create.basic")}</TabsTrigger>
                <TabsTrigger value="rule">{t("create.firstRule")}</TabsTrigger>
              </TabsList>

              <TabsContent value="basic" className="space-y-4 mt-4">
                {ipv4 ? (
                  <NumberField
                    id="access-list-name"
                    label={t("create.listNumber")}
                    value={listForm.name}
                    onChange={(name) => setListForm((prev) => ({ ...prev, name }))}
                    range={capabilities.ranges.ipv4_list}
                    disabled={created !== null}
                    mono
                    required
                  />
                ) : (
                  <div className="space-y-2">
                    <Label htmlFor="access-list-name">{t("create.listName")} <span className="text-destructive">*</span></Label>
                    <Input
                      id="access-list-name"
                      value={listForm.name}
                      onChange={(e) => setListForm((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder={t("form.example", { value: NAME_EXAMPLE.ipv6 })}
                      disabled={created !== null}
                      className="font-mono"
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="access-list-description">{tc("description")}</Label>
                  <Input
                    id="access-list-description"
                    value={listForm.description}
                    maxLength={capabilities.description_max_length}
                    onChange={(e) => setListForm((prev) => ({ ...prev, description: e.target.value }))}
                    disabled={created !== null}
                  />
                </div>
              </TabsContent>

              <TabsContent value="rule" className="mt-4">
                <AccessListRuleFields
                  idPrefix="access-list-create"
                  listType={listType}
                  extended={extended}
                  form={ruleForm}
                  onChange={setRuleForm}
                  ruleNumberLocked={false}
                  saving={saving}
                  capabilities={capabilities}
                />
              </TabsContent>
            </Tabs>
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("creating") : t("page.createList")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
