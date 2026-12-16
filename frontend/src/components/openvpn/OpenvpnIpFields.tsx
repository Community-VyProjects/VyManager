"use client";

/** The IP and Mirror tabs of the OpenVPN dialog: the sections every interface type shares, fed from the OpenVPN form. */

import {
  IpFields,
  MirrorFields,
  type IpDefaultTexts,
  type IpLeafCapabilities,
} from "@/components/network/EthernetSubInterfaceFields";
import type { IpForm, Ipv6Form } from "@/lib/api/ethernet-save-ops";
import {
  openvpnDefault,
  openvpnDraftPatch,
  openvpnShows,
  type OpenvpnForm,
} from "@/lib/api/openvpn-save-ops";
import { useOpenvpnTexts, type OpenvpnFieldsProps } from "./OpenvpnFieldControls";

/** The form's `ip_*` fields as the shared section names them. */
function ipSection(form: OpenvpnForm): IpForm {
  return {
    adjust_mss: form.ip_adjust_mss,
    arp_cache_timeout: form.ip_arp_cache_timeout,
    source_validation: form.ip_source_validation,
    disable_arp_filter: form.ip_disable_arp_filter,
    disable_forwarding: form.ip_disable_forwarding,
    enable_arp_accept: form.ip_enable_arp_accept,
    enable_arp_announce: form.ip_enable_arp_announce,
    enable_arp_ignore: form.ip_enable_arp_ignore,
    enable_directed_broadcast: form.ip_enable_directed_broadcast,
    enable_proxy_arp: form.ip_enable_proxy_arp,
    proxy_arp_pvlan: form.ip_proxy_arp_pvlan,
  };
}

function ipPatch(ip: IpForm): Partial<OpenvpnForm> {
  return {
    ip_adjust_mss: ip.adjust_mss,
    ip_arp_cache_timeout: ip.arp_cache_timeout,
    ip_source_validation: ip.source_validation,
    ip_disable_arp_filter: ip.disable_arp_filter,
    ip_disable_forwarding: ip.disable_forwarding,
    ip_enable_arp_accept: ip.enable_arp_accept,
    ip_enable_arp_announce: ip.enable_arp_announce,
    ip_enable_arp_ignore: ip.enable_arp_ignore,
    ip_enable_directed_broadcast: ip.enable_directed_broadcast,
    ip_enable_proxy_arp: ip.enable_proxy_arp,
    ip_proxy_arp_pvlan: ip.proxy_arp_pvlan,
  };
}

/** The form's `ipv6_*` fields as the shared section names them. */
function ipv6Section(form: OpenvpnForm): Ipv6Form {
  return {
    accept_dad: form.ipv6_accept_dad,
    address_autoconf: form.ipv6_address_autoconf,
    address_eui64: form.ipv6_address_eui64,
    address_no_default_link_local: form.ipv6_address_no_default_link_local,
    address_interface_identifier: form.ipv6_address_interface_identifier,
    adjust_mss: form.ipv6_adjust_mss,
    base_reachable_time: form.ipv6_base_reachable_time,
    disable_forwarding: form.ipv6_disable_forwarding,
    dup_addr_detect_transmits: form.ipv6_dup_addr_detect_transmits,
    source_validation: form.ipv6_source_validation,
  };
}

function ipv6Patch(ipv6: Ipv6Form): Partial<OpenvpnForm> {
  return {
    ipv6_accept_dad: ipv6.accept_dad,
    ipv6_address_autoconf: ipv6.address_autoconf,
    ipv6_address_eui64: ipv6.address_eui64,
    ipv6_address_no_default_link_local: ipv6.address_no_default_link_local,
    ipv6_address_interface_identifier: ipv6.address_interface_identifier,
    ipv6_adjust_mss: ipv6.adjust_mss,
    ipv6_base_reachable_time: ipv6.base_reachable_time,
    ipv6_disable_forwarding: ipv6.disable_forwarding,
    ipv6_dup_addr_detect_transmits: ipv6.dup_addr_detect_transmits,
    ipv6_source_validation: ipv6.source_validation,
  };
}

export function OpenvpnIpFields({ form, update, capabilities, disabled }: OpenvpnFieldsProps) {
  const { defaultText, defaultItem } = useOpenvpnTexts(capabilities);
  const shows = openvpnShows(form, capabilities);
  const caps: IpLeafCapabilities | null = capabilities && {
    supports: { ipv6_interface_identifier: shows.interfaceIdentifier },
    values: capabilities.values,
    ranges: capabilities.ranges,
  };
  const defaultTexts: IpDefaultTexts = {
    arp_cache_timeout: defaultText("ip_arp_cache_timeout"),
    accept_dad: openvpnDefault(capabilities, "ipv6_accept_dad") ? defaultItem("ipv6_accept_dad") : undefined,
    base_reachable_time: defaultText("ipv6_base_reachable_time"),
    dup_addr_detect_transmits: defaultText("ipv6_dup_addr_detect_transmits"),
  };

  return (
    <IpFields
      idPrefix="openvpn"
      form={{ ip: ipSection(form), ipv6: ipv6Section(form) }}
      onChange={(patch) => update({ ...(patch.ip && ipPatch(patch.ip)), ...(patch.ipv6 && ipv6Patch(patch.ipv6)) })}
      caps={caps}
      disabled={disabled}
      drafts={{ eui64: form.drafts.ipv6_address_eui64 }}
      onDraftsChange={({ eui64 }) => update(openvpnDraftPatch("ipv6_address_eui64", eui64))}
      defaultTexts={defaultTexts}
    />
  );
}

interface OpenvpnMirrorFieldsProps extends OpenvpnFieldsProps {
  /** The interface being edited or created: it cannot mirror to itself. */
  ownName: string;
}

export function OpenvpnMirrorFields({ form, update, disabled, ownName }: OpenvpnMirrorFieldsProps) {
  return <MirrorFields idPrefix="openvpn" form={form} onChange={update} disabled={disabled} ownName={ownName} />;
}
