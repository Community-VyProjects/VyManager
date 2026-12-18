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

  it("has no numeric input or range hint left beside it in these screens", () => {
    for (const file of FIELD_CALLERS) assert.doesNotMatch(read(file), /type="number"/, file);
    for (const file of [
      "src/components/qos/QoSClassEditor.tsx",
      "src/components/qos/QoSFieldForm.tsx",
      "src/components/qos/QoSPolicyModal.tsx",
    ]) {
      assert.doesNotMatch(read(file), /type="number"/, file);
    }
    assert.doesNotMatch(read("src/components/failover/FailoverRouteModal.tsx"), /rangeText/);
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

  it("leaves no private range type in these clients", () => {
    assert.doesNotMatch(read("src/lib/api/dhcpv6-server.ts"), /DHCPv6Range\b/);
    assert.doesNotMatch(read("src/lib/api/dns-forwarding.ts"), /DNSForwardingRange\b/);
    assert.doesNotMatch(read("src/lib/api/mpls.ts"), /NumericRange\b/);
  });
});
