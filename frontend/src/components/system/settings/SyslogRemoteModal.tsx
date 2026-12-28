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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Plus, X } from "lucide-react";
import {
  systemSettingsService,
  type SyslogFacility,
  type SystemConfig,
} from "@/lib/api/system-settings";
import { syslogTargetValues, type SyslogTargetKind, type SyslogTargetValues } from "@/lib/api/system-save-ops";
import type { SettingsRun } from "./EditableCard";
import { validName } from "./log-flow-form";
import { rangeIssue } from "@/lib/save-issue";
import type { NumberRange } from "@/lib/validators/number-range";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: SyslogTargetKind;
  /** The entry edited, or null to add one. */
  name: string | null;
  config: SystemConfig;
  existingNames: string[];
  facilities: string[];
  levels: string[];
  /** Remote host `port` bounds (capabilities `ranges`). */
  portRange: NumberRange;
  saving: boolean;
  /** The panel's save (useSettingsSave). */
  run: SettingsRun;
}

/** Add or edit a remote host, or a 1.4 file or user target. */
export function SyslogRemoteModal({
  open,
  onOpenChange,
  kind,
  name,
  config,
  existingNames,
  facilities,
  levels,
  portRange,
  saving,
  run,
}: Props) {
  const t = useTranslations("systemSyslog");
  const tc = useTranslations("common");
  const loaded: SyslogTargetValues | null = name === null ? null : syslogTargetValues(kind, config, name);
  const [draft, setDraft] = useState<SyslogTargetValues>(loaded ?? syslogTargetValues(kind, config, null));
  const [facility, setFacility] = useState("");
  const [level, setLevel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const remote = kind === "remote";
  const free = facilities.filter((entry) => !draft.facilities.some((chosen) => chosen.facility === entry));
  // A 1.4 user target names a configured login user (lab `allowed: listNodes system login user`).
  const loginUsers = config.login.users
    .map((user) => user.username)
    .filter((username) => !existingNames.includes(username));

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const addFacility = () => {
    if (!facility || !level) {
      setError(t("syslog.facilityLevelRequired"));
      return;
    }
    setError(null);
    setDraft({ ...draft, facilities: [...draft.facilities, { facility, level }] });
    setFacility("");
    setLevel("");
  };

  const setLevelOf = (target: string, next: string) =>
    setDraft({
      ...draft,
      facilities: draft.facilities.map((entry) => (entry.facility === target ? { ...entry, level: next } : entry)),
    });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = draft.name.trim();
    if (!validName(target)) {
      setError(t("targetModal.nameRequired"));
      return;
    }
    if (!loaded && existingNames.includes(target)) {
      setError(tc("alreadyConfigured", { name: target }));
      return;
    }
    // A facility and level picked but not yet added with "+" still count.
    if ((facility || level) && !(facility && level)) {
      setError(t("syslog.facilityLevelRequired"));
      return;
    }
    const picked: SyslogFacility[] = facility && level ? [{ facility, level }] : [];
    const chosen = [...draft.facilities, ...picked];
    // A new target needs a facility; an edit may remove the last one (the bare target stays).
    if (!loaded && chosen.length === 0) {
      setError(t("targetModal.facilityRequired"));
      return;
    }
    const bad = remote ? rangeIssue("rangeError", draft.port, portRange) : null;
    if (bad) {
      setError(tc("rangeError", { field: tc("port"), ...bad.params }));
      return;
    }
    setError(null);
    const after = { ...draft, name: target, facilities: chosen };
    setDraft(after);
    setFacility("");
    setLevel("");
    const saved = await run(
      () => systemSettingsService.saveSyslogTarget(kind, loaded, after),
      t("targetModal.saved", { name: target }),
      setError,
    );
    if (saved) onOpenChange(false);
  };

  const title = {
    remote: loaded ? t("targetModal.editHost") : t("targetModal.addHost"),
    file: loaded ? t("targetModal.editFile") : t("targetModal.addFile"),
    user: loaded ? t("targetModal.editUser") : t("targetModal.addUser"),
  }[kind];
  const nameLabel = { remote: t("syslog.host"), file: t("syslog.filename"), user: tc("username") }[kind];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[560px] max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4 py-2">
          <div className="grid grid-cols-3 gap-3">
            <div className={remote ? "col-span-2 space-y-2" : "col-span-3 space-y-2"}>
              <Label htmlFor="syslog-target-name">{nameLabel}</Label>
              {kind === "user" ? (
                <NamedListSelect
                  id="syslog-target-name"
                  value={draft.name}
                  names={loginUsers}
                  disabled={!!loaded}
                  onValueChange={(username) => setDraft({ ...draft, name: username })}
                />
              ) : (
                <Input
                  id="syslog-target-name"
                  value={draft.name}
                  disabled={!!loaded}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="font-mono"
                />
              )}
            </div>
            {remote && (
              <div className="space-y-2">
                <Label htmlFor="syslog-target-port">{tc("port")}</Label>
                <Input
                  id="syslog-target-port"
                  inputMode="numeric"
                  value={draft.port}
                  placeholder={tc("rangePlaceholder", { ...portRange })}
                  onChange={(e) => setDraft({ ...draft, port: e.target.value })}
                />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label>{t("syslog.facilities")}</Label>
            <div className="space-y-2 rounded-md border bg-muted/30 p-2">
              {draft.facilities.length === 0 && (
                <span className="text-xs text-muted-foreground">{t("targetModal.noFacilities")}</span>
              )}
              {draft.facilities.map((entry) => (
                <div key={entry.facility} className="flex items-center gap-2">
                  <Badge variant="secondary" className="font-mono">{entry.facility}</Badge>
                  <Select value={entry.level} onValueChange={(next) => setLevelOf(entry.facility, next)}>
                    <SelectTrigger className="w-36" aria-label={t("syslog.levelOf", { facility: entry.facility })}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {levels.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={tc("removeValue", { value: entry.facility })}
                    onClick={() =>
                      setDraft({ ...draft, facilities: draft.facilities.filter((chosen) => chosen.facility !== entry.facility) })
                    }
                  >
                    <X className="h-3 w-3" />
                  </Button>
                </div>
              ))}
            </div>

            {free.length > 0 && (
              <div className="flex gap-2 items-end">
                <div className="flex-1 space-y-1">
                  <Label htmlFor="syslog-target-facility" className="text-xs text-muted-foreground">{t("facility")}</Label>
                  <Select value={facility} onValueChange={setFacility}>
                    <SelectTrigger id="syslog-target-facility"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {free.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex-1 space-y-1">
                  <Label htmlFor="syslog-target-level" className="text-xs text-muted-foreground">{t("level")}</Label>
                  <Select value={level} onValueChange={setLevel}>
                    <SelectTrigger id="syslog-target-level"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {levels.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <Button type="button" variant="outline" size="sm" aria-label={t("syslog.addFacility")} onClick={addFacility}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>

          {remote && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="syslog-target-tz"
                  checked={draft.includeTimezone}
                  onCheckedChange={(value) => setDraft({ ...draft, includeTimezone: value === true })}
                />
                <Label htmlFor="syslog-target-tz" className="text-sm font-normal">{t("includeTimezone")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="syslog-target-octet"
                  checked={draft.octetCounted}
                  onCheckedChange={(value) => setDraft({ ...draft, octetCounted: value === true })}
                />
                <Label htmlFor="syslog-target-octet" className="text-sm font-normal">{t("octetCounted")}</Label>
              </div>
            </div>
          )}

          <FormErrorLine message={error} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("saving") : tc("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
