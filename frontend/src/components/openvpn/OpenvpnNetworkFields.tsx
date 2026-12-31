"use client";

/** The Network and Auth tabs of the OpenVPN dialog, and the wizard's network and authentication steps (`quick`). */

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Plus, Trash2 } from "lucide-react";
import { TextField } from "@/components/network/EthernetSubInterfaceFields";
import { STORED_SECRET_DOTS } from "@/components/network/ValueFieldControls";
import {
  NEW_LOCAL_ADDRESS,
  openvpnRowAdd,
  openvpnRowPatch,
  openvpnRowRemove,
  openvpnShows,
  type OpenvpnLocalAddressForm,
} from "@/lib/api/openvpn-save-ops";
import { ChipField, useOpenvpnTexts, type OpenvpnFieldsProps } from "./OpenvpnFieldControls";

const EXAMPLE_ADDRESS = "10.255.0.1";
const EXAMPLE_MASK = "255.255.255.0";
const EXAMPLE_HOST = "vpn.example.com";

export function OpenvpnNetworkFields({ form, update, capabilities, disabled, quick }: OpenvpnFieldsProps) {
  const t = useTranslations("openvpn");
  const { range, defaultText } = useOpenvpnTexts(capabilities);
  const shows = openvpnShows(form, capabilities);

  const updateLocal = (index: number, patch: Partial<OpenvpnLocalAddressForm>) =>
    update(openvpnRowPatch("local_addresses", index, patch));

  return (
    <>
      {shows.localEndpoint && (
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="openvpn-local-host"
            label={t("fields.localHost")}
            value={form.local_host}
            onChange={(local_host) => update({ local_host })}
            disabled={disabled}
            mono
          />
          <TextField
            id="openvpn-local-port"
            label={t("fields.localPort")}
            value={form.local_port}
            onChange={(local_port) => update({ local_port })}
            range={range("local_port")}
            disabled={disabled}
          />
        </div>
      )}

      {shows.remoteEndpoint && (
        <div className="grid grid-cols-2 gap-4">
          <ChipField
            id="openvpn-remote-host"
            label={t("fields.remoteHosts")}
            list="remote_host"
            form={form}
            update={update}
            placeholder={t("fields.examplePlaceholder", { value: EXAMPLE_HOST })}
            disabled={disabled}
          />
          <TextField
            id="openvpn-remote-port"
            label={t("fields.remotePort")}
            value={form.remote_port}
            onChange={(remote_port) => update({ remote_port })}
            range={range("remote_port")}
            disabled={disabled}
          />
        </div>
      )}

      {shows.tunnelAddresses && (
        <>
          <div role="group" aria-labelledby="openvpn-local-addresses-label" className="space-y-2">
            <div className="flex items-center justify-between">
              <p id="openvpn-local-addresses-label" className="text-sm font-medium leading-none">
                {t("fields.localAddresses")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => update(openvpnRowAdd("local_addresses", NEW_LOCAL_ADDRESS))}
              >
                <Plus className="h-3 w-3 mr-1" /> {t("fields.addLocalAddress")}
              </Button>
            </div>
            {form.local_addresses.map((row, index) => (
              <div
                key={index}
                role="group"
                aria-label={t("fields.localAddressRow", { row: index + 1 })}
                className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end"
              >
                <div className="space-y-2">
                  <Label htmlFor={`openvpn-local-address-${index}`} className="text-xs">
                    {t("fields.address")}
                  </Label>
                  <Input
                    id={`openvpn-local-address-${index}`}
                    value={row.address}
                    onChange={(e) => updateLocal(index, { address: e.target.value })}
                    placeholder={t("fields.examplePlaceholder", { value: EXAMPLE_ADDRESS })}
                    disabled={disabled}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`openvpn-local-mask-${index}`} className="text-xs">
                    {t("fields.subnetMask")}
                  </Label>
                  <Input
                    id={`openvpn-local-mask-${index}`}
                    value={row.subnet_mask}
                    onChange={(e) => updateLocal(index, { subnet_mask: e.target.value })}
                    placeholder={t("fields.examplePlaceholder", { value: EXAMPLE_MASK })}
                    disabled={disabled}
                    className="font-mono"
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={disabled}
                  onClick={() => update(openvpnRowRemove("local_addresses", index))}
                  aria-label={t("fields.removeLocalAddress", { row: index + 1 })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
          <ChipField
            id="openvpn-remote-address"
            label={t("fields.remoteAddresses")}
            list="remote_address"
            form={form}
            update={update}
            disabled={disabled}
          />
        </>
      )}

      {!quick && (
        <>
          <Separator />
          <div className="grid grid-cols-2 gap-4">
            <TextField
              id="openvpn-keep-alive-interval"
              label={t("fields.keepAliveInterval")}
              value={form.keep_alive_interval}
              onChange={(keep_alive_interval) => update({ keep_alive_interval })}
              range={range("keep_alive_interval")}
              placeholder={defaultText("keep_alive_interval")}
              disabled={disabled}
            />
            <TextField
              id="openvpn-keep-alive-failure-count"
              label={t("fields.keepAliveFailureCount")}
              value={form.keep_alive_failure_count}
              onChange={(keep_alive_failure_count) => update({ keep_alive_failure_count })}
              range={range("keep_alive_failure_count")}
              placeholder={defaultText("keep_alive_failure_count")}
              disabled={disabled}
            />
          </div>
        </>
      )}
    </>
  );
}

/** Username and password. The stored password is never loaded: blank keeps it. */
export function OpenvpnAuthFields({ form, update, capabilities, disabled }: OpenvpnFieldsProps) {
  const tc = useTranslations("common");
  const shows = openvpnShows(form, capabilities);
  if (!shows.authentication) return null;

  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="space-y-2">
        <Label htmlFor="openvpn-username">{tc("username")}</Label>
        <Input
          id="openvpn-username"
          value={form.username}
          onChange={(e) => update({ username: e.target.value })}
          autoComplete="off"
          disabled={disabled}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="openvpn-password">{tc("password")}</Label>
        <SecretInput
          id="openvpn-password"
          value={form.password}
          onChange={(e) => update({ password: e.target.value })}
          placeholder={form.password_stored ? STORED_SECRET_DOTS : undefined}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
