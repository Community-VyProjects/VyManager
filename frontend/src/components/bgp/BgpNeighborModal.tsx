"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { thrownMessage } from "@/lib/api-error";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NONE_SENTINEL } from "@/lib/named-list-select-options";
import {
  ADVERTISEMENT_INTERVAL_RANGE,
  ASN_RANGE,
  BFD_HOLD_TIME_RANGE,
  CONNECT_TIMER_RANGE,
  EBGP_MULTIHOP_RANGE,
  HOLDTIME_RANGE,
  KEEPALIVE_RANGE,
  labeledUnicastConflict,
  NEIGHBOR_RANGES,
  peerProblem,
  PORT_RANGE,
  remoteAsNumber,
  remoteAsWordProblem,
  sameNeighborAddress,
  TTL_SECURITY_RANGE,
  type NeighborRangeField,
  type PeerGroupMember,
} from "@/lib/api/bgp-ranges";
import { firstRangeProblem } from "@/lib/validators/number-range";
import { AlertCircle, Loader2 } from "lucide-react";
import type {
  BgpNeighbor,
  BgpNeighborAddressFamilyConfig,
  BgpCapabilities,
} from "@/lib/api/bgp";
import {
  bgpNeighborInterfaceForm,
  bgpNeighborInterfaceFromForm,
  bgpNeighborInterfaceProblem,
  bgpPasswordProblem,
  bgpPeerAfProblem,
  blankPeerAf,
  type BgpNeighborInterfaceForm,
  type BgpNeighborInterfaceMode,
} from "@/lib/api/bgp-save-ops";
import { BgpPeerAfFields, type BgpPolicyNames } from "./BgpPeerAfFields";
import { isIPAddress } from "@/lib/validators/ip-address";

// ============================================================================
// Types
// ============================================================================

interface BgpNeighborModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (neighbor: BgpNeighbor) => Promise<void>;
  existingNeighbor?: BgpNeighbor | null;
  peerGroups: string[];
  /** Remote-as each configured peer group sets, by name (null when it sets none). */
  peerGroupRemoteAs: Record<string, string | null>;
  /** Configured neighbors of each peer group, by peer-group name. */
  peerGroupMembers: Record<string, PeerGroupMember[]>;
  systemAs: string | null;
  configuredAddresses: string[];
  policyNames: BgpPolicyNames;
  /** `parameters deterministic-med` is set (addpath-tx-per-as needs it). */
  deterministicMed: boolean;
  bfdProfileNames: string[];
  capabilities?: BgpCapabilities | null;
}

// ============================================================================
// Helpers
// ============================================================================

/** Label of each range-checked field, for the range error. */
const RANGE_LABEL_KEYS = {
  ebgpMultihop: "form.ebgpMultihop",
  ttlSecurityHops: "form.ttlSecurityHops",
  port: "neighborModal.port",
  advertisementInterval: "neighborModal.advertisementInterval",
  connect: "neighborModal.connectTimer",
  keepalive: "neighborModal.keepalive",
  holdtime: "neighborModal.holdtime",
  bfdHoldTime: "form.bfdStrictHoldTime",
  localAs: "form.localAs",
  remoteAs: "form.remoteAs",
} as const satisfies Record<NeighborRangeField, string>;

/** Interface-node modes offered on create (the node is required) and on edit. */
// No "remove the session" mode: an interface neighbor without its session is
// refused (remote-as must be set); deleting the neighbor removes it.
const INTERFACE_MODES = ["standard", "v6only"] as const satisfies readonly BgpNeighborInterfaceMode[];
type InterfaceSessionMode = (typeof INTERFACE_MODES)[number];

const INTERFACE_MODE_LABEL_KEYS = {
  standard: "neighborModal.interfaceModeStandard",
  v6only: "neighborModal.interfaceModeV6only",
} as const satisfies Record<InterfaceSessionMode, string>;

// ============================================================================
// Component
// ============================================================================

export function BgpNeighborModal({
  open,
  onOpenChange,
  onSubmit,
  existingNeighbor,
  peerGroups,
  peerGroupRemoteAs,
  peerGroupMembers,
  systemAs,
  configuredAddresses,
  policyNames,
  deterministicMed,
  bfdProfileNames,
  capabilities,
}: BgpNeighborModalProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const isEditMode = !!existingNeighbor;

  // --------------------------------------------------------------------------
  // Basic fields
  // --------------------------------------------------------------------------
  const [address, setAddress] = useState("");
  /** The neighbor id is an interface name (unnumbered peering), not an address. */
  const [byInterface, setByInterface] = useState(false);
  const [ifaceMode, setIfaceMode] = useState<BgpNeighborInterfaceMode>("standard");
  const [ifaceRemoteAs, setIfaceRemoteAs] = useState("");
  const [ifacePeerGroup, setIfacePeerGroup] = useState("");
  const [remoteAs, setRemoteAs] = useState("");
  const [description, setDescription] = useState("");
  const [peerGroup, setPeerGroup] = useState("");
  const [updateSource, setUpdateSource] = useState("");

  // --------------------------------------------------------------------------
  // Status & Options (boolean flags)
  // --------------------------------------------------------------------------
  const [shutdown, setShutdown] = useState(false);
  const [passive, setPassive] = useState(false);
  const [solo, setSolo] = useState(false);
  const [linkState, setLinkState] = useState(false);
  const [enforceFirstAs, setEnforceFirstAs] = useState(false);
  const [overrideCapability, setOverrideCapability] = useState(false);
  const [strictCapabilityMatch, setStrictCapabilityMatch] = useState(false);
  const [disableCapabilityNegotiation, setDisableCapabilityNegotiation] =
    useState(false);
  const [disableConnectedCheck, setDisableConnectedCheck] = useState(false);

  // --------------------------------------------------------------------------
  // BFD
  // --------------------------------------------------------------------------
  const [bfdEnabled, setBfdEnabled] = useState(false);
  const [bfdCheckControlPlane, setBfdCheckControlPlane] = useState(false);
  const [bfdProfile, setBfdProfile] = useState("");
  const [bfdStrict, setBfdStrict] = useState(false);
  const [bfdStrictHoldTime, setBfdStrictHoldTime] = useState("");

  // --------------------------------------------------------------------------
  // Capability
  // --------------------------------------------------------------------------
  const [capDynamic, setCapDynamic] = useState(false);
  const [capExtendedNexthop, setCapExtendedNexthop] = useState(false);
  const [capSoftwareVersion, setCapSoftwareVersion] = useState(false);

  // --------------------------------------------------------------------------
  // Timers
  // --------------------------------------------------------------------------
  const [timerConnect, setTimerConnect] = useState("");
  const [timerKeepalive, setTimerKeepalive] = useState("");
  const [timerHoldtime, setTimerHoldtime] = useState("");

  // --------------------------------------------------------------------------
  // Advanced
  // --------------------------------------------------------------------------
  const [ebgpMultihop, setEbgpMultihop] = useState("");
  const [advertisementInterval, setAdvertisementInterval] = useState("");
  const [ttlSecurityHops, setTtlSecurityHops] = useState("");
  const [password, setPassword] = useState("");
  const [port, setPort] = useState("");
  const [gracefulRestart, setGracefulRestart] = useState("");
  const [localAsAsn, setLocalAsAsn] = useState("");
  const [localAsNoPrependReplaceAs, setLocalAsNoPrependReplaceAs] =
    useState(false);
  const [localRole, setLocalRole] = useState("");
  const [localRoleStrict, setLocalRoleStrict] = useState(false);

  // --------------------------------------------------------------------------
  // Address Families
  // --------------------------------------------------------------------------
  const [addressFamilies, setAddressFamilies] = useState<
    Record<string, BgpNeighborAddressFamilyConfig>
  >({});

  // --------------------------------------------------------------------------
  // UI state
  // --------------------------------------------------------------------------
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // --------------------------------------------------------------------------
  // Available AFI list from capabilities
  // --------------------------------------------------------------------------
  const availableAFIs: string[] =
    capabilities?.address_family_types?.neighbor ?? [];
  const remoteAsAuto = Boolean(capabilities?.features.remote_as_auto?.supported);

  // --------------------------------------------------------------------------
  // Populate / reset form
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (open) {
      if (existingNeighbor) {
        setAddress(existingNeighbor.address);
        setByInterface(!isIPAddress(existingNeighbor.address));
        const loadedIface = bgpNeighborInterfaceForm(existingNeighbor.interface);
        setIfaceMode(loadedIface.mode);
        setIfaceRemoteAs(loadedIface.remoteAs);
        setIfacePeerGroup(loadedIface.peerGroup);
        setRemoteAs(existingNeighbor.remote_as || "");
        setDescription(existingNeighbor.description || "");
        setPeerGroup(existingNeighbor.peer_group || "");
        setUpdateSource(existingNeighbor.update_source || "");

        setShutdown(existingNeighbor.shutdown);
        setPassive(existingNeighbor.passive);
        setSolo(existingNeighbor.solo);
        setLinkState(existingNeighbor.link_state);
        setEnforceFirstAs(existingNeighbor.enforce_first_as);
        setOverrideCapability(existingNeighbor.override_capability);
        setStrictCapabilityMatch(existingNeighbor.strict_capability_match);
        setDisableCapabilityNegotiation(
          existingNeighbor.disable_capability_negotiation
        );
        setDisableConnectedCheck(existingNeighbor.disable_connected_check);

        setBfdEnabled(existingNeighbor.bfd.enabled);
        setBfdCheckControlPlane(
          existingNeighbor.bfd.check_control_plane_failure
        );
        setBfdProfile(existingNeighbor.bfd.profile || "");
        setBfdStrict(existingNeighbor.bfd.strict);
        setBfdStrictHoldTime(
          existingNeighbor.bfd.strict_hold_time != null
            ? String(existingNeighbor.bfd.strict_hold_time)
            : ""
        );

        setCapDynamic(existingNeighbor.capability.dynamic);
        setCapExtendedNexthop(existingNeighbor.capability.extended_nexthop);
        setCapSoftwareVersion(existingNeighbor.capability.software_version);

        setTimerConnect(
          existingNeighbor.timers.connect != null
            ? String(existingNeighbor.timers.connect)
            : ""
        );
        setTimerKeepalive(
          existingNeighbor.timers.keepalive != null
            ? String(existingNeighbor.timers.keepalive)
            : ""
        );
        setTimerHoldtime(
          existingNeighbor.timers.holdtime != null
            ? String(existingNeighbor.timers.holdtime)
            : ""
        );

        setEbgpMultihop(
          existingNeighbor.ebgp_multihop != null
            ? String(existingNeighbor.ebgp_multihop)
            : ""
        );
        setAdvertisementInterval(
          existingNeighbor.advertisement_interval != null
            ? String(existingNeighbor.advertisement_interval)
            : ""
        );
        setTtlSecurityHops(
          existingNeighbor.ttl_security_hops != null
            ? String(existingNeighbor.ttl_security_hops)
            : ""
        );
        setPassword(existingNeighbor.password || "");
        setPort(
          existingNeighbor.port != null ? String(existingNeighbor.port) : ""
        );
        setGracefulRestart(existingNeighbor.graceful_restart || "");
        setLocalAsAsn(existingNeighbor.local_as.asn || "");
        setLocalAsNoPrependReplaceAs(
          existingNeighbor.local_as.no_prepend_replace_as
        );
        setLocalRole(existingNeighbor.local_role || "");
        setLocalRoleStrict(existingNeighbor.local_role_strict);

        setAddressFamilies({ ...existingNeighbor.address_families });
        setError(null);
      } else {
        resetForm();
      }
    }
  }, [open, existingNeighbor]);

  const resetForm = () => {
    setAddress("");
    setByInterface(false);
    setIfaceMode("standard");
    setIfaceRemoteAs("");
    setIfacePeerGroup("");
    setRemoteAs("");
    setDescription("");
    setPeerGroup("");
    setUpdateSource("");

    setShutdown(false);
    setPassive(false);
    setSolo(false);
    setLinkState(false);
    setEnforceFirstAs(false);
    setOverrideCapability(false);
    setStrictCapabilityMatch(false);
    setDisableCapabilityNegotiation(false);
    setDisableConnectedCheck(false);

    setBfdEnabled(false);
    setBfdCheckControlPlane(false);
    setBfdProfile("");
    setBfdStrict(false);
    setBfdStrictHoldTime("");

    setCapDynamic(false);
    setCapExtendedNexthop(false);
    setCapSoftwareVersion(false);

    setTimerConnect("");
    setTimerKeepalive("");
    setTimerHoldtime("");

    setEbgpMultihop("");
    setAdvertisementInterval("");
    setTtlSecurityHops("");
    setPassword("");
    setPort("");
    setGracefulRestart("");
    setLocalAsAsn("");
    setLocalAsNoPrependReplaceAs(false);
    setLocalRole("");
    setLocalRoleStrict(false);

    setAddressFamilies({});
    setError(null);
  };

  const handleClose = () => {
    resetForm();
    onOpenChange(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && !loading) handleClose();
  };

  // --------------------------------------------------------------------------
  // Address family helpers
  // --------------------------------------------------------------------------
  const toggleAF = (afi: string) => {
    setAddressFamilies((prev) => {
      const next = { ...prev };
      if (next[afi]) {
        delete next[afi];
      } else {
        // Re-enabling a loaded family keeps the leaves this modal does not show.
        next[afi] = existingNeighbor?.address_families[afi]
          ? { ...existingNeighbor.address_families[afi] }
          : blankPeerAf();
      }
      return next;
    });
  };

  const updateAfField = (
    afi: string,
    field: keyof BgpNeighborAddressFamilyConfig,
    value: string | number | boolean | null
  ) => {
    setAddressFamilies((prev) => ({
      ...prev,
      [afi]: {
        ...(prev[afi] || blankPeerAf()),
        [field]: value,
      },
    }));
  };

  // --------------------------------------------------------------------------
  // Validation
  // --------------------------------------------------------------------------
  const interfaceForm = (): BgpNeighborInterfaceForm => ({
    mode: ifaceMode,
    remoteAs: ifaceRemoteAs,
    peerGroup: ifacePeerGroup,
  });

  const validateForm = (): string | null => {
    const trimmed = address.trim();
    if (!trimmed) {
      return t(byInterface ? "neighborModal.interfaceRequired" : "neighborModal.addressRequired");
    }
    if (!isEditMode && !byInterface && !isIPAddress(trimmed)) {
      return t("neighborModal.addressInvalid");
    }
    if (!isEditMode && configuredAddresses.some((a) => sameNeighborAddress(a, trimmed))) {
      return t("neighborModal.addressExists", { address: trimmed });
    }
    const remoteAsWord = remoteAsWordProblem(remoteAs, remoteAsAuto);
    if (remoteAsWord) return t(`form.${remoteAsWord}`, { ...ASN_RANGE });
    const passwordProblem = bgpPasswordProblem(password, existingNeighbor?.password);
    if (passwordProblem) return t(passwordProblem.key);
    const range = firstRangeProblem(
      {
        ebgpMultihop,
        ttlSecurityHops,
        port,
        advertisementInterval,
        connect: timerConnect,
        keepalive: timerKeepalive,
        holdtime: timerHoldtime,
        bfdHoldTime: bfdEnabled && bfdStrict ? bfdStrictHoldTime : "",
        localAs: localAsAsn,
        remoteAs: remoteAsNumber(remoteAs),
      },
      NEIGHBOR_RANGES,
    );
    if (range) {
      return t("form.rangeInvalid", {
        field: t(RANGE_LABEL_KEYS[range.field]),
        min: range.range.min,
        max: range.range.max,
      });
    }
    const problem = peerProblem({
      localAs: localAsAsn,
      systemAs,
      remoteAs,
      ebgpMultihop,
      ttlSecurityHops,
      overrideCapability,
      strictCapabilityMatch,
      password,
      routeReflectorClient: Object.values(addressFamilies).some((af) => af.route_reflector_client),
      neighbor: {
        address: trimmed,
        peerGroup,
        peerGroupRemoteAs: peerGroupRemoteAs[peerGroup],
        memberRemoteAs: (peerGroupMembers[peerGroup] ?? [])
          .filter((m) => !sameNeighborAddress(m.address, trimmed))
          .map((m) => m.remoteAs),
      },
    });
    if (problem) {
      return t(`form.${problem}`);
    }
    if (byInterface) {
      const ifaceProblem = bgpNeighborInterfaceProblem(interfaceForm(), {
        remoteAsAuto: remoteAsAuto,
        routeReflectorClient: Object.values(addressFamilies).some((af) => af.route_reflector_client),
        systemAs,
        localAs: localAsAsn,
        peerGroupRemoteAs,
        memberRemoteAs: (peerGroupMembers[ifacePeerGroup.trim()] ?? [])
          .filter((m) => !sameNeighborAddress(m.address, trimmed))
          .map((m) => m.remoteAs),
      });
      if (ifaceProblem) return t(ifaceProblem.key, ifaceProblem.values);
    }
    const labeledConflict = labeledUnicastConflict(Object.keys(addressFamilies));
    if (labeledConflict) {
      return t("form.unicastWithLabeled", { family: labeledConflict });
    }
    const afProblem = bgpPeerAfProblem(addressFamilies, { deterministicMed });
    if (afProblem) {
      return t(afProblem.key, {
        ...afProblem.values,
        ...(afProblem.fieldKey ? { field: t(afProblem.fieldKey) } : {}),
      });
    }
    return null;
  };

  // --------------------------------------------------------------------------
  // Submit
  // --------------------------------------------------------------------------
  const handleSubmit = async () => {
    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const neighbor: BgpNeighbor = {
        address: address.trim(),
        remote_as: remoteAs.trim() || null,
        description: description.trim() || null,
        peer_group: peerGroup || null,
        update_source: updateSource.trim() || null,
        password: password.trim() || null,
        port: port.trim() ? parseInt(port.trim(), 10) : null,
        shutdown,
        passive,
        solo,
        link_state: linkState,
        enforce_first_as: enforceFirstAs,
        override_capability: overrideCapability,
        strict_capability_match: strictCapabilityMatch,
        disable_capability_negotiation: disableCapabilityNegotiation,
        disable_connected_check: disableConnectedCheck,
        ebgp_multihop: ebgpMultihop.trim()
          ? parseInt(ebgpMultihop.trim(), 10)
          : null,
        advertisement_interval: advertisementInterval.trim()
          ? parseInt(advertisementInterval.trim(), 10)
          : null,
        graceful_restart: gracefulRestart || null,
        local_as: {
          asn: localAsAsn.trim() || null,
          no_prepend_replace_as: localAsAsn.trim() ? localAsNoPrependReplaceAs : false,
        },
        local_role: localRole || null,
        local_role_strict: localRole ? localRoleStrict : false,
        bfd: {
          enabled: bfdEnabled,
          check_control_plane_failure: bfdCheckControlPlane,
          profile: bfdProfile.trim() || null,
          strict: bfdEnabled && bfdStrict,
          strict_hold_time:
            bfdEnabled && bfdStrict && bfdStrictHoldTime.trim()
              ? Number(bfdStrictHoldTime.trim())
              : null,
        },
        capability: {
          dynamic: capDynamic,
          extended_nexthop: capExtendedNexthop,
          software_version: capSoftwareVersion,
        },
        timers: {
          connect: timerConnect.trim()
            ? parseInt(timerConnect.trim(), 10)
            : null,
          keepalive: timerKeepalive.trim()
            ? parseInt(timerKeepalive.trim(), 10)
            : null,
          holdtime: timerHoldtime.trim()
            ? parseInt(timerHoldtime.trim(), 10)
            : null,
        },
        ttl_security_hops: ttlSecurityHops.trim()
          ? parseInt(ttlSecurityHops.trim(), 10)
          : null,
        interface: byInterface ? bgpNeighborInterfaceFromForm(interfaceForm()) : null,
        address_families: addressFamilies,
      };

      await onSubmit(neighbor);
      handleClose();
    } catch (err: unknown) {
      const message = thrownMessage(err, tc("operationFailed"));
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  // --------------------------------------------------------------------------
  // Render
  // --------------------------------------------------------------------------
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("neighborModal.editTitle") : t("neighborModal.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("neighborModal.editDescription", { address: existingNeighbor?.address ?? "" })
              : t("neighborModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

          <div className="space-y-6 pb-2">
            {/* ============================================================ */}
            {/* SECTION 1 - BASIC SETTINGS                                   */}
            {/* ============================================================ */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("form.basicSettings")}</h4>
              <div className="space-y-4 rounded-lg border p-3">
                {/* Neighbor kind: an address, or an interface (unnumbered) */}
                {!isEditMode && (
                  <div className="space-y-2">
                    <Label htmlFor="bgp-neighbor-kind">{t("neighborModal.kind")}</Label>
                    <Select
                      value={byInterface ? "interface" : "address"}
                      onValueChange={(v) => {
                        setByInterface(v === "interface");
                        setAddress("");
                      }}
                    >
                      <SelectTrigger id="bgp-neighbor-kind">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="address">{t("neighborModal.kindAddress")}</SelectItem>
                        <SelectItem value="interface">{t("neighborModal.kindInterface")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {/* Address */}
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-address">
                    {byInterface ? t("neighborModal.interface") : t("neighborModal.address")}
                  </Label>
                  {byInterface && !isEditMode ? (
                    <InterfaceSelect
                      id="bgp-neighbor-address"
                      value={address}
                      onValueChange={setAddress}
                      filter={(iface) => !configuredAddresses.includes(iface.name)}
                    />
                  ) : (
                    <Input
                      id="bgp-neighbor-address"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={t("neighborModal.addressPlaceholder")}
                      disabled={isEditMode}
                      className={isEditMode ? "bg-muted" : ""}
                    />
                  )}
                  <p className="text-xs text-muted-foreground">
                    {byInterface ? t("neighborModal.interfaceHelp") : t("neighborModal.addressHelp")}
                  </p>
                </div>

                {/* Interface node: the session of an unnumbered neighbor */}
                {byInterface && (
                  <div className="space-y-3 rounded-md border p-3">
                    <div className="space-y-2">
                      <Label htmlFor="bgp-neighbor-iface-mode">{t("neighborModal.interfaceMode")}</Label>
                      <Select value={ifaceMode} onValueChange={(v) => setIfaceMode(v as BgpNeighborInterfaceMode)}>
                        <SelectTrigger id="bgp-neighbor-iface-mode">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {INTERFACE_MODES.map((mode) => (
                            <SelectItem key={mode} value={mode}>{t(INTERFACE_MODE_LABEL_KEYS[mode])}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {(ifaceMode === "standard" || ifaceMode === "v6only") && (
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-2">
                          <Label htmlFor="bgp-neighbor-iface-remote-as">{t("form.remoteAs")}</Label>
                          <Input
                            id="bgp-neighbor-iface-remote-as"
                            value={ifaceRemoteAs}
                            onChange={(e) => setIfaceRemoteAs(e.target.value)}
                            placeholder={t(remoteAsAuto ? "form.remoteAsPlaceholderAuto" : "form.remoteAsPlaceholder")}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="bgp-neighbor-iface-peer-group">{t("form.peerGroup")}</Label>
                          <NamedListSelect
                            id="bgp-neighbor-iface-peer-group"
                            value={ifacePeerGroup}
                            names={peerGroups}
                            onValueChange={setIfacePeerGroup}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Remote AS: an interface neighbor sets it under the interface node */}
                {(!byInterface || remoteAs) && (
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-remote-as">{t("form.remoteAs")}</Label>
                  <Input
                    id="bgp-neighbor-remote-as"
                    value={remoteAs}
                    onChange={(e) => setRemoteAs(e.target.value)}
                    placeholder={t(remoteAsAuto ? "form.remoteAsPlaceholderAuto" : "form.remoteAsPlaceholder")}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("neighborModal.remoteAsHelp", { auto: String(remoteAsAuto) })}
                  </p>
                </div>
                )}

                {/* Description */}
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-description">{tc("description")}</Label>
                  <Input
                    id="bgp-neighbor-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={tc("optionalDescription")}
                  />
                </div>

                {/* Peer Group: an interface neighbor sets it under the interface node */}
                {(!byInterface || peerGroup) && (
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-peer-group">{t("form.peerGroup")}</Label>
                  <NamedListSelect id="bgp-neighbor-peer-group" value={peerGroup} names={peerGroups} onValueChange={setPeerGroup} />
                </div>
                )}

                {/* Update Source */}
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-update-source">
                    {t("form.updateSource")}
                  </Label>
                  <Input
                    id="bgp-neighbor-update-source"
                    value={updateSource}
                    onChange={(e) => setUpdateSource(e.target.value)}
                    placeholder={t("form.updateSourcePlaceholder")}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("neighborModal.updateSourceHelp")}
                  </p>
                </div>
              </div>
            </div>

            {/* ============================================================ */}
            {/* SECTION 2 - STATUS & OPTIONS                                 */}
            {/* ============================================================ */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("form.statusOptions")}</h4>
              <div className="space-y-3 rounded-lg border p-3">
                {/* Shutdown */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-shutdown"
                    checked={shutdown}
                    onCheckedChange={(checked) =>
                      setShutdown(checked === true)
                    }
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-shutdown"
                      className="cursor-pointer text-destructive"
                    >
                      {t("form.shutdown")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("neighborModal.shutdownHelp")}
                    </p>
                  </div>
                </div>

                {/* Passive */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-passive"
                    checked={passive}
                    onCheckedChange={(checked) =>
                      setPassive(checked === true)
                    }
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-passive"
                      className="cursor-pointer"
                    >
                      {t("form.passive")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("neighborModal.passiveHelp")}
                    </p>
                  </div>
                </div>

                {/* Solo */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-solo"
                    checked={solo}
                    onCheckedChange={(checked) => setSolo(checked === true)}
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-solo"
                      className="cursor-pointer"
                    >
                      {t("form.solo")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("neighborModal.soloHelp")}
                    </p>
                  </div>
                </div>

                {capabilities?.features.neighbor_link_state?.supported && (
                  <div className="flex items-center space-x-3">
                    <Checkbox
                      id="bgp-neighbor-link-state"
                      checked={linkState}
                      onCheckedChange={(checked) => setLinkState(checked === true)}
                    />
                    <Label htmlFor="bgp-neighbor-link-state" className="cursor-pointer">
                      {t("form.linkState")}
                    </Label>
                  </div>
                )}

                {/* Enforce First AS */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-enforce-first-as"
                    checked={enforceFirstAs}
                    onCheckedChange={(checked) =>
                      setEnforceFirstAs(checked === true)
                    }
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-enforce-first-as"
                      className="cursor-pointer"
                    >
                      {t("neighborModal.enforceFirstAs")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("neighborModal.enforceFirstAsHelp")}
                    </p>
                  </div>
                </div>

                {/* Override Capability */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-override-capability"
                    checked={overrideCapability}
                    onCheckedChange={(checked) =>
                      setOverrideCapability(checked === true)
                    }
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-override-capability"
                      className="cursor-pointer"
                    >
                      {t("form.overrideCapability")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("form.overrideCapabilityHelp")}
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-strict-capability"
                    checked={strictCapabilityMatch}
                    onCheckedChange={(checked) => setStrictCapabilityMatch(checked === true)}
                  />
                  <Label htmlFor="bgp-neighbor-strict-capability" className="cursor-pointer">
                    {t("form.strictCapabilityMatch")}
                  </Label>
                </div>

                {/* Disable Capability Negotiation */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-disable-cap-negotiation"
                    checked={disableCapabilityNegotiation}
                    onCheckedChange={(checked) =>
                      setDisableCapabilityNegotiation(checked === true)
                    }
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-disable-cap-negotiation"
                      className="cursor-pointer"
                    >
                      {t("form.disableCapNeg")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("neighborModal.disableCapNegHelp")}
                    </p>
                  </div>
                </div>

                {/* Disable Connected Check */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-disable-connected-check"
                    checked={disableConnectedCheck}
                    onCheckedChange={(checked) =>
                      setDisableConnectedCheck(checked === true)
                    }
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-disable-connected-check"
                      className="cursor-pointer"
                    >
                      {t("form.disableConnectedCheck")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("neighborModal.disableConnectedCheckHelp")}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* ============================================================ */}
            {/* SECTION 3 - BFD                                              */}
            {/* ============================================================ */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium">BFD</h4>
              <div className="space-y-4 rounded-lg border p-3">
                {/* Enable BFD */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-bfd-enabled"
                    checked={bfdEnabled}
                    onCheckedChange={(checked) =>
                      setBfdEnabled(checked === true)
                    }
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-bfd-enabled"
                      className="cursor-pointer"
                    >
                      {t("form.enableBfd")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("neighborModal.bfdHelp")}
                    </p>
                  </div>
                </div>

                {bfdEnabled && (
                  <>
                    {/* Check Control Plane Failure */}
                    <div className="flex items-center space-x-3">
                      <Checkbox
                        id="bgp-neighbor-bfd-control-plane"
                        checked={bfdCheckControlPlane}
                        onCheckedChange={(checked) =>
                          setBfdCheckControlPlane(checked === true)
                        }
                      />
                      <div className="flex-1">
                        <Label
                          htmlFor="bgp-neighbor-bfd-control-plane"
                          className="cursor-pointer"
                        >
                          {t("form.checkControlPlane")}
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {t("neighborModal.checkControlPlaneHelp")}
                        </p>
                      </div>
                    </div>

                    {/* BFD Profile */}
                    <div className="space-y-2">
                      <Label htmlFor="bgp-neighbor-bfd-profile">{t("form.bfdProfile")}</Label>
                      <NamedListSelect id="bgp-neighbor-bfd-profile" value={bfdProfile} names={bfdProfileNames} onValueChange={setBfdProfile} />
                    </div>
                    {capabilities?.features.neighbor_bfd_strict?.supported && (
                      <div className="space-y-3">
                        <div className="flex items-center space-x-3">
                          <Checkbox
                            id="bgp-neighbor-bfd-strict"
                            checked={bfdStrict}
                            onCheckedChange={(checked) => setBfdStrict(checked === true)}
                          />
                          <Label htmlFor="bgp-neighbor-bfd-strict" className="cursor-pointer">
                            {t("form.bfdStrict")}
                          </Label>
                        </div>
                        {bfdStrict && (
                          <div className="space-y-1">
                            <Label htmlFor="bgp-neighbor-bfd-hold">{t("form.bfdStrictHoldTime")}</Label>
                            <Input
                              id="bgp-neighbor-bfd-hold"
                              type="number"
                              min={BFD_HOLD_TIME_RANGE.min}
                              max={BFD_HOLD_TIME_RANGE.max}
                              value={bfdStrictHoldTime}
                              onChange={(e) => setBfdStrictHoldTime(e.target.value)}
                              className="h-9"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* ============================================================ */}
            {/* SECTION 4 - CAPABILITY                                       */}
            {/* ============================================================ */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("form.capability")}</h4>
              <div className="space-y-3 rounded-lg border p-3">
                {/* Dynamic */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-cap-dynamic"
                    checked={capDynamic}
                    onCheckedChange={(checked) =>
                      setCapDynamic(checked === true)
                    }
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-cap-dynamic"
                      className="cursor-pointer"
                    >
                      {t("form.dynamic")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("neighborModal.dynamicHelp")}
                    </p>
                  </div>
                </div>

                {/* Extended Nexthop */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-cap-extended-nexthop"
                    checked={capExtendedNexthop}
                    onCheckedChange={(checked) =>
                      setCapExtendedNexthop(checked === true)
                    }
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-cap-extended-nexthop"
                      className="cursor-pointer"
                    >
                      {t("form.extendedNexthop")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("form.extendedNexthopHelp")}
                    </p>
                  </div>
                </div>

                {/* Software Version */}
                <div className="flex items-center space-x-3">
                  <Checkbox
                    id="bgp-neighbor-cap-software-version"
                    checked={capSoftwareVersion}
                    onCheckedChange={(checked) =>
                      setCapSoftwareVersion(checked === true)
                    }
                  />
                  <div className="flex-1">
                    <Label
                      htmlFor="bgp-neighbor-cap-software-version"
                      className="cursor-pointer"
                    >
                      {t("form.softwareVersion")}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t("form.softwareVersionHelp")}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* ============================================================ */}
            {/* SECTION 5 - TIMERS                                           */}
            {/* ============================================================ */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("neighborModal.timers")}</h4>
              <div className="grid grid-cols-3 gap-4 rounded-lg border p-3">
                {/* Connect Timer */}
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-timer-connect">
                    {t("neighborModal.connectTimer")}
                  </Label>
                  <Input
                    id="bgp-neighbor-timer-connect"
                    type="number"
                    value={timerConnect}
                    onChange={(e) => setTimerConnect(e.target.value)}
                    placeholder={t("neighborModal.seconds")}
                    min={CONNECT_TIMER_RANGE.min}
                    max={CONNECT_TIMER_RANGE.max}
                  />
                </div>

                {/* Keepalive */}
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-timer-keepalive">
                    {t("neighborModal.keepalive")}
                  </Label>
                  <Input
                    id="bgp-neighbor-timer-keepalive"
                    type="number"
                    value={timerKeepalive}
                    onChange={(e) => setTimerKeepalive(e.target.value)}
                    placeholder={t("neighborModal.seconds")}
                    min={KEEPALIVE_RANGE.min}
                    max={KEEPALIVE_RANGE.max}
                  />
                </div>

                {/* Holdtime */}
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-timer-holdtime">{t("neighborModal.holdtime")}</Label>
                  <Input
                    id="bgp-neighbor-timer-holdtime"
                    type="number"
                    value={timerHoldtime}
                    onChange={(e) => setTimerHoldtime(e.target.value)}
                    placeholder={t("neighborModal.seconds")}
                    min={HOLDTIME_RANGE.min}
                    max={HOLDTIME_RANGE.max}
                  />
                </div>
              </div>
            </div>

            {/* ============================================================ */}
            {/* SECTION 6 - ADVANCED                                         */}
            {/* ============================================================ */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("form.advanced")}</h4>
              <div className="space-y-4 rounded-lg border p-3">
                <div className="grid grid-cols-2 gap-4">
                  {/* eBGP Multihop */}
                  <div className="space-y-2">
                    <Label htmlFor="bgp-neighbor-ebgp-multihop">
                      {t("form.ebgpMultihop")}
                    </Label>
                    <Input
                      id="bgp-neighbor-ebgp-multihop"
                      type="number"
                      value={ebgpMultihop}
                      onChange={(e) => setEbgpMultihop(e.target.value)}
                      placeholder={t("neighborModal.ebgpMultihopPlaceholder", { ...EBGP_MULTIHOP_RANGE })}
                      min={EBGP_MULTIHOP_RANGE.min}
                      max={EBGP_MULTIHOP_RANGE.max}
                    />
                  </div>

                  {/* Advertisement Interval */}
                  <div className="space-y-2">
                    <Label htmlFor="bgp-neighbor-adv-interval">
                      {t("neighborModal.advertisementInterval")}
                    </Label>
                    <Input
                      id="bgp-neighbor-adv-interval"
                      type="number"
                      value={advertisementInterval}
                      onChange={(e) =>
                        setAdvertisementInterval(e.target.value)
                      }
                      placeholder={t("neighborModal.seconds")}
                      min={ADVERTISEMENT_INTERVAL_RANGE.min}
                      max={ADVERTISEMENT_INTERVAL_RANGE.max}
                    />
                  </div>

                  {/* TTL Security Hops */}
                  <div className="space-y-2">
                    <Label htmlFor="bgp-neighbor-ttl-security-hops">
                      {t("form.ttlSecurityHops")}
                    </Label>
                    <Input
                      id="bgp-neighbor-ttl-security-hops"
                      type="number"
                      value={ttlSecurityHops}
                      onChange={(e) => setTtlSecurityHops(e.target.value)}
                      placeholder="1-254"
                      min={TTL_SECURITY_RANGE.min}
                      max={TTL_SECURITY_RANGE.max}
                    />
                  </div>

                  {/* Port */}
                  <div className="space-y-2">
                    <Label htmlFor="bgp-neighbor-port">{t("neighborModal.port")}</Label>
                    <Input
                      id="bgp-neighbor-port"
                      type="number"
                      value={port}
                      onChange={(e) => setPort(e.target.value)}
                      placeholder="179"
                      min={PORT_RANGE.min}
                      max={PORT_RANGE.max}
                    />
                  </div>
                </div>

                {/* Password */}
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-password">{t("form.password")}</Label>
                  <Input
                    id="bgp-neighbor-password"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t("neighborModal.passwordPlaceholder")}
                  />
                </div>

                {/* Graceful Restart */}
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-graceful-restart">
                    {t("form.gracefulRestart")}
                  </Label>
                  <NamedListSelect
                    id="bgp-neighbor-graceful-restart"
                    value={gracefulRestart}
                    names={capabilities?.features.graceful_restart?.values || []}
                    onValueChange={setGracefulRestart}
                    labels={{
                      enable: t("form.grEnable"),
                      disable: t("form.grDisable"),
                      "restart-helper": t("form.grRestartHelper"),
                    }}
                  />
                </div>

                {/* Local AS Number */}
                <div className="space-y-2">
                  <Label htmlFor="bgp-neighbor-local-as">
                    {t("form.localAs")}
                  </Label>
                  <Input
                    id="bgp-neighbor-local-as"
                    value={localAsAsn}
                    onChange={(e) => setLocalAsAsn(e.target.value)}
                    placeholder={t("neighborModal.localAsPlaceholder")}
                  />
                </div>
                {localAsAsn.trim() && (
                  <div className="flex items-center space-x-3 pl-1">
                    <Checkbox
                      id="bgp-neighbor-local-as-no-prepend"
                      checked={localAsNoPrependReplaceAs}
                      onCheckedChange={(checked) =>
                        setLocalAsNoPrependReplaceAs(checked === true)
                      }
                    />
                    <div className="flex-1">
                      <Label
                        htmlFor="bgp-neighbor-local-as-no-prepend"
                        className="cursor-pointer"
                      >
                        {t("form.noPrependReplaceAs")}
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        {t("neighborModal.noPrependHelp")}
                      </p>
                    </div>
                  </div>
                )}

                {/* Local Role - only when capabilities support it */}
                {capabilities?.features.local_role.supported && (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="bgp-neighbor-local-role">
                        {t("form.localRole")}
                      </Label>
                      <Select
                        value={localRole || NONE_SENTINEL}
                        onValueChange={(v) => setLocalRole(v === NONE_SENTINEL ? "" : v)}
                      >
                        <SelectTrigger id="bgp-neighbor-local-role">
                          <SelectValue placeholder={t("neighborModal.localRolePlaceholder")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE_SENTINEL}>{tc("none")}</SelectItem>
                          <SelectItem value="provider">{t("form.roleProvider")}</SelectItem>
                          <SelectItem value="customer">{t("form.roleCustomer")}</SelectItem>
                          <SelectItem value="rs-server">{t("form.roleRsServer")}</SelectItem>
                          <SelectItem value="rs-client">{t("form.roleRsClient")}</SelectItem>
                          <SelectItem value="peer">{t("form.rolePeer")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {localRole && (
                      <div className="flex items-center space-x-3 pl-1">
                        <Checkbox
                          id="bgp-neighbor-local-role-strict"
                          checked={localRoleStrict}
                          onCheckedChange={(checked) =>
                            setLocalRoleStrict(checked === true)
                          }
                        />
                        <div className="flex-1">
                          <Label
                            htmlFor="bgp-neighbor-local-role-strict"
                            className="cursor-pointer"
                          >
                            {t("form.strictMode")}
                          </Label>
                          <p className="text-xs text-muted-foreground">
                            {t("neighborModal.strictModeHelp")}
                          </p>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* ============================================================ */}
            {/* SECTION 7 - ADDRESS FAMILIES                                 */}
            {/* ============================================================ */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("form.addressFamilies")}</h4>
              <div className="space-y-4 rounded-lg border p-3">
                {availableAFIs.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    {t("neighborModal.noAfTypes")}
                  </p>
                )}

                {availableAFIs.map((afi) => {
                  const isEnabled = !!addressFamilies[afi];
                  const afConfig = addressFamilies[afi] || blankPeerAf();
                  return (
                    <div key={afi} className="space-y-3">
                      {/* AFI toggle */}
                      <div className="flex items-center space-x-3">
                        <Checkbox
                          id={`bgp-neighbor-af-${afi}`}
                          checked={isEnabled}
                          onCheckedChange={() => toggleAF(afi)}
                        />
                        <Label
                          htmlFor={`bgp-neighbor-af-${afi}`}
                          className="cursor-pointer font-medium"
                        >
                          {afi}
                        </Label>
                      </div>

                      {/* Per-AFI settings */}
                      {isEnabled && (
                        <div className="ml-7 rounded-lg border p-3">
                          <BgpPeerAfFields
                            idPrefix="bgp-af"
                            afi={afi}
                            af={afConfig}
                            leaves={capabilities?.address_family_leaves?.neighbor?.[afi] ?? []}
                            names={policyNames}
                            onChange={(field, value) => updateAfField(afi, field, value)}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

        {/* Error Display */}
        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive">{error}</p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditMode ? tc("saving") : tc("creating")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              t("neighborModal.submit")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
