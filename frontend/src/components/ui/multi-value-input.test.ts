import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { listEditor, withPendingAddress, withPendingValue } from "../../lib/multi-value-pending";
import { canonicalAddress, canonicalPrefix } from "../../lib/validators/ip-address";
import { wholeText } from "../../lib/validators/number-range";

// The multi-value chip editor is one shared control. These checks catch a screen
// growing its own copy again, or the control moving back into a feature folder.

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const read = (file: string) => readFileSync(join(FRONTEND, file), "utf8");

const SHARED = "src/components/ui/multi-value-input.tsx";
const OLD_PATH = "src/components/service/webproxy/MultiValueInput.tsx";
const CALLERS = [
  "src/components/policies/LocalRouteModal.tsx",
  "src/components/vrf/schema/SchemaEditor.tsx",
  "src/components/service/conntrack-sync/ConntrackSyncModal.tsx",
  "src/components/service/dhcp-server/DHCPServerSettingsModal.tsx",
  "src/components/service/https/HTTPSModal.tsx",
  "src/components/service/ipoe-server/GeneralSettingsModal.tsx",
  "src/components/service/ipoe-server/IPPoolModal.tsx",
  "src/components/service/ipoe-server/InterfaceModal.tsx",
  "src/components/service/pppoe-server/GeneralSettingsModal.tsx",
  "src/components/service/pppoe-server/IPPoolModal.tsx",
  "src/components/service/pppoe-server/InterfaceModal.tsx",
  "src/components/service/monitoring/ZabbixModal.tsx",
  "src/components/service/monitoring/TelegrafPrometheusClientModal.tsx",
  "src/components/service/monitoring/PrometheusExporterModal.tsx",
  "src/components/service/dns-dynamic/DNSDynamicEntryModal.tsx",
  "src/components/service/salt-minion/SaltMinionSettingsModal.tsx",
  "src/components/service/snmp/SNMPCommunityModal.tsx",
  "src/components/service/snmp/SNMPGeneralSettingsModal.tsx",
  "src/components/service/snmp/SNMPv3ViewModal.tsx",
  "src/components/service/webproxy/WebProxyRuleModal.tsx",
  "src/components/service/webproxy/WebProxySettingsModal.tsx",
  "src/components/service/webproxy/WebProxySourceGroupModal.tsx",
  "src/components/service/webproxy/WebProxySquidGuardModal.tsx",
  "src/components/igmp-proxy/IgmpProxySetupModal.tsx",
  "src/components/igmp-proxy/IgmpProxyInterfaceModal.tsx",
  "src/components/pim/PimRpAddressModal.tsx",
  "src/components/pim/PimInterfaceModal.tsx",
  "src/components/pim6/Pim6RpAddressModal.tsx",
  "src/components/pim6/Pim6InterfaceModal.tsx",
  "src/components/vpn/l2tp/GeneralSettingsModal.tsx",
  "src/components/vpn/l2tp/IPPoolModal.tsx",
  "src/components/vpn/ipsec/AuthPSKModal.tsx",
  "src/components/vpn/ipsec/PoolModal.tsx",
  "src/components/vpn/ipsec/RemoteAccessModal.tsx",
  "src/components/vpn/ipsec/SiteToSiteModal.tsx",
  "src/components/high-availability/VrrpGroupModal.tsx",
  "src/components/load-balancing/HAProxyRuleModal.tsx",
];
// Screens that also draw badges which are not chips (a backend's mode, a VLAN id in a table).
const CALLERS_WITH_OTHER_BADGES = [
  "src/components/load-balancing/HAProxyServiceModal.tsx",
];

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(FRONTEND, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(FRONTEND, rel)).isDirectory()) out.push(...sources(rel));
    else if (/\.tsx?$/.test(name)) out.push(rel);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Project-wide locks: every check below walks `src`, so a new caller is covered without being listed.
// ---------------------------------------------------------------------------

const PENDING = "src/lib/multi-value-pending.ts";
const SOURCES = sources("src").filter((file) => !/\.test\.tsx?$/.test(file));

/** Every `<MultiValueInput ... />` element of a source, each up to its closing `/>`. */
function editors(src: string): string[] {
  return src.match(/<MultiValueInput\s(?:(?!\/>)[\s\S])*\/>/g) ?? [];
}

/** The text between the braces of `name={...}` in a JSX element, or null when the attribute is absent. */
function attribute(element: string, name: string): string | null {
  const start = element.search(new RegExp(`\\b${name}=\\{`));
  if (start < 0) return null;
  const from = element.indexOf("{", start) + 1;
  let depth = 1;
  let at = from;
  for (; depth > 0 && at < element.length; at++) {
    if (element[at] === "{") depth++;
    else if (element[at] === "}") depth--;
  }
  return element.slice(from, at - 1);
}

/** The top-level arguments of every `name(...)` call in a source. */
function callArguments(src: string, name: string): string[][] {
  const calls: string[][] = [];
  const open = `${name}(`;
  for (let at = src.indexOf(open); at >= 0; at = src.indexOf(open, at + 1)) {
    if (/[\w.]/.test(src[at - 1] ?? "")) continue;
    const args: string[] = [];
    let depth = 1;
    let arg = "";
    for (let i = at + open.length; depth > 0 && i < src.length; i++) {
      const c = src[i];
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) depth--;
      if (depth === 0) break;
      if (c === "," && depth === 1) {
        args.push(arg.trim());
        arg = "";
      } else arg += c;
    }
    if (arg.trim()) args.push(arg.trim());
    calls.push(args);
  }
  return calls;
}

/** The statement that defines `name` (a `const` or a function) in a source: its lines down to the end of the statement. */
function definition(src: string, name: string): string | null {
  const lines = src.split("\n");
  const first = lines.findIndex((line) => new RegExp(`^\\s*(export )?(const|function) ${name}\\b`).test(line));
  if (first < 0) return null;
  const indent = lines[first].match(/^\s*/)?.[0] ?? "";
  // A block body ends at the brace of the statement's own indent, an expression at its first `;`.
  const block = /\{\s*$/.test(lines[first]);
  const last = lines.findIndex((line, index) => index >= first && (block ? index > first && line.startsWith(`${indent}}`) : /;\s*$/.test(line)));
  return lines.slice(first, last < 0 ? first + 1 : last + 1).join("\n");
}

/**
 * What a list-edit handler of a chip editor may not be: a wrapper of its own that sets and then
 * clears the save-check error. `listEditor` is that wrapper for every caller.
 */
const SETTER_WRAPPER = /\((\w+): \(\w+: [^()]*\) => void\) => \(\w+(?:: [^()]*)?\) => \{\s*\1\(\w+\);\s*setError\(null\);?\s*\}/;

/** Problems with the `onChange` / `onDraftChange` handlers of one source's chip editors. */
function listEditProblems(src: string): string[] {
  const problems: string[] = [];
  const elements = editors(src);
  const outside = elements.reduce((rest, element) => rest.replace(element, ""), src);
  for (const element of elements) {
    for (const name of ["onChange", "onDraftChange"]) {
      const handler = attribute(element, name) ?? "";
      if (handler.includes("setError(")) problems.push(`${name} clears the error inline: ${handler}`);
      for (const [called] of handler.matchAll(/\b[A-Za-z_]\w*\b/g)) {
        const body = definition(src, called);
        if (!body || !body.includes("setError(") || new RegExp(`const ${called} = listEditor\\(`).test(body)) continue;
        // A helper every field of the dialog goes through is not a list wrapper; one only chip editors call is.
        const usedElsewhere = outside.replace(body, "").match(new RegExp(`\\b${called}\\b`));
        if (!usedElsewhere) problems.push(`${name} goes through the list-only wrapper ${called}`);
      }
    }
  }
  return [...new Set(problems)];
}

/** A private add-box merge, by shape. `caught` must match and `clean` must not. */
const MERGE_SHAPES: { name: string; shape: RegExp; caught: string; clean: string }[] = [
  {
    name: "append when the text is not blank",
    shape: /\.trim\(\)\s*\?\s*\[\.\.\.[\w.[\]]+,\s*[\w.[\]]+(?:\.trim\(\))?\]\s*:/,
    caught: "(draft.trim() ? [...values, draft] : values)",
    clean: "checked ? [...values, value] : values.filter((item) => item !== value)",
  },
  {
    name: "append the held text when there is one",
    shape: /\b(\w+)\s*\?\s*\[\.\.\.[\w.[\]]+,\s*\1\]\s*:/,
    caught: "ranges: pending ? [...ranges, pending] : ranges",
    clean: "checked ? [...draft.pools, name] : draft.pools.filter((item) => item !== name)",
  },
  {
    name: "append the text when it is not listed",
    shape: /!\s*[\w.[\]]+\.includes\((\w+)\)\s*\?\s*\[\.\.\.[\w.[\]]+,\s*\1\]/,
    caught: "text && !items.includes(text) ? [...items, text] : items",
    clean: "ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]",
  },
  {
    name: "spread the list with its add-box text",
    shape: /\[\.\.\.[\w.[\]]+,\s*[\w.[\]]*(?:[Pp]ending|[Tt]yped|[Dd]raft|Input)\w*(?:\.trim\(\))?\]/,
    caught: "[...keyed([...values, pending]).values()]",
    clean: "[...values, value]",
  },
  {
    name: "test whether the trimmed text is listed",
    shape: /\.includes\([\w.]+\.trim\(\)\)/,
    caught: 'draft.servers.includes(typed.trim()) ? "" : typed.trim()',
    clean: "withPendingValue(draft.servers, typed) === draft.servers",
  },
  {
    name: "a merge helper of its own",
    shape: /\b(?:const|function)\s+(?:listWithDraft|listWithPending|withDraft|withPending|addPending)\b/,
    caught: "const withDraft = (values: string[], draft: string) =>",
    clean: "export function withDrafts(form: DummyForm, drafts: DummyDrafts): DummyForm {",
  },
];

/** Text a merge shape matches that is no add-box merge: [file, matched text, why]. */
const MERGE_SHAPE_EXEMPT: [string, string, string][] = [
  ["src/components/ospf/OspfAreaModal.tsx", ".includes(areaId.trim())", "an area ID that already exists, not a chip list"],
  ["src/components/service/monitoring/BlackboxModuleModal.tsx", ".includes(name.trim())", "a module name that already exists"],
  ["src/components/vpn/ImportConfigModal.tsx", ".includes(interfaceName.trim())", "an interface name that already exists"],
  ["src/components/vrf/CreateVrfModal.tsx", ".includes(name.trim())", "a VRF name that already exists"],
  ["src/lib/api/tunnel-save-ops.ts", ".includes(encapsulation.trim())", "an encapsulation looked up in a fixed list"],
  ["src/lib/validators/port-protocol.ts", ".includes(protocol.trim())", "a protocol looked up in a fixed list"],
];

/**
 * Every save merge that compares by a key, once per editor of a list it serves; the editor gets that key:
 * [merge file, the merge call, editor file, the editor's `values`, the editor's `compareKey`].
 * A merge inside a helper that takes the key as a parameter names, sixth, the helper call that passes
 * this list's key. An editor in a shared section that takes the key as a prop names, seventh, the
 * caller's file and the prop it passes.
 */
type KeyedMerge = [string, string, string, string, string, string?, [string, string]?];
const KEYED_MERGES: KeyedMerge[] = [
  ["src/components/dashboard/router-setup.ts", "withPendingValue(draft.nameServers, draft.nameServerTyped, canonicalAddress)",
    "src/components/dashboard/RouterSetupWizard.tsx", "draft.nameServers", "canonicalAddress"],
  ["src/components/service/lldp/LLDPSettingsModal.tsx", "withPendingValue(draft.managementAddresses, addressDraft, canonicalAddress)",
    "src/components/service/lldp/LLDPSettingsModal.tsx", "draft.managementAddresses", "canonicalAddress"],
  ["src/components/service/salt-minion/SaltMinionSettingsModal.tsx", "withPendingValue(draft.masters, pendingMaster, canonicalAddress)",
    "src/components/service/salt-minion/SaltMinionSettingsModal.tsx", "draft.masters", "canonicalAddress"],
  ["src/components/service/ssh/SSHConnectionModal.tsx", "withPendingValue(ports, portDraft, wholeText)",
    "src/components/service/ssh/SSHConnectionModal.tsx", "ports", "wholeText"],
  ["src/components/service/ssh/SSHConnectionModal.tsx", "withPendingValue(listenAddresses, listenDraft, canonicalAddress)",
    "src/components/service/ssh/SSHConnectionModal.tsx", "listenAddresses", "canonicalAddress"],
  ["src/components/service/ssh/SSHProtectionModal.tsx", "withPendingValue(allowFrom, allowFromDraft, canonicalPrefix)",
    "src/components/service/ssh/SSHProtectionModal.tsx", "allowFrom", "canonicalPrefix"],
  ["src/components/sites/router-access.ts", "withPendingValue(draft.addresses, draft.typed, canonicalAddress)",
    "src/components/sites/WanLimitFields.tsx", "draft.addresses", "canonicalAddress"],
  // One merge, two editors: the interface patterns are the members no interface pick holds.
  ["src/lib/api/firewall-groups-save-ops.ts", "withPendingValue(draft.members, drafts.members, members.key)",
    "src/components/firewall/GroupModal.tsx", "patterns", "entry.members?.key"],
  ["src/lib/api/firewall-groups-save-ops.ts", "withPendingValue(draft.members, drafts.members, members.key)",
    "src/components/firewall/GroupModal.tsx", "draft.members", "entry.members.key"],
  ["src/lib/api/https-save-ops.ts", "withPendingValue(form.listenAddresses, drafts.listenAddresses, canonicalPrefix)",
    "src/components/service/https/HTTPSModal.tsx", "form.listenAddresses", "canonicalPrefix"],
  ["src/lib/api/https-save-ops.ts", "withPendingValue(form.allowClientAddresses, drafts.allowClientAddresses, canonicalPrefix)",
    "src/components/service/https/HTTPSModal.tsx", "form.allowClientAddresses", "canonicalPrefix"],
  ["src/lib/api/local-route-save-ops.ts", "withPendingValue(form[key], drafts[key], canonicalPrefix)",
    "src/components/policies/LocalRouteModal.tsx", "form[addresses]", "canonicalPrefix"],
  ["src/lib/api/mpls-save-ops.ts", "withPendingValue(draft[f].addresses, pending[f], canonicalPrefix)",
    "src/components/mpls/MplsLdpTargetedModal.tsx", "value.addresses", "canonicalPrefix"],
  ["src/lib/api/nhrp-save-ops.ts", "withPendingValue(draft.multicast, draft.multicastPending, canonicalPrefix)",
    "src/components/nhrp/NhrpTunnelModal.tsx", "draft.multicast", "canonicalPrefix"],
  ["src/lib/api/nhrp-save-ops.ts", "withPendingValue(draft.nbmaAddresses, draft.nbmaPending, canonicalPrefix)",
    "src/components/nhrp/NhrpNhsModal.tsx", "draft.nbmaAddresses", "canonicalPrefix"],
  ["src/lib/api/router-advert-save-ops.ts", "withPendingValue(draft[field], pending[field], (value) => listKey(field, value))",
    "src/components/service/router-advert/RouterAdvertInterfaceModal.tsx", "draft[field]", "(value) => listKey(field, value)"],
  ["src/lib/api/snmp-save-ops.ts", "withPendingValue(draft.clients, typed.clients, canonicalPrefix)",
    "src/components/service/snmp/SNMPCommunityModal.tsx", "draft.clients", "canonicalPrefix"],
  ["src/lib/api/snmp-save-ops.ts", "withPendingValue(draft.networks, typed.networks, canonicalPrefix)",
    "src/components/service/snmp/SNMPCommunityModal.tsx", "draft.networks", "canonicalPrefix"],
  ["src/components/service/ntp/NTPGlobalSettingsModal.tsx", "withPendingValue(draft.listenAddresses, listenDraft, canonicalPrefix)", "src/components/service/ntp/NTPGlobalSettingsModal.tsx", "draft.listenAddresses", "canonicalPrefix"],
  ["src/components/service/ntp/NTPGlobalSettingsModal.tsx", "withPendingValue(draft.allowClients, allowDraft, canonicalPrefix)", "src/components/service/ntp/NTPGlobalSettingsModal.tsx", "draft.allowClients", "canonicalPrefix"],
  ["src/components/service/ntp/NTPGlobalSettingsModal.tsx", "withPendingValue(draft.sourceAddresses, sourceDraft, canonicalPrefix)", "src/components/service/ntp/NTPGlobalSettingsModal.tsx", "draft.sourceAddresses", "canonicalPrefix"],
  ["src/components/pim6/Pim6InterfaceModal.tsx", "withPendingValue(joinGroups, pendingJoinGroup, canonicalPrefix)",
    "src/components/pim6/Pim6InterfaceModal.tsx", "joinGroups", "canonicalPrefix"],
  ["src/components/pim6/Pim6InterfaceModal.tsx", "withPendingValue(join.sources, pendingSource(join.group), canonicalPrefix)",
    "src/components/pim6/Pim6InterfaceModal.tsx", "join.sources", "canonicalPrefix"],
  ["src/components/pim6/Pim6RpAddressModal.tsx", "withPendingValue(groups, pendingGroup, canonicalPrefix)",
    "src/components/pim6/Pim6RpAddressModal.tsx", "groups", "canonicalPrefix"],
  ["src/lib/api/dhcpv6-relay-save-ops.ts", 'withPendingValue(row.addresses, typed[row.interface] ?? "", canonicalPrefix)',
    "src/components/service/dhcpv6-relay/DHCPv6RelayModal.tsx", "row.addresses", "canonicalPrefix"],
  ["src/lib/api/vpp-save-ops.ts", "withPendingValue(form.addresses, drafts.addresses, canonicalPrefix)",
    "src/components/vpp/VppModal.tsx", "draft.addresses", "canonicalPrefix"],
  ["src/lib/api/vpp-save-ops.ts", 'withPendingValue(v.addresses, drafts.vifAddresses[i] ?? "", canonicalPrefix)',
    "src/components/vpp/VppModal.tsx", "v.addresses", "canonicalPrefix"],
  ["src/lib/api/vti-save-ops.ts", "withPendingValue(form.addresses, drafts.addresses, valueKey)",
    "src/components/interfaces/VtiModal.tsx", "form.addresses", "valueKey"],
  ["src/lib/api/vti-save-ops.ts", "withPendingValue(form.ipv6_address_eui64, drafts.ipv6_address_eui64, valueKey)",
    "src/components/interfaces/VtiModal.tsx", "form.ipv6_address_eui64", "valueKey"],
  ["src/lib/api/tunnel-save-ops.ts", "withPendingValue(form.addresses, drafts.addresses, valueKey)",
    "src/components/interfaces/TunnelModal.tsx", "form.addresses", "valueKey"],
  ["src/lib/api/tunnel-save-ops.ts", "withPendingValue(form.ipv6_address_eui64, drafts.ipv6_address_eui64, valueKey)",
    "src/components/interfaces/TunnelModal.tsx", "form.ipv6_address_eui64", "valueKey"],
  ["src/lib/api/bgp-save-ops.ts", "withPendingValue(form.confederation.peers, form.confederation.peersInput, wholeText)",
    "src/components/bgp/BgpContent.tsx", "params.confederation.peers", "wholeText"],
  // One merge for every DHCPv6 list: the module compares them all by `valueKey`.
  ["src/lib/api/dhcpv6-server-save-ops.ts", "withPendingValue(values, pending, valueKey)",
    "src/components/service/dhcpv6-server/DHCPv6ServerGlobalModal.tsx", "draft.nameServers", "valueKey"],
  ["src/lib/api/dhcpv6-server-save-ops.ts", "withPendingValue(values, pending, valueKey)",
    "src/components/service/dhcpv6-server/DHCPv6ServerOptionsEditor.tsx", "value.lists[name] ?? []", "valueKey"],
  ["src/lib/api/dhcpv6-server-save-ops.ts", "withPendingValue(values, pending, valueKey)",
    "src/components/service/dhcpv6-server/DHCPv6ServerStaticMappingModal.tsx", "draft.ipv6Addresses", "valueKey"],
  ["src/lib/api/dhcpv6-server-save-ops.ts", "withPendingValue(values, pending, valueKey)",
    "src/components/service/dhcpv6-server/DHCPv6ServerStaticMappingModal.tsx", "draft.ipv6Prefixes", "valueKey"],
  // Helpers that take the list's key: each list is named by the helper call that passes it.
  ["src/lib/api/dns-forwarding-save-ops.ts", "withPendingValue(values, pending, key)",
    "src/components/service/dns-forwarding/DNSForwardingSettingsModal.tsx", "draft[key]", "addressKey",
    "list(draft[key], pending[key], addressKey)"],
  ["src/lib/api/dns-forwarding-save-ops.ts", "withPendingValue(values, pending, key)",
    "src/components/service/dns-forwarding/DNSForwardingAuthDomainModal.tsx", "row.values", "multiRecordKey(type)",
    "list(x.values, x.pending, multiRecordKey(type))"],
  ["src/lib/api/openvpn-save-ops.ts", "withPendingValue(values, typed, key)",
    "src/components/openvpn/OpenvpnFieldControls.tsx", "form[list]", "openvpnListKey(list)",
    "list(f[name], f.drafts[name], openvpnListKey(name))"],
  ["src/lib/api/openvpn-save-ops.ts", "withPendingValue(values, typed, key)",
    "src/components/network/EthernetSubInterfaceFields.tsx", "ipv6.address_eui64", "eui64Key",
    "list(f[name], f.drafts[name], openvpnListKey(name))",
    ["src/components/openvpn/OpenvpnIpFields.tsx", 'eui64Key={openvpnListKey("ipv6_address_eui64")}']],
  ["src/lib/api/openvpn-save-ops.ts", "withPendingValue(values, typed, key)",
    "src/components/openvpn/OpenvpnServerFields.tsx", "row.subnet", "canonicalPrefix",
    "list(row.subnet, row.subnet_draft, canonicalPrefix)"],
  ["src/lib/api/openvpn-save-ops.ts", "withPendingValue(values, typed, key)",
    "src/components/openvpn/OpenvpnServerFields.tsx", "row.push_route", "canonicalPrefix",
    "list(row.push_route, row.push_route_draft, canonicalPrefix)"],
];

/** The function a key expression calls (`openvpnListKey(list)` calls `openvpnListKey`), or null for a plain name. */
function keyFunction(key: string): string | null {
  return key.match(/^([\w.]+)\(/)?.[1] ?? null;
}

/** Whether an editor's key is its merge's key: the same text, the same key function, or the entry the merge reads it from. */
function sameKey(editorKey: string, mergeKey: string): boolean {
  if (editorKey === mergeKey) return true;
  if (keyFunction(mergeKey) !== null && keyFunction(editorKey) === keyFunction(mergeKey)) return true;
  return mergeKey.includes(".") && editorKey.replace("?.", ".").endsWith(`.${mergeKey}`);
}

describe("multi-value input", () => {
  it("lives in components/ui", () => {
    assert.ok(existsSync(join(FRONTEND, SHARED)));
    assert.ok(!existsSync(join(FRONTEND, OLD_PATH)));
    assert.match(read(SHARED), /export function MultiValueInput\(/);
  });

  it("names its controls when the caller passes no names", () => {
    const src = read(SHARED);
    assert.ok(src.includes("const inputId = id ?? autoId;"));
    assert.ok(src.includes("<Label htmlFor={inputId}>"));
    assert.ok(src.includes('aria-label={addLabel ?? tc("addValue", { label })}'));
    assert.ok(src.includes('aria-label={removeLabel ? removeLabel(v) : tc("removeValue", { value: v })}'));
  });

  it("is imported from components/ui only", () => {
    for (const file of sources("src")) {
      if (file.endsWith("multi-value-input.test.ts")) continue;
      const src = read(file);
      assert.ok(!src.includes("webproxy/MultiValueInput"), file);
      assert.ok(!src.includes('from "./MultiValueInput"'), file);
    }
  });

  it("replaces the local chip editors", () => {
    for (const file of CALLERS) {
      const src = read(file);
      assert.ok(src.includes('import { MultiValueInput } from "@/components/ui/multi-value-input";'), file);
      assert.ok(src.includes("<MultiValueInput"), file);
      assert.ok(!/function ListField\(/.test(src), file);
      // Chips are drawn only by the shared editors, never by the screen itself.
      assert.ok(!src.includes("<Badge"), file);
    }
    for (const file of CALLERS_WITH_OTHER_BADGES) {
      const src = read(file);
      assert.ok(src.includes('import { MultiValueInput } from "@/components/ui/multi-value-input";'), file);
      assert.ok(src.includes("<MultiValueInput"), file);
      // A chip is a badge holding a remove button; the badges left here hold none.
      assert.doesNotMatch(src, /<Badge\b[^>]*>(?:(?!<\/Badge>)[\s\S])*<button/, file);
    }
  });

  it("picks listen interfaces with the shared interface multi-select", () => {
    const src = read("src/components/service/dhcp-server/DHCPServerSettingsModal.tsx");
    assert.ok(src.includes("<InterfaceMultiSelect"));
    assert.ok(!src.includes("<InterfaceSelect"));
  });

  it("gives every chip list an editor and saves its pending text", () => {
    const lists: [string, string, string][] = [
      ["src/components/service/conntrack-sync/ConntrackSyncModal.tsx", "draft.listen_addresses", "pendingListen"],
      ["src/components/service/conntrack-sync/ConntrackSyncModal.tsx", "draft.ignore_addresses", "pendingIgnore"],
      ["src/components/service/dhcp-server/DHCPServerSettingsModal.tsx", "listenAddresses", "pendingAddress"],
      ["src/components/service/ipoe-server/GeneralSettingsModal.tsx", "gatewayAddresses", "pendingGateway"],
      ["src/components/service/ipoe-server/GeneralSettingsModal.tsx", "nameServers", "pendingNameServer"],
      ["src/components/service/ipoe-server/IPPoolModal.tsx", "ranges", "pendingRange"],
      ["src/components/service/ipoe-server/InterfaceModal.tsx", "vlans", "pendingVlan"],
      ["src/components/service/pppoe-server/GeneralSettingsModal.tsx", "draft.service_names", "pendingServiceName"],
      ["src/components/service/pppoe-server/GeneralSettingsModal.tsx", "draft.name_servers", "pendingNameServer"],
      ["src/components/service/pppoe-server/GeneralSettingsModal.tsx", "draft.wins_servers", "pendingWinsServer"],
      ["src/components/service/pppoe-server/IPPoolModal.tsx", "draft.ranges", "pendingRange"],
      ["src/components/service/pppoe-server/InterfaceModal.tsx", "draft.vlans", "pendingVlan"],
      ["src/components/service/monitoring/ZabbixModal.tsx", "listenAddresses", "pendingListen"],
      ["src/components/service/monitoring/ZabbixModal.tsx", "servers", "pendingServer"],
      ["src/components/service/monitoring/TelegrafPrometheusClientModal.tsx", "allowFrom", "pendingAllowFrom"],
      ["src/components/service/monitoring/PrometheusExporterModal.tsx", "listenAddresses", "pendingListen"],
      ["src/components/service/monitoring/PrometheusExporterModal.tsx", "ospfInstances", "pendingOspf"],
      ["src/components/igmp-proxy/IgmpProxySetupModal.tsx", "upstreamAltSubnets", "pendingUpstreamAltSubnet"],
      ["src/components/igmp-proxy/IgmpProxySetupModal.tsx", "upstreamWhitelists", "pendingUpstreamWhitelist"],
      ["src/components/igmp-proxy/IgmpProxySetupModal.tsx", "downstreamWhitelists", "pendingDownstreamWhitelist"],
      ["src/components/igmp-proxy/IgmpProxyInterfaceModal.tsx", "altSubnets", "pendingAltSubnet"],
      ["src/components/igmp-proxy/IgmpProxyInterfaceModal.tsx", "whitelists", "pendingWhitelist"],
      ["src/components/pim/PimRpAddressModal.tsx", "groups", "pendingGroup"],
      ["src/components/pim/PimInterfaceModal.tsx", "joinGroups", "pendingJoinGroup"],
      ["src/components/pim6/Pim6RpAddressModal.tsx", "groups", "pendingGroup"],
      ["src/components/pim6/Pim6InterfaceModal.tsx", "joinGroups", "pendingJoinGroup"],
      ["src/components/vpn/l2tp/GeneralSettingsModal.tsx", "draft.name_servers", "pendingNameServer"],
      ["src/components/vpn/l2tp/GeneralSettingsModal.tsx", "draft.wins_servers", "pendingWinsServer"],
      ["src/components/vpn/l2tp/IPPoolModal.tsx", "draft.ranges", "pendingRange"],
      ["src/components/vpn/ipsec/AuthPSKModal.tsx", "draft.ids", "pendingId"],
      ["src/components/vpn/ipsec/PoolModal.tsx", "draft.name_servers", "pendingNameServer"],
      ["src/components/vpn/ipsec/PoolModal.tsx", "draft.exclude", "pendingExclude"],
      ["src/components/vpn/ipsec/RemoteAccessModal.tsx", "draft.local_prefixes", "pendingPrefix"],
      ["src/components/vpn/ipsec/SiteToSiteModal.tsx", "draft.remote_addresses", "pendingRemote"],
      ["src/components/vpn/ipsec/SiteToSiteModal.tsx", "draft.virtual_addresses", "pendingVirtual"],
      ["src/components/vpn/ipsec/SiteToSiteModal.tsx", "draft.vti_local_prefixes", "pendingTsLocal"],
      ["src/components/vpn/ipsec/SiteToSiteModal.tsx", "draft.vti_remote_prefixes", "pendingTsRemote"],
      ["src/components/high-availability/VrrpGroupModal.tsx", "draft.peer_addresses", "pendingPeer"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.domain_names", "pending.domain"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.url_path_begin", "pending.begin"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.url_path_end", "pending.end"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.url_path_exact", "pending.exact"],
      ["src/components/load-balancing/HAProxyServiceModal.tsx", "form.listen_addresses", "pending.address"],
      ["src/components/load-balancing/HAProxyServiceModal.tsx", "form.ssl_certificates", "pending.cert"],
      ["src/components/load-balancing/HAProxyServiceModal.tsx", "form.http_compression_mime_types", "pending.mime"],
    ];
    for (const [file, values, pending] of lists) {
      const src = read(file);
      assert.ok(src.includes(`values={${values}}`), `${file} ${values}`);
      assert.ok(src.includes(`draft={${pending}}`), `${file} ${pending}`);
      assert.match(src, new RegExp(`withPendingValue\\(${values.replace(".", "\\.")}, (\\w+\\()?${pending}\\)?(, \\w+)?\\)`), `${file} ${pending} saved`);
      assert.ok(!/addToList|removeFromList|addAddress|addGateway|addNameServer|addRange|addVlan|addListenAddress|addServer\b|addAllowFrom|addOspfInstance|handleAdd|handleRemove|withPendingEntry|WithDraft|foldJoinDrafts|addPeer|addItem|removeItem|addCert|addMime|addDhcpReject|addEui64|BadgeArray|splitList/.test(src), file);
    }
  });

  it("saves the pending prefix text of every IPsec tunnel row", () => {
    const src = read("src/components/vpn/ipsec/SiteToSiteModal.tsx");
    assert.ok(src.includes("values={tun.local_prefixes}") && src.includes("draft={tun.pendingLocal}"));
    assert.ok(src.includes("values={tun.remote_prefixes}") && src.includes("draft={tun.pendingRemote}"));
    assert.ok(src.includes("local_prefixes: withPendingValue(row.local_prefixes, pendingLocal),"));
    assert.ok(src.includes("remote_prefixes: withPendingValue(row.remote_prefixes, typedRemote),"));
  });

  it("merges the add-box text of an address chip list with one shared helper", () => {
    const form = { vlan_id: "10", addresses: ["192.0.2.1/24"], addressInput: " dhcp " };
    assert.deepEqual(withPendingAddress(form), { vlan_id: "10", addresses: ["192.0.2.1/24", "dhcp"], addressInput: "" });
    assert.deepEqual(withPendingAddress({ ...form, addressInput: "192.0.2.1/24" }).addresses, ["192.0.2.1/24"]);
  });

  it("draws the pseudo-ethernet chip lists through the shared ethernet sections and saves their pending text", () => {
    const src = read("src/components/interfaces/PseudoEthernetModal.tsx");
    // No chip editor of its own: the address, reject and EUI-64 lists are the shared sections'.
    assert.ok(!src.includes("MultiValueInput") && !src.includes("<Badge"));
    for (const section of ["<AddressField", "<IpFields", "<DhcpFields", "<MirrorFields"]) assert.ok(src.includes(section), section);
    assert.ok(src.includes('} from "@/components/network/EthernetSubInterfaceFields";'));
    assert.ok(src.includes("const saved = withDrafts(form, drafts);"));
    assert.ok(src.includes("pseudoEthernetProblem(base, saved, capabilities, others)"));
    assert.match(src, /pseudoEthernetService\.saveInterface\([^)]*, saved, capabilities\)/);
    // The VLANs go through the dialogs the ethernet VLANs use, not a sub-form here.
    assert.ok(src.includes("<ComprehensiveVLANModal") && src.includes("<PageConfirmDialog"));
    assert.ok(!/VifForm|newVif/.test(src));
    for (const gone of ["CreatePseudoEthernetModal", "EditPseudoEthernetModal"]) {
      assert.ok(!existsSync(join(FRONTEND, `src/components/interfaces/${gone}.tsx`)), gone);
    }
  });

  it("draws the virtual-ethernet chip lists through the shared ethernet sections its level has and saves their pending text", () => {
    const src = read("src/components/interfaces/VirtualEthernetModal.tsx");
    // No chip editor of its own: the address and reject lists are the shared sections'.
    assert.ok(!src.includes("MultiValueInput") && !src.includes("<Badge"));
    for (const section of ["<AddressField", "<DhcpFields"]) assert.ok(src.includes(section), section);
    // The interface has no ip, ipv6, mirror or redirect leaf: those sections are not mounted.
    for (const section of ["IpFields", "MirrorFields"]) assert.ok(!src.includes(section), section);
    assert.ok(src.includes('} from "@/components/network/EthernetSubInterfaceFields";'));
    assert.ok(src.includes("const saved = withDrafts(form, drafts);"));
    assert.ok(src.includes("virtualEthernetProblem(base, saved, capabilities, others)"));
    assert.match(src, /virtualEthernetService\.saveInterface\([^)]*, saved, capabilities, others\)/);
    // The VLANs go through the dialogs the ethernet VLANs use, not a sub-form here.
    assert.ok(src.includes("<ComprehensiveVLANModal") && src.includes("<PageConfirmDialog"));
    assert.ok(!/VifForm|newVif|withPending/.test(src));
    for (const gone of ["CreateVirtualEthernetModal", "EditVirtualEthernetModal"]) {
      assert.ok(!existsSync(join(FRONTEND, `src/components/interfaces/${gone}.tsx`)), gone);
    }
  });

  it("draws the WWAN chip lists through the shared ethernet sections and saves their pending text", () => {
    const src = read("src/components/interfaces/WwanModal.tsx");
    // No chip editor of its own: the address, reject and EUI-64 lists are the shared sections', and
    // the prefix delegations are the shared editor's rows, not a chip list of ids.
    assert.ok(!src.includes("MultiValueInput") && !src.includes("<Badge"));
    for (const section of ["<AddressField", "<IpFields", "<DhcpFields", "<MirrorFields"]) assert.ok(src.includes(section), section);
    assert.ok(src.includes('} from "@/components/network/EthernetSubInterfaceFields";'));
    assert.ok(src.includes("const saved = withDrafts(form, drafts);"));
    assert.ok(src.includes("wwanProblem(original, saved, capabilities, others)"));
    assert.match(src, /wwanService\.saveInterface\([^)]*, saved, capabilities\)/);
    // The interface has neither a MAC address nor VLAN levels.
    assert.ok(!/\bmac\b|macAddress|VLANModal|withPending|getMssMode|INTERFACE_ADDRESS_KEYWORDS/.test(src));
  });

  it("draws the wireless chip lists through the shared ethernet sections and the shared editor, and saves their pending text", () => {
    const modal = read("src/components/interfaces/WirelessModal.tsx");
    // No chip editor in the dialog itself: the address, reject and EUI-64 lists are the shared sections'.
    assert.ok(!modal.includes("MultiValueInput") && !modal.includes("<Badge"));
    for (const section of ["<AddressField", "<IpFields", "<DhcpFields", "<MirrorFields"]) assert.ok(modal.includes(section), section);
    assert.ok(modal.includes('} from "@/components/network/EthernetSubInterfaceFields";'));
    assert.ok(modal.includes("const saved = withWirelessDrafts(form, drafts);"));
    assert.ok(modal.includes("wirelessProblem(original, saved, capabilities, others)"));
    assert.match(modal, /wirelessService\.saveInterface\([^)]*, saved, capabilities\)/);
    // The interface has neither an MTU nor VLAN levels.
    assert.ok(!/\bmtu\b|MTU|VLANModal|withPendingValue|getMssMode|INTERFACE_ADDRESS_KEYWORDS/.test(modal));
    // Its own lists (WEP keys, accepted and denied MACs) are the shared editor on the Security tab.
    const security = read("src/components/interfaces/WirelessSecurityFields.tsx");
    assert.ok(security.includes('import { MultiValueInput } from "@/components/ui/multi-value-input";'));
    assert.ok(!security.includes("<Badge"));
    const lists: [string, string][] = [
      ["form.wep.keys", "drafts.wepKey"],
      ["form.station.accept_mac", "drafts.acceptMac"],
      ["form.station.deny_mac", "drafts.denyMac"],
    ];
    const saveOps = read("src/lib/api/wireless-save-ops.ts");
    for (const [values, draft] of lists) {
      assert.ok(security.includes(`values={${values}}`), values);
      assert.ok(security.includes(`draft={${draft}}`), draft);
      assert.ok(saveOps.includes(`withPendingValue(${values}, ${draft})`), draft);
    }
    assert.equal(security.match(/<MultiValueInput\b/g)?.length, lists.length);
    assert.equal(security.match(/<MultiValueInput\b(?:(?!\/>)[\s\S])*\bdisabled=\{disabled\}/g)?.length, lists.length);
  });

  it("lets the interface pickers of the WWAN, wireless and pseudo-ethernet modals load and report their own list", () => {
    for (const file of ["WwanModal", "WirelessModal", "PseudoEthernetModal"]) {
      const src = read(`src/components/interfaces/${file}.tsx`);
      assert.ok(!src.includes("getAllInterfaces"), file);
      assert.ok(!src.includes("allInterfaces") && !src.includes("interfaces={availableInterfaces}"), file);
    }
  });

  it("shows the save error of every converted dialog through the shared error line and keeps it open mid-save", () => {
    // The pseudo-ethernet, virtual-ethernet and WWAN dialogs are forms, so their Cancel is a plain button.
    for (const file of ["PseudoEthernetModal", "VirtualEthernetModal", "WwanModal", "WirelessModal"]) {
      const src = read(`src/components/interfaces/${file}.tsx`);
      assert.ok(src.includes("<FormErrorLine message={error} />"), file);
      assert.ok(!/AlertCircle|err instanceof Error|ScrollArea|onOpenChange=\{onOpenChange\}/.test(src), file);
      assert.ok(src.includes("<Dialog open={open} onOpenChange={handleOpenChange}>"), file);
      assert.ok(src.includes("if (!next && loading) return;"), file);
      assert.match(src, /<Button type="button" variant="outline" onClick=\{\(\) => handleOpenChange\(false\)\} disabled=\{loading\}>/, file);
      assert.match(src, /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/, file);
    }
    for (const file of [...CALLERS.slice(CALLERS.indexOf("src/components/pim6/Pim6RpAddressModal.tsx")), ...CALLERS_WITH_OTHER_BADGES]) {
      const src = read(file);
      assert.ok(src.includes("<FormErrorLine message={error} />"), file);
      assert.ok(!src.includes("AlertCircle"), file);
      assert.ok(!src.includes("err instanceof Error"), file);
      assert.ok(!src.includes("ScrollArea"), file);
      // Esc or an overlay click cannot close the dialog while its save runs, and Cancel goes the same way.
      assert.match(src, /<Dialog open(=\{open\})? onOpenChange=\{(handleOpenChange|close)\}>|<Dialog open=\{open\} onOpenChange=\{\(o\) => \{ if \(!loading\) \{/, file);
      assert.match(src, /if \(!next && loading\) return;|if \(!loading\) onOpenChange\((open|next)\);|if \(!loading\) \{ if \(!o && !isEdit\) resetForm\(\);/, file);
      assert.ok(!src.includes("onOpenChange={onOpenChange}"), file);
      // The footer Cancel is disabled while the save runs.
      assert.match(src, /<Button variant="outline" onClick=\{\(\) => (\{ if \(!isEdit\) resetForm\(\); onOpenChange\(false\); \}|(handleOpenChange|close)\(false\))\} disabled=\{loading\}>/, file);
      assert.match(src, /<DialogContent className="[^"]*max-h-\[85vh\]/, file);
    }
  });

  it("offers the address keywords of an interface address chip list from the served capabilities", () => {
    // The shared address field reads them; no dialog keeps a list of its own, and the old constant is gone.
    assert.ok(read("src/components/network/EthernetSubInterfaceFields.tsx").includes("suggestions={caps?.values.address_keywords}"));
    assert.ok(!existsSync(join(FRONTEND, "src/lib/interface-address-keywords.ts")));
    for (const file of sources("src/components/interfaces")) {
      const src = read(file);
      assert.ok(!/suggestions=\{\[|INTERFACE_ADDRESS_KEYWORDS/.test(src), file);
    }
  });

  it("disables the shared sections and VLAN controls of an interface dialog with the rest of the dialog", () => {
    // The pseudo-ethernet dialog hands its saving flag to every shared section and VLAN control.
    const peth = read("src/components/interfaces/PseudoEthernetModal.tsx");
    for (const section of ["AddressField", "IpFields", "DhcpFields", "MirrorFields"]) {
      assert.match(peth, new RegExp(`<${section}\\b[^>]*\\bdisabled=\\{loading\\}`), section);
    }
    const vlans = peth.slice(peth.indexOf('<TabsContent value="vlans"'), peth.indexOf("</Tabs>"));
    assert.equal(vlans.match(/<Button\b/g)?.length, 3);
    assert.equal(vlans.match(/disabled=\{loading\}/g)?.length, 3);
    // So does the virtual-ethernet dialog; its VLAN Add is also off for an end stored in a namespace.
    const veth = read("src/components/interfaces/VirtualEthernetModal.tsx");
    for (const section of ["AddressField", "DhcpFields"]) {
      assert.match(veth, new RegExp(`<${section}\\b[^>]*\\bdisabled=\\{loading\\}`), section);
    }
    const vethVlans = veth.slice(veth.indexOf('<TabsContent value="vlans"'), veth.indexOf("</Tabs>"));
    assert.equal(vethVlans.match(/<Button\b/g)?.length, 3);
    assert.equal(vethVlans.match(/disabled=\{loading\}/g)?.length, 2);
    assert.equal(vethVlans.match(/disabled=\{storedNetns \|\| loading\}/g)?.length, 1);
    // And the WWAN dialog, which has every shared section and no VLANs.
    const wwan = read("src/components/interfaces/WwanModal.tsx");
    for (const section of ["AddressField", "IpFields", "DhcpFields", "MirrorFields"]) {
      assert.match(wwan, new RegExp(`<${section}\\b[^>]*\\bdisabled=\\{loading\\}`), section);
    }
    // And the wireless dialog, with its own Security and Capabilities tabs.
    const wireless = read("src/components/interfaces/WirelessModal.tsx");
    for (const section of ["AddressField", "IpFields", "DhcpFields", "MirrorFields", "WirelessSecurityFields", "WirelessCapabilityFields"]) {
      // Their handlers are inline arrows, so the attributes are spanned up to the closing `/>`.
      assert.match(wireless, new RegExp(`<${section}\\s(?:(?!\\/>)[\\s\\S])*\\bdisabled=\\{loading\\}`), section);
    }
  });

  it("bounds and normalizes the Prometheus OSPF instance chips like the save check", () => {
    const src = read("src/components/service/monitoring/PrometheusExporterModal.tsx");
    assert.ok(src.includes("min={OSPF_INSTANCE_RANGE.min}"));
    assert.ok(src.includes("max={OSPF_INSTANCE_RANGE.max}"));
    assert.ok(src.includes("normalize={wholeText}"));
    assert.ok(src.includes("withPendingValue(ospfInstances, wholeText(pendingOspf))"));
    assert.ok(src.includes("ospfIds.find((id) => !inRange(id, OSPF_INSTANCE_RANGE))"));
  });

  it("passes min, max and normalize through the shared editor", () => {
    const src = read(SHARED);
    assert.ok(src.includes("const v = normalize ? normalize(draft.trim()) : draft.trim();"));
    assert.ok(src.includes("min={min}"));
    assert.ok(src.includes("max={max}"));
  });

  it("lets the monitoring, IPoE and PPPoE list dialogs scroll instead of capping an inner body", () => {
    for (const file of [
      "monitoring/ZabbixModal",
      "monitoring/TelegrafPrometheusClientModal",
      "monitoring/TelegrafAzureModal",
      "monitoring/TelegrafInfluxDBModal",
      "monitoring/TelegrafLokiModal",
      "monitoring/TelegrafSourcesModal",
      "monitoring/PrometheusExporterModal",
      "ipoe-server/IPPoolModal",
      "pppoe-server/IPPoolModal",
    ]) {
      const src = read(`src/components/service/${file}.tsx`);
      assert.ok(!src.includes("ScrollArea"), file);
      assert.ok(!/max-h-\[70vh\]/.test(src), file);
      assert.match(src, /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/, file);
    }
  });

  it("has every chip editor in the project hold its add-box text", () => {
    let count = 0;
    for (const file of SOURCES) {
      const src = read(file);
      const elements = editors(src);
      // No editor is written in a form the scan would skip.
      assert.equal(elements.length, src.match(/<MultiValueInput\b/g)?.length ?? 0, file);
      for (const element of elements) {
        assert.ok(attribute(element, "draft") !== null, `${file}: no draft on ${element}`);
        assert.ok(attribute(element, "onDraftChange") !== null, `${file}: no onDraftChange on ${element}`);
      }
      count += elements.length;
    }
    assert.ok(count > 100, `${count} editors found`);
    // The props are required, so a caller without them does not compile either.
    const shared = read(SHARED);
    assert.ok(shared.includes("  draft: string;\n  onDraftChange: (draft: string) => void;"));
    assert.ok(!/useState/.test(shared));
  });

  it("clears the save-check error of a list edit through listEditor only", () => {
    assert.ok(SETTER_WRAPPER.test("const editList = <T,>(set: (value: T) => void) => (value: T) => {\n    set(value);\n    setError(null);\n  };"));
    assert.ok(SETTER_WRAPPER.test("const typeList = (setPending: (text: string) => void) => (text: string) => {\n  setPending(text);\n  setError(null);\n};"));
    assert.ok(!SETTER_WRAPPER.test("const editList = listEditor(() => setError(null));"));
    const sample = (handlers: string, body = "") =>
      `${body}\n<MultiValueInput\n  values={values}\n  ${handlers}\n/>\n<Input onChange={(e) => update({ name: e.target.value })} />`;
    assert.equal(listEditProblems(sample("onChange={(v) => { update({ v }); setError(null); }}\n  draft={d}\n  onDraftChange={setD}")).length, 1);
    assert.equal(listEditProblems(sample("onChange={setV}\n  draft={d}\n  onDraftChange={(text) => {\n    setD(text);\n    setError(null);\n  }}")).length, 1);
    const wrapper = "const updatePending = (field: string, text: string) => {\n  setPending((prev) => ({ ...prev, [field]: text }));\n  setError(null);\n};";
    assert.equal(listEditProblems(sample('onChange={setV}\n  draft={d}\n  onDraftChange={(text) => updatePending("a", text)}', wrapper)).length, 1);
    const curried = "const setList = (key: string) => (values: string[]) => {\n  set(key, values);\n  setError(null);\n};";
    assert.equal(listEditProblems(sample('onChange={setList("a")}\n  draft={d}\n  onDraftChange={setD}', curried)).length, 1);
    // A helper the other fields use too, and an editor built from listEditor, are fine.
    const generic = "const update = (patch: object) => {\n  setDraft((prev) => ({ ...prev, ...patch }));\n  setError(null);\n};";
    assert.deepEqual(listEditProblems(sample("onChange={(v) => update({ v })}\n  draft={d}\n  onDraftChange={editList(setD)}", `${generic}\nconst editList = listEditor(() => setError(null));`)), []);

    let used = 0;
    for (const file of SOURCES) {
      if (file === PENDING) continue;
      const src = read(file);
      assert.doesNotMatch(src, SETTER_WRAPPER, file);
      assert.doesNotMatch(src, /\b(?:const|function) listEditor\b/, file);
      assert.deepEqual(listEditProblems(src), [], file);
      if (!/\blistEditor\(/.test(src)) continue;
      assert.match(src, /import \{[^}]*\blistEditor\b[^}]*\} from "@\/lib\/multi-value-pending";/, file);
      used++;
    }
    assert.ok(used > 20, `${used} files use listEditor`);
  });

  it("clears the error after the setter ran, whatever the value", () => {
    const calls: string[] = [];
    const editList = listEditor(() => calls.push("clear"));
    editList((values: string[]) => calls.push(`set ${values.join("+")}`))(["a", "b"]);
    editList((text: string) => calls.push(`type ${text}`))("c");
    assert.deepEqual(calls, ["set a+b", "clear", "type c", "clear"]);
  });

  it("has no add-box merge of its own anywhere in the project", () => {
    for (const { name, shape, caught, clean } of MERGE_SHAPES) {
      assert.match(caught, shape, name);
      assert.doesNotMatch(clean, shape, name);
    }
    const exempt = new Set(MERGE_SHAPE_EXEMPT.map(([file, text]) => `${file}: ${text}`));
    const met = new Set<string>();
    for (const file of SOURCES) {
      if (file === PENDING) continue;
      const src = read(file);
      for (const { name, shape } of MERGE_SHAPES) {
        for (const [text] of src.matchAll(new RegExp(shape.source, "g"))) {
          assert.ok(exempt.has(`${file}: ${text}`), `${file}: ${name}: ${text}`);
          met.add(`${file}: ${text}`);
        }
      }
    }
    // An exemption that matches nothing any more is removed, not kept.
    assert.deepEqual([...exempt].filter((entry) => !met.has(entry)), []);
    for (const [, , why] of MERGE_SHAPE_EXEMPT) assert.ok(why.length > 0);
  });

  it("gives the editor of every list whose save merge has a compare key that same key", () => {
    assert.ok(sameKey("canonicalPrefix", "canonicalPrefix"));
    assert.ok(sameKey("openvpnListKey(list)", "openvpnListKey(name)"));
    assert.ok(sameKey("entry.members?.key", "members.key"));
    assert.ok(!sameKey("canonicalAddress", "canonicalPrefix"));
    assert.ok(!sameKey("multiRecordKey(type)", "addressKey"));
    assert.ok(!sameKey("eui64Key", "openvpnListKey(name)"));

    const keyed: string[] = [];
    for (const file of SOURCES) {
      // The shared merge itself, and the editor's own add path, are not a feature's merge.
      if (file === PENDING || file === SHARED) continue;
      for (const args of callArguments(read(file), "withPendingValue")) {
        if (args.length >= 3) keyed.push(`${file}: withPendingValue(${args.join(", ")})`);
      }
    }
    const listed = [...new Set(KEYED_MERGES.map(([file, call]) => `${file}: ${call}`))];
    assert.deepEqual(keyed.sort(), listed.sort());

    for (const [mergeFile, call, editorFile, values, compareKey, via, through] of KEYED_MERGES) {
      let mergeKey = callArguments(call, "withPendingValue")[0].slice(2).join(", ");
      if (via) {
        assert.ok(read(mergeFile).includes(via), `${mergeFile}: ${via}`);
        mergeKey = callArguments(via, via.slice(0, via.indexOf("(")))[0].slice(2).join(", ");
      }
      let editorKey = compareKey;
      if (through) {
        const [caller, prop] = through;
        assert.ok(prop.startsWith(`${compareKey}={`) && read(caller).includes(prop), `${caller}: ${prop}`);
        editorKey = prop.slice(compareKey.length + 2, -1);
      }
      assert.ok(sameKey(editorKey, mergeKey), `${call}: ${editorKey} is not ${mergeKey}`);
      const element = editors(read(editorFile)).find((candidate) => attribute(candidate, "values") === values);
      assert.ok(element, `${editorFile}: no editor of ${values}`);
      assert.equal(attribute(element, "compareKey"), compareKey, `${editorFile}: ${values}`);
    }

    // A helper that takes the key: every call that merges add-box text with a key is a listed list.
    const helpers = new Map<string, string>();
    for (const [mergeFile, , , , , via] of KEYED_MERGES) if (via) helpers.set(mergeFile, via.slice(0, via.indexOf("(")));
    for (const [mergeFile, helper] of helpers) {
      const calls = callArguments(read(mergeFile), helper)
        .filter((args) => args.length >= 3 && !args[0].includes(":") && args[1] !== '""')
        .map((args) => `${helper}(${args.join(", ")})`);
      const vias = KEYED_MERGES.filter(([file]) => file === mergeFile).map(([, , , , , via]) => via);
      assert.deepEqual([...new Set(calls)].sort(), [...new Set(vias)].sort(), mergeFile);
    }

    // No editor compares by a key its save merge does not use: one table row per keyed editor.
    let withKey = 0;
    for (const file of SOURCES) withKey += editors(read(file)).filter((element) => attribute(element, "compareKey") !== null).length;
    assert.equal(withKey, KEYED_MERGES.length);
    assert.equal(new Set(KEYED_MERGES.map(([, , editorFile, values]) => `${editorFile}: ${values}`)).size, KEYED_MERGES.length);
  });

  it("adds a typed value by the rule the save merge uses", () => {
    const src = read(SHARED);
    assert.ok(src.includes('import { withPendingValue } from "@/lib/multi-value-pending";'));
    assert.ok(src.includes("const next = withPendingValue(values, v, compareKey);"));
    assert.ok(src.includes("if (next !== values) onChange(next);"));
    assert.ok(!/values\.includes\(/.test(src));
    // What the add button then does: a listed value, in any spelling of its key, is not added again.
    const values = ["2001:db8::1"];
    assert.equal(withPendingValue(values, "2001:DB8:0::1", canonicalAddress), values);
    assert.equal(withPendingValue(values, "  ", canonicalAddress), values);
    assert.deepEqual(withPendingValue(values, "2001:db8::2", canonicalAddress), ["2001:db8::1", "2001:db8::2"]);
    assert.notEqual(withPendingValue(values, "2001:DB8:0::1"), values);
  });

  it("merges the pending add-box text once, trimmed", () => {
    assert.deepEqual(withPendingValue(["10.0.0.1"], " 10.0.0.2 "), ["10.0.0.1", "10.0.0.2"]);
    assert.deepEqual(withPendingValue(["10.0.0.1"], "10.0.0.1"), ["10.0.0.1"]);
    assert.deepEqual(withPendingValue(["10.0.0.1"], "   "), ["10.0.0.1"]);
    assert.deepEqual(withPendingValue([], ""), []);
  });

  it("compares the pending text by the list's own key when it has one", () => {
    const lower = (value: string) => value.toLowerCase();
    assert.deepEqual(withPendingValue(["example.com"], " EXAMPLE.COM ", lower), ["example.com"]);
    assert.deepEqual(withPendingValue(["example.com"], " Example.net ", lower), ["example.com", "Example.net"]);
    assert.deepEqual(withPendingValue(["example.com"], " ", lower), ["example.com"]);
    // The keys the SSH and LLDP save checks compare by.
    assert.deepEqual(withPendingValue(["22"], " 022 ", wholeText), ["22"]);
    // Text that is no digit string stays, so the save check rejects it instead of it being dropped.
    assert.deepEqual(withPendingValue(["22"], "0x16", wholeText), ["22", "0x16"]);
    assert.deepEqual(withPendingValue(["2001:db8::1"], "2001:DB8:0::1", canonicalAddress), ["2001:db8::1"]);
    assert.deepEqual(withPendingValue(["2001:db8::/64"], "2001:DB8:0::/64", canonicalPrefix), ["2001:db8::/64"]);
    assert.deepEqual(withPendingValue(["2001:db8::/64"], "2001:db8:1::/64", canonicalPrefix), ["2001:db8::/64", "2001:db8:1::/64"]);
  });

  it("merges the SSH, LLDP and router advertisement add boxes with the shared helper", () => {
    assert.doesNotMatch(read("src/components/service/ssh/ssh-form.ts"), /withPending\b/);
    const merges: [string, string[]][] = [
      [
        "src/components/service/ssh/SSHConnectionModal.tsx",
        [
          "withPendingValue(ports, portDraft, wholeText)",
          "withPendingValue(listenAddresses, listenDraft, canonicalAddress)",
        ],
      ],
      [
        "src/components/service/ssh/SSHProtectionModal.tsx",
        ["withPendingValue(allowFrom, allowFromDraft, canonicalPrefix)"],
      ],
      [
        "src/components/service/ssh/SSHAuthenticationModal.tsx",
        ["allow_users", "allow_groups", "deny_users", "deny_groups"].map(
          (list) => `${list}: withPendingValue(access.${list}, drafts.${list})`,
        ),
      ],
      [
        "src/components/service/lldp/LLDPSettingsModal.tsx",
        ["withPendingValue(draft.managementAddresses, addressDraft, canonicalAddress)"],
      ],
      [
        "src/lib/api/router-advert-save-ops.ts",
        ["withPendingValue(draft[field], pending[field], (value) => listKey(field, value))"],
      ],
    ];
    for (const [file, calls] of merges) {
      const src = read(file);
      for (const call of calls) assert.ok(src.includes(call), `${file}: ${call}`);
      assert.ok(!/\bwithPending\(|pending \? \[\.\.\./.test(src), file);
    }
  });

  it("saves the dynamic DNS, Salt minion, SNMP and web proxy add-box text", () => {
    const lists: [string, string[], string[]][] = [
      [
        "src/components/service/dns-dynamic/DNSDynamicEntryModal.tsx",
        ["values={draft.hostnames}", "draft={pendingHostname}"],
        ["dnsDynamicEntryTypedCheck(\n    entry,\n    draft,\n    pendingHostname,"],
      ],
      [
        "src/lib/api/dns-dynamic-save-ops.ts",
        [],
        ["withPendingValue(draft.hostnames, typed)"],
      ],
      [
        "src/components/service/salt-minion/SaltMinionSettingsModal.tsx",
        ["values={draft.masters}", "draft={pendingMaster}"],
        // The save check dedups masters by canonicalAddress.
        ["withPendingValue(draft.masters, pendingMaster, canonicalAddress)"],
      ],
      [
        "src/components/service/snmp/SNMPGeneralSettingsModal.tsx",
        ["values={draft.smuxPeers}", "draft={pendingSmuxPeer}"],
        ["withPendingValue(draft.smuxPeers, pendingSmuxPeer)"],
      ],
      [
        "src/components/service/snmp/SNMPCommunityModal.tsx",
        ["values={draft.clients}", "draft={pending.clients}", "values={draft.networks}", "draft={pending.networks}"],
        ["snmpCommunityTypedCheck(entry, draft, pending, existingNames, capabilities)"],
      ],
      [
        "src/lib/api/snmp-save-ops.ts",
        [],
        // Both community lists are deduped by canonicalPrefix.
        [
          "withPendingValue(draft.clients, typed.clients, canonicalPrefix)",
          "withPendingValue(draft.networks, typed.networks, canonicalPrefix)",
          'withPendingValue(row.exclude, row.pendingExclude ?? "")',
        ],
      ],
      [
        "src/components/service/snmp/SNMPv3ViewModal.tsx",
        ["values={row.exclude}", 'draft={row.pendingExclude ?? ""}'],
        [],
      ],
      [
        "src/components/service/webproxy/WebProxySettingsModal.tsx",
        ["values={draft.safePorts}", "draft={pending.safePorts}", "values={draft.sslSafePorts}", "draft={pending.sslSafePorts}",
          "values={draft.domainBlock}", "draft={pending.domainBlock}", "values={draft.domainNoncache}", "draft={pending.domainNoncache}"],
        ["safePorts", "sslSafePorts", "domainBlock", "domainNoncache"].map((list) => `withPendingValue(draft.${list}, pending.${list})`),
      ],
      [
        "src/components/service/webproxy/WebProxySourceGroupModal.tsx",
        ["values={form[field]}", "draft={pending[field]}"],
        ["address", "domain", "ldap_ip_search", "ldap_user_search"].map((list) => `withPendingValue(form.${list}, pending.${list})`),
      ],
    ];
    const SQUIDGUARD_LISTS = [
      "allow_categories",
      "block_categories",
      "log",
      "local_block",
      "local_block_keyword",
      "local_block_url",
      "local_ok",
      "local_ok_url",
    ];
    lists.push(
      [
        "src/components/service/webproxy/WebProxySquidGuardModal.tsx",
        ["values={draft[field]}", "draft={pending[field]}"],
        SQUIDGUARD_LISTS.map((list) => `withPendingValue(draft.${list}, pending.${list})`),
      ],
      [
        "src/components/service/webproxy/WebProxyRuleModal.tsx",
        ["values={form[field]}", "draft={pending[field]}"],
        SQUIDGUARD_LISTS.map((list) => `withPendingValue(form.${list}, pending.${list})`),
      ],
    );
    for (const [file, props, merges] of lists) {
      const src = read(file);
      for (const text of [...props, ...merges]) assert.ok(src.includes(text), `${file}: ${text}`);
    }
    // Each list helper renders one editor per field, so its field list must be the merged one.
    for (const file of ["WebProxySquidGuardModal.tsx", "WebProxyRuleModal.tsx", "WebProxySourceGroupModal.tsx"]) {
      const src = read(`src/components/service/webproxy/${file}`);
      assert.equal(src.match(/<MultiValueInput\b/g)?.length, 1, file);
      for (const [, field] of src.matchAll(/\{list\("(\w+)"/g)) {
        assert.ok(src.includes(`withPendingValue(${file === "WebProxySquidGuardModal.tsx" ? "draft" : "form"}.${field}, pending.${field})`), `${file}: ${field}`);
      }
    }
  });

  it("lets the conntrack interface pickers load and report their own list", () => {
    const src = read("src/components/service/conntrack-sync/ConntrackSyncModal.tsx");
    assert.ok(!src.includes("getAllInterfaces"));
    assert.ok(!src.includes("interfaces={"));
  });
});
