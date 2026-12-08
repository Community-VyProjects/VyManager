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
import { MapPin } from "lucide-react";
import { systemSettingsService, type StaticHostEntry } from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { failedSaveMessage } from "./save-results";
import { buildHostMappingCreate, hostMappingProblem } from "./host-mapping-form";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = add a mapping; otherwise the stored host being edited. */
  entry: StaticHostEntry | null;
  /** Configured host names, refused on add. */
  existingNames: string[];
  onSuccess: () => void;
}

/** The page passes a fresh `key` on every open, so the fields seed from the props. */
export function HostMappingModal({ open, onOpenChange, entry, existingNames, onSuccess }: Props) {
  const t = useTranslations("systemGeneral");
  const tc = useTranslations("common");
  const isEdit = !!entry;
  const [hostname, setHostname] = useState(entry?.hostname ?? "");
  const [inetList, setInetList] = useState<string[]>(entry?.inet ?? []);
  const [inetInput, setInetInput] = useState("");
  const [aliases, setAliases] = useState<string[]>(entry?.aliases ?? []);
  const [aliasInput, setAliasInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Escape, a click outside and Cancel: not while a save is running.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // A value typed but not yet added with "+" or Enter still counts.
    const draft = { hostname, inet: inetList, inetInput, aliases, aliasInput };
    const problem = hostMappingProblem(draft, isEdit ? null : existingNames);
    if (problem) {
      setError(t(`hostModal.${problem}`));
      return;
    }
    const create = buildHostMappingCreate(draft);
    setInetList(create.inet);
    setInetInput("");
    setAliases(create.aliases);
    setAliasInput("");

    setLoading(true);
    try {
      const result = await systemSettingsService.saveStaticHost(
        entry?.hostname ?? create.hostname,
        entry ? { inet: entry.inet, aliases: entry.aliases } : null,
        { inet: create.inet, aliases: create.aliases },
      );
      const refused = failedSaveMessage(result, isEdit ? tc("operationFailed") : t("hostModal.createFailed"));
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
      <DialogContent className="sm:max-w-[480px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MapPin className="h-5 w-5" />
            {isEdit ? t("hostModal.editTitle", { name: entry.hostname }) : t("hostModal.title")}
          </DialogTitle>
          <DialogDescription>{t("hostModal.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <FormErrorLine message={error} />

          <div className="space-y-2">
            <Label htmlFor="host-mapping-hostname">{t("general.hostname")}</Label>
            <Input
              id="host-mapping-hostname"
              value={hostname}
              onChange={(e) => setHostname(e.target.value)}
              disabled={isEdit}
              placeholder="myserver.local"
            />
          </div>

          <MultiValueInput
            id="host-mapping-inet"
            label={t("hostModal.ipAddresses")}
            values={inetList}
            onChange={setInetList}
            draft={inetInput}
            onDraftChange={setInetInput}
            placeholder="192.0.2.100"
            addLabel={tc("addValue", { label: t("hostModal.ipAddresses") })}
            removeLabel={(value) => tc("removeValue", { value })}
            disabled={loading}
          />

          <MultiValueInput
            id="host-mapping-aliases"
            label={t("hostModal.aliasesOptional")}
            values={aliases}
            onChange={setAliases}
            draft={aliasInput}
            onDraftChange={setAliasInput}
            placeholder="myserver"
            addLabel={tc("addValue", { label: t("hostMap.aliases") })}
            removeLabel={(value) => tc("removeValue", { value })}
            disabled={loading}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? tc("saving") : isEdit ? tc("saveChanges") : t("hostMap.addMapping")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
