"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { InterfaceName } from "@/lib/api/show";
import { isSuricataInterfaceName, type SuricataIssue } from "@/lib/api/suricata-save-ops";

/** Translates a save-check issue from its message key. */
export function useIssueText(): (issue: SuricataIssue) => string {
  const t = useTranslations("suricata");
  return (issue) => t(`issues.${issue.key}`, issue.values);
}

export function IssueList({
  items,
  tone,
}: {
  items: string[];
  tone: "block" | "warn";
}) {
  if (items.length === 0) return null;
  const block = tone === "block";
  return (
    <div
      className={
        block
          ? "rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          : "rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm"
      }
    >
      <ul className="space-y-1">
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export function InterfacePicker({
  available,
  selected,
  onChange,
  disabled,
}: {
  available: InterfaceName[];
  selected: string[];
  onChange: (names: string[]) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("suricata");
  const tc = useTranslations("common");
  const [query, setQuery] = useState("");
  const [custom, setCustom] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);

  const names = useMemo(() => {
    const all = new Set(available.map((item) => item.name));
    for (const name of selected) all.add(name);
    return [...all].sort();
  }, [available, selected]);

  const shown = names.filter((name) => name.toLowerCase().includes(query.trim().toLowerCase()));
  const descriptions = new Map(available.map((item) => [item.name, item.description]));

  function toggle(name: string, checked: boolean) {
    if (checked) onChange([...selected, name].filter((item, index, list) => list.indexOf(item) === index));
    else onChange(selected.filter((item) => item !== name));
  }

  function addCustom() {
    const name = custom.trim();
    if (!isSuricataInterfaceName(name)) {
      setCustomError(t("interfaceNameError"));
      return;
    }
    setCustomError(null);
    setCustom("");
    toggle(name, true);
  }

  return (
    <div className="space-y-3">
      <Input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("filterInterfaces")}
        disabled={disabled}
        aria-label={t("filterInterfaces")}
      />
      <div className="max-h-52 overflow-auto rounded-md border">
        {shown.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">{t("noInterfacesMatch")}</p>
        ) : (
          shown.map((name) => {
            const id = `suricata-iface-${name}`;
            const description = descriptions.get(name);
            return (
              <label key={name} htmlFor={id} className="flex items-center gap-3 border-b px-3 py-2 last:border-b-0">
                <Checkbox
                  id={id}
                  checked={selected.includes(name)}
                  disabled={disabled}
                  onCheckedChange={(checked) => toggle(name, checked === true)}
                />
                <span className="text-sm">
                  <span className="font-medium">{name}</span>
                  {description ? <span className="ml-2 text-muted-foreground">{description}</span> : null}
                </span>
              </label>
            );
          })
        )}
      </div>
      <div className="flex gap-2">
        <Input
          value={custom}
          onChange={(event) => {
            setCustom(event.target.value);
            setCustomError(null);
          }}
          placeholder={t("otherInterfaceName")}
          disabled={disabled}
          aria-label={t("otherInterfaceName")}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              addCustom();
            }
          }}
        />
        <Button type="button" variant="outline" disabled={disabled || !custom.trim()} onClick={addCustom}>
          {tc("add")}
        </Button>
      </div>
      {customError ? <p className="text-sm text-destructive">{customError}</p> : null}
      <p className="text-sm text-muted-foreground">
        <Label className="font-normal text-muted-foreground">
          {selected.length === 0 ? t("noneSelected") : t("watchingCount", { count: selected.length })}
        </Label>{" "}
        {t("inspectedNotBlocked")}
      </p>
    </div>
  );
}
