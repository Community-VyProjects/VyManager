"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { listEditor } from "@/lib/multi-value-drafts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { firewallGroupsService } from "@/lib/api/firewall-groups";
import {
  draftOfType,
  groupDraft,
  groupProblem,
  groupSaveOps,
  groupTypeEntry,
  includableGroups,
  joinInterfaceMembers,
  NO_DRAFTS,
  PROBLEM_FIELD,
  splitInterfaceMembers,
  supportedGroupTypes,
  withDrafts,
  type GroupDraft,
  type GroupDrafts,
  type GroupProblemKey,
} from "@/lib/api/firewall-groups-save-ops";
import type {
  FirewallGroup,
  FirewallGroupsCapabilities,
  GroupsConfigResponse,
  GroupType,
} from "@/lib/api/types/firewall-groups";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity } from "@/lib/modal-mode";
import type { SaveIssue } from "@/lib/save-issue";
import { isDescriptionProblem } from "@/lib/validators/description";

interface GroupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  /** The group being edited, or null to create one. */
  group: FirewallGroup | null;
  /** Every group as the page loaded it. */
  config: GroupsConfigResponse;
  capabilities: FirewallGroupsCapabilities;
}

/** Create or edit a firewall group. The page remounts it per open. */
export function GroupModal({ open, onOpenChange, onSuccess, group, config, capabilities }: GroupModalProps) {
  const t = useTranslations("firewallGroups");
  const tc = useTranslations("common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issue, setIssue] = useState<SaveIssue<GroupProblemKey> | null>(null);
  const [draft, setDraft] = useState<GroupDraft>(() => groupDraft(group));
  const [drafts, setDrafts] = useState<GroupDrafts>(NO_DRAFTS);
  const [includeSearch, setIncludeSearch] = useState("");

  const entry = groupTypeEntry(draft.type);
  const typeLabel = t(`types.${entry.message}`);
  const name = lockedIdentity(group, (g) => g.name, draft.name);
  const intervalRange = capabilities.ranges.remote_group_interval;

  // The add-box text counts as entered, for the check, the save and the Save button.
  const saved = withDrafts(draft, drafts);
  const problem = groupProblem(group, saved, capabilities, config);
  // An emptied URL emits nothing: Save stays on so that it can say why.
  const nothingToSave = groupSaveOps(group, saved).length === 0 && problem === null;

  const clearErrors = () => {
    setIssue(null);
    setError(null);
  };
  const set = (patch: Partial<GroupDraft>) => {
    clearErrors();
    setDraft((current) => ({ ...current, ...patch }));
  };
  const editList = listEditor(clearErrors);
  const changeType = (type: GroupType) => {
    clearErrors();
    setDraft((current) => draftOfType(current, type));
    setDrafts(NO_DRAFTS);
    setIncludeSearch("");
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setIssue(problem);
    setError(null);
    if (problem) return;
    setSaving(true);
    try {
      await (group ? firewallGroupsService.updateGroup(group, saved) : firewallGroupsService.createGroup(saved));
    } catch (err) {
      setError(caughtMessage(err, group ? t("edit.failed") : t("create.failed")));
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const issueText = ({ problem: key, params }: SaveIssue<GroupProblemKey>) =>
    key === "alreadyConfigured" || isDescriptionProblem(key) ? tc(key, params) : t(`errors.${key}`, params);
  const fieldError = (field: (typeof PROBLEM_FIELD)[GroupProblemKey]) => (
    <FormErrorLine message={issue && PROBLEM_FIELD[issue.problem] === field ? issueText(issue) : null} />
  );

  const interfaceFields = () => {
    const patternsAllowed = capabilities.features.interface_patterns;
    const { names, patterns } = patternsAllowed
      ? splitInterfaceMembers(draft.members)
      : { names: draft.members, patterns: [] };
    return (
      <>
        <div className="space-y-2">
          <Label htmlFor="group-interfaces">{t("memberLabels.interfaceGroup")}</Label>
          <InterfaceMultiSelect
            id="group-interfaces"
            values={names}
            onChange={(next) => set({ members: joinInterfaceMembers(next, patterns) })}
            disabled={saving}
          />
        </div>
        {patternsAllowed && (
          <MultiValueInput
            id="group-interface-patterns"
            label={t("form.interfacePatterns")}
            values={patterns}
            onChange={(next) => set({ members: joinInterfaceMembers(names, next) })}
            draft={drafts.members}
            onDraftChange={editList((members: string) => setDrafts({ members }))}
            compareKey={entry.members?.key}
            placeholder={t("memberPlaceholders.interfaceGroup")}
            disabled={saving}
          />
        )}
      </>
    );
  };

  const includeFields = () => {
    const available = includableGroups(config, draft.type, group?.name ?? "");
    const query = includeSearch.trim().toLowerCase();
    const filtered = available.filter(
      (option) => option.name.toLowerCase().includes(query) || option.description?.toLowerCase().includes(query),
    );
    const isIncluded = (option: { name: string }) => draft.included_groups.includes(option.name);
    const sections = [
      { id: "selected", options: filtered.filter(isIncluded) },
      { id: "available", options: filtered.filter((option) => !isIncluded(option)) },
    ] as const;

    return (
      <div role="group" aria-labelledby="group-include-label" className="space-y-2">
        <div className="flex items-center justify-between">
          <p id="group-include-label" className="text-sm font-medium leading-none">
            {t("form.includeOther")}
          </p>
          {available.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {t("form.selectedOf", { selected: String(draft.included_groups.length), total: String(available.length) })}
            </span>
          )}
        </div>

        {available.length === 0 ? (
          <p className="rounded-md border bg-muted/30 p-4 text-center text-sm text-muted-foreground">
            {t("form.noOtherGroups")}
          </p>
        ) : (
          <>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder={t("form.searchGroups")}
                  aria-label={t("form.searchGroups")}
                  value={includeSearch}
                  onChange={(e) => setIncludeSearch(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter in the search box must not save the group.
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  className="pl-8 h-9 text-sm"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() =>
                  set({ included_groups: [...new Set([...draft.included_groups, ...filtered.map((option) => option.name)])] })
                }
                disabled={filtered.every(isIncluded)}
              >
                {t("form.all")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() => set({ included_groups: [] })}
                disabled={draft.included_groups.length === 0}
              >
                {tc("clear")}
              </Button>
            </div>

            <div className="max-h-64 overflow-y-auto rounded-md border bg-muted/30">
              {filtered.length === 0 && (
                <p className="p-4 text-center text-sm text-muted-foreground">{t("form.noGroupsMatchSearch")}</p>
              )}
              {sections.map(
                ({ id, options }) =>
                  options.length > 0 && (
                    <div key={id}>
                      <p className="border-b bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground">
                        {t(`form.${id}Count`, { count: String(options.length) })}
                      </p>
                      {options.map((option) => (
                        <div key={option.name} className="flex items-center gap-2 border-b px-3 py-2 last:border-b-0 hover:bg-muted/50">
                          <Checkbox
                            id={`group-include-${option.name}`}
                            checked={isIncluded(option)}
                            onCheckedChange={(checked) =>
                              set({
                                included_groups:
                                  checked === true
                                    ? [...draft.included_groups, option.name]
                                    : draft.included_groups.filter((included) => included !== option.name),
                              })
                            }
                            disabled={saving}
                          />
                          <Label htmlFor={`group-include-${option.name}`} className="flex-1 cursor-pointer font-normal">
                            <span className="font-mono">{option.name}</span>
                            {option.description && (
                              <span className="text-xs text-muted-foreground">{option.description}</span>
                            )}
                          </Label>
                        </div>
                      ))}
                    </div>
                  ),
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{group ? t("edit.title") : t("create.title")}</DialogTitle>
          <DialogDescription>
            {group ? t("edit.description", { type: typeLabel, name: group.name }) : t("create.description")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="group-name">{t("form.groupName")} <span className="text-destructive">*</span></Label>
              <Input
                id="group-name"
                value={name.value}
                onChange={(e) => set({ name: e.target.value })}
                placeholder={t("form.namePlaceholder")}
                disabled={name.disabled}
                className="font-mono"
              />
              {fieldError("name")}
            </div>

            <div className="space-y-2">
              <Label htmlFor="group-type">{t("form.groupType")} <span className="text-destructive">*</span></Label>
              {group ? (
                <Input id="group-type" value={typeLabel} disabled />
              ) : (
                <Select value={draft.type} onValueChange={(value) => changeType(value as GroupType)} disabled={saving}>
                  <SelectTrigger id="group-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {supportedGroupTypes(capabilities).map(({ type, message }) => (
                      <SelectItem key={type} value={type}>
                        {t(`types.${message}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="group-description">{tc("description")}</Label>
              <Input
                id="group-description"
                value={draft.description}
                onChange={(e) => set({ description: e.target.value })}
              />
              {fieldError("description")}
            </div>

            {entry.members && (
              <div className="space-y-4">
                {entry.type === "interface-group" ? (
                  interfaceFields()
                ) : (
                  <MultiValueInput
                    id="group-members"
                    label={t(`memberLabels.${entry.message}`)}
                    values={draft.members}
                    onChange={(members) => set({ members })}
                    draft={drafts.members}
                    onDraftChange={editList((members: string) => setDrafts({ members }))}
                    compareKey={entry.members.key}
                    placeholder={t(`memberPlaceholders.${entry.message}`)}
                    disabled={saving}
                  />
                )}
                {fieldError("members")}
              </div>
            )}

            {entry.type === "remote-group" && (
              <div className="space-y-2">
                <Label htmlFor="group-url">{t("form.url")} <span className="text-destructive">*</span></Label>
                <Input
                  id="group-url"
                  value={draft.url}
                  onChange={(e) => set({ url: e.target.value })}
                  placeholder={t("form.urlPlaceholder")}
                  className="font-mono"
                />
                {fieldError("url")}
              </div>
            )}

            {entry.type === "remote-group" && intervalRange && (
              <div className="space-y-2">
                <Label htmlFor="group-interval">{t("form.interval")}</Label>
                <Input
                  id="group-interval"
                  value={draft.interval}
                  onChange={(e) => set({ interval: e.target.value })}
                  placeholder={t("form.intervalPlaceholder")}
                />
                {fieldError("interval")}
              </div>
            )}

            {capabilities.group_types[entry.key].include && includeFields()}
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving || nothingToSave}>
              {saving ? tc("saving") : group ? tc("saveChanges") : t("page.createGroup")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
