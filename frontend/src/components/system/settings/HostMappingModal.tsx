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
import { MapPin } from "lucide-react";
import { systemSettingsService, type StaticHostEntry } from "@/lib/api/system-settings";
import { useSettingsSave } from "./EditableCard";
import { buildHostMappingCreate, hostMappingProblem, invalidHostAddress } from "./host-mapping-form";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = add a mapping; otherwise the stored host being edited. */
  entry: StaticHostEntry | null;
  /** Configured host names, refused on add. */
  existingNames: string[];
  onSuccess: () => Promise<void>;
}

/** The page passes a fresh `key` on every open, so the fields seed from the props. */
export function HostMappingModal({ open, onOpenChange, entry, existingNames, onSuccess }: Props) {
  const t = useTranslations("systemGeneral");
  const tc = useTranslations("common");
  const isEdit = !!entry;
  const [hostname, setHostname] = useState(entry?.hostname ?? "");
  const [inetList, setInetList] = useState<string[]>(entry?.inet ?? []);
  const [inetDraft, setInetDraft] = useState("");
  const [aliases, setAliases] = useState<string[]>(entry?.aliases ?? []);
  const [aliasDraft, setAliasDraft] = useState("");
  const { busy: loading, run } = useSettingsSave(onSuccess);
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
    const draft = { hostname, inet: inetList, inetDraft, aliases, aliasDraft };
    const problem = hostMappingProblem(draft, isEdit ? null : existingNames);
    if (problem) {
      setError(
        problem === "exists"
          ? tc("alreadyConfigured", { name: hostname.trim() })
          : problem === "ipInvalid"
            ? t("hostModal.ipInvalid", { address: invalidHostAddress(draft) ?? "" })
            : t(`hostModal.${problem}`),
      );
      return;
    }
    const create = buildHostMappingCreate(draft);
    setInetList(create.inet);
    setInetDraft("");
    setAliases(create.aliases);
    setAliasDraft("");

    const host = entry?.hostname ?? create.hostname;
    const send = () =>
      systemSettingsService.saveStaticHost(
        host,
        entry ? { inet: entry.inet, aliases: entry.aliases } : null,
        { inet: create.inet, aliases: create.aliases },
      );
    if (await run(send, t("hostModal.saved", { name: host }), setError)) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[480px] max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MapPin className="h-5 w-5" />
            {isEdit ? t("hostModal.editTitle", { name: entry.hostname }) : t("hostModal.title")}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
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
            draft={inetDraft}
            onDraftChange={setInetDraft}
            placeholder="192.0.2.100"
            addLabel={tc("addValue", { label: t("hostModal.ipAddresses") })}
            removeLabel={(value) => tc("removeValue", { value })}
            disabled={loading}
          />

          <MultiValueInput
            id="host-mapping-aliases"
            label={t("hostMap.aliases")}
            optional
            values={aliases}
            onChange={setAliases}
            draft={aliasDraft}
            onDraftChange={setAliasDraft}
            placeholder="myserver"
            addLabel={tc("addValue", { label: t("hostMap.aliases") })}
            removeLabel={(value) => tc("removeValue", { value })}
            disabled={loading}
          />

          <FormErrorLine message={error} />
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
