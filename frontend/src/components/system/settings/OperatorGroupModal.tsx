"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { systemSettingsService, type OperatorGroup } from "@/lib/api/system-settings";
import { useSettingsSave } from "./EditableCard";
import { withDraftValue } from "@/lib/multi-value-drafts";
import { operatorGroupProblem } from "./login-form";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = add a group */
  group: OperatorGroup | null;
  /** Configured group names, refused on add. */
  existingNames: string[];
  onSuccess: () => Promise<void>;
}

/** ``system login operator-group`` (1.5). The page passes a fresh `key` on every open. */
export function OperatorGroupModal({ open, onOpenChange, group, existingNames, onSuccess }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");
  const isEdit = !!group;
  const [name, setName] = useState(group?.name ?? "");
  const [allow, setAllow] = useState<string[]>(group?.allow ?? []);
  const [allowDraft, setAllowDraft] = useState("");
  const { busy: loading, run } = useSettingsSave(onSuccess);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    // A command typed but not yet added with "+" or Enter still counts.
    const commands = withDraftValue(allow, allowDraft);
    setAllow(commands);
    setAllowDraft("");
    const problem = operatorGroupProblem({ name, allow: commands }, isEdit ? null : existingNames);
    if (problem) {
      setError(problem === "exists" ? tc("alreadyConfigured", { name: name.trim() }) : t(`operatorGroups.${problem}`));
      return;
    }

    const groupName = group?.name ?? name.trim();
    const send = () => systemSettingsService.saveOperatorGroup(groupName, group?.allow ?? null, commands);
    if (await run(send, t("operatorGroups.saved", { name: groupName }), setError)) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[520px] max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("operatorGroups.editTitle", { name: group.name }) : t("operatorGroups.addGroup")}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {/* Every field is locked while the save runs. */}
          <fieldset disabled={loading} className="space-y-4 min-w-0">
            <div className="space-y-2">
              <Label htmlFor="operator-group-name">{tc("name")}</Label>
              <Input
                id="operator-group-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isEdit}
                autoComplete="off"
              />
            </div>

            <MultiValueInput
              id="operator-group-allow"
              label={t("operatorGroups.allow")}
              values={allow}
              onChange={setAllow}
              draft={allowDraft}
              onDraftChange={setAllowDraft}
              // eslint-disable-next-line vymanager/no-untranslated-text -- example op-mode command, typed literally
              placeholder="show interfaces"
              addLabel={tc("addValue", { label: t("operatorGroups.allow") })}
              removeLabel={(value) => tc("removeValue", { value })}
              disabled={loading}
            />
          </fieldset>

          <FormErrorLine message={error} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? tc("saving") : isEdit ? tc("saveChanges") : t("operatorGroups.addGroup")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
