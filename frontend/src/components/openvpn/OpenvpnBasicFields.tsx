"use client";

/** The Basic tab of the OpenVPN dialog, and the wizard's basics step (`quick`). */

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { VrfSelect } from "@/components/ui/vrf-select";
import { SelectField } from "@/components/interfaces/WirelessFieldControls";
import {
  DESCRIPTION_MAX,
  nextOpenvpnName,
  openvpnShows,
  openvpnValues,
} from "@/lib/api/openvpn-save-ops";
import { CheckField, ChipField, TextField, useOpenvpnTexts, type OpenvpnFieldsProps } from "./OpenvpnFieldControls";

interface OpenvpnBasicFieldsProps extends OpenvpnFieldsProps {
  /** The name field: the stored name, locked, on edit. */
  name: { value: string; disabled: boolean };
}

export function OpenvpnBasicFields({ form, update, capabilities, disabled, quick, name }: OpenvpnBasicFieldsProps) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const { defaultItem } = useOpenvpnTexts(capabilities);
  const shows = openvpnShows(form, capabilities);
  const optionsLabel = t("fields.openvpnOptions");

  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="openvpn-name">
            {t("fields.interfaceName")} {name.disabled ? null : <span className="text-destructive">*</span>}
          </Label>
          <Input
            id="openvpn-name"
            value={name.value}
            onChange={(e) => update({ name: e.target.value })}
            placeholder={nextOpenvpnName([])}
            disabled={name.disabled || disabled}
            className={name.disabled ? "bg-muted" : undefined}
          />
        </div>
        <TextField
          id="openvpn-description"
          label={tc("description")}
          value={form.description}
          onChange={(description) => update({ description })}
          placeholder={tc("optionalDescription")}
          maxLength={DESCRIPTION_MAX}
          disabled={disabled}
        />
      </div>

      <div className="grid grid-cols-3 gap-4">
        {!quick && (
          <div className="space-y-2">
            <Label htmlFor="openvpn-mode">
              {t("mode")} <span className="text-destructive">*</span>
            </Label>
            {/* `mode` is required: it has no unset item. */}
            <Select value={form.mode} onValueChange={(mode) => update({ mode })} disabled={disabled}>
              <SelectTrigger id="openvpn-mode">
                <SelectValue placeholder={t("fields.selectMode")} />
              </SelectTrigger>
              <SelectContent>
                {openvpnValues(capabilities, "mode").map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {mode}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <SelectField
          id="openvpn-device-type"
          label={t("fields.deviceType")}
          value={form.device_type}
          names={openvpnValues(capabilities, "device_type")}
          onChange={(device_type) => update({ device_type })}
          noneLabel={defaultItem("device_type")}
          disabled={disabled}
        />
        <SelectField
          id="openvpn-protocol"
          label={t("fields.protocol")}
          value={form.protocol}
          names={openvpnValues(capabilities, "protocol")}
          onChange={(protocol) => update({ protocol })}
          noneLabel={defaultItem("protocol")}
          disabled={disabled}
        />
      </div>

      {!quick && (
        <>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="openvpn-vrf">{tc("vrf")}</Label>
              <VrfSelect id="openvpn-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} disabled={disabled} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="openvpn-redirect">{t("fields.redirect")}</Label>
              <InterfaceSelect
                id="openvpn-redirect"
                value={form.redirect}
                onValueChange={(redirect) => update({ redirect })}
                noneOption={{ label: tc("none"), value: "" }}
                disabled={disabled}
              />
            </div>
            {shows.ipVersion && (
              <SelectField
                id="openvpn-ip-version"
                label={t("fields.ipVersion")}
                value={form.ip_version}
                names={openvpnValues(capabilities, "ip_version")}
                onChange={(ip_version) => update({ ip_version })}
                noneLabel={defaultItem("ip_version")}
                disabled={disabled}
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <CheckField
              id="openvpn-disable"
              label={t("fields.disableInterface")}
              checked={form.disabled}
              onChange={(value) => update({ disabled: value })}
              disabled={disabled}
            />
            <CheckField
              id="openvpn-persistent-tunnel"
              label={t("fields.persistentTunnel")}
              checked={form.persistent_tunnel}
              onChange={(persistent_tunnel) => update({ persistent_tunnel })}
              disabled={disabled}
            />
            <CheckField
              id="openvpn-lzo"
              label={t("fields.useLzo")}
              checked={form.use_lzo_compression}
              onChange={(use_lzo_compression) => update({ use_lzo_compression })}
              disabled={disabled}
            />
            <CheckField
              id="openvpn-offload-dco"
              label={t("fields.offloadDco")}
              checked={form.offload_dco}
              onChange={(offload_dco) => update({ offload_dco })}
              disabled={disabled}
            />
          </div>

          <div className="grid grid-cols-2 gap-4 items-end">
            <CheckField
              id="openvpn-replace-default-route"
              label={t("fields.replaceDefaultRoute")}
              checked={form.replace_default_route}
              onChange={(replace_default_route) => update({ replace_default_route })}
              disabled={disabled}
            />
            {/* The value sits under the node: it is editable only while the node is on. */}
            <TextField
              id="openvpn-replace-default-route-local"
              label={t("fields.replaceDefaultRouteLocal")}
              value={form.replace_default_route_local}
              onChange={(replace_default_route_local) => update({ replace_default_route_local })}
              disabled={disabled || !form.replace_default_route}
            />
          </div>

          <ChipField
            id="openvpn-options"
            label={optionsLabel}
            list="openvpn_options"
            form={form}
            update={update}
            disabled={disabled}
          />
        </>
      )}
    </>
  );
}
