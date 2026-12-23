import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  "src/components/policies/RouteRuleModal.tsx",
  "src/components/policies/RouteMapRuleFields.tsx",
  "src/components/policies/RouteMapEvpnSections.tsx",
  "src/components/failover/FailoverRouteModal.tsx",
  "src/components/service/broadcast-relay/BroadcastRelayInstanceModal.tsx",
  "src/components/rpki/RpkiContent.tsx",
  "src/components/service/conntrack-sync/ConntrackSyncModal.tsx",
  "src/components/rpki/RpkiCacheServerModal.tsx",
  "src/components/traffic-engineering/AdminGroupModal.tsx",
  "src/components/traffic-engineering/TeInterfaceModal.tsx",
  "src/components/qos/QoSClassEditor.tsx",
  "src/components/qos/QoSFieldForm.tsx",
  "src/components/qos/QoSPolicyModal.tsx",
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

  it("keeps the decimal keypad for the HA GARP interval", () => {
    assert.match(read("src/components/ui/number-field.tsx"), /inputMode=\{decimal \? "decimal" : "numeric"\}/);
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

describe("shared range check", () => {
  it("is the only range check in these save-ops files", () => {
    for (const file of SAVE_OPS) {
      const source = read(file);
      assert.match(source, /import \{ inRange, type NumberRange \} from "\.\.\/validators\/number-range";/, file);
      assert.doesNotMatch(source, /function inRange\b|outOfRange|ndp-proxy-save-ops/, file);
    }
    assert.doesNotMatch(read("src/components/mpls/MplsContent.tsx"), /outOfRange|ndp-proxy-save-ops/);
  });

  it("is the only range check in the RIP and RIPng save-ops", () => {
    const rip = read("src/lib/api/rip-save-ops.ts");
    assert.match(rip, /import \{ inRange, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.match(rip, /if \(!inRange\(row\.key_id, MD5_KEY_ID_RANGE\) \|\| row\.key_id\.startsWith\("0"\)\) return "md5KeyIdRange";/);
    const ripng = read("src/lib/api/ripng-save-ops.ts");
    assert.match(ripng, /import \{ inRange, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.match(ripng, /if \(text === null \|\| !range \|\| inRange\(text, range\)\) return null;/);
    for (const [file, source] of [["rip-save-ops.ts", rip], ["ripng-save-ops.ts", ripng]]) {
      assert.doesNotMatch(source, /\\d\{|n < range\.min|id < MD5_KEY_ID_RANGE|\{ min: number; max: number \}/, file);
    }
    assert.doesNotMatch(read("src/lib/api/ripng.ts"), /\{ min: number; max: number \}/);
  });

  it("is the only range check in the save-ops moved onto it since", () => {
    const features = [
      "ndp-proxy", "dhcp-relay", "dhcpv6-relay", "router-advert", "sla", "ssh", "tftp-server",
      "pim", "pim6", "openfabric", "nhrp", "igmp-proxy", "vrf-rpki",
      "high-availability", "nat64", "qos", "ospf", "ospfv3", "isis",
    ];
    // A private range type: the inline shape, or a declared type that holds only min and max.
    const privateRange = /\{ min: number; max: number \}|(interface|type) \w+ (= )?\{\s*min: number;\s*max: number;?\s*\}/;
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
      if (name !== "vrf-rpki") assert.doesNotMatch(read(`src/lib/api/${name}.ts`), privateRange, name);
    }
    assert.doesNotMatch(read("src/lib/api/ndp-proxy-save-ops.ts"), /export \{ parseWhole \}|outOfRange\(/);
  });

  it("leaves no private range type in these clients", () => {
    assert.doesNotMatch(read("src/lib/api/dhcpv6-server.ts"), /DHCPv6Range\b/);
    assert.doesNotMatch(read("src/lib/api/dns-forwarding.ts"), /DNSForwardingRange\b/);
    assert.doesNotMatch(read("src/lib/api/mpls.ts"), /NumericRange\b/);
  });
});
