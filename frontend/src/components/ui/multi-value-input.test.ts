import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { withPendingAddress, withPendingValue } from "../../lib/multi-value-pending";

// The multi-value chip editor is one shared control. These checks catch a screen
// growing its own copy again, or the control moving back into a feature folder.

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const read = (file: string) => readFileSync(join(FRONTEND, file), "utf8");

const SHARED = "src/components/ui/multi-value-input.tsx";
const OLD_PATH = "src/components/service/webproxy/MultiValueInput.tsx";
const CALLERS = [
  "src/components/vrf/schema/SchemaEditor.tsx",
  "src/components/service/conntrack-sync/ConntrackSyncModal.tsx",
  "src/components/service/dhcp-server/DHCPServerSettingsModal.tsx",
  "src/components/service/ipoe-server/GeneralSettingsModal.tsx",
  "src/components/service/ipoe-server/IPPoolModal.tsx",
  "src/components/service/ipoe-server/InterfaceModal.tsx",
  "src/components/service/monitoring/ZabbixModal.tsx",
  "src/components/service/monitoring/TelegrafPrometheusClientModal.tsx",
  "src/components/service/monitoring/PrometheusExporterModal.tsx",
  "src/components/igmp-proxy/IgmpProxySetupModal.tsx",
  "src/components/igmp-proxy/IgmpProxyInterfaceModal.tsx",
  "src/components/pim/PimRpAddressModal.tsx",
  "src/components/pim/PimInterfaceModal.tsx",
  "src/components/pim6/Pim6RpAddressModal.tsx",
  "src/components/pim6/Pim6InterfaceModal.tsx",
  "src/components/vpn/l2tp/IPPoolModal.tsx",
  "src/components/high-availability/VrrpGroupModal.tsx",
  "src/components/load-balancing/HAProxyRuleModal.tsx",
  "src/components/interfaces/WwanModal.tsx",
  "src/components/interfaces/WirelessModal.tsx",
  "src/components/interfaces/CreateVirtualEthernetModal.tsx",
];
// Screens that also draw badges which are not chips (a backend's mode, a VLAN id in a table).
const CALLERS_WITH_OTHER_BADGES = [
  "src/components/load-balancing/HAProxyServiceModal.tsx",
  "src/components/interfaces/EditVirtualEthernetModal.tsx",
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
      ["src/components/vpn/l2tp/IPPoolModal.tsx", "ranges", "pendingRange"],
      ["src/components/high-availability/VrrpGroupModal.tsx", "draft.peer_addresses", "pendingPeer"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.domain_names", "pending.domain"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.url_path_begin", "pending.begin"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.url_path_end", "pending.end"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.url_path_exact", "pending.exact"],
      ["src/components/load-balancing/HAProxyServiceModal.tsx", "form.listen_addresses", "pending.address"],
      ["src/components/load-balancing/HAProxyServiceModal.tsx", "form.ssl_certificates", "pending.cert"],
      ["src/components/load-balancing/HAProxyServiceModal.tsx", "form.http_compression_mime_types", "pending.mime"],
      ["src/components/interfaces/WwanModal.tsx", "addresses", "pendingAddress"],
      ["src/components/interfaces/WwanModal.tsx", "dhcpReject", "pendingReject"],
      ["src/components/interfaces/WwanModal.tsx", "dhcpv6Pd", "pendingPd"],
      ["src/components/interfaces/WwanModal.tsx", "ipv6AddressEui64", "pendingEui64"],
      ["src/components/interfaces/WirelessModal.tsx", "wepKeys", "pending.wepKey"],
      ["src/components/interfaces/WirelessModal.tsx", "acceptMacs", "pending.acceptMac"],
      ["src/components/interfaces/WirelessModal.tsx", "denyMacs", "pending.denyMac"],
      ["src/components/interfaces/WirelessModal.tsx", "addresses", "pending.address"],
      ["src/components/interfaces/WirelessModal.tsx", "ipv6Eui64", "pending.eui64"],
      ["src/components/interfaces/CreateVirtualEthernetModal.tsx", "addresses", "addressInput"],
      ["src/components/interfaces/CreateVirtualEthernetModal.tsx", "dhcpReject", "dhcpRejectInput"],
      ["src/components/interfaces/EditVirtualEthernetModal.tsx", "addresses", "addressInput"],
      ["src/components/interfaces/EditVirtualEthernetModal.tsx", "dhcpReject", "dhcpRejectInput"],
      ["src/components/interfaces/EditVirtualEthernetModal.tsx", "form.dhcpReject", "form.dhcpRejectInput"],
      ["src/components/interfaces/EditVirtualEthernetModal.tsx", "form.ipv6Eui64", "form.ipv6Eui64Input"],
    ];
    for (const [file, values, pending] of lists) {
      const src = read(file);
      assert.ok(src.includes(`values={${values}}`), `${file} ${values}`);
      assert.ok(src.includes(`draft={${pending}}`), `${file} ${pending}`);
      assert.match(src, new RegExp(`withPendingValue\\(${values.replace(".", "\\.")}, (\\w+\\()?${pending}\\)?\\)`), `${file} ${pending} saved`);
      // The wireless RADIUS server rows are objects with their own Add button and message key.
      const code = src.replaceAll('t("security.addServer")', "");
      assert.ok(!/addToList|removeFromList|addAddress|addGateway|addNameServer|addRange|addVlan|addListenAddress|addServer\b|addAllowFrom|addOspfInstance|handleAdd|handleRemove|withPendingEntry|WithDraft|foldJoinDrafts|addPeer|addItem|removeItem|addCert|addMime|addDhcpReject|addEui64|BadgeArray|splitList/.test(code), file);
    }
  });

  it("keeps the add-box text of a VLAN sub-interface form when the form is kept", () => {
    const veth = read("src/components/interfaces/EditVirtualEthernetModal.tsx");
    assert.equal(veth.match(/withPendingVifLists\(newVif\)/g)?.length, 2);
    assert.equal(veth.match(/withPendingVifLists\(newVifS\)/g)?.length, 2);
    assert.ok(veth.includes("vif_c: [...vs.vif_c, withPendingAddress(newVifC)]"));
    // The sub-form address chips are merged by the shared `withPendingAddress`.
    assert.ok(veth.includes("values={form.addresses}"));
    assert.ok(veth.includes("draft={form.addressInput}"));
    assert.ok(veth.includes("values={newVifC.addresses}"));
    assert.ok(veth.includes("draft={newVifC.addressInput}"));
    assert.ok(veth.includes("...withPendingAddress(form),"));
    // One shared merge, not a copy per modal.
    assert.ok(veth.includes('import { withPendingAddress, withPendingValue } from "@/lib/multi-value-pending";'));
    assert.ok(!veth.includes("function withPendingAddress"));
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
    assert.ok(src.includes("<ComprehensiveVLANModal") && src.includes("<DeleteVLANModal"));
    assert.ok(!/VifForm|newVif/.test(src));
    for (const gone of ["CreatePseudoEthernetModal", "EditPseudoEthernetModal"]) {
      assert.ok(!existsSync(join(FRONTEND, `src/components/interfaces/${gone}.tsx`)), gone);
    }
  });

  it("lets the interface pickers of the WWAN and pseudo-ethernet modals load and report their own list", () => {
    for (const file of ["WwanModal", "PseudoEthernetModal"]) {
      const src = read(`src/components/interfaces/${file}.tsx`);
      assert.ok(!src.includes("getAllInterfaces"), file);
      assert.ok(!src.includes("allInterfaces") && !src.includes("interfaces={availableInterfaces}"), file);
    }
  });

  it("shows the save error of every converted dialog through the shared error line and keeps it open mid-save", () => {
    // The pseudo-ethernet dialog is a form, so its Cancel is a plain button.
    const peth = read("src/components/interfaces/PseudoEthernetModal.tsx");
    assert.ok(peth.includes("<FormErrorLine message={error} />"));
    assert.ok(!/AlertCircle|err instanceof Error|ScrollArea|onOpenChange=\{onOpenChange\}/.test(peth));
    assert.ok(peth.includes("<Dialog open={open} onOpenChange={handleOpenChange}>"));
    assert.ok(peth.includes("if (!next && loading) return;"));
    assert.match(peth, /<Button type="button" variant="outline" onClick=\{\(\) => handleOpenChange\(false\)\} disabled=\{loading\}>/);
    assert.match(peth, /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/);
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

  it("offers the address keywords on every interface address chip list from one list", () => {
    const counts: [string, number][] = [
      ["WwanModal", 1], ["WirelessModal", 1],
      ["CreateVirtualEthernetModal", 1], ["EditVirtualEthernetModal", 3],
    ];
    for (const [file, count] of counts) {
      const src = read(`src/components/interfaces/${file}.tsx`);
      assert.equal(src.match(/suggestions=\{INTERFACE_ADDRESS_KEYWORDS\}/g)?.length, count, file);
      assert.ok(!/suggestions=\{\[/.test(src), file);
    }
  });

  it("disables the chip editors of a VLAN sub-interface form with the rest of the dialog", () => {
    const veth = read("src/components/interfaces/EditVirtualEthernetModal.tsx");
    assert.equal(veth.match(/disabled=\{disabled\}/g)?.length, 3);
    assert.equal(veth.match(/<VifForm\s(?:(?!\/>)[\s\S])*disabled=\{loading\}/g)?.length, 2);
    const editors = veth.match(/<MultiValueInput\n[\s\S]*?\n\s*\/>/g) ?? [];
    assert.ok(editors.length >= 4);
    for (const editor of editors) assert.match(editor, /disabled=\{(loading|disabled)\}/);
    // The pseudo-ethernet dialog hands its saving flag to every shared section and VLAN control.
    const peth = read("src/components/interfaces/PseudoEthernetModal.tsx");
    for (const section of ["AddressField", "IpFields", "DhcpFields", "MirrorFields"]) {
      assert.match(peth, new RegExp(`<${section}\\b[^>]*\\bdisabled=\\{loading\\}`), section);
    }
    const vlans = peth.slice(peth.indexOf('<TabsContent value="vlans"'), peth.indexOf("</Tabs>"));
    assert.equal(vlans.match(/<Button\b/g)?.length, 3);
    assert.equal(vlans.match(/disabled=\{loading\}/g)?.length, 3);
  });

  it("bounds and normalizes the Prometheus OSPF instance chips like the save check", () => {
    const src = read("src/components/service/monitoring/PrometheusExporterModal.tsx");
    assert.ok(src.includes("min={OSPF_INSTANCE_RANGE.min}"));
    assert.ok(src.includes("max={OSPF_INSTANCE_RANGE.max}"));
    assert.ok(src.includes("normalize={normalizeOspfInstance}"));
    assert.ok(src.includes("withPendingValue(ospfInstances, normalizeOspfInstance(pendingOspf))"));
    assert.ok(src.includes("ospfIds.find((id) => !inRange(id, OSPF_INSTANCE_RANGE))"));
  });

  it("passes min, max and normalize through the shared editor", () => {
    const src = read(SHARED);
    assert.ok(src.includes("const v = normalize ? normalize(draft.trim()) : draft.trim();"));
    assert.ok(src.includes("min={min}"));
    assert.ok(src.includes("max={max}"));
  });

  it("lets the monitoring and IPoE list dialogs scroll instead of capping an inner body", () => {
    for (const file of [
      "monitoring/ZabbixModal",
      "monitoring/TelegrafPrometheusClientModal",
      "monitoring/TelegrafAzureModal",
      "monitoring/TelegrafInfluxDBModal",
      "monitoring/TelegrafLokiModal",
      "monitoring/TelegrafSourcesModal",
      "monitoring/PrometheusExporterModal",
      "ipoe-server/IPPoolModal",
    ]) {
      const src = read(`src/components/service/${file}.tsx`);
      assert.ok(!src.includes("ScrollArea"), file);
      assert.ok(!/max-h-\[70vh\]/.test(src), file);
      assert.match(src, /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/, file);
    }
  });

  it("merges the pending add-box text once, trimmed", () => {
    assert.deepEqual(withPendingValue(["10.0.0.1"], " 10.0.0.2 "), ["10.0.0.1", "10.0.0.2"]);
    assert.deepEqual(withPendingValue(["10.0.0.1"], "10.0.0.1"), ["10.0.0.1"]);
    assert.deepEqual(withPendingValue(["10.0.0.1"], "   "), ["10.0.0.1"]);
    assert.deepEqual(withPendingValue([], ""), []);
  });

  it("lets the conntrack interface pickers load and report their own list", () => {
    const src = read("src/components/service/conntrack-sync/ConntrackSyncModal.tsx");
    assert.ok(!src.includes("getAllInterfaces"));
    assert.ok(!src.includes("interfaces={"));
  });
});
