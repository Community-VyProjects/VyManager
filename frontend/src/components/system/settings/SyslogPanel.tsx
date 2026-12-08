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
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Edit2, Plus, Trash2 } from "lucide-react";
import {
  systemSettingsService,
  syslogSettingsOps,
  syslogSettingsValues,
  type SyslogFacility,
  type SyslogFacilityTarget,
  type SyslogTargetKind,
  type SystemConfig,
  type SystemCapabilities,
  type VyOSResponse,
} from "@/lib/api/system-settings";
import { SyslogRemoteModal } from "./SyslogRemoteModal";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import { EditableCard, FlagField, TextField, useCardDraft, useSettingsSave, type SettingsRun } from "./EditableCard";
import { SYSLOG_MARKER_INTERVAL_RANGE } from "./log-flow-form";
import { rangeProblem } from "./settings-ranges";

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
  description?: string;
  empty: string;
  target: SyslogFacilityTarget;
  entries: SyslogFacility[];
  facilities: string[];
  levels: string[];
  isReadOnly: boolean;
  busy: boolean;
  run: SettingsRun;
  onRemove: (facility: string) => void;
}

/** Local or console facilities: add one, change a level, remove one. */
function FacilityCard({
  idPrefix,
  title,
  description,
  empty,
  target,
  entries,
  facilities,
  levels,
  isReadOnly,
  busy,
  run,
  onRemove,
}: FacilityCardProps) {
  const t = useTranslations("systemSyslog");
  const tc = useTranslations("common");
  const free = facilities.filter((facility) => !entries.some((entry) => entry.facility === facility));
  const [adding, setAdding] = useState(false);
  const [facility, setFacility] = useState("");
  const [level, setLevel] = useState("");
  const [error, setError] = useState<string | null>(null);

  const send = (name: string, next: string): Promise<VyOSResponse> =>
    systemSettingsService.setSyslogFacility(target, name, next);

  const add = async () => {
    if (!facility || !level) {
      setError(t("syslog.facilityLevelRequired"));
      return;
    }
    setError(null);
    if (await run(() => send(facility, level), t("syslog.facilitySet", { facility }), setError)) setAdding(false);
  };

  /** A level changed in the table: a refusal names the facility it was for. */
  const changeLevel = (name: string, next: string) => {
    setError(null);
    void run(() => send(name, next), t("syslog.facilitySet", { facility: name }), (message) =>
      setError(tc("rowError", { name, error: message })),
    );
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{title}</CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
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
                        onValueChange={(next) => changeLevel(entry.facility, next)}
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
  description?: string;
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
            {description && <CardDescription>{description}</CardDescription>}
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

  const { busy, run } = useSettingsSave(onRefresh);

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
  const settings = useCardDraft({
    loaded: syslogSettingsValues(config),
    opsOf: (before, after) => syslogSettingsOps(before, after, supports_marker_disable),
    save: (before, after) => systemSettingsService.saveSyslogSettings(before, after, supports_marker_disable),
    check: (draft) => {
      const range = rangeProblem([[t("syslog.markerInterval"), draft.markerInterval, SYSLOG_MARKER_INTERVAL_RANGE]]);
      return range ? tc("rangeError", { ...range }) : null;
    },
    savedToast: t("syslog.settingsSaved"),
    onRefresh,
  });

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
    const { kind, name } = removal;
    const send = () =>
      kind === "local" || kind === "console"
        ? systemSettingsService.removeSyslogFacility(kind, name, config)
        : systemSettingsService.deleteSyslogTarget(kind, name);
    if (await run(send, t("syslog.removed", { name }), setRemovalError, tc("deleteFailed"))) setRemovalOpen(false);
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
        target="local"
        entries={config.syslog.local_facilities}
        facilities={facilities}
        levels={levels}
        isReadOnly={isReadOnly}
        busy={busy}
        run={run}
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
          empty={t("syslog.noConsole")}
          target="console"
          entries={config.syslog.console_facilities}
          facilities={facilities}
          levels={levels}
          isReadOnly={isReadOnly}
          busy={busy}
          run={run}
          onRemove={(name) => askRemove("console", name)}
        />
      )}

      {supports_file && (
        <TargetCard
          kind="file"
          title={t("syslog.fileTitle")}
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
      <EditableCard title={t("syslog.settingsTitle")} card={settings} canEdit={!isReadOnly}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <FlagField
            id="syslog-preserve-fqdn"
            label={t("syslog.preserveFqdn")}
            checked={settings.shown.preserveFqdn}
            editing={settings.editing}
            onChange={(preserveFqdn) => settings.update({ preserveFqdn })}
          />
          <TextField
            id="syslog-marker-interval"
            label={t("syslog.markerInterval")}
            value={settings.shown.markerInterval}
            editing={settings.editing}
            bounds={SYSLOG_MARKER_INTERVAL_RANGE}
            onChange={(markerInterval) => settings.update({ markerInterval })}
          />
          {supports_marker_disable && (
            <FlagField
              id="syslog-marker-disable"
              label={t("syslog.disableMarker")}
              checked={settings.shown.markerDisabled}
              editing={settings.editing}
              onChange={(markerDisabled) => settings.update({ markerDisabled })}
            />
          )}
        </div>
      </EditableCard>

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
        run={run}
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
