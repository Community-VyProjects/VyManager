"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import { systemSettingsService, type OperatorGroup } from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { failedSaveMessage } from "./save-results";
import { listWithDraft } from "./host-mapping-form";
import { operatorGroupProblem } from "./login-form";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = add a group */
  group: OperatorGroup | null;
  /** Configured group names, refused on add. */
  existingNames: string[];
  onSuccess: () => void;
}

/** ``system login operator-group`` (1.5). The page passes a fresh `key` on every open. */
export function OperatorGroupModal({ open, onOpenChange, group, existingNames, onSuccess }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");
  const isEdit = !!group;
  const [name, setName] = useState(group?.name ?? "");
  const [allow, setAllow] = useState<string[]>(group?.allow ?? []);
  const [allowInput, setAllowInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    // A command typed but not yet added with "+" or Enter still counts.
    const commands = listWithDraft(allow, allowInput);
    setAllow(commands);
    setAllowInput("");
    const problem = operatorGroupProblem({ name, allow: commands }, isEdit ? null : existingNames);
    if (problem) {
      setError(t(`operatorGroups.${problem}`));
      return;
    }

    setLoading(true);
    try {
      const result = await systemSettingsService.saveOperatorGroup(
        group?.name ?? name.trim(),
        group?.allow ?? null,
        commands,
      );
      const refused = failedSaveMessage(result, tc("operationFailed"));
      if (refused) {
        setError(refused);
        return;
      }
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[520px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("operatorGroups.editTitle", { name: group.name }) : t("operatorGroups.addGroup")}
          </DialogTitle>
          <DialogDescription>{t("operatorGroups.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <FormErrorLine message={error} />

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
            draft={allowInput}
            onDraftChange={setAllowInput}
            // eslint-disable-next-line vymanager/no-untranslated-text -- example op-mode command, typed literally
            placeholder="show interfaces"
            addLabel={tc("addValue", { label: t("operatorGroups.allow") })}
            removeLabel={(value) => tc("removeValue", { value })}
            disabled={loading}
          />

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
