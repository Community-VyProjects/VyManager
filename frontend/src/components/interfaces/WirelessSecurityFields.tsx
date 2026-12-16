"use client";

/** The Security tab of the wireless dialog: WPA with its RADIUS servers, or WEP, and the station address filter. */

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Plus, Trash2, X } from "lucide-react";
import type { WirelessCapabilities } from "@/lib/api/wireless";
import {
  NEW_RADIUS_SERVER,
  wirelessDefault,
  wirelessSupports,
  wirelessValues,
  type RadiusServerForm,
  type SecurityKind,
  type StationAddressForm,
  type WirelessDrafts,
  type WirelessForm,
  type WpaForm,
} from "@/lib/api/wireless-save-ops";
import { MASKED_SECRET } from "@/lib/api/authentication-save-ops";
import { CheckField, TextField } from "@/components/network/EthernetSubInterfaceFields";
import { SelectField, ValueChecks } from "./WirelessFieldControls";

/** The security kinds as the CLI names their nodes. */
const KINDS: SecurityKind[] = ["wpa", "wep"];
const KIND_LABELS = { wpa: "WPA", wep: "WEP" };
/** Shown in an empty key field of a server whose key the device holds. */
const STORED_KEY_DOTS = "••••••••";
const EXAMPLE_SERVER = "192.0.2.1";
const EXAMPLE_MAC = "00:11:22:33:44:55";

interface Props {
  form: WirelessForm;
  onChange: (patch: Partial<WirelessForm>) => void;
  capabilities: WirelessCapabilities | null;
  /** The RADIUS servers the device holds a key for. */
  storedServers: string[];
  /** How many WEP keys the device holds. */
  storedWepKeys: number;
  drafts: WirelessDrafts;
  onDraftsChange: (patch: Partial<WirelessDrafts>) => void;
  /** The label of an unset leaf whose device default is `value`. */
  defaultLabel: (value: string) => string;
  disabled: boolean;
}

export function WirelessSecurityFields({
  form,
  onChange,
  capabilities,
  storedServers,
  storedWepKeys,
  drafts,
  onDraftsChange,
  defaultLabel,
  disabled,
}: Props) {
  const t = useTranslations("wireless");
  const te = useTranslations("ethernet");
  const tc = useTranslations("common");
  const wpa = form.wpa;
  const setWpa = (patch: Partial<WpaForm>) => onChange({ wpa: { ...wpa, ...patch } });
  const setStation = (patch: Partial<StationAddressForm>) => onChange({ station: { ...form.station, ...patch } });
  const setServer = (index: number, patch: Partial<RadiusServerForm>) =>
    setWpa({ radius_servers: wpa.radius_servers.map((row, i) => (i === index ? { ...row, ...patch } : row)) });
  const ciphers = wirelessValues(capabilities, "wpa_cipher");
  const portDefault = wirelessDefault(capabilities, "radius_port");
  const wepLabel = t("security.wepKeys");
  // A key typed in this edit is a secret: its chip names its position, never its value.
  const wepKeyName = (index: number) => t("security.wepKey", { position: index + 1 });
  const acceptLabel = t("security.acceptMacs");
  const denyLabel = t("security.denyMacs");

  return (
    <div className="space-y-6">
      <SelectField
        id="wireless-security-kind"
        label={t("security.encryption")}
        value={form.security_kind}
        names={KINDS}
        labels={KIND_LABELS}
        onChange={(kind) => onChange({ security_kind: kind as SecurityKind })}
        noneLabel={tc("none")}
        disabled={disabled}
      />

      {form.security_kind === "wpa" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <SelectField
              id="wireless-wpa-mode"
              label={t("security.wpaMode")}
              value={wpa.mode}
              names={wirelessValues(capabilities, "wpa_mode")}
              onChange={(mode) => setWpa({ mode })}
              noneLabel={defaultLabel(wirelessDefault(capabilities, "wpa_mode"))}
              disabled={disabled}
            />
            <div className="space-y-2">
              <Label htmlFor="wireless-wpa-passphrase">{te("modal.passphrase")}</Label>
              <Input
                id="wireless-wpa-passphrase"
                type="password"
                autoComplete="new-password"
                value={wpa.passphrase}
                onFocus={(e) => {
                  // Typing or pasting over the mask replaces it.
                  if (e.target.value === MASKED_SECRET) e.target.select();
                }}
                onChange={(e) => setWpa({ passphrase: e.target.value })}
                disabled={disabled}
              />
            </div>
            {wirelessSupports(capabilities, "wpa_username") && (
              <div className="space-y-2">
                <Label htmlFor="wireless-wpa-username">{tc("username")}</Label>
                <Input
                  id="wireless-wpa-username"
                  value={wpa.username}
                  onChange={(e) => setWpa({ username: e.target.value })}
                  autoComplete="off"
                  disabled={disabled}
                />
              </div>
            )}
            <SelectField
              id="wireless-wpa-group-cipher"
              label={t("security.groupCipher")}
              value={wpa.group_cipher}
              names={ciphers}
              onChange={(group_cipher) => setWpa({ group_cipher })}
              noneLabel={tc("default")}
              disabled={disabled}
            />
            <SelectField
              id="wireless-wpa-group-mgmt-cipher"
              label={t("security.groupMgmtCipher")}
              value={wpa.group_mgmt_cipher}
              names={wirelessValues(capabilities, "wpa_group_mgmt_cipher")}
              onChange={(group_mgmt_cipher) => setWpa({ group_mgmt_cipher })}
              noneLabel={tc("default")}
              disabled={disabled}
            />
          </div>
          <ValueChecks
            id="wireless-wpa-cipher"
            label={t("security.ciphers")}
            values={ciphers}
            selected={wpa.cipher}
            onChange={(cipher) => setWpa({ cipher })}
            disabled={disabled}
          />

          <div role="group" aria-labelledby="wireless-radius-title" className="space-y-3">
            <h4 id="wireless-radius-title" className="text-sm font-medium text-foreground">
              {t("security.radiusServers")}
            </h4>
            <TextField
              id="wireless-radius-source-address"
              label={tc("sourceAddress")}
              value={wpa.radius_source_address}
              onChange={(radius_source_address) => setWpa({ radius_source_address })}
              placeholder={EXAMPLE_SERVER}
              disabled={disabled}
              mono
            />
            {wpa.radius_servers.map((row, index) => {
              const server = row.server.trim();
              const titleId = `wireless-radius-${index}-title`;
              return (
                <div key={index} role="group" aria-labelledby={titleId} className="space-y-3 rounded-md border p-3">
                  <div className="flex items-center justify-between">
                    <span id={titleId} className="text-sm font-medium">
                      {server
                        ? t("security.radiusServer", { server })
                        : t("security.radiusServerRow", { position: index + 1 })}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive"
                      onClick={() => setWpa({ radius_servers: wpa.radius_servers.filter((_, i) => i !== index) })}
                      aria-label={
                        server
                          ? t("security.removeRadiusServer", { server })
                          : t("security.removeRadiusServerRow", { position: index + 1 })
                      }
                      disabled={disabled}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-3 gap-4">
                    <TextField
                      id={`wireless-radius-${index}-server`}
                      label={tc("server")}
                      value={row.server}
                      onChange={(value) => setServer(index, { server: value })}
                      placeholder={EXAMPLE_SERVER}
                      disabled={disabled}
                      mono
                    />
                    <TextField
                      id={`wireless-radius-${index}-port`}
                      label={tc("port")}
                      value={row.port}
                      onChange={(port) => setServer(index, { port })}
                      range={capabilities?.ranges.radius_port}
                      placeholder={portDefault ? defaultLabel(portDefault) : undefined}
                      disabled={disabled}
                    />
                    <div className="space-y-2">
                      <Label htmlFor={`wireless-radius-${index}-key`}>{t("security.sharedSecret")}</Label>
                      <Input
                        id={`wireless-radius-${index}-key`}
                        type="password"
                        autoComplete="new-password"
                        value={row.key}
                        onChange={(e) => setServer(index, { key: e.target.value })}
                        placeholder={storedServers.includes(server) ? STORED_KEY_DOTS : undefined}
                        disabled={disabled}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <CheckField
                      id={`wireless-radius-${index}-accounting`}
                      label={t("security.accounting")}
                      checked={row.accounting}
                      onChange={(accounting) => setServer(index, { accounting })}
                      disabled={disabled}
                    />
                    <CheckField
                      id={`wireless-radius-${index}-disable`}
                      label={t("security.disableServer")}
                      checked={row.disable}
                      onChange={(disable) => setServer(index, { disable })}
                      disabled={disabled}
                    />
                  </div>
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setWpa({ radius_servers: [...wpa.radius_servers, { ...NEW_RADIUS_SERVER }] })}
              disabled={disabled}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              {tc("addServer")}
            </Button>
          </div>
        </div>
      )}

      {form.security_kind === "wep" && (
        <div className="space-y-3">
          {storedWepKeys > 0 && form.wep.keep_stored && (
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <span className="text-sm">{t("security.storedWepKeys", { count: storedWepKeys })}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => onChange({ wep: { ...form.wep, keep_stored: false } })}
                aria-label={t("security.removeStoredWepKeys")}
                disabled={disabled}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}
          <MultiValueInput
            id="wireless-wep-keys"
            type="password"
            label={wepLabel}
            values={form.wep.keys}
            onChange={(keys) => onChange({ wep: { ...form.wep, keys } })}
            draft={drafts.wepKey}
            onDraftChange={(wepKey) => onDraftsChange({ wepKey })}
            addLabel={tc("addValue", { label: wepLabel })}
            chipText={(_key, index) => wepKeyName(index)}
            removeLabel={(key) => tc("removeValue", { value: wepKeyName(form.wep.keys.indexOf(key)) })}
            disabled={disabled}
          />
        </div>
      )}

      <div role="group" aria-labelledby="wireless-station-title" className="space-y-3">
        <h4 id="wireless-station-title" className="text-sm font-medium text-foreground">
          {t("security.stationFilter")}
        </h4>
        <SelectField
          id="wireless-station-mode"
          label={t("security.stationMode")}
          value={form.station.mode}
          names={wirelessValues(capabilities, "station_address_mode")}
          onChange={(mode) => setStation({ mode })}
          noneLabel={defaultLabel(wirelessDefault(capabilities, "station_address_mode"))}
          disabled={disabled}
        />
        <MultiValueInput
          id="wireless-station-accept"
          label={acceptLabel}
          values={form.station.accept_mac}
          onChange={(accept_mac) => setStation({ accept_mac })}
          draft={drafts.acceptMac}
          onDraftChange={(acceptMac) => onDraftsChange({ acceptMac })}
          placeholder={EXAMPLE_MAC}
          addLabel={tc("addValue", { label: acceptLabel })}
          removeLabel={(value) => tc("removeValue", { value })}
          disabled={disabled}
        />
        <MultiValueInput
          id="wireless-station-deny"
          label={denyLabel}
          values={form.station.deny_mac}
          onChange={(deny_mac) => setStation({ deny_mac })}
          draft={drafts.denyMac}
          onDraftChange={(denyMac) => onDraftsChange({ denyMac })}
          placeholder={EXAMPLE_MAC}
          addLabel={tc("addValue", { label: denyLabel })}
          removeLabel={(value) => tc("removeValue", { value })}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
