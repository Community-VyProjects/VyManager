"use client";

/** The IP and Mirror tabs of the OpenVPN dialog. */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Separator } from "@/components/ui/separator";
import { SelectField } from "@/components/interfaces/WirelessFieldControls";
import { openvpnShows, openvpnValues } from "@/lib/api/openvpn-save-ops";
import { CheckField, ChipField, TextField, useOpenvpnTexts, type OpenvpnFieldsProps } from "./OpenvpnFieldControls";

/** The adjust-mss pick that opens the number box. */
const MSS_CUSTOM = "__custom__";
const EXAMPLE_EUI64 = "2001:db8:1::/64";
const EXAMPLE_IDENTIFIER = "::1";

const IP_FLAGS = [
  ["ip_disable_arp_filter", "disableArpFilter"],
  ["ip_disable_forwarding", "disableForwarding"],
  ["ip_enable_arp_accept", "enableArpAccept"],
  ["ip_enable_arp_announce", "enableArpAnnounce"],
  ["ip_enable_arp_ignore", "enableArpIgnore"],
  ["ip_enable_directed_broadcast", "enableDirectedBroadcast"],
  ["ip_enable_proxy_arp", "enableProxyArp"],
  ["ip_proxy_arp_pvlan", "proxyArpPvlan"],
] as const;

/** `adjust-mss`: unset, one of the device's keywords, or a number in the device's range. */
function AdjustMssField({
  id,
  value,
  keywords,
  placeholder,
  onChange,
  disabled,
}: {
  id: string;
  value: string;
  keywords: string[];
  placeholder: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const typed = value.trim();
  const [custom, setCustom] = useState(() => typed !== "" && !keywords.includes(typed));
  const pick = custom ? MSS_CUSTOM : keywords.includes(typed) ? typed : "";
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("ip.adjustMss")}</Label>
      <NamedListSelect
        id={id}
        value={pick}
        names={[...keywords, MSS_CUSTOM]}
        labels={{ [MSS_CUSTOM]: t("ip.mssCustom") }}
        noneLabel={tc("none")}
        onValueChange={(next) => {
          setCustom(next === MSS_CUSTOM);
          onChange(next === MSS_CUSTOM ? "" : next);
        }}
        disabled={disabled}
      />
      {custom && (
        <Input
          id={`${id}-value`}
          aria-label={t("ip.mssCustom")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          inputMode="numeric"
          disabled={disabled}
        />
      )}
    </div>
  );
}

export function OpenvpnIpFields({ form, update, capabilities, disabled }: OpenvpnFieldsProps) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const { rangeText, defaultText, defaultItem } = useOpenvpnTexts(capabilities);
  const shows = openvpnShows(form, capabilities);
  const keywords = openvpnValues(capabilities, "adjust_mss_keywords");
  const sourceValidation = openvpnValues(capabilities, "source_validation");

  return (
    <>
      <div role="group" aria-labelledby="openvpn-ipv4-label" className="space-y-4">
        <p id="openvpn-ipv4-label" className="text-sm font-medium leading-none">
          {t("ip.ipv4")}
        </p>
        <div className="grid grid-cols-3 gap-4">
          <AdjustMssField
            id="openvpn-ip-adjust-mss"
            value={form.ip_adjust_mss}
            keywords={keywords}
            placeholder={rangeText("adjust_mss")}
            onChange={(ip_adjust_mss) => update({ ip_adjust_mss })}
            disabled={disabled}
          />
          <TextField
            id="openvpn-ip-arp-cache-timeout"
            label={t("ip.arpCacheTimeout")}
            value={form.ip_arp_cache_timeout}
            onChange={(ip_arp_cache_timeout) => update({ ip_arp_cache_timeout })}
            placeholder={defaultText("ip_arp_cache_timeout", "arp_cache_timeout")}
            disabled={disabled}
            numeric
          />
          <SelectField
            id="openvpn-ip-source-validation"
            label={t("ip.sourceValidation")}
            value={form.ip_source_validation}
            names={sourceValidation}
            onChange={(ip_source_validation) => update({ ip_source_validation })}
            noneLabel={tc("notSet")}
            disabled={disabled}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          {IP_FLAGS.map(([field, label]) => (
            <CheckField
              key={field}
              id={`openvpn-${field}`}
              label={t(`ip.${label}`)}
              checked={form[field]}
              onChange={(checked) => update({ [field]: checked })}
              disabled={disabled}
            />
          ))}
        </div>
      </div>

      <Separator />

      <div role="group" aria-labelledby="openvpn-ipv6-label" className="space-y-4">
        <p id="openvpn-ipv6-label" className="text-sm font-medium leading-none">
          {t("ip.ipv6")}
        </p>
        <div className="grid grid-cols-3 gap-4">
          <AdjustMssField
            id="openvpn-ipv6-adjust-mss"
            value={form.ipv6_adjust_mss}
            keywords={keywords}
            placeholder={rangeText("adjust_mss")}
            onChange={(ipv6_adjust_mss) => update({ ipv6_adjust_mss })}
            disabled={disabled}
          />
          <SelectField
            id="openvpn-ipv6-accept-dad"
            label={t("ip.acceptDad")}
            value={form.ipv6_accept_dad}
            names={openvpnValues(capabilities, "accept_dad")}
            onChange={(ipv6_accept_dad) => update({ ipv6_accept_dad })}
            noneLabel={defaultItem("ipv6_accept_dad")}
            disabled={disabled}
          />
          <SelectField
            id="openvpn-ipv6-source-validation"
            label={t("ip.sourceValidation")}
            value={form.ipv6_source_validation}
            names={sourceValidation}
            onChange={(ipv6_source_validation) => update({ ipv6_source_validation })}
            noneLabel={tc("notSet")}
            disabled={disabled}
          />
          <TextField
            id="openvpn-ipv6-base-reachable-time"
            label={t("ip.baseReachableTime")}
            value={form.ipv6_base_reachable_time}
            onChange={(ipv6_base_reachable_time) => update({ ipv6_base_reachable_time })}
            placeholder={defaultText("ipv6_base_reachable_time", "base_reachable_time")}
            disabled={disabled}
            numeric
          />
          <TextField
            id="openvpn-ipv6-dad-transmits"
            label={t("ip.dadTransmits")}
            value={form.ipv6_dup_addr_detect_transmits}
            onChange={(ipv6_dup_addr_detect_transmits) => update({ ipv6_dup_addr_detect_transmits })}
            placeholder={defaultText("ipv6_dup_addr_detect_transmits", "dup_addr_detect_transmits")}
            disabled={disabled}
            numeric
          />
          {shows.interfaceIdentifier && (
            <TextField
              id="openvpn-ipv6-interface-identifier"
              label={t("ip.interfaceIdentifier")}
              value={form.ipv6_address_interface_identifier}
              onChange={(ipv6_address_interface_identifier) => update({ ipv6_address_interface_identifier })}
              placeholder={t("fields.examplePlaceholder", { value: EXAMPLE_IDENTIFIER })}
              disabled={disabled}
              mono
            />
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <CheckField
            id="openvpn-ipv6-autoconf"
            label={t("ip.addressAutoconf")}
            checked={form.ipv6_address_autoconf}
            onChange={(ipv6_address_autoconf) => update({ ipv6_address_autoconf })}
            disabled={disabled}
          />
          <CheckField
            id="openvpn-ipv6-no-default-link-local"
            label={t("ip.noDefaultLinkLocal")}
            checked={form.ipv6_address_no_default_link_local}
            onChange={(ipv6_address_no_default_link_local) => update({ ipv6_address_no_default_link_local })}
            disabled={disabled}
          />
          <CheckField
            id="openvpn-ipv6-disable-forwarding"
            label={t("ip.disableIpv6Forwarding")}
            checked={form.ipv6_disable_forwarding}
            onChange={(ipv6_disable_forwarding) => update({ ipv6_disable_forwarding })}
            disabled={disabled}
          />
        </div>
        <ChipField
          id="openvpn-ipv6-eui64"
          label={t("ip.addressEui64")}
          list="ipv6_address_eui64"
          form={form}
          update={update}
          placeholder={t("fields.examplePlaceholder", { value: EXAMPLE_EUI64 })}
          disabled={disabled}
        />
      </div>
    </>
  );
}

interface OpenvpnMirrorFieldsProps extends OpenvpnFieldsProps {
  /** The interface being edited or created: it cannot mirror to itself. */
  ownName: string;
}

export function OpenvpnMirrorFields({ form, update, disabled, ownName }: OpenvpnMirrorFieldsProps) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const none = { label: tc("none"), value: "" };
  const notSelf = (iface: { name: string }) => iface.name !== ownName;

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="openvpn-mirror-ingress">{t("mirror.ingress")}</Label>
        <InterfaceSelect
          id="openvpn-mirror-ingress"
          value={form.mirror_ingress}
          onValueChange={(mirror_ingress) => update({ mirror_ingress })}
          filter={notSelf}
          noneOption={none}
          disabled={disabled}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="openvpn-mirror-egress">{t("mirror.egress")}</Label>
        <InterfaceSelect
          id="openvpn-mirror-egress"
          value={form.mirror_egress}
          onValueChange={(mirror_egress) => update({ mirror_egress })}
          filter={notSelf}
          noneOption={none}
          disabled={disabled}
        />
      </div>
    </>
  );
}
