"use client";

import { useTranslations } from "next-intl";
import {
  systemSettingsService,
  type SystemConfig,
  type SystemCapabilities,
} from "@/lib/api/system-settings";
import { ipOps, ipValues, ipv6Ops, ipv6Values } from "@/lib/api/system-save-ops";
import { EditableCard, FlagField, ListField, TextField, useCardDraft } from "./EditableCard";
import { EntryListCard } from "./EntryListCard";
import { firstRangeProblem } from "@/lib/validators/number-range";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => Promise<void>;
}

export function IpSettingsPanel({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemAdvanced");
  const tc = useTranslations("common");
  const canEdit = !isReadOnly;
  const { values } = capabilities;
  const importTableRange = capabilities.ranges.ip_import_table;

  const ip = useCardDraft({
    loaded: ipValues(config),
    opsOf: ipOps,
    save: (before, after) => systemSettingsService.saveIpSettings(before, after),
    check: (draft) => {
      const bad = firstRangeProblem(
        { tcpMssBase: draft.tcpMssBase, tcpMssFloor: draft.tcpMssFloor },
        { tcpMssBase: capabilities.ranges.ip_tcp_mss_base, tcpMssFloor: capabilities.ranges.ip_tcp_mss_floor },
      );
      if (!bad) return null;
      const labels = { tcpMssBase: t("ip.tcpMssBase"), tcpMssFloor: t("ip.tcpMssFloor") };
      return tc("rangeError", { field: labels[bad.field], ...bad.range });
    },
    savedToast: t("ip.ipSaved"),
    onRefresh,
  });
  const ipv6 = useCardDraft({
    loaded: ipv6Values(config),
    opsOf: ipv6Ops,
    save: (before, after) => systemSettingsService.saveIpv6Settings(before, after),
    check: () => null,
    savedToast: t("ip.ipv6Saved"),
    onRefresh,
  });

  const ipFlags = [
    { key: "disableForwarding", label: t("ip.disableForwarding") },
    { key: "multipathIgnoreUnreachable", label: t("ip.multipathIgnoreUnreachable") },
    { key: "multipathLayer4Hashing", label: t("ip.multipathLayer4Hashing") },
    { key: "nhtNoResolveViaDefault", label: t("ip.nhtNoResolveViaDefault") },
  ] as const;
  const ipv6Flags = [
    { key: "disableForwarding", label: t("ip.disableForwarding") },
    { key: "multipathLayer4Hashing", label: t("ip.multipathLayer4Hashing") },
    { key: "nhtNoResolveViaDefault", label: t("ip.nhtNoResolveViaDefault") },
    { key: "strictDad", label: t("ip.strictDad") },
  ] as const;

  return (
    <div className="space-y-6">
      <EditableCard title={t("ip.ipv4Title")} card={ip} canEdit={canEdit}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ListField
            id="ip-arp-table-size"
            label={t("ip.arpNdpTableSize")}
            value={ip.shown.arpTableSize}
            names={values.table_sizes}
            editing={ip.editing}
            onChange={(arpTableSize) => ip.update({ arpTableSize })}
          />
          <ListField
            id="ip-tcp-mss-probing"
            label={t("ip.tcpMssProbing")}
            value={ip.shown.tcpMssProbing}
            names={values.tcp_mss_probing}
            editing={ip.editing}
            onChange={(tcpMssProbing) => ip.update({ tcpMssProbing })}
          />
          <TextField
            id="ip-tcp-mss-base"
            label={t("ip.tcpMssBase")}
            value={ip.shown.tcpMssBase}
            editing={ip.editing}
            bounds={capabilities.ranges.ip_tcp_mss_base}
            onChange={(tcpMssBase) => ip.update({ tcpMssBase })}
          />
          <TextField
            id="ip-tcp-mss-floor"
            label={t("ip.tcpMssFloor")}
            value={ip.shown.tcpMssFloor}
            editing={ip.editing}
            bounds={capabilities.ranges.ip_tcp_mss_floor}
            onChange={(tcpMssFloor) => ip.update({ tcpMssFloor })}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-8">
          {ipFlags.map(({ key, label }) => (
            <FlagField
              key={key}
              id={`ip-${key}`}
              label={label}
              checked={ip.shown[key]}
              editing={ip.editing}
              onChange={(checked) => ip.update({ [key]: checked })}
            />
          ))}
        </div>
      </EditableCard>

      <EntryListCard
        id="ip-import-table"
        title={t("ip.importTables")}
        emptyText={t("ip.noImportTables")}
        nameLabel={t("ip.table")}
        entries={(config.ip?.import_tables ?? []).map((table) => ({ name: table, value: "" }))}
        canEdit={canEdit}
        nameField={{ kind: "text", numeric: true, placeholder: tc("rangePlaceholder", { ...importTableRange }) }}
        checkAdd={(table) => {
          const bad = firstRangeProblem({ table }, { table: importTableRange });
          return bad ? tc("rangeError", { field: t("ip.table"), ...bad.range }) : null;
        }}
        onAdd={(table) => systemSettingsService.addIpImportTable(table)}
        onRemove={(table) => systemSettingsService.deleteIpImportTable(table)}
        removeTitle={t("ip.removeImportTableTitle")}
        removeDescription={(table) => t("ip.removeImportTableConfirm", { table })}
        savedToast={t("ip.importTableAdded")}
        removedToast={t("ip.importTableRemoved")}
        onChanged={onRefresh}
      />

      <EditableCard title={t("ip.ipv6Title")} card={ipv6} canEdit={canEdit}>
        <div className="max-w-xs">
          <ListField
            id="ipv6-neighbor-table-size"
            label={t("ip.neighborTableSize")}
            value={ipv6.shown.neighborTableSize}
            names={values.table_sizes}
            editing={ipv6.editing}
            onChange={(neighborTableSize) => ipv6.update({ neighborTableSize })}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-8">
          {ipv6Flags.map(({ key, label }) => (
            <FlagField
              key={key}
              id={`ipv6-${key}`}
              label={label}
              checked={ipv6.shown[key]}
              editing={ipv6.editing}
              onChange={(checked) => ipv6.update({ [key]: checked })}
            />
          ))}
        </div>
      </EditableCard>
    </div>
  );
}
