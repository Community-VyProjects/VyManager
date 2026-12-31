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
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { Edit2, Plus, Trash2 } from "lucide-react";
import {
  systemSettingsService,
  type SyslogFacility,
  type SyslogRemoteTls,
  type SystemConfig,
  type SystemCapabilities,
  type VyOSResponse,
} from "@/lib/api/system-settings";
import {
  syslogSettingsOps,
  syslogSettingsValues,
  type SyslogFacilityTarget,
  type SyslogTargetKind,
} from "@/lib/api/system-save-ops";
import { SyslogRemoteModal } from "./SyslogRemoteModal";
import { EditableCard, FlagField, TextField, VrfField, useCardDraft, useSettingsSave, type SettingsRun } from "./EditableCard";
import { changedNumberIssue } from "@/lib/save-issue";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => Promise<void>;
}

type RemovalKind = SyslogFacilityTarget | SyslogTargetKind;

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
  protocol?: string | null;
  sourceAddress?: string | null;
  vrf?: string | null;
  tls?: SyslogRemoteTls | null;
  includeTimezone?: boolean;
  octetCounted?: boolean;
  archiveFile?: number | null;
  archiveSize?: number | null;
}

interface TargetCardProps {
  kind: SyslogTargetKind;
  title: string;
  description?: string;
  addLabel: string;
  nameLabel: string;
  empty: string;
  rows: TargetRow[];
  /** Remote hosts have a VRF of their own (1.5). */
  vrfColumn?: boolean;
  /** Remote hosts have TLS (1.5). */
  tlsColumn?: boolean;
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
  vrfColumn = false,
  tlsColumn = false,
  isReadOnly,
  busy,
  onEdit,
  onRemove,
}: TargetCardProps) {
  const t = useTranslations("systemSyslog");
  const tc = useTranslations("common");
  const remote = kind === "remote";
  const file = kind === "file";
  const columns = 2 + (remote ? 4 : 0) + (vrfColumn ? 1 : 0) + (tlsColumn ? 1 : 0) + (file ? 2 : 0) + (isReadOnly ? 0 : 1);
  const orDefault = (value: string | number | null | undefined) =>
    value ?? <span className="text-muted-foreground">{tc("default")}</span>;
  /** Each TLS leaf with its label: the auth mode always, the others when set. */
  const tlsLines = (tls: SyslogRemoteTls) => (
    <dl className="space-y-0.5">
      {([
        [t("tlsAuthMode"), tls.auth_mode ?? tc("default")],
        [t("tlsCaCertificate"), tls.ca_certificate],
        [t("tlsCertificate"), tls.certificate],
        [t("tlsPermittedPeers"), tls.permitted_peers.join(", ")],
      ] as const).map(
        ([label, value]) =>
          value && (
            <div key={label} className="flex gap-1">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-mono break-all">{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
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
              {remote && <TableHead>{t("protocol")}</TableHead>}
              {remote && <TableHead>{tc("sourceAddress")}</TableHead>}
              {vrfColumn && <TableHead>{tc("vrf")}</TableHead>}
              {tlsColumn && <TableHead>{t("tls")}</TableHead>}
              <TableHead>{t("syslog.facilities")}</TableHead>
              {remote && <TableHead>{t("syslog.format")}</TableHead>}
              {file && <TableHead>{t("archiveFile")}</TableHead>}
              {file && <TableHead>{t("archiveSize")}</TableHead>}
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
                  {remote && <TableCell>{orDefault(row.port)}</TableCell>}
                  {remote && <TableCell>{orDefault(row.protocol)}</TableCell>}
                  {remote && (
                    <TableCell className="font-mono">
                      {row.sourceAddress ?? <span className="font-sans text-muted-foreground">{tc("notSet")}</span>}
                    </TableCell>
                  )}
                  {vrfColumn && <TableCell className="font-mono">{orDefault(row.vrf)}</TableCell>}
                  {tlsColumn && (
                    <TableCell className="text-xs">
                      {row.tls ? tlsLines(row.tls) : <span className="text-muted-foreground">{tc("disabled")}</span>}
                    </TableCell>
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
                  {remote && (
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
                  {file && <TableCell>{orDefault(row.archiveFile)}</TableCell>}
                  {file && <TableCell>{orDefault(row.archiveSize)}</TableCell>}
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
  const { facilities, levels, local_target, remote_target } = capabilities.syslog;
  const { versioned_nodes: nodes } = capabilities;
  const fileNode = nodes["syslog file"] === true;
  const userNode = nodes["syslog user"] === true;
  const vrfNode = nodes["syslog vrf"] === true;
  const remoteVrfNode = nodes["syslog remote vrf"] === true;
  const remoteTlsNode = nodes["syslog remote tls"] === true;
  const markerDisableNode = nodes["syslog marker disable"] === true;
  const markerIntervalRange = capabilities.ranges.syslog_marker_interval;

  const { busy, run, confirmRun } = useSettingsSave(onRefresh);

  // Target modal: which kind, which entry (null adds one), and a key so each open starts fresh.
  const [editKind, setEditKind] = useState<SyslogTargetKind>("remote");
  const [editName, setEditName] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editKey, setEditKey] = useState(0);

  // Remove confirm; the subject outlives close so the text does not flip during the animation.
  const [removal, setRemoval] = useState<{ kind: RemovalKind; name: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // General settings (preserve FQDN, marker and the 1.4 VRF), saved together.
  const loadedSettings = syslogSettingsValues(config);
  const settings = useCardDraft({
    loaded: loadedSettings,
    opsOf: (before, after) => syslogSettingsOps(before, after, markerDisableNode),
    save: (before, after) => systemSettingsService.saveSyslogSettings(before, after, markerDisableNode),
    check: (draft) => {
      const bad = changedNumberIssue(loadedSettings, draft, { markerInterval: markerIntervalRange });
      return bad ? tc("rangeError", { field: t("syslog.markerInterval"), ...bad.params }) : null;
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

  const askRemove = (kind: RemovalKind, name: string) => {
    setRemoval({ kind, name });
    setConfirmOpen(true);
  };

  // Built on every render, so Apply removes against the config shown now (a facility removal reads
  // whether it is the target's last one).
  const confirm: PageConfirmAction | null = removal && {
    title: t("syslog.removeTitle"),
    description: t.rich("syslog.removeConfirm", { name: removal.name, strong: (chunks) => <strong>{chunks}</strong> }),
    confirmLabel: tc("apply"),
    failedMessage: tc("deleteFailed"),
    destructive: true,
    run: () => {
      const { kind, name } = removal;
      const send = () =>
        kind === "local" || kind === "console"
          ? systemSettingsService.removeSyslogFacility(kind, name, config)
          : systemSettingsService.deleteSyslogTarget(kind, name);
      return confirmRun(send, t("syslog.removed", { name }), tc("deleteFailed"));
    },
  };

  const remoteRows: TargetRow[] = config.syslog.remote_hosts.map((host) => ({
    name: host.host,
    facilities: host.facilities,
    port: host.port,
    protocol: host.protocol,
    sourceAddress: host.source_address,
    vrf: host.vrf,
    tls: host.tls,
    includeTimezone: host.format_include_timezone,
    octetCounted: host.format_octet_counted,
  }));
  const fileRows: TargetRow[] = config.syslog.files.map((file) => ({
    name: file.filename,
    facilities: file.facilities,
    archiveFile: file.archive_file,
    archiveSize: file.archive_size,
  }));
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
        vrfColumn={remoteVrfNode}
        tlsColumn={remoteTlsNode}
        isReadOnly={isReadOnly}
        busy={busy}
        onEdit={(name) => openTarget("remote", name)}
        onRemove={(name) => askRemove("remote", name)}
      />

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

      {fileNode && (
        <TargetCard
          kind="file"
          title={t("syslog.fileTitle")}
          addLabel={t("syslog.addFile")}
          nameLabel={t("syslog.filename")}
          empty={t("syslog.noFiles")}
          rows={fileRows}
          isReadOnly={isReadOnly}
          busy={busy}
          onEdit={(name) => openTarget("file", name)}
          onRemove={(name) => askRemove("file", name)}
        />
      )}

      {userNode && (
        <TargetCard
          kind="user"
          title={t("syslog.userTitle")}
          addLabel={tc("addUser")}
          nameLabel={tc("username")}
          empty={t("syslog.noUsers")}
          rows={userRows}
          isReadOnly={isReadOnly}
          busy={busy}
          onEdit={(name) => openTarget("user", name)}
          onRemove={(name) => askRemove("user", name)}
        />
      )}

      {/* Preserve FQDN, marker and the 1.4 VRF */}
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
            bounds={markerIntervalRange}
            onChange={(markerInterval) => settings.update({ markerInterval })}
          />
          {markerDisableNode && (
            <FlagField
              id="syslog-marker-disable"
              label={t("syslog.disableMarker")}
              checked={settings.shown.markerDisabled}
              editing={settings.editing}
              onChange={(markerDisabled) => settings.update({ markerDisabled })}
            />
          )}
          {vrfNode && (
            <VrfField
              id="syslog-vrf"
              label={tc("vrf")}
              value={settings.shown.vrf}
              editing={settings.editing}
              onChange={(vrf) => settings.update({ vrf })}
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
        capabilities={capabilities}
        saving={busy}
        run={run}
      />

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </div>
  );
}
