"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Edit2, Plus, Trash2 } from "lucide-react";
import {
  systemSettingsService,
  syslogFacilityBatch,
  syslogFacilityRemoveBatch,
  syslogSettingsBatch,
  syslogSettingsDraft,
  syslogTargetDeleteBatch,
  type SyslogFacility,
  type SyslogFacilityTarget,
  type SyslogTargetKind,
  type SystemBatch,
  type SystemConfig,
  type SystemCapabilities,
} from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { useToast } from "@/hooks/useToast";
import { SyslogRemoteModal } from "./SyslogRemoteModal";
import { beginSave } from "@/lib/pending-signal";
import { failedSaveMessage } from "./save-results";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import { SYSLOG_MARKER_INTERVAL_RANGE } from "./log-flow-form";
import { inRange } from "./settings-ranges";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => void;
}

type Removal = { kind: SyslogFacilityTarget | SyslogTargetKind; name: string };

interface FacilityCardProps {
  idPrefix: string;
  title: string;
  description: string;
  empty: string;
  entries: SyslogFacility[];
  facilities: string[];
  levels: string[];
  isReadOnly: boolean;
  busy: boolean;
  onSet: (facility: string, level: string, fail: (message: string) => void) => Promise<boolean>;
  onRemove: (facility: string) => void;
}

/** Local or console facilities: add one, change a level, remove one. */
function FacilityCard({
  idPrefix,
  title,
  description,
  empty,
  entries,
  facilities,
  levels,
  isReadOnly,
  busy,
  onSet,
  onRemove,
}: FacilityCardProps) {
  const t = useTranslations("systemSyslog");
  const tc = useTranslations("common");
  const free = facilities.filter((facility) => !entries.some((entry) => entry.facility === facility));
  const [adding, setAdding] = useState(false);
  const [facility, setFacility] = useState("");
  const [level, setLevel] = useState("");
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    if (!facility || !level) {
      setError(t("syslog.facilityLevelRequired"));
      return;
    }
    setError(null);
    if (await onSet(facility, level, setError)) setAdding(false);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          {!isReadOnly && !adding && free.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setFacility("");
                setLevel("");
                setError(null);
                setAdding(true);
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              {t("syslog.addFacility")}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {adding && (
          <div className="rounded-lg border p-4 space-y-3 bg-muted/30">
            <FormErrorLine message={error} />
            <div className="flex gap-3 items-end">
              <div className="flex-1 space-y-1">
                <Label htmlFor={`${idPrefix}-facility`} className="text-xs text-muted-foreground">{t("facility")}</Label>
                <Select value={facility} onValueChange={setFacility}>
                  <SelectTrigger id={`${idPrefix}-facility`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {free.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex-1 space-y-1">
                <Label htmlFor={`${idPrefix}-level`} className="text-xs text-muted-foreground">{t("level")}</Label>
                <Select value={level} onValueChange={setLevel}>
                  <SelectTrigger id={`${idPrefix}-level`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {levels.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <Button size="sm" onClick={add} disabled={busy}>
                {busy ? tc("saving") : tc("add")}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => { setAdding(false); setError(null); }}>
                {tc("cancel")}
              </Button>
            </div>
          </div>
        )}
        {!adding && <FormErrorLine message={error} />}
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("facility")}</TableHead>
                <TableHead>{t("level")}</TableHead>
                {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow key={entry.facility}>
                  <TableCell className="font-mono">{entry.facility}</TableCell>
                  <TableCell className="w-48">
                    {isReadOnly ? (
                      <span className="font-mono">{entry.level}</span>
                    ) : (
                      <Select
                        value={entry.level}
                        disabled={busy}
                        onValueChange={(next) => {
                          setError(null);
                          void onSet(entry.facility, next, setError);
                        }}
                      >
                        <SelectTrigger aria-label={t("syslog.levelOf", { facility: entry.facility })}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {levels.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                  </TableCell>
                  {!isReadOnly && (
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        aria-label={tc("removeValue", { value: entry.facility })}
                        className="text-destructive hover:text-destructive"
                        onClick={() => onRemove(entry.facility)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

interface TargetRow {
  name: string;
  facilities: SyslogFacility[];
  port?: number | null;
  includeTimezone?: boolean;
  octetCounted?: boolean;
}

interface TargetCardProps {
  kind: SyslogTargetKind;
  title: string;
  description: string;
  addLabel: string;
  nameLabel: string;
  empty: string;
  rows: TargetRow[];
  showFormat: boolean;
  isReadOnly: boolean;
  busy: boolean;
  onEdit: (name: string | null) => void;
  onRemove: (name: string) => void;
}

/** Remote hosts, and the 1.4 file and user targets. */
function TargetCard({
  kind,
  title,
  description,
  addLabel,
  nameLabel,
  empty,
  rows,
  showFormat,
  isReadOnly,
  busy,
  onEdit,
  onRemove,
}: TargetCardProps) {
  const t = useTranslations("systemSyslog");
  const tc = useTranslations("common");
  const remote = kind === "remote";
  const columns = 2 + (remote ? 1 : 0) + (remote && showFormat ? 1 : 0) + (isReadOnly ? 0 : 1);
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          {!isReadOnly && (
            <Button size="sm" disabled={busy} onClick={() => onEdit(null)}>
              <Plus className="h-4 w-4 mr-2" />
              {addLabel}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{nameLabel}</TableHead>
              {remote && <TableHead>{tc("port")}</TableHead>}
              <TableHead>{t("syslog.facilities")}</TableHead>
              {remote && showFormat && <TableHead>{t("syslog.format")}</TableHead>}
              {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns} className="text-center text-muted-foreground py-6">
                  {empty}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.name}>
                  <TableCell className="font-mono">{row.name}</TableCell>
                  {remote && (
                    <TableCell>{row.port ?? <span className="text-muted-foreground">{tc("default")}</span>}</TableCell>
                  )}
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {row.facilities.map((entry) => (
                        <Badge key={entry.facility} variant="outline" className="text-xs font-mono">
                          {entry.facility}/{entry.level}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  {remote && showFormat && (
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {row.includeTimezone && <Badge variant="outline" className="text-xs">{tc("timezone")}</Badge>}
                        {row.octetCounted && <Badge variant="outline" className="text-xs">{t("syslog.octetCountedBadge")}</Badge>}
                        {!row.includeTimezone && !row.octetCounted && (
                          <span className="text-xs text-muted-foreground">{tc("default")}</span>
                        )}
                      </div>
                    </TableCell>
                  )}
                  {!isReadOnly && (
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        aria-label={tc("edit")}
                        onClick={() => onEdit(row.name)}
                      >
                        <Edit2 className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        aria-label={tc("removeValue", { value: row.name })}
                        className="text-destructive hover:text-destructive"
                        onClick={() => onRemove(row.name)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export function SyslogPanel({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemSyslog");
  const tc = useTranslations("common");
  const { toast } = useToast();
  const {
    facilities,
    levels,
    local_target,
    remote_target,
    supports_console,
    supports_file,
    supports_user,
    supports_marker_disable,
    supports_remote_format,
  } = capabilities.syslog;

  const [busy, setBusy] = useState(false);

  // Target modal: which kind, which entry (null adds one), and a key so each open starts fresh.
  const [editKind, setEditKind] = useState<SyslogTargetKind>("remote");
  const [editName, setEditName] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editKey, setEditKey] = useState(0);

  // Remove confirm.
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [removalOpen, setRemovalOpen] = useState(false);
  const [removalError, setRemovalError] = useState<string | null>(null);

  // General settings (preserve FQDN and marker), saved together.
  const loadedSettings = syslogSettingsDraft(config);
  const [editingSettings, setEditingSettings] = useState(false);
  const [settings, setSettings] = useState(loadedSettings);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const save = async (batches: SystemBatch[], done: string, fail: (message: string) => void) => {
    const staged = beginSave();
    setBusy(true);
    try {
      const failed = failedSaveMessage(await systemSettingsService.applyBatches(batches), tc("saveFailed"));
      if (failed) {
        fail(failed);
        return false;
      }
      if (staged()) toast.staged(done);
      onRefresh();
      return true;
    } catch (err) {
      fail(thrownMessage(err, tc("unexpectedError")));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const setFacility = (target: SyslogFacilityTarget) =>
    (facility: string, level: string, fail: (message: string) => void) =>
      save([syslogFacilityBatch(target, facility, level)], t("syslog.facilitySet", { facility }), fail);

  const openTarget = (kind: SyslogTargetKind, name: string | null) => {
    setEditKind(kind);
    setEditName(name);
    setEditKey((key) => key + 1);
    setEditOpen(true);
  };

  const askRemove = (kind: Removal["kind"], name: string) => {
    setRemoval({ kind, name });
    setRemovalError(null);
    setRemovalOpen(true);
  };

  const confirmRemove = async () => {
    if (!removal) return;
    const batch =
      removal.kind === "local" || removal.kind === "console"
        ? syslogFacilityRemoveBatch(removal.kind, removal.name, config)
        : syslogTargetDeleteBatch(removal.kind, removal.name);
    if (await save([batch], t("syslog.removed", { name: removal.name }), setRemovalError)) setRemovalOpen(false);
  };

  const saveSettings = async () => {
    if (settings.markerInterval.trim() && !inRange(settings.markerInterval, SYSLOG_MARKER_INTERVAL_RANGE)) {
      setSettingsError(tc("rangeError", { field: t("syslog.markerInterval"), ...SYSLOG_MARKER_INTERVAL_RANGE }));
      return;
    }
    setSettingsError(null);
    const batch = syslogSettingsBatch(loadedSettings, settings, supports_marker_disable);
    if (await save([batch], t("syslog.settingsSaved"), setSettingsError)) setEditingSettings(false);
  };

  const remoteRows: TargetRow[] = config.syslog.remote_hosts.map((host) => ({
    name: host.host,
    facilities: host.facilities,
    port: host.port,
    includeTimezone: host.format_include_timezone,
    octetCounted: host.format_octet_counted,
  }));
  const fileRows: TargetRow[] = config.syslog.files.map((file) => ({ name: file.filename, facilities: file.facilities }));
  const userRows: TargetRow[] = config.syslog.users.map((user) => ({ name: user.username, facilities: user.facilities }));
  const existingNames = { remote: remoteRows, file: fileRows, user: userRows }[editKind].map((row) => row.name);

  return (
    <div className="space-y-6">
      <FacilityCard
        idPrefix="syslog-local"
        title={t("syslog.localTitle")}
        description={t("syslog.localDescription", { target: local_target })}
        empty={t("syslog.noLocal")}
        entries={config.syslog.local_facilities}
        facilities={facilities}
        levels={levels}
        isReadOnly={isReadOnly}
        busy={busy}
        onSet={setFacility("local")}
        onRemove={(name) => askRemove("local", name)}
      />

      <TargetCard
        kind="remote"
        title={t("syslog.remoteTitle")}
        description={t("syslog.remoteDescription", { target: remote_target })}
        addLabel={t("syslog.addHost")}
        nameLabel={t("syslog.host")}
        empty={t("syslog.noRemote")}
        rows={remoteRows}
        showFormat={supports_remote_format}
        isReadOnly={isReadOnly}
        busy={busy}
        onEdit={(name) => openTarget("remote", name)}
        onRemove={(name) => askRemove("remote", name)}
      />

      {supports_console && (
        <FacilityCard
          idPrefix="syslog-console"
          title={t("syslog.consoleTitle")}
          description={t("syslog.consoleDescription")}
          empty={t("syslog.noConsole")}
          entries={config.syslog.console_facilities}
          facilities={facilities}
          levels={levels}
          isReadOnly={isReadOnly}
          busy={busy}
          onSet={setFacility("console")}
          onRemove={(name) => askRemove("console", name)}
        />
      )}

      {supports_file && (
        <TargetCard
          kind="file"
          title={t("syslog.fileTitle")}
          description={t("syslog.fileDescription")}
          addLabel={t("syslog.addFile")}
          nameLabel={t("syslog.filename")}
          empty={t("syslog.noFiles")}
          rows={fileRows}
          showFormat={false}
          isReadOnly={isReadOnly}
          busy={busy}
          onEdit={(name) => openTarget("file", name)}
          onRemove={(name) => askRemove("file", name)}
        />
      )}

      {supports_user && (
        <TargetCard
          kind="user"
          title={t("syslog.userTitle")}
          description={t("syslog.userDescription")}
          addLabel={tc("addUser")}
          nameLabel={tc("username")}
          empty={t("syslog.noUsers")}
          rows={userRows}
          showFormat={false}
          isReadOnly={isReadOnly}
          busy={busy}
          onEdit={(name) => openTarget("user", name)}
          onRemove={(name) => askRemove("user", name)}
        />
      )}

      {/* Preserve FQDN and marker */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("syslog.settingsTitle")}</CardTitle>
            </div>
            {!isReadOnly && (
              editingSettings ? (
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => { setEditingSettings(false); setSettingsError(null); }}
                  >
                    {tc("cancel")}
                  </Button>
                  <Button size="sm" onClick={saveSettings} disabled={busy}>{busy ? tc("saving") : tc("save")}</Button>
                </div>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setSettings(loadedSettings);
                    setSettingsError(null);
                    setEditingSettings(true);
                  }}
                >
                  <Edit2 className="h-4 w-4 mr-2" />{tc("edit")}
                </Button>
              )
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormErrorLine message={settingsError} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="flex items-center gap-2">
              <Checkbox
                id="syslog-preserve-fqdn"
                checked={editingSettings ? settings.preserveFqdn : loadedSettings.preserveFqdn}
                disabled={!editingSettings}
                onCheckedChange={(value) => setSettings({ ...settings, preserveFqdn: value === true })}
              />
              <Label htmlFor="syslog-preserve-fqdn">{t("syslog.preserveFqdn")}</Label>
            </div>
            <div className="space-y-2">
              <Label htmlFor="syslog-marker-interval">{t("syslog.markerInterval")}</Label>
              {editingSettings ? (
                <Input
                  id="syslog-marker-interval"
                  inputMode="numeric"
                  value={settings.markerInterval}
                  onChange={(e) => setSettings({ ...settings, markerInterval: e.target.value })}
                  className="max-w-xs"
                />
              ) : (
                <p id="syslog-marker-interval" className="text-sm font-medium">
                  {loadedSettings.markerInterval
                    ? t("syslog.secondsValue", { value: loadedSettings.markerInterval })
                    : <span className="text-muted-foreground">{tc("notConfigured")}</span>}
                </p>
              )}
            </div>
            {supports_marker_disable && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="syslog-marker-disable"
                  checked={editingSettings ? settings.markerDisabled : loadedSettings.markerDisabled}
                  disabled={!editingSettings}
                  onCheckedChange={(value) => setSettings({ ...settings, markerDisabled: value === true })}
                />
                <Label htmlFor="syslog-marker-disable">{t("syslog.disableMarker")}</Label>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <SyslogRemoteModal
        key={editKey}
        open={editOpen}
        onOpenChange={setEditOpen}
        kind={editKind}
        name={editName}
        config={config}
        existingNames={existingNames}
        facilities={facilities}
        levels={levels}
        supportsFormat={supports_remote_format}
        saving={busy}
        save={save}
      />

      <SettingsConfirmDialog
        open={removalOpen}
        title={t("syslog.removeTitle")}
        description={t.rich("syslog.removeConfirm", { name: removal?.name ?? "", strong: (chunks) => <strong>{chunks}</strong> })}
        actionLabel={tc("apply")}
        busyLabel={tc("removing")}
        busy={busy}
        error={removalError}
        onCancel={() => setRemovalOpen(false)}
        onConfirm={() => void confirmRemove()}
      />
    </div>
  );
}
