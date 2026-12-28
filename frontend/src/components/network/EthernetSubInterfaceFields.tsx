"use client";

/**
 * Fields every ethernet level shares (the interface and its vif, vif-s and
 * vif-c): addresses, IPv4/IPv6 settings, DHCP/DHCPv6 client options with
 * prefix delegation, and mirroring/redirect. The ethernet, bonding, bridge,
 * pseudo-ethernet, virtual-ethernet, WWAN, wireless, OpenVPN and VLAN dialogs
 * render the ones their level has; the ethernet and bonding dialogs also the
 * EAPoL fields. Strings come from the `ethernet` catalog.
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { AdjustMssField } from "@/components/interfaces/AdjustMssField";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { Plus, Trash2, X } from "lucide-react";
import type { NumberRange } from "@/lib/validators/number-range";
import { pkiService, type PKIConfigResponse } from "@/lib/api/pki";
import { answeredMessage } from "@/lib/api-error";
import { isRefused } from "@/lib/refused-reads";
import {
  newPdRow,
  type EapolForm,
  type DhcpForm,
  type Dhcpv6Flag,
  type Dhcpv6Form,
  type EthernetProblem,
  type EthernetProblemKey,
  type IpForm,
  type Ipv6Form,
  type PdForm,
  type RangeField,
  type SubDrafts,
  type SubForm,
  type SubLeafCapabilities,
} from "@/lib/api/ethernet-save-ops";
import { isSecretMaskProblem, type SecretMaskProblem } from "@/lib/save-ops";

/** The message values of a problem's lists, each joined the way the locale writes a list. */
export function useProblemLists(): (lists: Record<string, readonly string[]> | undefined) => Record<string, string> {
  const locale = useLocale();
  const format = new Intl.ListFormat(locale, { type: "conjunction", style: "narrow" });
  return (lists) => Object.fromEntries(Object.entries(lists ?? {}).map(([name, values]) => [name, format.format(values)]));
}

/** The text of a save problem, with `{field}` filled for the shared range line. */
export function useEthernetProblemText(): (p: EthernetProblem) => string {
  const t = useTranslations("ethernet");
  const tc = useTranslations("common");
  const tv = useTranslations("vlan");
  const list = useProblemLists();
  const rangeLabel = (field: RangeField): string => {
    switch (field) {
      case "mtu":
        return "MTU";
      case "vlanId":
        return t("fields.vlanId");
      case "customerVlanId":
        return tv("vifC.customerVlanId");
      case "defaultRouteDistance":
        return t("fields.defaultRouteDistance");
      case "arpCacheTimeout":
        return t("fields.arpCacheTimeout");
      case "baseReachableTime":
        return t("fields.baseReachableTime");
      case "dadTransmits":
        return t("fields.dadTransmits");
      case "ringBufferRx":
        return t("modal.ringBufferRx");
      case "ringBufferTx":
        return t("modal.ringBufferTx");
      default:
        return t(`modal.coalesce.${field}`);
    }
  };
  return (p) => {
    if (p.key === "range" && p.field) {
      return tc("rangeError", { field: rangeLabel(p.field), min: p.values?.min ?? "", max: p.values?.max ?? "" });
    }
    if (p.key === "nameRequired") return tc("interfaceNameRequired");
    if (isSecretMaskProblem(p.key)) return tc(p.key, { field: t("modal.passphrase") });
    return t(`errors.${p.key as Exclude<EthernetProblemKey, "range" | "nameRequired" | SecretMaskProblem>}`, { ...p.values, ...list(p.lists) });
  };
}

// ============================================================================
// Small controls
// ============================================================================

export function CheckField({
  id,
  label,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} disabled={disabled} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  );
}

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Passing this prop (even while the served bounds are still undefined) makes it the shared numeric field. */
  range?: NumberRange;
  placeholder?: string;
  disabled?: boolean;
  mono?: boolean;
  maxLength?: number;
}

/**
 * A text leaf. A numeric leaf (the caller passes `range`) renders the shared NumberField; the choice keys on
 * the prop being passed, not on its value, so the field does not remount when capabilities arrive.
 */
export function TextField(props: TextFieldProps) {
  const { id, label, value, onChange, range, placeholder, disabled, mono, maxLength } = props;
  if ("range" in props) {
    return (
      <NumberField
        id={id}
        label={label}
        value={value}
        onChange={onChange}
        range={range}
        placeholder={placeholder}
        disabled={disabled}
        mono={mono}
      />
    );
  }
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled}
        className={mono ? "font-mono" : undefined}
      />
    </div>
  );
}

function SectionTitle({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <h4 id={id} className="text-sm font-medium text-foreground">
      {children}
    </h4>
  );
}

interface SectionProps {
  idPrefix: string;
  form: SubForm;
  onChange: (patch: Partial<SubForm>) => void;
  caps: SubLeafCapabilities | null;
  disabled: boolean;
}

interface DraftProps {
  drafts: SubDrafts;
  onDraftsChange: (patch: Partial<SubDrafts>) => void;
}

// ============================================================================
// Addresses
// ============================================================================

export function AddressField({ idPrefix, form, onChange, caps, disabled, drafts, onDraftsChange }: SectionProps & DraftProps) {
  const t = useTranslations("ethernet");
  const tc = useTranslations("common");
  const label = t("fields.ipAddresses");
  return (
    <MultiValueInput
      id={`${idPrefix}-addresses`}
      label={label}
      values={form.addresses}
      onChange={(addresses) => onChange({ addresses })}
      draft={drafts.addresses}
      onDraftChange={(addresses) => onDraftsChange({ addresses })}
      placeholder="192.0.2.1/24"
      suggestions={caps?.values.address_keywords}
      addLabel={tc("addValue", { label })}
      removeLabel={(value) => tc("removeValue", { value })}
      disabled={disabled}
    />
  );
}

// ============================================================================
// IPv4 / IPv6
// ============================================================================

const IP_FLAG_LABELS = {
  disable_arp_filter: "disableArpFilter",
  disable_forwarding: "disableForwarding",
  enable_arp_accept: "enableArpAccept",
  enable_arp_announce: "enableArpAnnounce",
  enable_arp_ignore: "enableArpIgnore",
  enable_directed_broadcast: "enableDirectedBroadcast",
  enable_proxy_arp: "enableProxyArp",
  proxy_arp_pvlan: "proxyArpPvlan",
} as const;

const IPV6_FLAG_LABELS = {
  address_autoconf: "addressAutoconf",
  address_no_default_link_local: "noDefaultLinkLocal",
  disable_forwarding: "disableForwarding",
} as const;

/** What the IPv4/IPv6 section reads of the served capabilities. */
export interface IpLeafCapabilities {
  supports: Pick<SubLeafCapabilities["supports"], "ipv6_interface_identifier">;
  values: Pick<SubLeafCapabilities["values"], "source_validation" | "accept_dad" | "adjust_mss_keywords">;
  ranges: Pick<
    SubLeafCapabilities["ranges"],
    "adjust_mss" | "arp_cache_timeout" | "base_reachable_time" | "dup_addr_detect_transmits"
  >;
}

/**
 * The text shown for a leaf the device fills in while it is unset: the
 * placeholder of an empty field, the unset item of a pick. Unset: the served
 * range, and the common "Default".
 */
export type IpDefaultTexts = Partial<
  Record<"arp_cache_timeout" | "accept_dad" | "base_reachable_time" | "dup_addr_detect_transmits", string>
>;

interface IpFieldsProps {
  idPrefix: string;
  form: Pick<SubForm, "ip" | "ipv6">;
  onChange: (patch: Partial<Pick<SubForm, "ip" | "ipv6">>) => void;
  caps: IpLeafCapabilities | null;
  disabled: boolean;
  drafts: Pick<SubDrafts, "eui64">;
  onDraftsChange: (patch: Pick<SubDrafts, "eui64">) => void;
  /** The compare key of the EUI-64 prefixes, for a caller whose save compares them by one. */
  eui64Key?: (value: string) => string;
  defaultTexts?: IpDefaultTexts;
}

export function IpFields({ idPrefix, form, onChange, caps, disabled, drafts, onDraftsChange, eui64Key, defaultTexts }: IpFieldsProps) {
  const t = useTranslations("ethernet");
  const tc = useTranslations("common");
  const ip = form.ip;
  const ipv6 = form.ipv6;
  const setIp = (patch: Partial<IpForm>) => onChange({ ip: { ...ip, ...patch } });
  const setIpv6 = (patch: Partial<Ipv6Form>) => onChange({ ipv6: { ...ipv6, ...patch } });
  const eui64Label = t("fields.eui64Prefixes");
  return (
    <div className="space-y-6">
      <div role="group" aria-labelledby={`${idPrefix}-ipv4-title`} className="space-y-3">
        <SectionTitle id={`${idPrefix}-ipv4-title`}>{t("fields.ipv4Settings")}</SectionTitle>
        <div className="grid grid-cols-2 gap-4">
          <AdjustMssField
            id={`${idPrefix}-ip-adjust-mss`}
            value={ip.adjust_mss}
            onChange={(adjust_mss) => setIp({ adjust_mss })}
            range={caps?.ranges.adjust_mss}
            keywords={caps?.values.adjust_mss_keywords}
            disabled={disabled}
          />
          <TextField
            id={`${idPrefix}-ip-arp-cache-timeout`}
            label={t("fields.arpCacheTimeout")}
            value={ip.arp_cache_timeout}
            onChange={(arp_cache_timeout) => setIp({ arp_cache_timeout })}
            range={caps?.ranges.arp_cache_timeout}
            placeholder={defaultTexts?.arp_cache_timeout}
            disabled={disabled}
          />
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-ip-source-validation`}>{t("fields.sourceValidation")}</Label>
            <NamedListSelect
              id={`${idPrefix}-ip-source-validation`}
              value={ip.source_validation}
              names={caps?.values.source_validation ?? []}
              onValueChange={(source_validation) => setIp({ source_validation })}
              noneLabel={tc("default")}
              disabled={disabled}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(IP_FLAG_LABELS) as (keyof typeof IP_FLAG_LABELS)[]).map((k) => (
            <CheckField
              key={k}
              id={`${idPrefix}-ip-${k}`}
              label={t(`fields.${IP_FLAG_LABELS[k]}`)}
              checked={ip[k]}
              onChange={(v) => setIp({ [k]: v })}
              disabled={disabled}
            />
          ))}
        </div>
      </div>

      <div role="group" aria-labelledby={`${idPrefix}-ipv6-title`} className="space-y-3">
        <SectionTitle id={`${idPrefix}-ipv6-title`}>{t("fields.ipv6Settings")}</SectionTitle>
        <MultiValueInput
          id={`${idPrefix}-ipv6-eui64`}
          label={eui64Label}
          values={ipv6.address_eui64}
          onChange={(address_eui64) => setIpv6({ address_eui64 })}
          draft={drafts.eui64}
          onDraftChange={(eui64) => onDraftsChange({ eui64 })}
          compareKey={eui64Key}
          placeholder="2001:db8::/64"
          addLabel={tc("addValue", { label: eui64Label })}
          removeLabel={(value) => tc("removeValue", { value })}
          disabled={disabled}
        />
        <div className="grid grid-cols-2 gap-4">
          {caps?.supports.ipv6_interface_identifier && (
            <TextField
              id={`${idPrefix}-ipv6-interface-identifier`}
              label={t("fields.interfaceIdentifier")}
              value={ipv6.address_interface_identifier}
              onChange={(address_interface_identifier) => setIpv6({ address_interface_identifier })}
              placeholder="::1:2"
              disabled={disabled}
              mono
            />
          )}
          <AdjustMssField
            id={`${idPrefix}-ipv6-adjust-mss`}
            value={ipv6.adjust_mss}
            onChange={(adjust_mss) => setIpv6({ adjust_mss })}
            range={caps?.ranges.adjust_mss}
            keywords={caps?.values.adjust_mss_keywords}
            disabled={disabled}
          />
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-ipv6-accept-dad`}>{t("fields.acceptDad")}</Label>
            <NamedListSelect
              id={`${idPrefix}-ipv6-accept-dad`}
              value={ipv6.accept_dad}
              names={caps?.values.accept_dad ?? []}
              onValueChange={(accept_dad) => setIpv6({ accept_dad })}
              noneLabel={defaultTexts?.accept_dad ?? tc("default")}
              disabled={disabled}
            />
          </div>
          <TextField
            id={`${idPrefix}-ipv6-base-reachable-time`}
            label={t("fields.baseReachableTime")}
            value={ipv6.base_reachable_time}
            onChange={(base_reachable_time) => setIpv6({ base_reachable_time })}
            range={caps?.ranges.base_reachable_time}
            placeholder={defaultTexts?.base_reachable_time}
            disabled={disabled}
          />
          <TextField
            id={`${idPrefix}-ipv6-dad-transmits`}
            label={t("fields.dadTransmits")}
            value={ipv6.dup_addr_detect_transmits}
            onChange={(dup_addr_detect_transmits) => setIpv6({ dup_addr_detect_transmits })}
            range={caps?.ranges.dup_addr_detect_transmits}
            placeholder={defaultTexts?.dup_addr_detect_transmits}
            disabled={disabled}
          />
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-ipv6-source-validation`}>{t("fields.sourceValidation")}</Label>
            <NamedListSelect
              id={`${idPrefix}-ipv6-source-validation`}
              value={ipv6.source_validation}
              names={caps?.values.source_validation ?? []}
              onValueChange={(source_validation) => setIpv6({ source_validation })}
              noneLabel={tc("default")}
              disabled={disabled}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(IPV6_FLAG_LABELS) as (keyof typeof IPV6_FLAG_LABELS)[]).map((k) => (
            <CheckField
              key={k}
              id={`${idPrefix}-ipv6-${k}`}
              label={t(`fields.${IPV6_FLAG_LABELS[k]}`)}
              checked={ipv6[k]}
              onChange={(v) => setIpv6({ [k]: v })}
              disabled={disabled}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// DHCP / DHCPv6 / prefix delegation
// ============================================================================

interface PdProps {
  idPrefix: string;
  rows: PdForm[];
  /** The loaded PDs, so a new row never takes the id of one removed in this edit. */
  stored: PdForm[];
  onChange: (rows: PdForm[]) => void;
  /** Names the PD interface picker leaves out (the interface itself). */
  ownName: string;
  caps: SubLeafCapabilities | null;
  disabled: boolean;
  /** Shown in an empty length field (the device default); unset: the served range. */
  lengthPlaceholder?: string;
}

function PrefixDelegationEditor({ idPrefix, rows, stored, onChange, ownName, caps, disabled, lengthPlaceholder }: PdProps) {
  const t = useTranslations("ethernet");
  const tc = useTranslations("common");
  const setRow = (index: number, patch: Partial<PdForm>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <div className="space-y-3">
      <SectionTitle>{t("fields.prefixDelegation")}</SectionTitle>
      {rows.map((row, index) => (
        <div
          key={index}
          role="group"
          aria-labelledby={`${idPrefix}-pd-${index}-title`}
          className="space-y-3 rounded-md border p-3"
        >
          <div className="flex items-center justify-between">
            <span id={`${idPrefix}-pd-${index}-title`} className="text-sm font-medium">
              {row.id ? t("fields.pdTitle", { id: row.id }) : t("fields.pdTitleRow", { position: index + 1 })}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-destructive"
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
              aria-label={
                row.id ? t("fields.removePd", { id: row.id }) : t("fields.removePdRow", { position: index + 1 })
              }
              disabled={disabled}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <TextField
              id={`${idPrefix}-pd-${index}-id`}
              label={t("fields.pdId")}
              value={row.id}
              onChange={(id) => setRow(index, { id })}
              range={caps?.ranges.pd_id}
              disabled={disabled}
            />
            <TextField
              id={`${idPrefix}-pd-${index}-length`}
              label={t("fields.pdLength")}
              value={row.length}
              onChange={(length) => setRow(index, { length })}
              range={caps?.ranges.pd_length}
              placeholder={lengthPlaceholder}
              disabled={disabled}
            />
          </div>
          {row.interfaces.map((iface, ii) => {
            const setIface = (patch: Partial<PdForm["interfaces"][number]>) =>
              setRow(index, { interfaces: row.interfaces.map((x, j) => (j === ii ? { ...x, ...patch } : x)) });
            return (
              <div
                key={ii}
                role="group"
                aria-label={iface.name || t("fields.pdInterfaceRow", { position: ii + 1 })}
                className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2"
              >
                <div className="space-y-2">
                  <Label htmlFor={`${idPrefix}-pd-${index}-if-${ii}`}>{t("fields.pdInterface")}</Label>
                  <InterfaceSelect
                    id={`${idPrefix}-pd-${index}-if-${ii}`}
                    value={iface.name}
                    onValueChange={(name) => setIface({ name })}
                    filter={(i) => i.name !== ownName}
                    disabled={disabled}
                  />
                </div>
                <TextField
                  id={`${idPrefix}-pd-${index}-if-${ii}-address`}
                  label={t("fields.pdAddress")}
                  value={iface.address}
                  onChange={(address) => setIface({ address })}
                  range={caps?.ranges.pd_interface_address}
                  disabled={disabled}
                />
                <TextField
                  id={`${idPrefix}-pd-${index}-if-${ii}-sla`}
                  label={t("fields.pdSlaId")}
                  value={iface.sla_id}
                  onChange={(sla_id) => setIface({ sla_id })}
                  range={caps?.ranges.pd_sla_id}
                  disabled={disabled}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setRow(index, { interfaces: row.interfaces.filter((_, j) => j !== ii) })}
                  aria-label={
                    row.id
                      ? t("fields.removePdInterface", { id: row.id, name: iface.name || "—" })
                      : t("fields.removePdInterfaceRow", { position: index + 1, name: iface.name || "—" })
                  }
                  disabled={disabled}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRow(index, { interfaces: [...row.interfaces, { name: "", address: "", sla_id: "" }] })}
            disabled={disabled}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            {tc("addInterface")}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...rows, newPdRow(rows, stored, caps?.ranges.pd_id)])}
        disabled={disabled}
      >
        <Plus className="mr-1 h-3.5 w-3.5" />
        {t("fields.addPd")}
      </Button>
    </div>
  );
}

const DHCP_FLAG_LABELS = { mtu: "requestMtu", no_default_route: "noDefaultRoute" } as const;

export function DhcpFields({
  idPrefix,
  form,
  onChange,
  caps,
  disabled,
  drafts,
  onDraftsChange,
  storedPd,
  ownName,
  pdLengthPlaceholder,
}: SectionProps & DraftProps & { storedPd: PdForm[]; ownName: string; pdLengthPlaceholder?: string }) {
  const t = useTranslations("ethernet");
  const tc = useTranslations("common");
  const d = form.dhcp_options;
  const d6 = form.dhcpv6_options;
  const setDhcp = (patch: Partial<DhcpForm>) => onChange({ dhcp_options: { ...d, ...patch } });
  const setDhcpv6 = (patch: Partial<Dhcpv6Form>) => onChange({ dhcpv6_options: { ...d6, ...patch } });
  const rejectLabel = t("fields.rejectServers");
  const v6Flags: { key: Dhcpv6Flag; label: string; shown: boolean }[] = [
    { key: "no_release", label: t("fields.noRelease"), shown: true },
    { key: "parameters_only", label: t("fields.parametersOnly"), shown: true },
    { key: "rapid_commit", label: t("fields.rapidCommit"), shown: true },
    { key: "temporary", label: t("fields.temporary"), shown: true },
    { key: "no_request_dns", label: t("fields.noRequestDns"), shown: caps?.supports.dhcpv6_no_request_dns === true },
    {
      key: "no_request_domain_name",
      label: t("fields.noRequestDomainName"),
      shown: caps?.supports.dhcpv6_no_request_domain_name === true,
    },
  ];
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <SectionTitle>{t("fields.dhcpOptions")}</SectionTitle>
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id={`${idPrefix}-dhcp-client-id`}
            label={t("fields.clientId")}
            value={d.client_id}
            onChange={(client_id) => setDhcp({ client_id })}
            disabled={disabled}
          />
          <TextField
            id={`${idPrefix}-dhcp-host-name`}
            label={t("fields.hostName")}
            value={d.host_name}
            onChange={(host_name) => setDhcp({ host_name })}
            disabled={disabled}
          />
          <TextField
            id={`${idPrefix}-dhcp-vendor-class-id`}
            label={t("fields.vendorClassId")}
            value={d.vendor_class_id}
            onChange={(vendor_class_id) => setDhcp({ vendor_class_id })}
            disabled={disabled}
          />
          <TextField
            id={`${idPrefix}-dhcp-user-class`}
            label={t("fields.userClass")}
            value={d.user_class}
            onChange={(user_class) => setDhcp({ user_class })}
            disabled={disabled}
          />
          <TextField
            id={`${idPrefix}-dhcp-default-route-distance`}
            label={t("fields.defaultRouteDistance")}
            value={d.default_route_distance}
            onChange={(default_route_distance) => setDhcp({ default_route_distance })}
            range={caps?.ranges.dhcp_default_route_distance}
            disabled={disabled}
          />
        </div>
        <MultiValueInput
          id={`${idPrefix}-dhcp-reject`}
          label={rejectLabel}
          values={d.reject}
          onChange={(reject) => setDhcp({ reject })}
          draft={drafts.reject}
          onDraftChange={(reject) => onDraftsChange({ reject })}
          placeholder="192.0.2.1"
          addLabel={tc("addValue", { label: rejectLabel })}
          removeLabel={(value) => tc("removeValue", { value })}
          disabled={disabled}
        />
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(DHCP_FLAG_LABELS) as (keyof typeof DHCP_FLAG_LABELS)[]).map((k) => (
            <CheckField
              key={k}
              id={`${idPrefix}-dhcp-${k}`}
              label={t(`fields.${DHCP_FLAG_LABELS[k]}`)}
              checked={d[k]}
              onChange={(v) => setDhcp({ [k]: v })}
              disabled={disabled}
            />
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <SectionTitle>{t("fields.dhcpv6Options")}</SectionTitle>
        <TextField
          id={`${idPrefix}-dhcpv6-duid`}
          label="DUID"
          value={d6.duid}
          onChange={(duid) => setDhcpv6({ duid })}
          placeholder="00:01:00:01"
          disabled={disabled}
          mono
        />
        <div className="grid grid-cols-2 gap-2">
          {v6Flags
            .filter((f) => f.shown)
            .map((f) => (
              <CheckField
                key={f.key}
                id={`${idPrefix}-dhcpv6-${f.key}`}
                label={f.label}
                checked={Boolean(d6[f.key])}
                onChange={(v) => setDhcpv6({ [f.key]: v })}
                disabled={disabled}
              />
            ))}
        </div>
        <PrefixDelegationEditor
          idPrefix={idPrefix}
          rows={d6.pd}
          stored={storedPd}
          onChange={(pd) => setDhcpv6({ pd })}
          ownName={ownName}
          caps={caps}
          disabled={disabled}
          lengthPlaceholder={pdLengthPlaceholder}
        />
      </div>
    </div>
  );
}

// ============================================================================
// Mirroring and redirect
// ============================================================================

type MirrorForm = Pick<SubForm, "mirror_ingress" | "mirror_egress" | "redirect">;

/**
 * Mirror and redirect targets; `ownName` (the interface or VLAN itself) is not
 * offered, unless `offerSelf` for the mirror picks (a level whose device takes a
 * mirror to itself); a redirect never offers it.
 */
export function MirrorFields({
  idPrefix,
  form,
  onChange,
  disabled,
  ownName,
  offerSelf = false,
}: {
  idPrefix: string;
  form: MirrorForm;
  onChange: (patch: Partial<MirrorForm>) => void;
  disabled: boolean;
  ownName: string;
  offerSelf?: boolean;
}) {
  const t = useTranslations("ethernet");
  const tc = useTranslations("common");
  const none = { label: tc("none"), value: "" };
  const notSelf = (iface: { name: string }) => iface.name !== ownName;
  const picks = [
    { key: "mirror_ingress", label: t("fields.mirrorIngress"), self: offerSelf },
    { key: "mirror_egress", label: t("fields.mirrorEgress"), self: offerSelf },
    { key: "redirect", label: t("fields.redirect"), self: false },
  ] as const;
  return (
    <div className="space-y-3">
      <SectionTitle>{t("fields.trafficMirroring")}</SectionTitle>
      {picks.map((p) => (
        <div key={p.key} className="space-y-2">
          <Label htmlFor={`${idPrefix}-${p.key}`}>{p.label}</Label>
          <InterfaceSelect
            id={`${idPrefix}-${p.key}`}
            value={form[p.key]}
            onValueChange={(value) => onChange({ [p.key]: value })}
            filter={p.self ? undefined : notSelf}
            noneOption={none}
            disabled={disabled}
          />
        </div>
      ))}
    </div>
  );
}

// ============================================================================
// EAPoL
// ============================================================================

/** The PKI objects the EAPoL picks offer, and the error of a failed read. */
export interface EapolPki {
  /** Certificates without a password-protected key. */
  certificates: string[];
  cas: string[];
  error: string | null;
}

/**
 * The PKI certificates and CAs, read while `enabled` (the dialog is open and
 * the device has EAPoL); a refused read (403) leaves them empty without an
 * error.
 */
export function useEapolPki(enabled: boolean): EapolPki {
  const tPki = useTranslations("pki");
  const [pki, setPki] = useState<PKIConfigResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    pkiService
      .getConfig()
      .then((config) => {
        if (!cancelled) setPki(config);
      })
      .catch((err) => {
        if (cancelled || isRefused(err)) return;
        setError(answeredMessage(err, tPki("page.failedToLoad")));
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, tPki]);
  return {
    certificates: (pki?.certificates ?? []).filter((c) => !c.password_protected).map((c) => c.name),
    cas: (pki?.ca ?? []).map((c) => c.name),
    error,
  };
}

/** The EAPoL certificate, CA certificates and passphrase (masked when stored). */
export function EapolFields({
  idPrefix,
  eapol,
  onChange,
  pki,
  disabled,
}: {
  idPrefix: string;
  eapol: EapolForm;
  onChange: (eapol: EapolForm) => void;
  pki: EapolPki;
  disabled: boolean;
}) {
  const t = useTranslations("ethernet");
  // A loaded CA the PKI list lacks stays listed, so the edit does not drop it.
  const caNames = [...new Set([...pki.cas, ...eapol.ca_certificate])];
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-eapol-certificate`}>{t("modal.eapolCertificate")}</Label>
        <NamedListSelect
          id={`${idPrefix}-eapol-certificate`}
          value={eapol.certificate}
          names={pki.certificates}
          onValueChange={(certificate) => onChange({ ...eapol, certificate })}
          disabled={disabled}
        />
      </div>
      <div className="space-y-2">
        <p id={`${idPrefix}-eapol-ca-label`} className="text-sm font-medium">
          {t("modal.eapolCaCertificates")}
        </p>
        {caNames.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("modal.noCas")}</p>
        ) : (
          <div role="group" aria-labelledby={`${idPrefix}-eapol-ca-label`} className="grid grid-cols-2 gap-2 rounded-md border p-3">
            {caNames.map((name) => (
              <label key={name} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={eapol.ca_certificate.includes(name)}
                  onCheckedChange={(v) =>
                    onChange({
                      ...eapol,
                      ca_certificate: v
                        ? [...eapol.ca_certificate, name]
                        : eapol.ca_certificate.filter((x) => x !== name),
                    })
                  }
                  disabled={disabled}
                />
                <span className="font-mono">{name}</span>
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-eapol-passphrase`}>{t("modal.passphrase")}</Label>
        <SecretInput
          id={`${idPrefix}-eapol-passphrase`}
          value={eapol.passphrase}
          onChange={(e) => onChange({ ...eapol, passphrase: e.target.value })}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
