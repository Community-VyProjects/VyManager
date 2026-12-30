"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  groupPreview,
  isGroupName,
  isNewPortValue,
  slugGroupName,
  variableName,
  type SuricataGroup,
  type SuricataMember,
} from "@/lib/api/suricata-save-ops";
import { isIPAddressOrPrefix } from "@/lib/validators/ip-address";

export function GroupDialog({
  open,
  kind,
  initial,
  others,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  kind: "address" | "port";
  initial: SuricataGroup | null;
  others: string[];
  onOpenChange: (open: boolean) => void;
  onSave: (group: SuricataGroup) => void;
}) {
  const t = useTranslations("suricata");
  const tc = useTranslations("common");
  const editing = initial !== null;
  const [nameInput, setNameInput] = useState(initial?.name ?? "");
  const [members, setMembers] = useState<SuricataMember[]>(initial?.members ?? []);
  const [refs, setRefs] = useState<SuricataMember[]>(initial?.groups ?? []);
  const [entryDraft, setEntryDraft] = useState("");
  const [excludeEntryDraft, setExcludeEntryDraft] = useState(false);
  const [refName, setRefName] = useState("");
  const [excludeRef, setExcludeRef] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const name = editing ? initial.name : slugGroupName(nameInput);
  const check = kind === "address" ? isIPAddressOrPrefix : isNewPortValue;
  const refChoices = others.filter((item) => item !== name);

  function addMember() {
    const value = entryDraft.trim();
    if (!check(value)) {
      setError(kind === "address" ? t("addressEntryError") : t("portEntryError"));
      return;
    }
    if (members.some((item) => item.value === value && item.exclude === excludeEntryDraft)) {
      setError(t("entryAlreadyInGroup"));
      return;
    }
    setMembers([...members, { value, exclude: excludeEntryDraft }]);
    setEntryDraft("");
    setExcludeEntryDraft(false);
    setError(null);
  }

  function addRef() {
    if (refName === name) {
      setError(t("groupCannotIncludeItself"));
      return;
    }
    if (refs.some((item) => item.value === refName && item.exclude === excludeRef)) {
      setError(t("groupAlreadyIncluded"));
      return;
    }
    setRefs([...refs, { value: refName, exclude: excludeRef }]);
    setRefName("");
    setExcludeRef(false);
    setError(null);
  }

  function save() {
    if (!isGroupName(name)) {
      setError(t("invalidGroupName"));
      return;
    }
    if (!editing && others.includes(name)) {
      setError(t("groupNameExists"));
      return;
    }
    onSave({ name, members, groups: refs });
    onOpenChange(false);
  }

  const draft: SuricataGroup = { name, members, groups: refs };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing
              ? t("editNamed", { name: initial.name })
              : kind === "address"
                ? t("newAddressGroup")
                : t("newPortGroup")}
          </DialogTitle>
          <DialogDescription>
            {name
              ? t("rulesSeeVariable", { variable: `$${variableName(name)}` })
              : t("nameBecomesVariable")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="suricata-group-name">{tc("name")}</Label>
            <Input
              id="suricata-group-name"
              value={editing ? initial.name : nameInput}
              disabled={editing}
              onChange={(event) => setNameInput(event.target.value)}
              placeholder="web-servers"
            />
            {!editing && nameInput && name !== nameInput.trim() ? (
              <p className="text-xs text-muted-foreground">{t("savedAs", { name: name || t("emptyName") })}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="suricata-group-entry">{kind === "address" ? t("addresses") : t("ports")}</Label>
            <MemberList
              items={members}
              nested={false}
              onChange={setMembers}
            />
            <div className="flex gap-2">
              <Input
                id="suricata-group-entry"
                value={entryDraft}
                onChange={(event) => setEntryDraft(event.target.value)}
                placeholder={kind === "address" ? t("addressOrPrefix") : t("portOrRange")}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addMember();
                  }
                }}
              />
              <Button type="button" variant="outline" onClick={addMember} disabled={!entryDraft.trim()}>
                {tc("add")}
              </Button>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={excludeEntryDraft} onCheckedChange={(checked) => setExcludeEntryDraft(checked === true)} />
              {kind === "address" ? t("excludeThisAddress") : t("excludeThisPort")}
            </label>
          </div>

          <div className="space-y-2">
            <Label htmlFor="suricata-group-ref">{t("includeAnotherGroup")}</Label>
            <MemberList items={refs} nested onChange={setRefs} />
            <div className="flex gap-2">
              <div className="flex-1">
                <NamedListSelect
                  id="suricata-group-ref"
                  value={refName}
                  names={refChoices}
                  labels={Object.fromEntries(refChoices.map((item) => [item, `$${variableName(item)}`]))}
                  noneLabel={t("chooseAGroup")}
                  onValueChange={setRefName}
                />
              </div>
              <Button type="button" variant="outline" onClick={addRef} disabled={!refName}>
                {tc("add")}
              </Button>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={excludeRef} onCheckedChange={(checked) => setExcludeRef(checked === true)} />
              {t("excludeThatGroup")}
            </label>
          </div>

          <p className="rounded-md bg-muted px-3 py-2 font-mono text-xs">{name ? groupPreview(draft) : t("nameGroupToPreview")}</p>
        </div>

        <FormErrorLine message={error} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button type="button" onClick={save}>
            {t("done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MemberList({
  items,
  nested,
  onChange,
}: {
  items: SuricataMember[];
  nested: boolean;
  onChange: (items: SuricataMember[]) => void;
}) {
  const t = useTranslations("suricata");
  const tc = useTranslations("common");
  if (items.length === 0) return null;
  return (
    <ul className="space-y-1">
      {items.map((item) => (
        <li key={`${item.exclude}-${item.value}`} className="flex items-center justify-between rounded-md border px-3 py-1.5 text-sm">
          <span className="font-mono">
            {item.exclude ? t("notPrefix") : ""}
            {nested ? `$${variableName(item.value)}` : item.value}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange(items.filter((candidate) => candidate !== item))}
          >
            {tc("remove")}
          </Button>
        </li>
      ))}
    </ul>
  );
}
