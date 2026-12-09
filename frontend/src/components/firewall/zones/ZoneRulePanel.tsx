"use client";

import { useState, useEffect, useMemo } from "react";
import { useTranslations } from "next-intl";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ArrowRight, ChevronDown, RefreshCw, Trash2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import type { ApiError } from "@/lib/types/api";
import { isRefused } from "@/lib/refused-reads";
import {
  firewallIPv4Service,
  type FirewallRule,
  type FirewallCapabilitiesResponse,
} from "@/lib/api/firewall-ipv4";
import { ICMP_TYPE_NAMES_V4, ICMP_TYPE_NAMES_V6, readMulti, showMulti } from "@/lib/api/firewall-family";
import { firewallIPv6Service } from "@/lib/api/firewall-ipv6";
import { firewallSeparatorsService } from "@/lib/api/firewall-separators";
import { firewallGroupsService, type FirewallGroup } from "@/lib/api/firewall-groups";
import { flowtablesService, type Flowtable } from "@/lib/api/firewall-flowtables";
import { CountryMultiSelect } from "../CountryMultiSelect";
import { useFirewallValidation } from "@/lib/validators/use-firewall-validation";
import type { FirewallZone } from "@/lib/api/types/firewall-zones";
import { resolveChainName } from "@/lib/api/firewall-zones";
import { cn } from "@/lib/utils";

// ============================================================================
// Types
// ============================================================================

interface ZoneRulePanelProps {
  onOpenChange: (open: boolean) => void;
  /** After a committed save; `notice` is a follow-up failure for the page to show. */
  onSuccess: (notice?: string) => void;
  mode: "create" | "edit";
  rule?: FirewallRule;
  cloneRule?: FirewallRule;
  /** Pre-filled when a specific zone pair is selected in the matrix */
  sourceZone?: string;
  destZone?: string;
  chainName?: string;
  ipVersion: "ipv4" | "ipv6";
  zones: FirewallZone[];
  /** Rules of a chain (the next rule number comes from the resolved chain's rules) */
  getChainRules: (chainName: string, ipVersion: "ipv4" | "ipv6") => FirewallRule[];
  capabilities?: FirewallCapabilitiesResponse | null;
  canEdit: boolean;
}

type SrcMode = "any" | "address" | "group" | "geoip" | "mac" | "fqdn";
type DstMode = "any" | "address" | "group" | "geoip" | "fqdn" | "mac";
type PortMode = "any" | "port" | "group";

function icmpProtocolsFor(isV6: boolean): readonly string[] {
  return isV6 ? ["icmpv6", "ipv6-icmp"] : ["icmp"];
}

const IPV4_PROTOCOLS = [
  "all", "tcp", "udp", "tcp_udp", "icmp", "igmp", "esp", "ah",
  "gre", "pim", "ospf", "sctp", "rsvp",
];

const IPV6_PROTOCOLS = [
  "all", "tcp", "udp", "tcp_udp", "icmpv6", "ipv6-icmp", "esp", "ah", "gre",
  "sctp", "ospf",
];

// ============================================================================
// Helpers
// ============================================================================

function getNextRuleNumber(rules: FirewallRule[]): number {
  if (rules.length === 0) return 10;
  return Math.max(...rules.map((r) => r.rule_number)) + 1;
}

type IpsecMatch = "none" | "match-ipsec" | "match-none";
type TcpFlagState = "enabled" | "not";

/** Ports only exist for these protocols; a port forces tcp_udp otherwise. */
const PORT_PROTOCOLS = ["tcp", "udp", "tcp_udp"];

/** Capability values, plus any value the rule already carries that the list lacks. */
function listedValues(values: string[], current: string[]): string[] {
  return [...values, ...current.filter((v) => !values.includes(v))];
}

/** Every rule field the panel edits. */
interface RuleForm {
  action: string;
  jumpTarget: string;
  offloadTarget: string;
  ruleProtocol: string;
  protocolInvert: boolean;
  description: string;
  log: boolean;
  disable: boolean;
  srcMode: SrcMode;
  srcAddress: string;
  srcAddressInvert: boolean;
  srcGroupType: string;
  srcGroupName: string;
  srcGroupInvert: boolean;
  srcGeoip: string[];
  srcGeoipInverse: boolean;
  srcMac: string;
  srcPortMode: PortMode;
  srcPort: string;
  srcPortGroup: string;
  srcPortGroupInvert: boolean;
  dstMode: DstMode;
  dstAddress: string;
  dstAddressInvert: boolean;
  dstGroupType: string;
  dstGroupName: string;
  dstGroupInvert: boolean;
  dstGeoip: string[];
  dstGeoipInverse: boolean;
  dstPortMode: PortMode;
  dstPort: string;
  dstPortGroup: string;
  dstPortGroupInvert: boolean;
  icmpTypeName: string;
  dscp: string;
  mark: string;
  ttl: string;
  srcFqdn: string;
  srcAddressMask: string;
  dstFqdn: string;
  dstAddressMask: string;
  dstMacAddress: string;
  connectionMark: string;
  connectionStatusNat: string;
  conntrackHelper: string;
  dscpMatch: string;
  dscpExclude: string;
  fragmentMatchFrag: boolean;
  fragmentMatchNonFrag: boolean;
  greKey: string;
  greVersion: string;
  greInnerProto: string;
  greFlags: Record<string, boolean>;
  ipsecMode: IpsecMatch;
  ipsecInbound: IpsecMatch;
  ipsecOutbound: IpsecMatch;
  markMatch: string;
  packetLength: string;
  packetLengthExclude: string;
  packetType: string;
  tcpMssMatch: string;
  ttlEq: string;
  ttlGt: string;
  ttlLt: string;
  limitRate: string;
  limitBurst: string;
  recentCount: string;
  recentTime: string;
  timeStartdate: string;
  timeStarttime: string;
  timeStopdate: string;
  timeStoptime: string;
  timeWeekdays: string;
  logOptionsGroup: string;
  logOptionsLevel: string;
  logOptionsQueueThreshold: string;
  logOptionsSnapshotLength: string;
  queueNumber: string;
  queueOptions: string;
  synproxyTcpMss: string;
  synproxyTcpWindowScale: string;
  modSetConnectionMark: string;
  modSetTcpMss: string;
  addAddrToGroupSrcGroup: string;
  addAddrToGroupSrcTimeout: string;
  addAddrToGroupDstGroup: string;
  addAddrToGroupDstTimeout: string;
  /** Connection states the rule matches. */
  states: string[];
  /** Flag name to "enabled" (set) or "not"; an absent flag is not matched. */
  tcpFlags: Record<string, TcpFlagState>;
}

/** The form for a new rule (no seed) or for editing / cloning `r`; read once per opening. */
function ruleFormInit(r: FirewallRule | undefined): RuleForm {
  const f: RuleForm = {
    action: "accept",
    jumpTarget: "",
    offloadTarget: "",
    ruleProtocol: "all",
    protocolInvert: false,
    description: "",
    log: false,
    disable: false,
    srcMode: "any",
    srcAddress: "",
    srcAddressInvert: false,
    srcGroupType: "address-group",
    srcGroupName: "",
    srcGroupInvert: false,
    srcGeoip: [],
    srcGeoipInverse: false,
    srcMac: "",
    srcPortMode: "any",
    srcPort: "",
    srcPortGroup: "",
    srcPortGroupInvert: false,
    dstMode: "any",
    dstAddress: "",
    dstAddressInvert: false,
    dstGroupType: "address-group",
    dstGroupName: "",
    dstGroupInvert: false,
    dstGeoip: [],
    dstGeoipInverse: false,
    dstPortMode: "any",
    dstPort: "",
    dstPortGroup: "",
    dstPortGroupInvert: false,
    icmpTypeName: "",
    dscp: "",
    mark: "",
    ttl: "",
    srcFqdn: "",
    srcAddressMask: "",
    dstFqdn: "",
    dstAddressMask: "",
    dstMacAddress: "",
    connectionMark: "",
    connectionStatusNat: "",
    conntrackHelper: "",
    dscpMatch: "",
    dscpExclude: "",
    fragmentMatchFrag: false,
    fragmentMatchNonFrag: false,
    greKey: "",
    greVersion: "",
    greInnerProto: "",
    greFlags: {},
    ipsecMode: "none",
    ipsecInbound: "none",
    ipsecOutbound: "none",
    markMatch: "",
    packetLength: "",
    packetLengthExclude: "",
    packetType: "",
    tcpMssMatch: "",
    ttlEq: "",
    ttlGt: "",
    ttlLt: "",
    limitRate: "",
    limitBurst: "",
    recentCount: "",
    recentTime: "",
    timeStartdate: "",
    timeStarttime: "",
    timeStopdate: "",
    timeStoptime: "",
    timeWeekdays: "",
    logOptionsGroup: "",
    logOptionsLevel: "",
    logOptionsQueueThreshold: "",
    logOptionsSnapshotLength: "",
    queueNumber: "",
    queueOptions: "",
    synproxyTcpMss: "",
    synproxyTcpWindowScale: "",
    modSetConnectionMark: "",
    modSetTcpMss: "",
    addAddrToGroupSrcGroup: "",
    addAddrToGroupSrcTimeout: "",
    addAddrToGroupDstGroup: "",
    addAddrToGroupDstTimeout: "",
    states: [],
    tcpFlags: {},
  };
  if (!r) return f;
  // Basic
  f.action = r.action ?? "accept";
  f.jumpTarget = r.jump_target ?? "";
  f.offloadTarget = r.offload_target ?? "";
  const proto = r.protocol ?? "";
  if (proto.startsWith("!")) {
    f.ruleProtocol = proto.substring(1);
    f.protocolInvert = true;
  } else {
    f.ruleProtocol = proto || "all";
    f.protocolInvert = false;
  }
  f.description = r.description ?? "";
  f.log = r.log;
  f.disable = r.disable;

  // Source
  const src = r.source;
  // Non-port group entries determine the source match mode
  const srcNonPortGroup = src?.group
    ? Object.entries(src.group).filter(([k]) => k !== "port-group")
    : [];
  if (r.source_fqdn) {
    f.srcMode = "fqdn";
    f.srcFqdn = r.source_fqdn;
  } else if (!src || (!src.address && srcNonPortGroup.length === 0 && !src.geoip && !src.mac_address)) {
    f.srcMode = "any";
  } else if (src.mac_address) {
    f.srcMode = "mac";
    f.srcMac = src.mac_address;
  } else if (src.geoip) {
    f.srcMode = "geoip";
    f.srcGeoip = src.geoip.country_code ?? [];
    f.srcGeoipInverse = src.geoip.inverse_match ?? false;
  } else if (srcNonPortGroup.length > 0) {
    f.srcMode = "group";
    const [groupType, rawGroupName] = srcNonPortGroup[0];
    f.srcGroupType = groupType ?? "address-group";
    if (rawGroupName?.startsWith("!")) {
      f.srcGroupName = rawGroupName.substring(1);
      f.srcGroupInvert = true;
    } else {
      f.srcGroupName = rawGroupName ?? "";
      f.srcGroupInvert = false;
    }
  } else if (src.address) {
    f.srcMode = "address";
    const addr = src.address;
    if (addr.startsWith("!")) {
      f.srcAddress = addr.substring(1);
      f.srcAddressInvert = true;
    } else {
      f.srcAddress = addr;
      f.srcAddressInvert = false;
    }
  }
  if (src?.port) {
    f.srcPortMode = "port";
    f.srcPort = src.port;
  } else if (src?.group?.["port-group"]) {
    f.srcPortMode = "group";
    const rawPortGroup = src.group["port-group"];
    if (rawPortGroup.startsWith("!")) {
      f.srcPortGroup = rawPortGroup.substring(1);
      f.srcPortGroupInvert = true;
    } else {
      f.srcPortGroup = rawPortGroup;
      f.srcPortGroupInvert = false;
    }
  } else {
    f.srcPortMode = "any";
  }
  if (r.source_address_mask) {
    f.srcAddressMask = r.source_address_mask;
  }

  // Destination
  const dst = r.destination;
  // Non-port group entries determine the destination match mode
  const dstNonPortGroup = dst?.group
    ? Object.entries(dst.group).filter(([k]) => k !== "port-group")
    : [];
  if (r.destination_fqdn) {
    f.dstMode = "fqdn";
    f.dstFqdn = r.destination_fqdn;
  } else if (r.destination_mac_address) {
    f.dstMode = "mac";
    f.dstMacAddress = r.destination_mac_address;
  } else if (!dst || (!dst.address && dstNonPortGroup.length === 0 && !dst.geoip)) {
    f.dstMode = "any";
  } else if (dst.geoip) {
    f.dstMode = "geoip";
    f.dstGeoip = dst.geoip.country_code ?? [];
    f.dstGeoipInverse = dst.geoip.inverse_match ?? false;
  } else if (dstNonPortGroup.length > 0) {
    f.dstMode = "group";
    const [groupType, rawGroupName] = dstNonPortGroup[0];
    f.dstGroupType = groupType ?? "address-group";
    if (rawGroupName?.startsWith("!")) {
      f.dstGroupName = rawGroupName.substring(1);
      f.dstGroupInvert = true;
    } else {
      f.dstGroupName = rawGroupName ?? "";
      f.dstGroupInvert = false;
    }
  } else if (dst.address) {
    f.dstMode = "address";
    const addr = dst.address;
    if (addr.startsWith("!")) {
      f.dstAddress = addr.substring(1);
      f.dstAddressInvert = true;
    } else {
      f.dstAddress = addr;
      f.dstAddressInvert = false;
    }
  }
  if (dst?.port) {
    f.dstPortMode = "port";
    f.dstPort = dst.port;
  } else if (dst?.group?.["port-group"]) {
    f.dstPortMode = "group";
    const rawPortGroup = dst.group["port-group"];
    if (rawPortGroup.startsWith("!")) {
      f.dstPortGroup = rawPortGroup.substring(1);
      f.dstPortGroupInvert = true;
    } else {
      f.dstPortGroup = rawPortGroup;
      f.dstPortGroupInvert = false;
    }
  } else {
    f.dstPortMode = "any";
  }
  if (r.destination_address_mask) {
    f.dstAddressMask = r.destination_address_mask;
  }

  // State: every state the rule sets.
  f.states = Object.entries(r.state ?? {}).filter(([, on]) => on).map(([name]) => name);

  // TCP flags. The backend returns them as ["syn", "not ack"]; an update sends an object.
  if (Array.isArray(r.tcp_flags)) {
    for (const flag of r.tcp_flags) {
      if (flag.startsWith("not ")) f.tcpFlags[flag.slice(4)] = "not";
      else f.tcpFlags[flag] = "enabled";
    }
  } else if (r.tcp_flags && typeof r.tcp_flags === "object") {
    for (const [flag, state] of Object.entries(r.tcp_flags)) {
      if (state !== "disabled") f.tcpFlags[flag] = state;
    }
  }
  f.icmpTypeName = r.icmp_type_name ?? "";
  f.dscp = r.packet_mods?.dscp ?? "";
  f.mark = r.packet_mods?.mark ?? "";
  f.ttl = r.packet_mods?.ttl ?? "";

  // Matching
  f.connectionMark = showMulti(r.connection_mark);
  f.connectionStatusNat = r.connection_status?.nat || "";
  f.conntrackHelper = showMulti(r.conntrack_helper);
  f.dscpMatch = showMulti(r.dscp_match);
  f.dscpExclude = showMulti(r.dscp_exclude);
  f.fragmentMatchFrag = r.fragment?.match_frag || false;
  f.fragmentMatchNonFrag = r.fragment?.match_non_frag || false;
  f.greKey = r.gre?.key || "";
  f.greVersion = r.gre?.version || "";
  f.greInnerProto = r.gre?.inner_proto || "";
  const newGreFlags: Record<string, boolean> = {};
  if (r.gre?.flags_checksum) newGreFlags.checksum = true;
  if (r.gre?.flags_checksum_unset) newGreFlags.checksum_unset = true;
  if (r.gre?.flags_key) newGreFlags.key = true;
  if (r.gre?.flags_key_unset) newGreFlags.key_unset = true;
  if (r.gre?.flags_sequence) newGreFlags.sequence = true;
  if (r.gre?.flags_sequence_unset) newGreFlags.sequence_unset = true;
  f.greFlags = newGreFlags;
  if (r.ipsec) {
    if (r.ipsec.match_ipsec_in) f.ipsecInbound = "match-ipsec";
    else if (r.ipsec.match_none_in) f.ipsecInbound = "match-none";
    if (r.ipsec.match_ipsec_out) f.ipsecOutbound = "match-ipsec";
    else if (r.ipsec.match_none_out) f.ipsecOutbound = "match-none";
    if (r.ipsec.match_ipsec) f.ipsecMode = "match-ipsec";
    else if (r.ipsec.match_none) f.ipsecMode = "match-none";
  }
  f.markMatch = r.mark_match || "";
  f.packetLength = showMulti(r.packet_length);
  f.packetLengthExclude = showMulti(r.packet_length_exclude);
  f.packetType = r.packet_type || "";
  f.tcpMssMatch = r.tcp_mss || "";
  f.ttlEq = r.ttl_match?.eq || "";
  f.ttlGt = r.ttl_match?.gt || "";
  f.ttlLt = r.ttl_match?.lt || "";

  // Limits & Time
  f.limitRate = r.limit?.rate || "";
  f.limitBurst = r.limit?.burst || "";
  f.recentCount = r.recent?.count || "";
  f.recentTime = r.recent?.time || "";
  f.timeStartdate = r.time?.startdate || "";
  f.timeStarttime = r.time?.starttime || "";
  f.timeStopdate = r.time?.stopdate || "";
  f.timeStoptime = r.time?.stoptime || "";
  f.timeWeekdays = r.time?.weekdays || "";

  // Actions
  f.logOptionsGroup = r.log_options?.group || "";
  f.logOptionsLevel = r.log_options?.level || "";
  f.logOptionsQueueThreshold = r.log_options?.queue_threshold || "";
  f.logOptionsSnapshotLength = r.log_options?.snapshot_length || "";
  f.queueNumber = r.queue_number || "";
  f.queueOptions = showMulti(r.queue_options);
  f.synproxyTcpMss = r.synproxy_config?.tcp_mss || "";
  f.synproxyTcpWindowScale = r.synproxy_config?.tcp_window_scale || "";
  f.modSetConnectionMark = r.set_connection_mark || "";
  f.modSetTcpMss = r.set_tcp_mss || "";
  f.addAddrToGroupSrcGroup = r.add_address_to_group?.source_address_group || "";
  f.addAddrToGroupSrcTimeout = r.add_address_to_group?.source_timeout || "";
  f.addAddrToGroupDstGroup = r.add_address_to_group?.destination_address_group || "";
  f.addAddrToGroupDstTimeout = r.add_address_to_group?.destination_timeout || "";

  const hasPort = f.srcPort.trim() || f.dstPort.trim() || f.srcPortGroup.trim() || f.dstPortGroup.trim();
  if (hasPort && !PORT_PROTOCOLS.includes(f.ruleProtocol)) f.ruleProtocol = "tcp_udp";
  return f;
}

// ============================================================================
// Component
// ============================================================================

/**
 * Mount with a key per opening: the form is seeded from props once.
 */
export function ZoneRulePanel({
  onOpenChange,
  onSuccess,
  mode,
  rule,
  cloneRule,
  sourceZone,
  destZone,
  chainName: chainNameProp,
  ipVersion,
  zones,
  getChainRules,
  capabilities,
  canEdit,
}: ZoneRulePanelProps) {
  const t = useTranslations("firewallZones");
  const tc = useTranslations("common");
  const { getIPAddressError, getMACAddressError, getPortError } = useFirewallValidation();
  // Zone pair selection (only used in create mode when no pair pre-selected)
  const [selectedSrc, setSelectedSrc] = useState(sourceZone ?? "");
  const [selectedDst, setSelectedDst] = useState(destZone ?? "");

  // Resolved chain (from prop or derived from zone selection)
  const resolvedChain = chainNameProp
    ?? resolveChainName(selectedSrc, selectedDst, ipVersion, zones);

  // Current rules in the target chain (for rule number calculation)
  const chainRules = useMemo(
    () => (resolvedChain ? getChainRules(resolvedChain, ipVersion) : []),
    [resolvedChain, ipVersion, getChainRules]
  );

  const [init] = useState(() => ruleFormInit(mode === "edit" ? rule : cloneRule));

  // ── Basic fields ──────────────────────────────────────────────────────────
  const [action, setAction] = useState(init.action);
  const [jumpTarget, setJumpTarget] = useState(init.jumpTarget);
  const [offloadTarget, setOffloadTarget] = useState(init.offloadTarget);
  const [ruleProtocol, setRuleProtocol] = useState(init.ruleProtocol);
  const [protocolInvert, setProtocolInvert] = useState(init.protocolInvert);
  const [description, setDescription] = useState(init.description);
  const [log, setLog] = useState(init.log);
  const [disable, setDisable] = useState(init.disable);

  // ── Source ────────────────────────────────────────────────────────────────
  const [srcMode, setSrcMode] = useState<SrcMode>(init.srcMode);
  const [srcAddress, setSrcAddress] = useState(init.srcAddress);
  const [srcAddressInvert, setSrcAddressInvert] = useState(init.srcAddressInvert);
  const [srcAddressError, setSrcAddressError] = useState<string | null>(null);
  const [srcGroupType, setSrcGroupType] = useState(init.srcGroupType);
  const [srcGroupName, setSrcGroupName] = useState(init.srcGroupName);
  const [srcGroupInvert, setSrcGroupInvert] = useState(init.srcGroupInvert);
  const [srcGeoip, setSrcGeoip] = useState<string[]>(init.srcGeoip);
  const [srcGeoipInverse, setSrcGeoipInverse] = useState(init.srcGeoipInverse);
  const [srcMac, setSrcMac] = useState(init.srcMac);
  const [srcMacError, setSrcMacError] = useState<string | null>(null);
  const [srcPortMode, setSrcPortMode] = useState<PortMode>(init.srcPortMode);
  const [srcPort, setSrcPort] = useState(init.srcPort);
  const [srcPortGroup, setSrcPortGroup] = useState(init.srcPortGroup);
  const [srcPortGroupInvert, setSrcPortGroupInvert] = useState(init.srcPortGroupInvert);
  const [srcPortError, setSrcPortError] = useState<string | null>(null);

  // ── Destination ───────────────────────────────────────────────────────────
  const [dstMode, setDstMode] = useState<DstMode>(init.dstMode);
  const [dstAddress, setDstAddress] = useState(init.dstAddress);
  const [dstAddressInvert, setDstAddressInvert] = useState(init.dstAddressInvert);
  const [dstAddressError, setDstAddressError] = useState<string | null>(null);
  const [dstGroupType, setDstGroupType] = useState(init.dstGroupType);
  const [dstGroupName, setDstGroupName] = useState(init.dstGroupName);
  const [dstGroupInvert, setDstGroupInvert] = useState(init.dstGroupInvert);
  const [dstGeoip, setDstGeoip] = useState<string[]>(init.dstGeoip);
  const [dstGeoipInverse, setDstGeoipInverse] = useState(init.dstGeoipInverse);
  const [dstPortMode, setDstPortMode] = useState<PortMode>(init.dstPortMode);
  const [dstPort, setDstPort] = useState(init.dstPort);
  const [dstPortGroup, setDstPortGroup] = useState(init.dstPortGroup);
  const [dstPortGroupInvert, setDstPortGroupInvert] = useState(init.dstPortGroupInvert);
  const [dstPortError, setDstPortError] = useState<string | null>(null);

  // ── State matching ────────────────────────────────────────────────────────
  const [states, setStates] = useState<string[]>(init.states);

  // ── Advanced ──────────────────────────────────────────────────────────────
  const [tcpFlags, setTcpFlags] = useState<Record<string, TcpFlagState>>(init.tcpFlags);
  const [icmpTypeName, setIcmpTypeName] = useState(init.icmpTypeName);
  const [dscp, setDscp] = useState(init.dscp);
  const [mark, setMark] = useState(init.mark);
  const [ttl, setTtl] = useState(init.ttl);

  // ── Source/Dest extras ───────────────────────────────────────────────────
  const [srcFqdn, setSrcFqdn] = useState(init.srcFqdn);
  const [srcAddressMask, setSrcAddressMask] = useState(init.srcAddressMask);
  const [dstFqdn, setDstFqdn] = useState(init.dstFqdn);
  const [dstAddressMask, setDstAddressMask] = useState(init.dstAddressMask);
  const [dstMacAddress, setDstMacAddress] = useState(init.dstMacAddress);

  // ── Matching ─────────────────────────────────────────────────────────────
  const [connectionMark, setConnectionMark] = useState(init.connectionMark);
  const [connectionStatusNat, setConnectionStatusNat] = useState(init.connectionStatusNat);
  const [conntrackHelper, setConntrackHelper] = useState(init.conntrackHelper);
  const [dscpMatch, setDscpMatch] = useState(init.dscpMatch);
  const [dscpExclude, setDscpExclude] = useState(init.dscpExclude);
  const [fragmentMatchFrag, setFragmentMatchFrag] = useState(init.fragmentMatchFrag);
  const [fragmentMatchNonFrag, setFragmentMatchNonFrag] = useState(init.fragmentMatchNonFrag);
  const [greKey, setGreKey] = useState(init.greKey);
  const [greVersion, setGreVersion] = useState(init.greVersion);
  const [greInnerProto, setGreInnerProto] = useState(init.greInnerProto);
  const [greFlags, setGreFlags] = useState<Record<string, boolean>>(init.greFlags);
  const [ipsecMode, setIpsecMode] = useState<"none" | "match-ipsec" | "match-none">(init.ipsecMode);
  const [ipsecInbound, setIpsecInbound] = useState<"none" | "match-ipsec" | "match-none">(init.ipsecInbound);
  const [ipsecOutbound, setIpsecOutbound] = useState<"none" | "match-ipsec" | "match-none">(init.ipsecOutbound);
  const [markMatch, setMarkMatch] = useState(init.markMatch);
  const [packetLength, setPacketLength] = useState(init.packetLength);
  const [packetLengthExclude, setPacketLengthExclude] = useState(init.packetLengthExclude);
  const [packetType, setPacketType] = useState(init.packetType);
  const [tcpMssMatch, setTcpMssMatch] = useState(init.tcpMssMatch);
  const [ttlEq, setTtlEq] = useState(init.ttlEq);
  const [ttlGt, setTtlGt] = useState(init.ttlGt);
  const [ttlLt, setTtlLt] = useState(init.ttlLt);

  // ── Limits & Time ────────────────────────────────────────────────────────
  const [limitRate, setLimitRate] = useState(init.limitRate);
  const [limitBurst, setLimitBurst] = useState(init.limitBurst);
  const [recentCount, setRecentCount] = useState(init.recentCount);
  const [recentTime, setRecentTime] = useState(init.recentTime);
  const [timeStartdate, setTimeStartdate] = useState(init.timeStartdate);
  const [timeStarttime, setTimeStarttime] = useState(init.timeStarttime);
  const [timeStopdate, setTimeStopdate] = useState(init.timeStopdate);
  const [timeStoptime, setTimeStoptime] = useState(init.timeStoptime);
  const [timeWeekdays, setTimeWeekdays] = useState(init.timeWeekdays);

  // ── Actions & Modifications ──────────────────────────────────────────────
  const [logOptionsGroup, setLogOptionsGroup] = useState(init.logOptionsGroup);
  const [logOptionsLevel, setLogOptionsLevel] = useState(init.logOptionsLevel);
  const [logOptionsQueueThreshold, setLogOptionsQueueThreshold] = useState(init.logOptionsQueueThreshold);
  const [logOptionsSnapshotLength, setLogOptionsSnapshotLength] = useState(init.logOptionsSnapshotLength);
  const [queueNumber, setQueueNumber] = useState(init.queueNumber);
  const [queueOptions, setQueueOptions] = useState(init.queueOptions);
  const [synproxyTcpMss, setSynproxyTcpMss] = useState(init.synproxyTcpMss);
  const [synproxyTcpWindowScale, setSynproxyTcpWindowScale] = useState(init.synproxyTcpWindowScale);
  const [modSetConnectionMark, setModSetConnectionMark] = useState(init.modSetConnectionMark);
  const [modSetTcpMss, setModSetTcpMss] = useState(init.modSetTcpMss);
  const [addAddrToGroupSrcGroup, setAddAddrToGroupSrcGroup] = useState(init.addAddrToGroupSrcGroup);
  const [addAddrToGroupSrcTimeout, setAddAddrToGroupSrcTimeout] = useState(init.addAddrToGroupSrcTimeout);
  const [addAddrToGroupDstGroup, setAddAddrToGroupDstGroup] = useState(init.addAddrToGroupDstGroup);
  const [addAddrToGroupDstTimeout, setAddAddrToGroupDstTimeout] = useState(init.addAddrToGroupDstTimeout);

  // ── Collapsible section state ────────────────────────────────────────────
  const [matchingOpen, setMatchingOpen] = useState(false);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);

  // ── Auxiliary data ────────────────────────────────────────────────────────
  const [groups, setGroups] = useState<FirewallGroup[]>([]);
  const [customChains, setCustomChains] = useState<string[]>([]);
  const [flowtables, setFlowtables] = useState<Flowtable[]>([]);

  // ── UI state ──────────────────────────────────────────────────────────────
  const [loading, setLoading] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ── Auxiliary lists (read once per opening; setState only after the reads) ──
  useEffect(() => {
    // Load auxiliary data. A failed read is shown; a refused one (403) is not.
    const listFailed = (err: unknown) => {
      if (!isRefused(err)) setError((err as ApiError).message || t("rulePanel.listsLoadFailed"));
    };
    const loadGroups = async () => {
      try {
        const cfg = await firewallGroupsService.getConfig(true);
        const allGroups = [
          ...cfg.address_groups,
          ...cfg.ipv6_address_groups,
          ...cfg.network_groups,
          ...cfg.ipv6_network_groups,
          ...cfg.port_groups,
          ...cfg.mac_groups,
          ...cfg.domain_groups,
          ...cfg.remote_groups,
        ];
        setGroups(allGroups);
      } catch (err) {
        listFailed(err);
      }
    };
    const loadCustomChains = async () => {
      try {
        const svc = ipVersion === "ipv4" ? firewallIPv4Service : firewallIPv6Service;
        const cfg = await svc.getConfig();
        setCustomChains(cfg.custom_chains.map((c) => c.name));
      } catch (err) {
        listFailed(err);
      }
    };
    const loadFlowtables = async () => {
      try {
        const cfg = await flowtablesService.getConfig();
        setFlowtables(cfg.flowtables);
      } catch (err) {
        listFailed(err);
      }
    };

    loadGroups();
    loadCustomChains();
    loadFlowtables();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per mount
  }, []);

  // ── Group filtering by protocol ───────────────────────────────────────────
  const isV6 = ipVersion === "ipv6";
  const addrGroups = groups.filter((g) => g.type === (isV6 ? "ipv6-address-group" : "address-group"));
  const netGroups = groups.filter((g) => g.type === (isV6 ? "ipv6-network-group" : "network-group"));
  const domainGroups = groups.filter((g) => g.type === "domain-group");
  const portGroups = groups.filter((g) => g.type === "port-group");
  const macGroups = groups.filter((g) => g.type === "mac-group");
  const remoteGroups = groups.filter((g) => g.type === "remote-group");

  const groupsByType = (type: string): FirewallGroup[] => {
    switch (type) {
      case "address-group": case "ipv6-address-group": return addrGroups;
      case "network-group": case "ipv6-network-group": return netGroups;
      case "domain-group": return domainGroups;
      case "mac-group": return macGroups;
      case "remote-group": return remoteGroups;
      case "port-group": return portGroups;
      default: return [];
    }
  };

  // Every zone, the local zone included: provisioning wires LOCAL→X and X→LOCAL chains.
  const zoneNames = zones.map((z) => z.name);

  /**
   * A port or port group needs tcp, udp or tcp_udp, not inverted: switch to
   * tcp_udp and clear the invert when it is set.
   */
  const portNeedsProtocol = (value: string) => {
    if (!value.trim()) return;
    if (!PORT_PROTOCOLS.includes(ruleProtocol)) changeProtocol("tcp_udp");
    if (protocolInvert) setProtocolInvert(false);
  };

  /** TCP flags commit only with protocol exactly tcp, not inverted. */
  const tcpFlagsAllowed = ruleProtocol === "tcp" && !protocolInvert;

  /**
   * A protocol without ports drops the port modes back to any, and any
   * protocol but plain tcp drops the TCP flags: the device refuses either pair.
   */
  const changeProtocol = (next: string) => {
    setRuleProtocol(next);
    if (!PORT_PROTOCOLS.includes(next)) {
      setSrcPortMode("any");
      setDstPortMode("any");
    }
    if (next !== "tcp") setTcpFlags({});
    if (next === "all") setProtocolInvert(false);
  };

  /** An inverted protocol takes neither ports nor TCP flags. */
  const changeProtocolInvert = (invert: boolean) => {
    setProtocolInvert(invert);
    if (invert) {
      setTcpFlags({});
      setSrcPortMode("any");
      setDstPortMode("any");
    }
  };

  /** Switching back to a port mode that still holds a value needs a port protocol too. */
  const changePortMode = (side: "src" | "dst", next: PortMode) => {
    if (side === "src") setSrcPortMode(next);
    else setDstPortMode(next);
    const port = side === "src" ? srcPort : dstPort;
    const group = side === "src" ? srcPortGroup : dstPortGroup;
    if (next === "port") portNeedsProtocol(port);
    if (next === "group") portNeedsProtocol(group);
  };

  /** Whether the save would emit a port or a port group. */
  const portsSet =
    (srcPortMode === "port" && !!srcPort.trim()) ||
    (srcPortMode === "group" && !!srcPortGroup) ||
    (dstPortMode === "port" && !!dstPort.trim()) ||
    (dstPortMode === "group" && !!dstPortGroup);
  const protocols = isV6 ? IPV6_PROTOCOLS : IPV4_PROTOCOLS;

  /** A capability state the catalog does not name shows as-is. */
  const stateLabel = (state: string): string => {
    const key = `rulePanel.states.${state}` as Parameters<typeof t>[0];
    return t.has(key) ? t(key) : state;
  };
  const icmpTypes = ["any", ...(isV6 ? ICMP_TYPE_NAMES_V6 : ICMP_TYPE_NAMES_V4)];

  // ── Save handler ──────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (!resolvedChain) {
      setError(t("rulePanel.selectZonesError"));
      return;
    }

    // Validation
    setSrcAddressError(null);
    setDstAddressError(null);
    setSrcMacError(null);
    setSrcPortError(null);
    setDstPortError(null);

    let hasError = false;
    if (srcMode === "address" && srcAddress.trim()) {
      const e = getIPAddressError(srcAddress.trim(), ipVersion);
      if (e) { setSrcAddressError(e); hasError = true; }
    }
    if (dstMode === "address" && dstAddress.trim()) {
      const e = getIPAddressError(dstAddress.trim(), ipVersion);
      if (e) { setDstAddressError(e); hasError = true; }
    }
    if (srcMode === "mac" && srcMac.trim()) {
      const e = getMACAddressError(srcMac.trim());
      if (e) { setSrcMacError(e); hasError = true; }
    }
    if (srcPortMode === "port" && srcPort.trim()) {
      const e = getPortError(srcPort.trim());
      if (e) { setSrcPortError(e); hasError = true; }
    }
    if (dstPortMode === "port" && dstPort.trim()) {
      const e = getPortError(dstPort.trim());
      if (e) { setDstPortError(e); hasError = true; }
    }
    if (hasError) return;
    // The device refuses a port or port group unless the protocol is tcp, udp or tcp_udp.
    if (portsSet && (!PORT_PROTOCOLS.includes(ruleProtocol) || protocolInvert)) {
      setError(t("rulePanel.portNeedsProtocol"));
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const service = ipVersion === "ipv4" ? firewallIPv4Service : firewallIPv6Service;
      const config: Partial<FirewallRule> = { action };

      if (description.trim()) config.description = description.trim();
      else if (mode === "edit" && rule?.description) config.description = null;
      if (ruleProtocol && ruleProtocol !== "all") {
        config.protocol = protocolInvert ? `!${ruleProtocol}` : ruleProtocol;
      } else if (mode === "edit" && rule?.protocol && rule.protocol !== "all") {
        config.protocol = null;
      }
      config.log = log;
      config.disable = disable;
      if (action === "jump" && jumpTarget) config.jump_target = jumpTarget;
      else if (mode === "edit" && rule?.jump_target) config.jump_target = null;
      if (action === "offload" && offloadTarget) config.offload_target = offloadTarget;
      else if (mode === "edit" && rule?.offload_target) config.offload_target = null;

      // Source FQDN (set at top level)
      if (srcMode === "fqdn" && srcFqdn.trim()) {
        config.source_fqdn = srcFqdn.trim();
      } else if (mode === "edit" && rule?.source_fqdn) {
        config.source_fqdn = null;
      }

      // Source — always set (empty object = "any", triggers delete in updateRule)
      const hasSrc = srcMode !== "any" || srcPortMode !== "any";
      config.source = {};
      if (hasSrc) {
        if (srcMode === "address" && srcAddress.trim()) {
          config.source.address = srcAddressInvert ? `!${srcAddress.trim()}` : srcAddress.trim();
        } else if (srcMode === "group" && srcGroupName) {
          config.source.group = { [srcGroupType]: srcGroupInvert ? `!${srcGroupName}` : srcGroupName };
        } else if (srcMode === "geoip" && srcGeoip.length > 0) {
          config.source.geoip = { country_code: srcGeoip, inverse_match: srcGeoipInverse };
        } else if (srcMode === "mac" && srcMac.trim()) {
          config.source.mac_address = srcMac.trim();
        }
        if (srcPortMode === "port" && srcPort.trim()) {
          config.source.port = srcPort.trim();
        } else if (srcPortMode === "group" && srcPortGroup) {
          config.source = { ...config.source, group: { ...(config.source.group ?? {}), "port-group": srcPortGroupInvert ? `!${srcPortGroup}` : srcPortGroup } };
        }
      }
      if (srcMode === "address" && srcAddressMask.trim()) {
        config.source_address_mask = srcAddressMask.trim();
      } else if (mode === "edit" && rule?.source_address_mask) {
        config.source_address_mask = null;
      }

      // Destination FQDN (set at top level)
      if (dstMode === "fqdn" && dstFqdn.trim()) {
        config.destination_fqdn = dstFqdn.trim();
      } else if (mode === "edit" && rule?.destination_fqdn) {
        config.destination_fqdn = null;
      }
      // Destination MAC address (set at top level)
      if (dstMode === "mac" && dstMacAddress.trim()) {
        config.destination_mac_address = dstMacAddress.trim();
      } else if (mode === "edit" && rule?.destination_mac_address) {
        config.destination_mac_address = null;
      }

      // Destination — always set (empty object = "any", triggers delete in updateRule)
      const hasDst = dstMode !== "any" || dstPortMode !== "any";
      config.destination = {};
      if (hasDst) {
        if (dstMode === "address" && dstAddress.trim()) {
          config.destination.address = dstAddressInvert ? `!${dstAddress.trim()}` : dstAddress.trim();
        } else if (dstMode === "group" && dstGroupName) {
          config.destination.group = { [dstGroupType]: dstGroupInvert ? `!${dstGroupName}` : dstGroupName };
        } else if (dstMode === "geoip" && dstGeoip.length > 0) {
          config.destination.geoip = { country_code: dstGeoip, inverse_match: dstGeoipInverse };
        }
        if (dstPortMode === "port" && dstPort.trim()) {
          config.destination.port = dstPort.trim();
        } else if (dstPortMode === "group" && dstPortGroup) {
          config.destination = { ...config.destination, group: { ...(config.destination.group ?? {}), "port-group": dstPortGroupInvert ? `!${dstPortGroup}` : dstPortGroup } };
        }
      }
      if (dstMode === "address" && dstAddressMask.trim()) {
        config.destination_address_mask = dstAddressMask.trim();
      } else if (mode === "edit" && rule?.destination_address_mask) {
        config.destination_address_mask = null;
      }

      // State
      if (states.length > 0) {
        config.state = Object.fromEntries(states.map((s) => [s, true])) as FirewallRule["state"];
      } else if (mode === "edit" && rule?.state) {
        config.state = null;
      }

      // Packet mods
      if (dscp || mark || ttl) {
        config.packet_mods = {};
        if (dscp) config.packet_mods.dscp = dscp;
        if (mark) config.packet_mods.mark = mark;
        if (ttl) config.packet_mods.ttl = ttl;
      } else if (mode === "edit" && rule?.packet_mods) {
        config.packet_mods = null;
      }

      // TCP flags: only with protocol tcp (not inverted); otherwise a loaded rule's flags are cleared.
      if (tcpFlagsAllowed && Object.keys(tcpFlags).length > 0) config.tcp_flags = { ...tcpFlags };
      else if (mode === "edit" && rule?.tcp_flags) config.tcp_flags = null;

      if (icmpProtocolsFor(isV6).includes(ruleProtocol) && icmpTypeName && icmpTypeName !== "any") {
        config.icmp_type_name = icmpTypeName;
      } else if (mode === "edit" && rule?.icmp_type_name) {
        config.icmp_type_name = null;
      }

      // Matching fields
      if (connectionMark.trim()) config.connection_mark = readMulti(connectionMark);
      else if (mode === "edit" && rule?.connection_mark) config.connection_mark = null;
      if (connectionStatusNat) config.connection_status = { nat: connectionStatusNat };
      else if (mode === "edit" && rule?.connection_status) config.connection_status = null;
      if (conntrackHelper.trim()) config.conntrack_helper = readMulti(conntrackHelper);
      else if (mode === "edit" && rule?.conntrack_helper) config.conntrack_helper = null;
      if (dscpMatch.trim()) config.dscp_match = readMulti(dscpMatch);
      else if (mode === "edit" && rule?.dscp_match) config.dscp_match = null;
      if (dscpExclude.trim()) config.dscp_exclude = readMulti(dscpExclude);
      else if (mode === "edit" && rule?.dscp_exclude) config.dscp_exclude = null;
      if (fragmentMatchFrag || fragmentMatchNonFrag) {
        config.fragment = {
          match_frag: fragmentMatchFrag || undefined,
          match_non_frag: fragmentMatchNonFrag || undefined,
        };
      } else if (mode === "edit" && rule?.fragment) {
        config.fragment = null;
      }
      if (greKey || greVersion || greInnerProto || Object.values(greFlags).some(Boolean)) {
        config.gre = {};
        if (greKey) config.gre.key = greKey;
        if (greVersion) config.gre.version = greVersion;
        if (greInnerProto) config.gre.inner_proto = greInnerProto;
        if (greFlags.checksum) config.gre.flags_checksum = true;
        if (greFlags.checksum_unset) config.gre.flags_checksum_unset = true;
        if (greFlags.key) config.gre.flags_key = true;
        if (greFlags.key_unset) config.gre.flags_key_unset = true;
        if (greFlags.sequence) config.gre.flags_sequence = true;
        if (greFlags.sequence_unset) config.gre.flags_sequence_unset = true;
      } else if (mode === "edit" && rule?.gre) {
        config.gre = null;
      }
      const hasIpsec = ipsecMode !== "none" || ipsecInbound !== "none" || ipsecOutbound !== "none";
      if (hasIpsec) {
        config.ipsec = {};
        if (ipsecMode === "match-ipsec") config.ipsec.match_ipsec = true;
        if (ipsecMode === "match-none") config.ipsec.match_none = true;
        if (ipsecInbound === "match-ipsec") config.ipsec.match_ipsec_in = true;
        if (ipsecInbound === "match-none") config.ipsec.match_none_in = true;
        if (ipsecOutbound === "match-ipsec") config.ipsec.match_ipsec_out = true;
        if (ipsecOutbound === "match-none") config.ipsec.match_none_out = true;
      } else if (mode === "edit" && rule?.ipsec) {
        config.ipsec = null;
      }
      if (markMatch.trim()) config.mark_match = markMatch.trim();
      else if (mode === "edit" && rule?.mark_match) config.mark_match = null;
      if (packetLength.trim()) config.packet_length = readMulti(packetLength);
      else if (mode === "edit" && rule?.packet_length) config.packet_length = null;
      if (packetLengthExclude.trim()) config.packet_length_exclude = readMulti(packetLengthExclude);
      else if (mode === "edit" && rule?.packet_length_exclude) config.packet_length_exclude = null;
      if (packetType) config.packet_type = packetType;
      else if (mode === "edit" && rule?.packet_type) config.packet_type = null;
      if (tcpMssMatch.trim()) config.tcp_mss = tcpMssMatch.trim();
      else if (mode === "edit" && rule?.tcp_mss) config.tcp_mss = null;
      if (ttlEq || ttlGt || ttlLt) {
        config.ttl_match = {};
        if (ttlEq) config.ttl_match.eq = ttlEq;
        if (ttlGt) config.ttl_match.gt = ttlGt;
        if (ttlLt) config.ttl_match.lt = ttlLt;
      } else if (mode === "edit" && rule?.ttl_match) {
        config.ttl_match = null;
      }

      // Limits & Time
      if (limitRate || limitBurst) {
        config.limit = {};
        if (limitRate) config.limit.rate = limitRate;
        if (limitBurst) config.limit.burst = limitBurst;
      } else if (mode === "edit" && rule?.limit) {
        config.limit = null;
      }
      if (recentCount || recentTime) {
        config.recent = {};
        if (recentCount) config.recent.count = recentCount;
        if (recentTime) config.recent.time = recentTime;
      } else if (mode === "edit" && rule?.recent) {
        config.recent = null;
      }
      if (timeStartdate || timeStarttime || timeStopdate || timeStoptime || timeWeekdays) {
        config.time = {};
        if (timeStartdate) config.time.startdate = timeStartdate;
        if (timeStarttime) config.time.starttime = timeStarttime;
        if (timeStopdate) config.time.stopdate = timeStopdate;
        if (timeStoptime) config.time.stoptime = timeStoptime;
        if (timeWeekdays) config.time.weekdays = timeWeekdays;
      } else if (mode === "edit" && rule?.time) {
        config.time = null;
      }

      // Actions / modifications
      if (logOptionsGroup || logOptionsLevel || logOptionsQueueThreshold || logOptionsSnapshotLength) {
        config.log_options = {};
        if (logOptionsGroup) config.log_options.group = logOptionsGroup;
        if (logOptionsLevel) config.log_options.level = logOptionsLevel;
        if (logOptionsQueueThreshold) config.log_options.queue_threshold = logOptionsQueueThreshold;
        if (logOptionsSnapshotLength) config.log_options.snapshot_length = logOptionsSnapshotLength;
      } else if (mode === "edit" && rule?.log_options) {
        config.log_options = null;
      }
      if (queueNumber) config.queue_number = queueNumber;
      else if (mode === "edit" && rule?.queue_number) config.queue_number = null;
      if (queueOptions) config.queue_options = readMulti(queueOptions);
      else if (mode === "edit" && rule?.queue_options) config.queue_options = null;
      if (synproxyTcpMss || synproxyTcpWindowScale) {
        config.synproxy_config = {};
        if (synproxyTcpMss) config.synproxy_config.tcp_mss = synproxyTcpMss;
        if (synproxyTcpWindowScale) config.synproxy_config.tcp_window_scale = synproxyTcpWindowScale;
      } else if (mode === "edit" && rule?.synproxy_config) {
        config.synproxy_config = null;
      }
      if (modSetConnectionMark) config.set_connection_mark = modSetConnectionMark;
      else if (mode === "edit" && rule?.set_connection_mark) config.set_connection_mark = null;
      if (modSetTcpMss) config.set_tcp_mss = modSetTcpMss;
      else if (mode === "edit" && rule?.set_tcp_mss) config.set_tcp_mss = null;
      if (addAddrToGroupSrcGroup || addAddrToGroupDstGroup) {
        config.add_address_to_group = {};
        if (addAddrToGroupSrcGroup) config.add_address_to_group.source_address_group = addAddrToGroupSrcGroup;
        if (addAddrToGroupSrcTimeout) config.add_address_to_group.source_timeout = addAddrToGroupSrcTimeout;
        if (addAddrToGroupDstGroup) config.add_address_to_group.destination_address_group = addAddrToGroupDstGroup;
        if (addAddrToGroupDstTimeout) config.add_address_to_group.destination_timeout = addAddrToGroupDstTimeout;
      } else if (mode === "edit" && rule?.add_address_to_group) {
        config.add_address_to_group = null;
      }

      if (mode === "create") {
        const nextNum = getNextRuleNumber(chainRules);
        const response = await service.createRule(resolvedChain, nextNum, true, config);
        if (!response.success) {
          setError(response.error || t("rulePanel.saveFailed"));
          return;
        }
      } else if (mode === "edit" && rule) {
        const response = await service.updateRule(resolvedChain, rule.rule_number, true, config, rule);
        if (!response.success) {
          setError(response.error || t("rulePanel.saveFailed"));
          return;
        }
      }

      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("rulePanel.saveFailed"));
    } finally {
      setLoading(false);
    }
  };

  // ── Delete + compact handler ──────────────────────────────────────────────
  const handleDelete = async () => {
    if (!rule || !resolvedChain) return;
    setDeleteLoading(true);
    setError(null);
    try {
      const service = ipVersion === "ipv4" ? firewallIPv4Service : firewallIPv6Service;

      // Delete + full compact in a SINGLE commit. The deleted rule is sent with
      // new_number=null (removed, not recreated); remaining rules renumber from 10
      // sequentially. Splitting this into two requests breaks under commit-confirm,
      // which only allows one un-confirmed change at a time.
      const remaining = chainRules
        .filter((r) => r.rule_number !== rule.rule_number)
        .sort((a, b) => a.rule_number - b.rule_number);

      const reorderItems = [
        { old_number: rule.rule_number, new_number: null, rule_data: rule },
        ...remaining.map((r, i) => ({
          old_number: r.rule_number,
          new_number: 10 + i,
          rule_data: r,
        })),
      ];

      const response = await service.reorderRules({ chain: resolvedChain, is_custom_chain: true, rules: reorderItems });
      if (!response.success) {
        setError(response.error || t("rulePanel.deleteFailed"));
        return;
      }

      // Deleting compacts the chain's rule numbers, so re-anchor its separators
      // to the rules they sat above. The page reloads separators in onSuccess();
      // the delete is already committed, so a failure here goes to the page.
      let notice: string | undefined;
      try {
        await firewallSeparatorsService.applyRenumber(
          ipVersion,
          resolvedChain,
          reorderItems.map((it) => ({ old_number: it.old_number, new_number: it.new_number }))
        );
      } catch (err) {
        notice = t("page.renumberFailed", { error: (err as ApiError).message || tc("operationFailed") });
      }

      setConfirmingDelete(false);
      onOpenChange(false);
      onSuccess(notice);
    } catch (err) {
      setError((err as ApiError).message || t("rulePanel.deleteFailed"));
    } finally {
      setDeleteLoading(false);
    }
  };

  // ── Address group type options ────────────────────────────────────────────
  const supportsRemoteGroup = capabilities?.features.remote_group?.supported ?? false;
  const supportsDynamicAddressGroup = capabilities?.features.dynamic_address_group?.supported ?? false;
  const addrGroupTypeOptions = isV6
    ? [
        { value: "address-group", label: t("rulePanel.groupTypes.ipv6AddressGroup") },
        { value: "network-group", label: t("rulePanel.groupTypes.ipv6NetworkGroup") },
        { value: "domain-group", label: t("rulePanel.groupTypes.domainGroup") },
        { value: "mac-group", label: t("rulePanel.groupTypes.macGroup") },
        ...(supportsRemoteGroup ? [{ value: "remote-group", label: t("rulePanel.groupTypes.remoteGroup") }] : []),
        ...(supportsDynamicAddressGroup ? [{ value: "dynamic-address-group", label: t("rulePanel.groupTypes.dynamicAddressGroup") }] : []),
      ]
    : [
        { value: "address-group", label: t("rulePanel.groupTypes.addressGroup") },
        { value: "network-group", label: t("rulePanel.groupTypes.networkGroup") },
        { value: "domain-group", label: t("rulePanel.groupTypes.domainGroup") },
        { value: "mac-group", label: t("rulePanel.groupTypes.macGroup") },
        ...(supportsRemoteGroup ? [{ value: "remote-group", label: t("rulePanel.groupTypes.remoteGroup") }] : []),
        ...(supportsDynamicAddressGroup ? [{ value: "dynamic-address-group", label: t("rulePanel.groupTypes.dynamicAddressGroup") }] : []),
      ];

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <Sheet open onOpenChange={(next) => { if (!loading && !deleteLoading) onOpenChange(next); }}>
      <SheetContent side="right" className="w-[540px] p-0 flex flex-col overflow-hidden">
        {/* Sticky header */}
        <div className="px-6 py-4 border-b bg-background shrink-0">
          <SheetHeader>
            <SheetTitle className="text-base">
              {mode === "edit"
                ? t("rulePanel.editTitle", { number: String(rule?.rule_number) })
                : cloneRule
                  ? t("rulePanel.cloneTitle", { number: String(cloneRule.rule_number) })
                  : t("rulePanel.newTitle")}
            </SheetTitle>
          </SheetHeader>
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            {/* Zone pair display */}
            {sourceZone && destZone ? (
              <>
                <Badge variant="outline" className="font-mono text-xs">{sourceZone}</Badge>
                <ArrowRight className="h-3 w-3 text-muted-foreground" />
                <Badge variant="outline" className="font-mono text-xs">{destZone}</Badge>
              </>
            ) : (
              mode === "create" && (
                <div className="flex items-center gap-2 w-full">
                  <div className="flex-1">
                    <NamedListSelect
                      value={selectedSrc}
                      names={zoneNames}
                      onValueChange={setSelectedSrc}
                      noneLabel={t("rulePanel.sourceZone")}
                    />
                  </div>
                  <ArrowRight className="h-3 w-3 text-muted-foreground shrink-0" />
                  <div className="flex-1">
                    <NamedListSelect
                      value={selectedDst}
                      names={zoneNames}
                      onValueChange={setSelectedDst}
                      noneLabel={t("rulePanel.destZone")}
                    />
                  </div>
                </div>
              )
            )}
            {resolvedChain && (
              <Badge variant="secondary" className="font-mono text-xs">{resolvedChain}</Badge>
            )}
            {selectedSrc && selectedDst && !resolvedChain && (
              <FormErrorLine message={t("rulePanel.noChain")} />
            )}

          </div>
        </div>

        {/* Scrollable body */}
        <ScrollArea className="flex-1 min-h-0">
          <div className="px-6 py-4 space-y-4">
            <FormErrorLine message={error} />

            <div className="space-y-6">
              {/* ── BASIC ─────────────────────────────────────────────────── */}
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("zoneForm.basic")}</p>
                  <div className="flex-1 h-px bg-border" />
                </div>
                {/* Action */}
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("table.action")}</Label>
                  <Select value={action} onValueChange={setAction} disabled={!canEdit}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {["accept", "drop", "reject", "jump", "continue", "return", "offload", "queue", "synproxy"].map((a) => (
                        <SelectItem key={a} value={a} className="text-xs">{a}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Jump target */}
                {action === "jump" && (
                  <div className="space-y-1.5">
                    <Label className="text-xs">{t("rulePanel.jumpTarget")}</Label>
                    <NamedListSelect
                      value={jumpTarget}
                      names={customChains}
                      onValueChange={setJumpTarget}
                      noneLabel={t("rulePanel.selectChain")}
                      disabled={!canEdit}
                    />
                  </div>
                )}

                {/* Offload target */}
                {action === "offload" && (
                  <div className="space-y-1.5">
                    <Label className="text-xs">{t("rulePanel.offloadTarget")}</Label>
                    <NamedListSelect
                      value={offloadTarget}
                      names={flowtables.map((ft) => ft.name)}
                      onValueChange={setOffloadTarget}
                      noneLabel={t("rulePanel.selectFlowtable")}
                      disabled={!canEdit}
                    />
                  </div>
                )}

                {/* Protocol */}
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("table.protocol")}</Label>
                  <div className="flex items-center gap-2">
                    <Select value={ruleProtocol} onValueChange={changeProtocol} disabled={!canEdit}>
                      <SelectTrigger className="h-8 text-xs flex-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {protocols.map((p) => (
                          <SelectItem key={p} value={p} className="text-xs">{p}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {ruleProtocol && ruleProtocol !== "all" && (
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                        <Checkbox
                          checked={protocolInvert}
                          onCheckedChange={(c) => changeProtocolInvert(!!c)}
                          disabled={!canEdit}
                          className="h-3.5 w-3.5"
                        />
                        {t("rulePanel.invert")}
                      </label>
                    )}
                  </div>
                </div>

                {/* Description */}
                <div className="space-y-1.5">
                  <Label className="text-xs">{tc("description")}</Label>
                  <Input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={tc("optionalDescription")}
                    className="h-8 text-xs"
                    disabled={!canEdit}
                  />
                </div>

                {/* Log + Disable */}
                <div className="flex items-center gap-6">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <Checkbox checked={log} onCheckedChange={(c) => setLog(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                    {t("rulePanel.enableLogging")}
                  </label>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <Checkbox checked={disable} onCheckedChange={(c) => setDisable(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                    {t("rulePanel.disableRule")}
                  </label>
                </div>
              </div>

              {/* ── SOURCE ────────────────────────────────────────────────── */}
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("table.source")}</p>
                  <div className="flex-1 h-px bg-border" />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs">{t("rulePanel.sourceMatch")}</Label>
                  <RadioGroup
                    value={srcMode}
                    onValueChange={(v) => setSrcMode(v as SrcMode)}
                    className="flex flex-wrap gap-x-4 gap-y-1"
                    disabled={!canEdit}
                  >
                    {(["any", "address", "fqdn", "group", "geoip", "mac"] as SrcMode[]).map((m) => (
                      <label key={m} className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <RadioGroupItem value={m} className="h-3.5 w-3.5" />
                        {m === "fqdn" ? "FQDN" : m === "mac" ? "MAC" : t(`rulePanel.modes.${m}`)}
                      </label>
                    ))}
                  </RadioGroup>

                  {srcMode === "address" && (
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Input
                          value={srcAddress}
                          onChange={(e) => setSrcAddress(e.target.value)}
                          placeholder={t("rulePanel.addressPlaceholder")}
                          className={cn("h-8 text-xs flex-1", srcAddressError && "border-destructive")}
                          disabled={!canEdit}
                        />
                        <label className="flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer">
                          <Checkbox checked={srcAddressInvert} onCheckedChange={(c) => setSrcAddressInvert(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                          {t("rulePanel.invert")}
                        </label>
                      </div>
                      <FormErrorLine message={srcAddressError} />
                      <Input
                        value={srcAddressMask}
                        onChange={(e) => setSrcAddressMask(e.target.value)}
                        placeholder={t("rulePanel.addressMaskPlaceholder")}
                        className="h-8 text-xs"
                        disabled={!canEdit}
                      />
                    </div>
                  )}

                  {srcMode === "fqdn" && (
                    <Input
                      value={srcFqdn}
                      onChange={(e) => setSrcFqdn(e.target.value)}
                      placeholder="example.com"
                      className="h-8 text-xs"
                      disabled={!canEdit}
                    />
                  )}

                  {srcMode === "group" && (
                    <div className="space-y-1">
                      <div className="flex gap-2">
                        <Select value={srcGroupType} onValueChange={(v) => { setSrcGroupType(v); setSrcGroupName(""); }} disabled={!canEdit}>
                          <SelectTrigger className="h-8 text-xs w-44">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {addrGroupTypeOptions.map((o) => (
                              <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {srcGroupType === "dynamic-address-group" ? (
                          <Input
                            value={srcGroupName}
                            onChange={(e) => setSrcGroupName(e.target.value)}
                            placeholder={t("rulePanel.dynamicGroupPlaceholder")}
                            className="h-8 text-xs flex-1"
                            disabled={!canEdit}
                          />
                        ) : (
                          <div className="flex-1">
                            <NamedListSelect
                              value={srcGroupName}
                              names={groupsByType(srcGroupType).map((g) => g.name)}
                              onValueChange={setSrcGroupName}
                              noneLabel={t("rulePanel.selectGroup")}
                              disabled={!canEdit}
                            />
                          </div>
                        )}
                      </div>
                      <label className="flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer">
                        <Checkbox checked={srcGroupInvert} onCheckedChange={(c) => setSrcGroupInvert(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                        {t("rulePanel.invertGroup")}
                      </label>
                    </div>
                  )}

                  {srcMode === "geoip" && (
                    <div className="space-y-1">
                      <CountryMultiSelect value={srcGeoip} onChange={setSrcGeoip} label={t("table.countries")} id="src-geoip" disabled={!canEdit} />
                      <label className="flex items-center gap-2 text-xs cursor-pointer">
                        <Checkbox checked={srcGeoipInverse} onCheckedChange={(c) => setSrcGeoipInverse(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                        {t("rulePanel.excludeCountries")}
                      </label>
                    </div>
                  )}

                  {srcMode === "mac" && (
                    <div className="space-y-1">
                      <Input
                        value={srcMac}
                        onChange={(e) => setSrcMac(e.target.value)}
                        placeholder="aa:bb:cc:dd:ee:ff"
                        className={cn("h-8 text-xs", srcMacError && "border-destructive")}
                        disabled={!canEdit}
                      />
                      <FormErrorLine message={srcMacError} />
                    </div>
                  )}
                </div>

                <Separator />

                <div className="space-y-2">
                  <Label className="text-xs">{t("rulePanel.sourcePort")}</Label>
                  <RadioGroup value={srcPortMode} onValueChange={(v) => changePortMode("src", v as PortMode)} className="flex gap-4" disabled={!canEdit}>
                    {(["any", "port", "group"] as PortMode[]).map((m) => (
                      <label key={m} className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <RadioGroupItem value={m} className="h-3.5 w-3.5" />
                        {t(`rulePanel.modes.${m}`)}
                      </label>
                    ))}
                  </RadioGroup>
                  {srcPortMode === "port" && (
                    <div className="space-y-1">
                      <Input value={srcPort} onChange={(e) => { setSrcPort(e.target.value); portNeedsProtocol(e.target.value); }} placeholder="80, 443, 8080-8090" className={cn("h-8 text-xs", srcPortError && "border-destructive")} disabled={!canEdit} />
                      <FormErrorLine message={srcPortError} />
                    </div>
                  )}
                  {srcPortMode === "group" && (
                    <div className="space-y-1">
                      <NamedListSelect
                        value={srcPortGroup}
                        names={portGroups.map((g) => g.name)}
                        onValueChange={(v) => { setSrcPortGroup(v); portNeedsProtocol(v); }}
                        noneLabel={t("rulePanel.selectPortGroup")}
                        disabled={!canEdit}
                      />
                      <label className="flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer">
                        <Checkbox checked={srcPortGroupInvert} onCheckedChange={(c) => setSrcPortGroupInvert(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                        {t("rulePanel.invertGroup")}
                      </label>
                    </div>
                  )}
                </div>
              </div>

              {/* ── DESTINATION ───────────────────────────────────────────── */}
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("table.destination")}</p>
                  <div className="flex-1 h-px bg-border" />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs">{t("rulePanel.destinationMatch")}</Label>
                  <RadioGroup value={dstMode} onValueChange={(v) => setDstMode(v as DstMode)} className="flex flex-wrap gap-x-4 gap-y-1" disabled={!canEdit}>
                    {(["any", "address", "fqdn", "group", "geoip", "mac"] as DstMode[]).map((m) => (
                      <label key={m} className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <RadioGroupItem value={m} className="h-3.5 w-3.5" />
                        {m === "fqdn" ? "FQDN" : m === "mac" ? "MAC" : t(`rulePanel.modes.${m}`)}
                      </label>
                    ))}
                  </RadioGroup>

                  {dstMode === "address" && (
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Input
                          value={dstAddress}
                          onChange={(e) => setDstAddress(e.target.value)}
                          placeholder={t("rulePanel.addressPlaceholder")}
                          className={cn("h-8 text-xs flex-1", dstAddressError && "border-destructive")}
                          disabled={!canEdit}
                        />
                        <label className="flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer">
                          <Checkbox checked={dstAddressInvert} onCheckedChange={(c) => setDstAddressInvert(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                          {t("rulePanel.invert")}
                        </label>
                      </div>
                      <FormErrorLine message={dstAddressError} />
                      <Input
                        value={dstAddressMask}
                        onChange={(e) => setDstAddressMask(e.target.value)}
                        placeholder={t("rulePanel.addressMaskPlaceholder")}
                        className="h-8 text-xs"
                        disabled={!canEdit}
                      />
                    </div>
                  )}

                  {dstMode === "fqdn" && (
                    <Input
                      value={dstFqdn}
                      onChange={(e) => setDstFqdn(e.target.value)}
                      placeholder="example.com"
                      className="h-8 text-xs"
                      disabled={!canEdit}
                    />
                  )}

                  {dstMode === "mac" && (
                    <Input
                      value={dstMacAddress}
                      onChange={(e) => setDstMacAddress(e.target.value)}
                      placeholder="aa:bb:cc:dd:ee:ff"
                      className="h-8 text-xs"
                      disabled={!canEdit}
                    />
                  )}

                  {dstMode === "group" && (
                    <div className="space-y-1">
                      <div className="flex gap-2">
                        <Select value={dstGroupType} onValueChange={(v) => { setDstGroupType(v); setDstGroupName(""); }} disabled={!canEdit}>
                          <SelectTrigger className="h-8 text-xs w-44">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {addrGroupTypeOptions.map((o) => (
                              <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {dstGroupType === "dynamic-address-group" ? (
                          <Input
                            value={dstGroupName}
                            onChange={(e) => setDstGroupName(e.target.value)}
                            placeholder={t("rulePanel.dynamicGroupPlaceholder")}
                            className="h-8 text-xs flex-1"
                            disabled={!canEdit}
                          />
                        ) : (
                          <div className="flex-1">
                            <NamedListSelect
                              value={dstGroupName}
                              names={groupsByType(dstGroupType).map((g) => g.name)}
                              onValueChange={setDstGroupName}
                              noneLabel={t("rulePanel.selectGroup")}
                              disabled={!canEdit}
                            />
                          </div>
                        )}
                      </div>
                      <label className="flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer">
                        <Checkbox checked={dstGroupInvert} onCheckedChange={(c) => setDstGroupInvert(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                        {t("rulePanel.invertGroup")}
                      </label>
                    </div>
                  )}

                  {dstMode === "geoip" && (
                    <div className="space-y-1">
                      <CountryMultiSelect value={dstGeoip} onChange={setDstGeoip} label={t("table.countries")} id="dst-geoip" disabled={!canEdit} />
                      <label className="flex items-center gap-2 text-xs cursor-pointer">
                        <Checkbox checked={dstGeoipInverse} onCheckedChange={(c) => setDstGeoipInverse(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                        {t("rulePanel.excludeCountries")}
                      </label>
                    </div>
                  )}
                </div>

                <Separator />

                <div className="space-y-2">
                  <Label className="text-xs">{t("rulePanel.destinationPort")}</Label>
                  <RadioGroup value={dstPortMode} onValueChange={(v) => changePortMode("dst", v as PortMode)} className="flex gap-4" disabled={!canEdit}>
                    {(["any", "port", "group"] as PortMode[]).map((m) => (
                      <label key={m} className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <RadioGroupItem value={m} className="h-3.5 w-3.5" />
                        {t(`rulePanel.modes.${m}`)}
                      </label>
                    ))}
                  </RadioGroup>
                  {dstPortMode === "port" && (
                    <div className="space-y-1">
                      <Input value={dstPort} onChange={(e) => { setDstPort(e.target.value); portNeedsProtocol(e.target.value); }} placeholder="80, 443, 8080-8090" className={cn("h-8 text-xs", dstPortError && "border-destructive")} disabled={!canEdit} />
                      <FormErrorLine message={dstPortError} />
                    </div>
                  )}
                  {dstPortMode === "group" && (
                    <div className="space-y-1">
                      <NamedListSelect
                        value={dstPortGroup}
                        names={portGroups.map((g) => g.name)}
                        onValueChange={(v) => { setDstPortGroup(v); portNeedsProtocol(v); }}
                        noneLabel={t("rulePanel.selectPortGroup")}
                        disabled={!canEdit}
                      />
                      <label className="flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer">
                        <Checkbox checked={dstPortGroupInvert} onCheckedChange={(c) => setDstPortGroupInvert(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                        {t("rulePanel.invertGroup")}
                      </label>
                    </div>
                  )}
                </div>
              </div>

              {/* ── STATE ─────────────────────────────────────────────────── */}
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("rulePanel.state")}</p>
                  <div className="flex-1 h-px bg-border" />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs">{t("rulePanel.connectionState")}</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {listedValues(capabilities?.states || [], states).map((state) => (
                      <label key={state} className="flex items-center gap-2 text-xs cursor-pointer">
                        <Checkbox
                          checked={states.includes(state)}
                          onCheckedChange={(c) =>
                            setStates((prev) => (c ? [...prev, state] : prev.filter((s) => s !== state)))
                          }
                          disabled={!canEdit}
                          className="h-3.5 w-3.5"
                        />
                        {stateLabel(state)}
                      </label>
                    ))}
                  </div>
                </div>

                {/* IPsec Matching */}
                {capabilities?.features.ipsec_matching?.supported && (
                  <div className="space-y-2">
                    <Label className="text-xs">IPsec</Label>
                    {capabilities?.features.ipsec_directional?.supported ? (
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{t("rulePanel.inbound")}</Label>
                          <Select value={ipsecInbound} onValueChange={(v: "none" | "match-ipsec" | "match-none") => setIpsecInbound(v)} disabled={!canEdit}>
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none" className="text-xs">{t("rulePanel.ipsecNoMatch")}</SelectItem>
                              <SelectItem value="match-ipsec" className="text-xs">{t("rulePanel.ipsecMatch")}</SelectItem>
                              <SelectItem value="match-none" className="text-xs">{t("rulePanel.ipsecMatchNon")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{t("rulePanel.outbound")}</Label>
                          <Select value={ipsecOutbound} onValueChange={(v: "none" | "match-ipsec" | "match-none") => setIpsecOutbound(v)} disabled={!canEdit}>
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none" className="text-xs">{t("rulePanel.ipsecNoMatch")}</SelectItem>
                              <SelectItem value="match-ipsec" className="text-xs">{t("rulePanel.ipsecMatch")}</SelectItem>
                              <SelectItem value="match-none" className="text-xs">{t("rulePanel.ipsecMatchNon")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    ) : (
                      <RadioGroup value={ipsecMode} onValueChange={(v: "none" | "match-ipsec" | "match-none") => setIpsecMode(v)} className="flex gap-4" disabled={!canEdit}>
                        {([
                          { value: "none", label: tc("none") },
                          { value: "match-ipsec", label: t("rulePanel.ipsecMatch") },
                          { value: "match-none", label: t("rulePanel.ipsecMatchNon") },
                        ] as const).map((o) => (
                          <label key={o.value} className="flex items-center gap-1.5 text-xs cursor-pointer">
                            <RadioGroupItem value={o.value} className="h-3.5 w-3.5" />
                            {o.label}
                          </label>
                        ))}
                      </RadioGroup>
                    )}
                  </div>
                )}

              </div>

              {/* ── ADVANCED ──────────────────────────────────────────────── */}
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("rulePanel.advanced")}</p>
                  <div className="flex-1 h-px bg-border" />
                </div>
                {/* TCP Flags */}
                <div className="space-y-2">
                  <Label className="text-xs">{t("rulePanel.tcpFlags")}</Label>
                  {!tcpFlagsAllowed && (
                    <p className="text-xs text-muted-foreground">{t("rulePanel.tcpFlagsHint")}</p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {listedValues(capabilities?.tcp_flags || [], Object.keys(tcpFlags)).map((flag) => (
                      <div key={flag} className="flex items-center gap-2">
                        <span className="text-xs font-mono w-8 uppercase">{flag}</span>
                        <Select
                          value={tcpFlags[flag] ?? "disabled"}
                          onValueChange={(v) =>
                            setTcpFlags((prev) => {
                              const next = { ...prev };
                              if (v === "disabled") delete next[flag];
                              else next[flag] = v as TcpFlagState;
                              return next;
                            })
                          }
                          disabled={!canEdit || !tcpFlagsAllowed}
                        >
                          <SelectTrigger className="h-7 text-xs flex-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="disabled" className="text-xs">{t("rulePanel.flagOff")}</SelectItem>
                            <SelectItem value="enabled" className="text-xs">{t("rulePanel.flagSet")}</SelectItem>
                            <SelectItem value="not" className="text-xs">{t("rulePanel.flagNotSet")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    ))}
                  </div>
                </div>

                <Separator />

                {/* ICMP Type */}
                <div className="space-y-2">
                  <Label className="text-xs">{t("rulePanel.icmpType")}</Label>
                  {!icmpProtocolsFor(isV6).includes(ruleProtocol) && (
                    <p className="text-xs text-muted-foreground">{t("rulePanel.icmpTypeHint")}</p>
                  )}
                  <div className="flex items-center gap-2">
                    <Select
                      value={icmpTypeName || "any"}
                      onValueChange={(v) => setIcmpTypeName(v === "any" ? "" : v)}
                      disabled={!canEdit || !icmpProtocolsFor(isV6).includes(ruleProtocol)}
                    >
                      <SelectTrigger className="h-8 text-xs flex-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {icmpTypes.map((t) => (
                          <SelectItem key={t} value={t} className="text-xs">{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {icmpTypeName && (
                      <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => setIcmpTypeName("")} disabled={!canEdit}>
                        {t("rulePanel.clear")}
                      </Button>
                    )}
                  </div>
                </div>

                <Separator />

                {/* Packet mods */}
                <div className="space-y-2">
                  <Label className="text-xs">{t("rulePanel.packetMods")}</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: "DSCP (0-63)", val: dscp, set: setDscp, ph: "0-63" },
                      { label: t("rulePanel.mark"), val: mark, set: setMark, ph: t("rulePanel.valuePlaceholder") },
                      { label: "TTL (0-255)", val: ttl, set: setTtl, ph: "0-255" },
                    ].map(({ label, val, set, ph }) => (
                      <div key={label} className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{label}</Label>
                        <Input value={val} onChange={(e) => set(e.target.value)} placeholder={ph} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* ── MATCHING OPTIONS (Collapsible) ───────────────────────── */}
              <Collapsible open={matchingOpen} onOpenChange={setMatchingOpen}>
                <CollapsibleTrigger className="flex items-center gap-3 w-full group">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("rulePanel.matchingOptions")}</p>
                  {(connectionMark || connectionStatusNat || conntrackHelper || dscpMatch || dscpExclude || fragmentMatchFrag || fragmentMatchNonFrag || greKey || greVersion || greInnerProto || markMatch || packetLength || packetLengthExclude || packetType || tcpMssMatch || ttlEq || ttlGt || ttlLt) && (
                    <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                  )}
                  <div className="flex-1 h-px bg-border" />
                  <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", matchingOpen && "rotate-180")} />
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-4 pt-3">
                  {/* Connection Mark / Status */}
                  <div className="space-y-2">
                    <Label className="text-xs">{t("rulePanel.connMarkStatus")}</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.connMark")}</Label>
                        <Input value={connectionMark} onChange={(e) => setConnectionMark(e.target.value)} placeholder={t("rulePanel.eg", { value: "100" })} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.connStatusNat")}</Label>
                        <Select value={connectionStatusNat || "__none__"} onValueChange={(v) => setConnectionStatusNat(v === "__none__" ? "" : v)} disabled={!canEdit}>
                          <SelectTrigger className="h-8 text-xs"><SelectValue placeholder={t("rulePanel.modes.any")} /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__" className="text-xs">{t("rulePanel.modes.any")}</SelectItem>
                            <SelectItem value="destination" className="text-xs">{t("rulePanel.destinationNat")}</SelectItem>
                            <SelectItem value="source" className="text-xs">{t("rulePanel.sourceNat")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">{t("rulePanel.conntrackHelper")}</Label>
                      <Input value={conntrackHelper} onChange={(e) => setConntrackHelper(e.target.value)} placeholder={t("rulePanel.eg", { value: "ftp, h323, pptp, sip, tftp" })} className="h-8 text-xs" disabled={!canEdit} />
                    </div>
                  </div>

                  <Separator />

                  {/* DSCP Matching */}
                  <div className="space-y-2">
                    <Label className="text-xs">{t("rulePanel.dscpMatching")}</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.dscpMatch")}</Label>
                        <Input value={dscpMatch} onChange={(e) => setDscpMatch(e.target.value)} placeholder={t("rulePanel.dscpPlaceholder")} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.dscpExclude")}</Label>
                        <Input value={dscpExclude} onChange={(e) => setDscpExclude(e.target.value)} placeholder={t("rulePanel.dscpPlaceholder")} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    </div>
                  </div>

                  <Separator />

                  {/* Fragment Matching */}
                  <div className="space-y-2">
                    <Label className="text-xs">{t("rulePanel.fragmentMatching")}</Label>
                    <div className="flex gap-4">
                      <label className="flex items-center gap-2 text-xs cursor-pointer">
                        <Checkbox checked={fragmentMatchFrag} onCheckedChange={(c) => setFragmentMatchFrag(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                        {t("rulePanel.matchFragmented")}
                      </label>
                      <label className="flex items-center gap-2 text-xs cursor-pointer">
                        <Checkbox checked={fragmentMatchNonFrag} onCheckedChange={(c) => setFragmentMatchNonFrag(!!c)} disabled={!canEdit} className="h-3.5 w-3.5" />
                        {t("rulePanel.matchNonFragmented")}
                      </label>
                    </div>
                  </div>

                  {/* GRE Matching (capability-gated) */}
                  {capabilities?.features.gre_matching?.supported && (
                    <>
                      <Separator />
                      <div className="space-y-2">
                        <Label className="text-xs">{t("rulePanel.greMatching")}</Label>
                        <div className="grid grid-cols-3 gap-2">
                          <div className="space-y-1">
                            <Label className="text-[11px] text-muted-foreground">{t("rulePanel.greKey")}</Label>
                            <Input value={greKey} onChange={(e) => setGreKey(e.target.value)} placeholder={t("rulePanel.keyValue")} className="h-8 text-xs" disabled={!canEdit} />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px] text-muted-foreground">{t("rulePanel.greVersion")}</Label>
                            <Select value={greVersion || "__none__"} onValueChange={(v) => setGreVersion(v === "__none__" ? "" : v)} disabled={!canEdit}>
                              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder={t("rulePanel.modes.any")} /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__none__" className="text-xs">{t("rulePanel.modes.any")}</SelectItem>
                                <SelectItem value="0" className="text-xs">GREv0</SelectItem>
                                <SelectItem value="1" className="text-xs">GREv1</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px] text-muted-foreground">{t("rulePanel.innerProtocol")}</Label>
                            <Input value={greInnerProto} onChange={(e) => setGreInnerProto(e.target.value)} placeholder={t("rulePanel.protocolNumber")} className="h-8 text-xs" disabled={!canEdit} />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{t("rulePanel.greFlags")}</Label>
                          <div className="grid grid-cols-3 gap-2">
                            {["checksum", "key", "sequence"].map((flag) => (
                              <div key={flag} className="space-y-1">
                                <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                                  <Checkbox checked={!!greFlags[flag]} onCheckedChange={(c) => setGreFlags(prev => ({ ...prev, [flag]: !!c, [`${flag}_unset`]: false }))} disabled={!canEdit} className="h-3.5 w-3.5" />
                                  <span className="capitalize">{t("rulePanel.greFlagSet", { flag })}</span>
                                </label>
                                <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                                  <Checkbox checked={!!greFlags[`${flag}_unset`]} onCheckedChange={(c) => setGreFlags(prev => ({ ...prev, [`${flag}_unset`]: !!c, [flag]: false }))} disabled={!canEdit} className="h-3.5 w-3.5" />
                                  <span className="capitalize">{t("rulePanel.greFlagUnset", { flag })}</span>
                                </label>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  <Separator />

                  {/* Mark / Packet Length / Type */}
                  <div className="space-y-2">
                    <Label className="text-xs">{t("rulePanel.markLengthType")}</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.markMatch")}</Label>
                        <Input value={markMatch} onChange={(e) => setMarkMatch(e.target.value)} placeholder={t("rulePanel.eg", { value: "100" })} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.packetType")}</Label>
                        <Select value={packetType || "__none__"} onValueChange={(v) => setPacketType(v === "__none__" ? "" : v)} disabled={!canEdit}>
                          <SelectTrigger className="h-8 text-xs"><SelectValue placeholder={t("rulePanel.modes.any")} /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__" className="text-xs">{t("rulePanel.modes.any")}</SelectItem>
                            <SelectItem value="broadcast" className="text-xs">{t("rulePanel.packetTypes.broadcast")}</SelectItem>
                            <SelectItem value="host" className="text-xs">{t("rulePanel.packetTypes.host")}</SelectItem>
                            <SelectItem value="multicast" className="text-xs">{t("rulePanel.packetTypes.multicast")}</SelectItem>
                            <SelectItem value="other" className="text-xs">{t("rulePanel.packetTypes.other")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.packetLength")}</Label>
                        <Input value={packetLength} onChange={(e) => setPacketLength(e.target.value)} placeholder={t("rulePanel.packetLengthPlaceholder")} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.packetLengthExclude")}</Label>
                        <Input value={packetLengthExclude} onChange={(e) => setPacketLengthExclude(e.target.value)} placeholder={t("rulePanel.eg", { value: "1500" })} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    </div>
                  </div>

                  <Separator />

                  {/* TCP MSS / TTL Match */}
                  <div className="space-y-2">
                    <Label className="text-xs">{t("rulePanel.mssTtlMatch")}</Label>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">{t("rulePanel.tcpMssMatch")}</Label>
                      <Input value={tcpMssMatch} onChange={(e) => setTcpMssMatch(e.target.value)} placeholder={t("rulePanel.eg", { value: "500-1460" })} className="h-8 text-xs" disabled={!canEdit} />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.ttlEqual")}</Label>
                        <Input value={ttlEq} onChange={(e) => setTtlEq(e.target.value)} placeholder="0-255" className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.ttlGreater")}</Label>
                        <Input value={ttlGt} onChange={(e) => setTtlGt(e.target.value)} placeholder="0-255" className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.ttlLess")}</Label>
                        <Input value={ttlLt} onChange={(e) => setTtlLt(e.target.value)} placeholder="0-255" className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>

              {/* ── RATE LIMITS & TIME (Collapsible) ─────────────────────── */}
              <Collapsible open={limitsOpen} onOpenChange={setLimitsOpen}>
                <CollapsibleTrigger className="flex items-center gap-3 w-full group">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("rulePanel.limitsTime")}</p>
                  {(limitRate || limitBurst || recentCount || recentTime || timeStartdate || timeStarttime || timeStopdate || timeStoptime || timeWeekdays) && (
                    <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                  )}
                  <div className="flex-1 h-px bg-border" />
                  <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", limitsOpen && "rotate-180")} />
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-4 pt-3">
                  {/* Rate Limiting */}
                  <div className="space-y-2">
                    <Label className="text-xs">{t("rulePanel.rateLimiting")}</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.rate")}</Label>
                        <Input value={limitRate} onChange={(e) => setLimitRate(e.target.value)} placeholder={t("rulePanel.eg", { value: "10/second" })} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.burst")}</Label>
                        <Input value={limitBurst} onChange={(e) => setLimitBurst(e.target.value)} placeholder={t("rulePanel.eg", { value: "20" })} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    </div>
                  </div>

                  <Separator />

                  {/* Recent Connection Tracking */}
                  <div className="space-y-2">
                    <Label className="text-xs">{t("rulePanel.recentTracking")}</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.count")}</Label>
                        <Input value={recentCount} onChange={(e) => setRecentCount(e.target.value)} placeholder={t("rulePanel.eg", { value: "5" })} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.timeSeconds")}</Label>
                        <Input value={recentTime} onChange={(e) => setRecentTime(e.target.value)} placeholder={t("rulePanel.eg", { value: "60" })} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    </div>
                  </div>

                  <Separator />

                  {/* Time-Based Rules */}
                  <div className="space-y-2">
                    <Label className="text-xs">{t("rulePanel.timeBased")}</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.startDate")}</Label>
                        <Input type="date" value={timeStartdate} onChange={(e) => setTimeStartdate(e.target.value)} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.stopDate")}</Label>
                        <Input type="date" value={timeStopdate} onChange={(e) => setTimeStopdate(e.target.value)} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.startTime")}</Label>
                        <Input type="time" value={timeStarttime} onChange={(e) => setTimeStarttime(e.target.value)} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.stopTime")}</Label>
                        <Input type="time" value={timeStoptime} onChange={(e) => setTimeStoptime(e.target.value)} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">{t("rulePanel.weekdays")}</Label>
                      {/* eslint-disable-next-line vymanager/no-untranslated-text -- VyOS weekday names, typed in English */}
                      <Input value={timeWeekdays} onChange={(e) => setTimeWeekdays(e.target.value)} placeholder="Monday,Tuesday,Wednesday" className="h-8 text-xs" disabled={!canEdit} />
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>

              {/* ── ACTIONS & MODIFICATIONS (Collapsible) ────────────────── */}
              <Collapsible open={actionsOpen} onOpenChange={setActionsOpen}>
                <CollapsibleTrigger className="flex items-center gap-3 w-full group">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("rulePanel.actionsMods")}</p>
                  {(logOptionsGroup || logOptionsLevel || logOptionsQueueThreshold || logOptionsSnapshotLength || queueNumber || queueOptions || synproxyTcpMss || synproxyTcpWindowScale || modSetConnectionMark || modSetTcpMss || addAddrToGroupSrcGroup || addAddrToGroupDstGroup) && (
                    <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                  )}
                  <div className="flex-1 h-px bg-border" />
                  <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", actionsOpen && "rotate-180")} />
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-4 pt-3">
                  {/* Log Options (when log is enabled) */}
                  {log && (
                    <div className="space-y-2">
                      <Label className="text-xs">{t("rulePanel.logOptions")}</Label>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{t("rulePanel.logGroup")}</Label>
                          <Input value={logOptionsGroup} onChange={(e) => setLogOptionsGroup(e.target.value)} placeholder={t("rulePanel.groupNumber")} className="h-8 text-xs" disabled={!canEdit} />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{t("rulePanel.logLevel")}</Label>
                          <Select value={logOptionsLevel || "__none__"} onValueChange={(v) => setLogOptionsLevel(v === "__none__" ? "" : v)} disabled={!canEdit}>
                            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder={tc("default")} /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__" className="text-xs">{tc("default")}</SelectItem>
                              <SelectItem value="emerg" className="text-xs">{t("rulePanel.logLevels.emerg")}</SelectItem>
                              <SelectItem value="alert" className="text-xs">{t("rulePanel.logLevels.alert")}</SelectItem>
                              <SelectItem value="crit" className="text-xs">{t("rulePanel.logLevels.crit")}</SelectItem>
                              <SelectItem value="err" className="text-xs">{t("rulePanel.logLevels.err")}</SelectItem>
                              <SelectItem value="warn" className="text-xs">{t("rulePanel.logLevels.warn")}</SelectItem>
                              <SelectItem value="notice" className="text-xs">{t("rulePanel.logLevels.notice")}</SelectItem>
                              <SelectItem value="info" className="text-xs">{t("rulePanel.logLevels.info")}</SelectItem>
                              <SelectItem value="debug" className="text-xs">{t("rulePanel.logLevels.debug")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{t("rulePanel.queueThreshold")}</Label>
                          <Input value={logOptionsQueueThreshold} onChange={(e) => setLogOptionsQueueThreshold(e.target.value)} placeholder={t("rulePanel.threshold")} className="h-8 text-xs" disabled={!canEdit} />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{t("rulePanel.snapshotLength")}</Label>
                          <Input value={logOptionsSnapshotLength} onChange={(e) => setLogOptionsSnapshotLength(e.target.value)} placeholder={t("rulePanel.length")} className="h-8 text-xs" disabled={!canEdit} />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Queue Config (when action is queue) */}
                  {action === "queue" && (
                    <div className="space-y-2">
                      <Label className="text-xs">{t("rulePanel.queueConfig")}</Label>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{t("rulePanel.queueNumber")}</Label>
                          <Input value={queueNumber} onChange={(e) => setQueueNumber(e.target.value)} placeholder="0-65535" className="h-8 text-xs" disabled={!canEdit} />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{t("rulePanel.queueOptions")}</Label>
                          <Select value={queueOptions || "__none__"} onValueChange={(v) => setQueueOptions(v === "__none__" ? "" : v)} disabled={!canEdit}>
                            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder={tc("none")} /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__" className="text-xs">{tc("none")}</SelectItem>
                              <SelectItem value="bypass" className="text-xs">{t("rulePanel.queueBypass")}</SelectItem>
                              <SelectItem value="fanout" className="text-xs">{t("rulePanel.queueFanout")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Synproxy Config (when action is synproxy) */}
                  {action === "synproxy" && (
                    <div className="space-y-2">
                      <Label className="text-xs">{t("rulePanel.synproxyConfig")}</Label>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">TCP MSS</Label>
                          <Input value={synproxyTcpMss} onChange={(e) => setSynproxyTcpMss(e.target.value)} placeholder={t("rulePanel.mssValue")} className="h-8 text-xs" disabled={!canEdit} />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">{t("rulePanel.tcpWindowScale")}</Label>
                          <Input value={synproxyTcpWindowScale} onChange={(e) => setSynproxyTcpWindowScale(e.target.value)} placeholder={t("rulePanel.windowScale")} className="h-8 text-xs" disabled={!canEdit} />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Set Connection Mark / TCP MSS */}
                  <div className="space-y-2">
                    <Label className="text-xs">{t("rulePanel.packetMods")}</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.setConnMark")}</Label>
                        <Input value={modSetConnectionMark} onChange={(e) => setModSetConnectionMark(e.target.value)} placeholder={t("rulePanel.markValue")} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.setTcpMss")}</Label>
                        <Input value={modSetTcpMss} onChange={(e) => setModSetTcpMss(e.target.value)} placeholder={t("rulePanel.mssValue")} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    </div>
                  </div>

                  <Separator />

                  {/* Add Address to Group */}
                  <div className="space-y-2">
                    <Label className="text-xs">{t("rulePanel.addToGroup")}</Label>
                    <p className="text-[11px] text-muted-foreground">{t("rulePanel.addToGroupHelp")}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.srcAddressGroup")}</Label>
                        <Input value={addAddrToGroupSrcGroup} onChange={(e) => setAddAddrToGroupSrcGroup(e.target.value)} placeholder={t("rulePanel.groupName")} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.srcTimeout")}</Label>
                        <Input value={addAddrToGroupSrcTimeout} onChange={(e) => setAddAddrToGroupSrcTimeout(e.target.value)} placeholder={t("rulePanel.eg", { value: "300" })} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.dstAddressGroup")}</Label>
                        <Input value={addAddrToGroupDstGroup} onChange={(e) => setAddAddrToGroupDstGroup(e.target.value)} placeholder={t("rulePanel.groupName")} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">{t("rulePanel.dstTimeout")}</Label>
                        <Input value={addAddrToGroupDstTimeout} onChange={(e) => setAddAddrToGroupDstTimeout(e.target.value)} placeholder={t("rulePanel.eg", { value: "300" })} className="h-8 text-xs" disabled={!canEdit} />
                      </div>
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>
          </div>
        </ScrollArea>

        {/* Sticky footer */}
        <div className="px-6 py-3 border-t bg-background shrink-0">
          {confirmingDelete ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-destructive flex-1">{t("rulePanel.deleteConfirm", { number: String(rule?.rule_number) })}</span>
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setConfirmingDelete(false)} disabled={deleteLoading}>
                {tc("cancel")}
              </Button>
              <Button variant="destructive" size="sm" className="h-8 text-xs" onClick={handleDelete} disabled={deleteLoading}>
                {deleteLoading ? <RefreshCw className="h-3 w-3 animate-spin" /> : t("editZone.confirmDelete")}
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {mode === "edit" && canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                  onClick={() => setConfirmingDelete(true)}
                  disabled={loading}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
              <div className="flex items-center gap-2 ml-auto">
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onOpenChange(false)} disabled={loading || deleteLoading}>
                  {canEdit ? tc("cancel") : tc("close")}
                </Button>
                {canEdit && (
                  <Button
                    size="sm"
                    className="h-8 text-xs"
                    onClick={handleSubmit}
                    disabled={loading || !resolvedChain}
                  >
                    {loading && <RefreshCw className="h-3 w-3 animate-spin mr-1" />}
                    {mode === "create" ? t("rulePanel.createRule") : tc("saveChanges")}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
