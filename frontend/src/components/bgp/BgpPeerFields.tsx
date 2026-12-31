"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { BgpCapabilities, BgpNeighbor, BgpPeerGroup } from "@/lib/api/bgp";
import { bgpRange, remoteAsWords } from "@/lib/api/bgp-ranges";
import {
  BGP_LOCAL_AS_MODES,
  BGP_UPDATE_SOURCE_KINDS,
  blankPeerAf,
  type BgpLocalAsMode,
  type BgpPeerAfDraft,
  type BgpPeerDraft,
  type BgpPeerKind,
  type BgpUpdateSourceKind,
} from "@/lib/api/bgp-save-ops";
import { BgpPeerAfFields, type BgpPolicyNames } from "./BgpPeerAfFields";

const LOCAL_AS_MODE_KEYS = {
  plain: "form.localAsModes.plain",
  "no-prepend": "form.localAsModes.noPrepend",
  "replace-as": "form.localAsModes.replaceAs",
} as const satisfies Record<BgpLocalAsMode, string>;

type PeerFlag = {
  [K in keyof BgpPeerDraft]: BgpPeerDraft[K] extends boolean ? K : never;
}[keyof BgpPeerDraft];

export interface BgpPeerFieldsProps {
  kind: BgpPeerKind;
  /** Element id prefix of the modal (`bgp-neighbor`, `bgp-pg`). */
  idPrefix: string;
  draft: BgpPeerDraft;
  update: (patch: Partial<BgpPeerDraft>) => void;
  /** The loaded neighbor or peer-group; null for a new one. */
  stored: BgpNeighbor | BgpPeerGroup | null;
  capabilities: BgpCapabilities | null | undefined;
  policyNames: BgpPolicyNames;
  bfdProfileNames: string[];
  /** The router's own addresses (`config.local_addresses`): the pick list of an update-source address. */
  localAddresses: string[];
  /** The catalog name of an address family. */
  formatAfi: (afi: string) => string;
  /** The modal is saving. */
  disabled: boolean;
  /** An interface neighbor sets its remote-as under the interface node. */
  hideRemoteAs?: boolean;
  /** Neighbor-only controls, placed where their siblings are. */
  basicTop?: ReactNode;
  basicExtra?: ReactNode;
  flagsExtra?: ReactNode;
  timers?: ReactNode;
  advancedExtra?: ReactNode;
}

/**
 * The leaves a neighbor and a peer-group share: both trees take them, so both
 * modals render this. A control shows only when the device has its leaf.
 */
export function BgpPeerFields({
  kind,
  idPrefix,
  draft,
  update,
  stored,
  capabilities,
  policyNames,
  bfdProfileNames,
  localAddresses,
  formatAfi,
  disabled,
  hideRemoteAs,
  basicTop,
  basicExtra,
  flagsExtra,
  timers,
  advancedExtra,
}: BgpPeerFieldsProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const features = capabilities?.features;
  const ranges = capabilities?.ranges;
  const id = (suffix: string) => `${idPrefix}-${suffix}`;
  const words = remoteAsWords(features?.remote_as?.values, Boolean(features?.remote_as_auto?.supported));
  const afis = capabilities?.address_family_types?.[kind] || [];
  const discard = stored?.path_attribute?.discard || [];

  const check = (field: PeerFlag, label: string, destructive = false) => (
    <div className="flex items-center space-x-3">
      <Checkbox
        id={id(field)}
        checked={draft[field]}
        disabled={disabled}
        onCheckedChange={(checked) => update({ [field]: checked === true })}
      />
      <Label htmlFor={id(field)} className={destructive ? "cursor-pointer text-destructive" : "cursor-pointer"}>
        {label}
      </Label>
    </div>
  );

  const updateBfd = (patch: Partial<BgpPeerDraft["bfd"]>) => update({ bfd: { ...draft.bfd, ...patch } });

  const toggleAf = (afi: string) => {
    const next = { ...draft.address_families };
    if (next[afi]) delete next[afi];
    // Re-enabling a loaded family keeps the leaves this modal does not show.
    else next[afi] = stored?.address_families[afi] ? { ...stored.address_families[afi] } : blankPeerAf();
    update({ address_families: next });
  };

  const updateAf = <K extends keyof BgpPeerAfDraft>(afi: string, field: K, value: BgpPeerAfDraft[K]) =>
    update({
      address_families: {
        ...draft.address_families,
        [afi]: { ...(draft.address_families[afi] || blankPeerAf()), [field]: value },
      },
    });

  return (
    <div className="space-y-6 pb-2">
      <div className="space-y-3">
        <h4 className="text-sm font-medium">{t("form.basicSettings")}</h4>
        <div className="space-y-4 rounded-lg border p-3">
          {basicTop}
          {!hideRemoteAs && (
            <div className="space-y-2">
              <Label htmlFor={id("remote-as")}>{t("form.remoteAs")}</Label>
              <Input
                id={id("remote-as")}
                value={draft.remote_as}
                disabled={disabled}
                onChange={(e) => update({ remote_as: e.target.value })}
                placeholder={t("form.remoteAsPlaceholder", { words: words.join(t("listSeparator")) })}
              />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor={id("description")}>{tc("description")}</Label>
            <Input
              id={id("description")}
              value={draft.description}
              disabled={disabled}
              onChange={(e) => update({ description: e.target.value })}
            />
          </div>
          {basicExtra}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor={id("update-source-kind")}>{t("form.updateSource")}</Label>
              <Select
                value={draft.update_source_kind}
                disabled={disabled}
                onValueChange={(v) => update({ update_source_kind: v as BgpUpdateSourceKind, update_source: "" })}
              >
                <SelectTrigger id={id("update-source-kind")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BGP_UPDATE_SOURCE_KINDS.map((source) => (
                    <SelectItem key={source} value={source}>
                      {source === "none" ? tc("none") : source === "interface" ? t("neighborModal.interface") : t("neighborModal.address")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {draft.update_source_kind === "interface" && (
              <div className="space-y-2">
                <Label htmlFor={id("update-source")}>{t("neighborModal.interface")}</Label>
                <InterfaceSelect
                  id={id("update-source")}
                  value={draft.update_source}
                  disabled={disabled}
                  onValueChange={(value) => update({ update_source: value })}
                />
              </div>
            )}
            {draft.update_source_kind === "address" && (
              <div className="space-y-2">
                <Label htmlFor={id("update-source")}>{t("neighborModal.address")}</Label>
                {/* A stored address the router does not own stays in the list. */}
                <NamedListSelect
                  id={id("update-source")}
                  value={draft.update_source}
                  names={localAddresses}
                  disabled={disabled}
                  onValueChange={(value) => update({ update_source: value })}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-medium">{t("form.statusOptions")}</h4>
        <div className="space-y-3 rounded-lg border p-3">
          {check("shutdown", t("content.params.flags.shutdown.label"), true)}
          {check("passive", t("form.passive"))}
          {(kind === "neighbor" || features?.peer_group_solo?.supported) && check("solo", t("form.solo"))}
          {features?.[`${kind}_link_state`]?.supported && check("link_state", t("form.linkState"))}
          {check("override_capability", t("form.overrideCapability"))}
          {check("disable_capability_negotiation", t("form.disableCapNeg"))}
          {check("disable_connected_check", t("form.disableConnectedCheck"))}
          {flagsExtra}
        </div>
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-medium">{t("content.bfd")}</h4>
        <div className="space-y-4 rounded-lg border p-3">
          <div className="flex items-center space-x-3">
            <Checkbox
              id={id("bfd-enabled")}
              checked={draft.bfd.enabled}
              disabled={disabled}
              onCheckedChange={(checked) => updateBfd({ enabled: checked === true })}
            />
            <Label htmlFor={id("bfd-enabled")} className="cursor-pointer">{t("form.enableBfd")}</Label>
          </div>
          {draft.bfd.enabled && (
            <>
              <div className="flex items-center space-x-3">
                <Checkbox
                  id={id("bfd-control-plane")}
                  checked={draft.bfd.check_control_plane_failure}
                  disabled={disabled}
                  onCheckedChange={(checked) => updateBfd({ check_control_plane_failure: checked === true })}
                />
                <Label htmlFor={id("bfd-control-plane")} className="cursor-pointer">{t("form.checkControlPlane")}</Label>
              </div>
              <div className="space-y-2">
                <Label htmlFor={id("bfd-profile")}>{t("form.bfdProfile")}</Label>
                <NamedListSelect
                  id={id("bfd-profile")}
                  value={draft.bfd.profile}
                  names={bfdProfileNames}
                  disabled={disabled}
                  onValueChange={(profile) => updateBfd({ profile })}
                />
              </div>
              {features?.[`${kind}_bfd_strict`]?.supported && (
                <div className="space-y-3">
                  <div className="flex items-center space-x-3">
                    <Checkbox
                      id={id("bfd-strict")}
                      checked={draft.bfd.strict}
                      disabled={disabled}
                      onCheckedChange={(checked) => updateBfd({ strict: checked === true })}
                    />
                    <Label htmlFor={id("bfd-strict")} className="cursor-pointer">{t("form.bfdStrict")}</Label>
                  </div>
                  {draft.bfd.strict && (
                    <NumberField
                      id={id("bfd-hold")}
                      label={t("form.bfdStrictHoldTime")}
                      value={draft.bfd.strict_hold_time}
                      onChange={(value) => updateBfd({ strict_hold_time: value })}
                      range={bgpRange(ranges, "bfd_strict_hold_time")}
                      disabled={disabled}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-medium">{t("form.capability")}</h4>
        <div className="space-y-3 rounded-lg border p-3">
          {([
            ["dynamic", t("form.dynamic")],
            ["extended_nexthop", t("form.extendedNexthop")],
            ["software_version", t("form.softwareVersion")],
          ] as const).map(([name, label]) => (
            <div key={name} className="flex items-center space-x-3">
              <Checkbox
                id={id(`cap-${name}`)}
                checked={draft.capability[name]}
                disabled={disabled}
                onCheckedChange={(checked) => update({ capability: { ...draft.capability, [name]: checked === true } })}
              />
              <Label htmlFor={id(`cap-${name}`)} className="cursor-pointer">{label}</Label>
            </div>
          ))}
        </div>
      </div>

      {timers}

      <div className="space-y-3">
        <h4 className="text-sm font-medium">{t("form.advanced")}</h4>
        <div className="space-y-4 rounded-lg border p-3">
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id={id("ebgp-multihop")}
              label={t("form.ebgpMultihop")}
              value={draft.ebgp_multihop}
              onChange={(value) => update({ ebgp_multihop: value })}
              range={bgpRange(ranges, "ebgp_multihop")}
              disabled={disabled}
            />
            <NumberField
              id={id("ttl-security-hops")}
              label={t("form.ttlSecurityHops")}
              value={draft.ttl_security_hops}
              onChange={(value) => update({ ttl_security_hops: value })}
              range={bgpRange(ranges, "ttl_security_hops")}
              disabled={disabled}
            />
            <NumberField
              id={id("port")}
              label={tc("port")}
              value={draft.port}
              onChange={(value) => update({ port: value })}
              range={bgpRange(ranges, "port")}
              disabled={disabled}
            />
            {advancedExtra}
          </div>

          <div className="space-y-2">
            <Label htmlFor={id("password")}>{tc("password")}</Label>
            <SecretInput
              id={id("password")}
              value={draft.password}
              disabled={disabled}
              onChange={(e) => update({ password: e.target.value })}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor={id("graceful-restart")}>{t("form.gracefulRestart")}</Label>
            <NamedListSelect
              id={id("graceful-restart")}
              value={draft.graceful_restart}
              names={features?.graceful_restart?.values || []}
              disabled={disabled}
              onValueChange={(value) => update({ graceful_restart: value })}
              labels={{
                enable: t("form.grEnable"),
                disable: t("form.grDisable"),
                "restart-helper": t("form.grRestartHelper"),
              }}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id={id("local-as")}
              label={t("form.localAs")}
              value={draft.local_as}
              onChange={(value) => update({ local_as: value })}
              range={bgpRange(ranges, "asn")}
              disabled={disabled}
            />
            <div className="space-y-2">
              <Label htmlFor={id("local-as-mode")}>{t("form.localAsMode")}</Label>
              <Select
                value={draft.local_as_mode}
                disabled={disabled || !draft.local_as.trim()}
                onValueChange={(mode) => update({ local_as_mode: mode as BgpLocalAsMode })}
              >
                <SelectTrigger id={id("local-as-mode")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BGP_LOCAL_AS_MODES.map((mode) => (
                    <SelectItem key={mode} value={mode}>{t(LOCAL_AS_MODE_KEYS[mode])}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {features?.local_role?.supported && (
            <>
              <div className="space-y-2">
                <Label htmlFor={id("local-role")}>{t("form.localRole")}</Label>
                <NamedListSelect
                  id={id("local-role")}
                  value={draft.local_role}
                  names={features.local_role.values || []}
                  disabled={disabled}
                  onValueChange={(role) => update({ local_role: role })}
                  labels={{
                    provider: t("form.roleProvider"),
                    customer: t("form.roleCustomer"),
                    "rs-server": t("form.roleRsServer"),
                    "rs-client": t("form.roleRsClient"),
                    peer: t("form.rolePeer"),
                  }}
                />
              </div>
              <div className="flex items-center space-x-3 pl-1">
                <Checkbox
                  id={id("local-role-strict")}
                  checked={Boolean(draft.local_role) && draft.local_role_strict}
                  disabled={disabled || !draft.local_role}
                  onCheckedChange={(checked) => update({ local_role_strict: checked === true })}
                />
                <Label htmlFor={id("local-role-strict")} className="cursor-pointer">{t("form.strictMode")}</Label>
              </div>
            </>
          )}

          {features?.path_attribute?.supported && (
            <NumberField
              id={id("treat-as-withdraw")}
              label={t("form.treatAsWithdraw")}
              value={draft.treat_as_withdraw}
              onChange={(value) => update({ treat_as_withdraw: value })}
              range={bgpRange(ranges, "path_attribute")}
              disabled={disabled}
            />
          )}
          {discard.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm">
                {t("form.discardAttributes", { values: discard.join(t("listSeparator")) })}
              </p>
              <FormErrorLine message={t("form.discardLocked")} />
            </div>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-medium">{t("form.addressFamilies")}</h4>
        <div className="space-y-4 rounded-lg border p-3">
          {afis.length === 0 && <p className="text-sm text-muted-foreground">{t("neighborModal.noAfTypes")}</p>}
          {afis.map((afi) => {
            const af = draft.address_families[afi];
            return (
              <div key={afi} className="space-y-3">
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id={id(`af-${afi}`)}
                    checked={Boolean(af)}
                    disabled={disabled}
                    onCheckedChange={() => toggleAf(afi)}
                  />
                  <Label htmlFor={id(`af-${afi}`)} className="cursor-pointer font-medium">
                    {formatAfi(afi)}
                  </Label>
                </div>
                {af && (
                  <div className="ml-7 rounded-lg border p-3">
                    <BgpPeerAfFields
                      idPrefix={id("af")}
                      afi={afi}
                      af={af}
                      leaves={capabilities?.address_family_leaves?.[kind]?.[afi] || []}
                      names={policyNames}
                      ranges={ranges}
                      disabled={disabled}
                      onChange={(field, value) => updateAf(afi, field, value)}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
