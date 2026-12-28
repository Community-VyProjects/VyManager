import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// The numeric range field and its range check are shared. These checks catch a
// feature growing its own copy again (a local NumberField, a private range type,
// a private inRange, a feature catalog range placeholder).

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const read = (file: string) => readFileSync(join(FRONTEND, file), "utf8");

const SHARED_IMPORT = 'import { NumberField } from "@/components/ui/number-field";';

const FIELD_CALLERS = [
  "src/components/openfabric/OpenfabricDomainModal.tsx",
  "src/components/openfabric/OpenfabricInterfaceModal.tsx",
  "src/components/nhrp/NhrpTunnelModal.tsx",
  "src/components/nhrp/NhrpShortcutTargetModal.tsx",
  "src/components/mpls/MplsParametersCard.tsx",
  "src/components/mpls/MplsLdpGeneralSection.tsx",
  "src/components/mpls/MplsLdpTargetedModal.tsx",
  "src/components/mpls/MplsLdpNeighborModal.tsx",
  "src/components/service/dns-forwarding/DNSForwardingAuthDomainModal.tsx",
  "src/components/service/dns-forwarding/DNSForwardingNameServerModal.tsx",
  "src/components/service/dns-forwarding/DNSForwardingSettingsModal.tsx",
  "src/components/service/dns-forwarding/DNSForwardingZoneCacheModal.tsx",
  "src/components/service/dhcpv6-server/DHCPv6ServerFields.tsx",
  "src/components/service/dhcpv6-server/DHCPv6ServerGlobalModal.tsx",
  "src/components/service/dhcpv6-server/DHCPv6ServerOptionsEditor.tsx",
  "src/components/service/dhcpv6-server/DHCPv6ServerPrefixDelegationModal.tsx",
  "src/components/bfd/BfdTimerInputs.tsx",
  "src/components/service/router-advert/RouterAdvertInterfaceModal.tsx",
  "src/components/high-availability/HaSectionFields.tsx",
  "src/components/network/EthernetSubInterfaceFields.tsx",
  "src/components/policies/LocalRouteModal.tsx",
  "src/components/policies/RouteRuleModal.tsx",
  "src/components/policies/RouteMapRuleFields.tsx",
  "src/components/policies/RouteMapEvpnSections.tsx",
  "src/components/failover/FailoverRouteModal.tsx",
  "src/components/service/broadcast-relay/BroadcastRelayInstanceModal.tsx",
  "src/components/rpki/RpkiContent.tsx",
  "src/components/service/conntrack-sync/ConntrackSyncModal.tsx",
  "src/components/rpki/RpkiCacheServerModal.tsx",
  "src/components/vrf/CreateVrfModal.tsx",
  "src/components/vrf/VrfSettingsTab.tsx",
  "src/components/vrf/schema/SchemaEditor.tsx",
  "src/components/traffic-engineering/AdminGroupModal.tsx",
  "src/components/traffic-engineering/TeInterfaceModal.tsx",
  "src/components/qos/QoSClassEditor.tsx",
  "src/components/qos/QoSFieldForm.tsx",
  "src/components/qos/QoSPolicyModal.tsx",
  "src/app/monitoring/page.tsx",
  "src/components/container/ContainerModal.tsx",
  "src/components/container/NetworkModal.tsx",
  "src/components/container/RegistryModal.tsx",
  "src/components/high-availability/HighAvailabilityContent.tsx",
  "src/components/high-availability/VirtualServerModal.tsx",
  "src/components/high-availability/VrrpGroupModal.tsx",
  "src/components/igmp-proxy/IgmpProxyInterfaceModal.tsx",
  "src/components/igmp-proxy/IgmpProxySetupModal.tsx",
  "src/components/interfaces/SstpcModal.tsx",
  "src/components/isis/IsisAdvancedCards.tsx",
  "src/components/isis/IsisDefaultInfoModal.tsx",
  "src/components/isis/IsisFrrCard.tsx",
  "src/components/isis/IsisInterfaceModal.tsx",
  "src/components/isis/IsisRedistributeModal.tsx",
  "src/components/isis/IsisTimersCards.tsx",
  "src/components/load-balancing/HAProxyBackendModal.tsx",
  "src/components/load-balancing/HAProxyQuickSetupModal.tsx",
  "src/components/load-balancing/HAProxyServiceModal.tsx",
  "src/components/load-balancing/WANInterfaceModal.tsx",
  "src/components/load-balancing/WANRuleModal.tsx",
  "src/components/ospf/OspfAdvancedLists.tsx",
  "src/components/ospf/OspfAreaModal.tsx",
  "src/components/ospf/OspfContent.tsx",
  "src/components/ospf/OspfInterfaceModal.tsx",
  "src/components/ospf/OspfRedistributeModal.tsx",
  "src/components/ospfv3/Ospfv3Content.tsx",
  "src/components/ospfv3/Ospfv3InterfaceModal.tsx",
  "src/components/ospfv3/Ospfv3RedistributeModal.tsx",
  "src/components/rip/RipContent.tsx",
  "src/components/rip/RipNetworkDistanceModal.tsx",
  "src/components/rip/RipRedistributeModal.tsx",
  "src/components/ripng/RipngContent.tsx",
  "src/components/ripng/RipngRedistributeModal.tsx",
  "src/components/routing/CreateMrouteModal.tsx",
  "src/components/routing/RoutingTableModal.tsx",
  "src/components/routing/StaticRouteModal.tsx",
  "src/components/service/config-sync/ConfigSyncModal.tsx",
  "src/components/service/dhcp-relay/DHCPRelayModal.tsx",
  "src/components/service/dhcp-server/DHCPDdnsModal.tsx",
  "src/components/service/dhcp-server/DHCPServerModal.tsx",
  "src/components/service/dhcpv6-relay/DHCPv6RelayModal.tsx",
  "src/components/service/monitoring/BlackboxModuleModal.tsx",
  "src/components/service/monitoring/NetworkEventModal.tsx",
  "src/components/service/monitoring/PrometheusExporterModal.tsx",
  "src/components/service/monitoring/TelegrafInfluxDBModal.tsx",
  "src/components/service/monitoring/TelegrafLokiModal.tsx",
  "src/components/service/monitoring/TelegrafPrometheusClientModal.tsx",
  "src/components/service/monitoring/ZabbixModal.tsx",
  "src/components/system/PoweroffModal.tsx",
  "src/components/system/RebootModal.tsx",
  "src/components/system/settings/EditableCard.tsx",
];

const FORMER_COPIES = [
  "src/components/openfabric/OpenfabricFormFields.tsx",
  "src/components/mpls/MplsFields.tsx",
  "src/components/service/dns-forwarding/DNSForwardingFields.tsx",
  "src/components/service/dhcpv6-server/DHCPv6ServerFields.tsx",
  "src/components/service/router-advert/RouterAdvertInterfaceModal.tsx",
  "src/components/high-availability/HaSectionFields.tsx",
];

const SAVE_OPS = [
  "src/lib/api/dhcpv6-server-save-ops.ts",
  "src/lib/api/dns-forwarding-save-ops.ts",
  "src/lib/api/mpls-save-ops.ts",
];

describe("shared NumberField", () => {
  it("is imported by every numeric field of these features", () => {
    for (const file of FIELD_CALLERS) {
      assert.ok(read(file).includes(SHARED_IMPORT), `${file} must import the shared NumberField`);
    }
  });

  it("has no feature-local copy", () => {
    for (const file of FORMER_COPIES) {
      assert.doesNotMatch(read(file), /function \w*NumberField\b/, file);
    }
    assert.doesNotMatch(read("src/components/nhrp/NhrpTunnelModal.tsx"), /rangeHint|rangePlaceholder/);
  });

  it("leaves no number input or hand-built numeric input in these screens", () => {
    for (const file of FIELD_CALLERS) {
      const source = read(file);
      assert.doesNotMatch(source, /type="number"/, file);
      // The shared field owns the numeric keypad; a Label directly over a numeric Input is a hand-built copy.
      assert.doesNotMatch(source, /<\/Label>\s*<Input\b(?:(?!\/>)[\s\S])*?inputMode="numeric"/, file);
    }
    assert.doesNotMatch(read("src/components/failover/FailoverRouteModal.tsx"), /rangeText/);
    assert.doesNotMatch(read("src/components/rpki/RpkiCacheServerModal.tsx"), /rangeText/);
  });

  it("holds the Zabbix timeout", () => {
    assert.match(read("src/components/service/monitoring/ZabbixModal.tsx"), /<NumberField\s+id="z-timeout"/);
  });

  it("keeps the decimal keypad for the HA GARP interval", () => {
    assert.match(read("src/components/ui/number-field.tsx"), /inputMode=\{signed \? "text" : decimal \? "decimal" : "numeric"\}/);
    assert.match(read("src/components/high-availability/HaSectionFields.tsx"), /range=\{HA_RANGES\.garp_interval\}\s+decimal/);
  });

  it("reads its range and default placeholders from the common catalog only", () => {
    for (const locale of ["en", "zh-CN"]) {
      const common = JSON.parse(read(`messages/${locale}/common.json`)) as Record<string, unknown>;
      assert.equal(typeof common.rangePlaceholder, "string");
      assert.equal(typeof common.defaultPlaceholder, "string");
      for (const [namespace, path] of [
        ["openfabric", "rangePlaceholder"],
        ["nhrp", "rangePlaceholder"],
        ["dnsForwarding", "range"],
        ["dhcpv6Server", "range"],
        ["broadcastRelay", "modal.rangePlaceholder"],
        ["failover", "modal.rangePlaceholder"],
        ["routeMapRuleModal", "rangePlaceholder"],
        ["routeRuleModal", "rangePlaceholder"],
        ["routerAdvert", "modal.rangePlaceholder"],
        ["qos", "placeholders.range"],
        ["bfd", "form.defaultPlaceholder"],
        ["rpki", "settings.defaultPlaceholder"],
        ["conntrackSync", "modal.defaultValue"],
      ]) {
        const keys = path.split(".");
        const leaf = keys.pop() as string;
        let node = JSON.parse(read(`messages/${locale}/${namespace}.json`)) as Record<string, unknown>;
        for (const key of keys) node = node[key] as Record<string, unknown>;
        assert.equal(leaf in node, false, `${locale}/${namespace}.json ${path}`);
      }
    }
  });

  it("leaves no copy of a common string in the catalogs these screens read", () => {
    const flat = (node: Record<string, unknown>, prefix = ""): [string, unknown][] =>
      Object.entries(node).flatMap(([key, value]) =>
        value && typeof value === "object" ? flat(value as Record<string, unknown>, `${prefix}${key}.`) : [[`${prefix}${key}`, value]],
      );
    const catalog = (locale: string, namespace: string) =>
      new Map(flat(JSON.parse(read(`messages/${locale}/${namespace}.json`)) as Record<string, unknown>));
    const commonEn = catalog("en", "common");
    const topLevel = [...commonEn.keys()].filter((key) => !key.includes("."));
    for (const namespace of [
      "bfd",
      "rpki",
      "trafficEngineering",
      "conntrackSync",
      "broadcastRelay",
      "failover",
      "routeMapRuleModal",
      "routeRuleModal",
      "routerAdvert",
      "qos",
    ]) {
      for (const [key, text] of catalog("en", namespace)) {
        const copy = topLevel.find((c) => commonEn.get(c) === text);
        assert.equal(copy, undefined, `${namespace}.${key} copies common.${copy}`);
      }
    }
  });
});

describe("number inputs", () => {
  /** An element that renders `type="number"`, written out or picked by an expression. */
  const NUMBER_TYPE = /\btype=(?:["']number["']|\{[^{}]*["']number["'][^{}]*\})/g;
  /** An input that takes its type from a field definition, which may say "number". A comparison with it picks a literal. */
  const DEFINED_TYPE = /<[Ii]nput\b(?:(?!\/>)[\s\S])*?\btype=\{[^{}]*\w\??\.type\b(?!\s*[!=]==)[^{}]*\}/g;
  /** Not an input: the scale of a chart axis. */
  const EXEMPT: Record<string, number> = { "src/components/dashboard/NetworkSpeedCard.tsx": 1 };

  const screens = (dir: string): string[] =>
    readdirSync(join(FRONTEND, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return screens(path);
      return entry.name.endsWith(".tsx") ? [path] : [];
    });

  it("are gone from every screen: one reports \"\" for text it cannot parse, and the save clears the leaf", () => {
    const files = screens("src");
    assert.ok(files.length > 400, `read ${files.length} files`);
    const found = files.flatMap((file) => {
      const count = read(file).match(NUMBER_TYPE)?.length ?? 0;
      return count === (EXEMPT[file] ?? 0) ? [] : [`${file}: ${count}`];
    });
    assert.deepEqual(found, []);
    assert.deepEqual(files.filter((file) => read(file).match(DEFINED_TYPE)), []);
    assert.match(read("src/components/dashboard/NetworkSpeedCard.tsx"), /<XAxis\b(?:(?!\/>)[\s\S])*?type="number"/);
  });

  it("are caught in each spelling", () => {
    for (const copy of ['<Input type="number" />', "<input type='number' />", '<Input type={"number"} />', '<Input type={port ? "number" : "text"} />']) {
      assert.equal(copy.match(NUMBER_TYPE)?.length, 1, copy);
    }
    for (const fine of ['<Input inputMode="numeric" />', '<Input type="text" />', '<Row type={kind} label="number" />', 'if (typeof type === "number") return;']) {
      assert.equal(fine.match(NUMBER_TYPE), null, fine);
    }
    for (const copy of [
      "<Input type={f.type} />", "<input type={field.type} />", '<Input\n  onChange={(e) => set(e.target.value)}\n  type={field?.type ?? "text"}\n/>',
    ]) {
      assert.equal(copy.match(DEFINED_TYPE)?.length, 1, copy);
    }
    for (const fine of [
      "<input type={type} />", '<Input type={show ? "text" : "password"} />', '<Input type={f.type === "password" ? "password" : "text"} />',
      '<Input type="text" /><TypePill type={iface.type} />',
    ]) {
      assert.equal(fine.match(DEFINED_TYPE), null, fine);
    }
  });
});

describe("shared range check", () => {
  // A private range type: the inline shape, or a declared type that holds only min and max.
  const privateRange = /\{ min: number; max: number \}|(interface|type) \w+ (= )?\{\s*min: number;\s*max: number;?\s*\}/;

  it("is the only range check in these save-ops files", () => {
    for (const file of SAVE_OPS) {
      const source = read(file);
      assert.match(source, /import \{ inRange,(?: \w+,)* type NumberRange \} from "\.\.\/validators\/number-range";/, file);
      assert.doesNotMatch(source, /function inRange\b|outOfRange|ndp-proxy-save-ops/, file);
    }
    assert.doesNotMatch(read("src/components/mpls/MplsContent.tsx"), /outOfRange|ndp-proxy-save-ops/);
  });

  it("is the only range check in the RIP and RIPng save-ops", () => {
    const rip = read("src/lib/api/rip-save-ops.ts");
    assert.match(rip, /import \{ wholeText, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.match(rip, /rangeIssue\("md5KeyIdRange", wholeText\(row\.key_id\), MD5_KEY_ID_RANGE, \{ id: row\.key_id \}\)/);
    const ripng = read("src/lib/api/ripng-save-ops.ts");
    assert.match(ripng, /import \{ inRange, wholeOrNull, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.match(ripng, /if \(trimmed === null \|\| !range \|\| inRange\(trimmed, range\)\) return null;/);
    for (const [file, source] of [["rip-save-ops.ts", rip], ["ripng-save-ops.ts", ripng]]) {
      assert.doesNotMatch(source, /\\d\{|n < range\.min|id < MD5_KEY_ID_RANGE|\{ min: number; max: number \}/, file);
    }
    assert.doesNotMatch(read("src/lib/api/ripng.ts"), /\{ min: number; max: number \}/);
  });

  it("is the only range check in the save-ops moved onto it since", () => {
    const features = [
      "ndp-proxy", "dhcp-relay", "dhcpv6-relay", "router-advert", "sla", "ssh", "tftp-server", "mdns",
      "pim", "pim6", "openfabric", "nhrp", "igmp-proxy",
      "high-availability", "nat64", "qos", "ospf", "ospfv3", "isis",
    ];
    for (const name of features) {
      const source = read(`src/lib/api/${name}-save-ops.ts`);
      assert.doesNotMatch(source, /from "\.\/ndp-proxy-save-ops"/, name);
      assert.doesNotMatch(source, /function (inRange|outOfRange|wholeIn|parsePort|integer|ospfv3Int)\b/, name);
      // No file compares a value with a bound itself. qosNextId walks a range to find a free id, so its
      // body is left out. These patterns catch a bound read through a path (`range.min`, `range?.max`,
      // `caps.ranges.mtu.max`) on either side of the operator, and a destructured `min` on either side;
      // a bare `> max` is left alone, because QoS and router-advert compare a leaf with a local `max`.
      const checked = name === "qos" ? source.replace(/export function qosNextId\([\s\S]*?\n}\n/, "") : source;
      assert.doesNotMatch(checked, /(?<![=<>])[<>]=?\s*(\w+\??\.)+(min|max)\b(?!\s*\()/, name);
      assert.doesNotMatch(checked, /(\w+\??\.)+(min|max)\s*[<>]=?/, name);
      assert.doesNotMatch(checked, /<=?\s*min\b(?!\s*\()/, name);
      assert.doesNotMatch(checked, /\bmin\s*<=?\s/, name);
      // Nor checks digits itself before a compare: the whole-number test is the shared helper's.
      if (name === "nhrp") assert.doesNotMatch(source, /\\d\+\$\/\.test\(/, name);
      assert.doesNotMatch(source, privateRange, name);
      assert.doesNotMatch(read(`src/lib/api/${name}.ts`), privateRange, name);
    }
    assert.doesNotMatch(read("src/lib/api/ndp-proxy-save-ops.ts"), /export \{ parseWhole \}|outOfRange\(/);
  });

  it("leaves no private range type in these clients", () => {
    assert.doesNotMatch(read("src/lib/api/dhcpv6-server.ts"), /DHCPv6Range\b/);
    assert.doesNotMatch(read("src/lib/api/dns-forwarding.ts"), /DNSForwardingRange\b/);
    for (const file of [
      "src/lib/api/mpls.ts", "src/lib/api/snmp.ts", "src/lib/api/snmp-save-ops.ts", "src/lib/api/dns-dynamic.ts",
      "src/lib/api/dns-dynamic-save-ops.ts", "src/lib/isis-feature-flags.ts",
    ]) {
      const source = read(file);
      assert.doesNotMatch(source, /NumericRange\b/, file);
      assert.doesNotMatch(source, privateRange, file);
      assert.match(source, /NumberRange\b/, file);
    }
  });

  it("checks a BGP route distinguisher or target with the shared range check", () => {
    const source = read("src/lib/api/bgp-save-ops.ts");
    assert.doesNotMatch(source, /function u32\b/);
    // The function reads no number itself (no Number, parseInt, parseWhole, unary plus or digit cap):
    // the whole-number test and both bounds of each part are the shared helper's.
    const body = /export function isRdOrRouteTarget\([\s\S]*?\n}\n/.exec(source)?.[0] ?? "";
    assert.ok(body.length > 0);
    const own = /\b(Number|parseInt|parseWhole|parseFloat)\(|[(=,?:]\s*\+\w|(\\d|\[0-9\])\{\d/;
    assert.doesNotMatch(body, own);
    assert.equal(body.match(/\binRange\(/g)?.length, 4);
    for (const copy of ["Number(v) <= max", "const n = Number(v);", "max >= parseInt(v, 10)", "parseWhole(x) <= max", "(+v <= max)", "/^[0-9]{1,10}$/", "/^\\d{1,10}$/"]) {
      assert.match(copy, own, copy);
    }
  });
});

describe("shared whole-number normalizer", () => {
  // The save-ops (and the BGP ranges module) that read a typed whole number through the shared
  // `wholeText`, its blank-is-null form `wholeOrNull`, or pim-save-ops' `wholeLeaf` over it. The two
  // dialogs that pass it as a chip compare key are locked in multi-value-input.test.ts.
  const CALLERS = [
    "router-advert", "openfabric", "high-availability", "tftp-server", "ssh",
    "pim", "pim6", "nhrp", "vrf", "rpki", "failover", "nat64", "ospf", "ospfv3", "isis", "qos",
    "access-list", "babel", "conntrack-sync", "local-route", "console-server", "dhcpv6-server", "dns-forwarding", "mpls",
    "prefix-list", "snmp", "traffic-engineering", "vpp", "bgp", "mdns",
  ].map((name) => `src/lib/api/${name}-save-ops.ts`).concat("src/lib/api/bgp-ranges.ts");

  // The shapes of a private copy:
  const COPIES = [
    // a number turned back into text behind a digit test (a ternary or an `if`, any argument);
    /\.test\([^;]*?\)\)? (\? |return )String\((Number|parseInt)\(/,
    // `parseWhole(x)` turned back into text when it is a number;
    /Number\.isNaN\((\w+)\) \? [^:]+ : String\(\1\)/,
    // a regex that removes leading zeros;
    /replace\(\/\^\(?0[+*]/,
    // a function whose whole body renames the shared helper (with a trim, `String()` or `?? ""` at most);
    /\{\s*return whole(Text|OrNull)\((\w+\()?\w+(\.trim\(\)| \?\? "")?\)?\)( \|\| null)?;\s*\}/,
    // the same rename as an arrow or an alias;
    /const \w+ = (\([^)]*\)[^=]*=> whole(Text|OrNull)\((\w+\()?\w+(\.trim\(\))?\)?\)( \|\| null)?|whole(Text|OrNull));/,
    // the helpers declared again, as a function or an arrow.
    /(function|const) (wholeText|wholeOrNull|wholeLeaf)\b/,
  ];
  // The one home of each helper.
  const HOMES = ["src/lib/validators/number-range.ts", "src/lib/save-ops.ts"];

  /** Every source file under `dir`, tests left out. */
  function sources(dir: string): string[] {
    return readdirSync(join(FRONTEND, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return sources(path);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
  }

  it("is what these files call", () => {
    for (const file of CALLERS) assert.match(read(file), /\b(wholeText|wholeOrNull|wholeLeaf)\(/, file);
  });

  it("is declared once, with none of the known copy shapes anywhere in lib or components", () => {
    const files = [...sources("src/lib"), ...sources("src/components")];
    assert.ok(files.length > 500);
    for (const file of files) {
      if (HOMES.includes(file)) continue;
      const source = read(file);
      for (const copy of COPIES) {
        assert.doesNotMatch(source, copy, file);
      }
    }
    // The homes hold exactly their own declarations.
    const shared = read("src/lib/validators/number-range.ts");
    assert.equal(shared.match(/(function|const) (wholeText|wholeOrNull|wholeLeaf)\b/g)?.join(), "function wholeText,function wholeOrNull");
    const saveOps = read("src/lib/save-ops.ts");
    assert.equal(saveOps.match(/(function|const) (wholeText|wholeOrNull|wholeLeaf)\b/g)?.join(), "function wholeLeaf");
    for (const copy of COPIES.slice(0, -1)) assert.doesNotMatch(saveOps, copy);
  });

  it("the copy shapes catch the copies this replaced", () => {
    const copies = [
      'return /^\\d+$/.test(trimmed) ? String(Number(trimmed)) : trimmed;',
      'return /^\\d{1,10}$/.test(text) ? String(Number(text)) : text;',
      'return port === null || Number.isNaN(port) ? trimmed || null : String(port);',
      'return n === null || Number.isNaN(n) ? t : String(n);',
      'return /^\\d+$/.test(text) ? text.replace(/^0+(?=\\d)/, "") : text;',
      'return text.replace(/^0*(\\d)/, "$1");',
      'function ospfWhole(value: Scalar): string {\n  return wholeText(ospfText(value));\n}',
      'function whole(value: string): string | null {\n  return wholeText(value) || null;\n}',
      'function vlanId(value: string): string {\n  return wholeText(value);\n}',
      'function wholeLeaf(ops: Op[]): void {',
      'const wholeText = (value: string) => value;',
      'function teNumber(value: string): string {\n  return wholeText(value.trim());\n}',
      'const ospfWhole = (v: Scalar) => wholeText(v);',
      'const whole = (v: string): string | null => wholeOrNull(v.trim());',
      'return /^\\d+$/.test(t) ? String(parseInt(t, 10)) : t;',
      'if (/^\\d+$/.test(t)) return String(Number(t));',
      'return /^\\d+$/.test(v.trim()) ? String(Number(v.trim())) : v.trim();',
      'return text.replace(/^(0+)(?=\\d)/, "");',
      'function whole(value: Scalar): string {\n  return wholeText(String(value ?? ""));\n}',
      'export const ospfWhole = wholeText;',
    ];
    for (const copy of copies) assert.ok(COPIES.some((shape) => shape.test(copy)), copy);
    // A call inside a larger body is not a copy.
    for (const fine of [
      'return { port: wholeOrNull(draft.port) };',
      'return wholeText(text(value)) === wholeText(stored) ? null : value;',
      'if (x) { return leaf(ops, wholeText(a), wholeText(b)); }',
      'const bit = wholeText(fields.bitPosition);',
      'const number = wholeText(name);',
      'const port = wholeOrNull(draft.port);',
      'const ids = rows.map((row) => wholeText(row.id));',
      'const taken = used.map(wholeText);',
    ]) {
      assert.ok(!COPIES.some((shape) => shape.test(fine)), fine);
    }
  });
});
