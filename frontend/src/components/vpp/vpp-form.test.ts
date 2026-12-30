import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { NO_VPP_ROWS, VPP_NAME_EXAMPLES, VPP_NAME_PATTERNS, ALL_VPP_SUB_TYPES, type VppRows } from "@/lib/api/vpp-save-ops";
import type { VppLoopbackConfig } from "@/lib/api/vpp";
import { VPP_PROBLEM_TAB, nextVppName, vppTabs } from "./vpp-form";
import { isDescriptionProblem } from "@/lib/validators/description";

describe("vppTabs", () => {
  it("gives bonding addresses, members and VIFs", () => {
    assert.deepEqual(vppTabs("bonding"), { addresses: true, members: true, vif: true });
  });
  it("gives bridge only its member list", () => {
    assert.deepEqual(vppTabs("bridge"), { addresses: false, members: true, vif: false });
  });
  it("gives a tunnel addresses only, loopback addresses and VIFs, xconnect members only", () => {
    for (const t of ["gre", "ipip", "vxlan"] as const) assert.deepEqual(vppTabs(t), { addresses: true, members: false, vif: false });
    assert.deepEqual(vppTabs("loopback"), { addresses: true, members: false, vif: true });
    assert.deepEqual(vppTabs("xconnect"), { addresses: false, members: true, vif: false });
  });
});

describe("nextVppName", () => {
  it("starts at the example and skips names any sub-type uses", () => {
    const lo = (name: string) => ({ name }) as VppLoopbackConfig;
    const rows: VppRows = { ...NO_VPP_ROWS, loopback: [lo("vpplo0"), lo("vpplo1")] };
    assert.equal(nextVppName("loopback", rows), "vpplo2");
    assert.equal(nextVppName("bridge", NO_VPP_ROWS), "vppbr1");
    for (const t of ALL_VPP_SUB_TYPES) assert.ok(VPP_NAME_PATTERNS[t].test(nextVppName(t, NO_VPP_ROWS)), t);
    for (const t of ALL_VPP_SUB_TYPES) assert.ok(VPP_NAME_PATTERNS[t].test(VPP_NAME_EXAMPLES[t]), t);
  });
});

describe("VPP problem keys", () => {
  const catalog = (locale: string) =>
    JSON.parse(readFileSync(new URL(`../../../messages/${locale}/vpp.json`, import.meta.url), "utf8")) as {
      validation: Record<string, string>;
    };
  // Shown through common.json keys instead of vpp.validation.
  const SHARED = new Set(["nameRequired", "nameExists", "mtuRange", "keyRange", "vniRange", "vifIdRange", "vifMtuRange"]);

  it("every problem key has a message in both locales and a tab", () => {
    for (const locale of ["en", "zh-CN"]) {
      const { validation } = catalog(locale);
      for (const key of Object.keys(VPP_PROBLEM_TAB)) {
        if (SHARED.has(key) || isDescriptionProblem(key)) assert.equal(validation[key], undefined, `${locale} ${key}`);
        else assert.equal(typeof validation[key], "string", `${locale} ${key}`);
      }
      assert.deepEqual(Object.keys(validation).filter((k) => !(k in VPP_PROBLEM_TAB)), [], locale);
    }
  });
});

describe("VPP dialogs", () => {
  const source = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

  it("guard close while saving, show errors with FormErrorLine and caughtMessage, cap the height", () => {
    const s = source("./VppModal.tsx");
    assert.ok(s.includes("if (!next && loading) return;"));
    assert.ok(s.includes("onOpenChange={handleOpenChange}"));
    assert.ok(s.includes("<FormErrorLine message={error} />"));
    assert.ok(s.includes("caughtMessage(err,"));
    assert.ok(s.includes("max-h-[85vh] overflow-y-auto"));
    assert.ok(!s.includes("instanceof Error"));
    assert.ok(!s.includes("useEffect"));
  });

  it("deletes through the shared page confirm dialog", () => {
    const page = source("../../app/network/interfaces/page.tsx");
    assert.ok(page.includes('openDelete({ kind: "vpp", ...target })'));
    assert.ok(page.includes("action={currentDelete ?? deleteState?.opened ?? null}"));
    assert.ok(page.includes("return vppService.deleteInterface(target.subType, target.name);"));
    assert.ok(!page.includes("DeleteVppModal"));
  });

  it("refuses to delete a bond, bridge or xconnect member without posting", () => {
    const page = source("../../app/network/interfaces/page.tsx");
    assert.match(
      page,
      /run: async \(\) => \{[\s\S]{0,120}?const hold = vppRemovalHold\(target\.subType, target\.name, \{\s*rows: vppRows,\s*featureInterfaces: vppFeatureInterfaces,\s*pppoeServerInterfaces: vppPppoeServerInterfaces,\s*\}\);\s*if \(hold\) \{[\s\S]{0,500}?throw new Error\(message\);\s*\}\s*return vppService\.deleteInterface\(target\.subType, target\.name\);/,
    );
    for (const key of ['tVpp("delete.inUse", { name, owner: hold.owner })', 'tVpp("delete.inFeature", { name, held: hold.held })', 'tVpp("delete.inPppoe", { name, held: hold.held })']) {
      assert.ok(page.includes(key), key);
    }
    assert.ok(page.includes("setVppPppoeServerInterfaces(vpp?.pppoe_server_interfaces ?? []);"));
    assert.ok(page.includes("pppoeServerInterfaces={vppPppoeServerInterfaces}"));
    // Tunnel sources: loaded on the page, offered by the modal's source address box.
    assert.ok(page.includes("setVppTunnelSourceAddresses(vpp?.tunnel_source_addresses ?? []);"));
    assert.ok(page.includes("tunnelSourceAddresses={vppTunnelSourceAddresses}"));
    const modal = source("./VppModal.tsx");
    assert.ok(modal.includes('textField(st, "source_address", tc("sourceAddress"), example("192.0.2.1"), tunnelSourceAddresses)'));
    assert.ok(modal.includes("<datalist id={`vpp-${field}-options`}>"));
    // The hold logic lives in vpp-save-ops, not inline in the page.
    assert.ok(!page.includes("vppMemberOwner("));
    assert.ok(!page.includes(".startsWith(`${target.name}.`)"));
  });

  it("passes feature interfaces to the modal and counts the footer per tab", () => {
    const page = source("../../app/network/interfaces/page.tsx");
    assert.ok(page.includes("setVppFeatureInterfaces(vpp?.feature_interfaces ?? []);"));
    assert.ok(page.includes("featureInterfaces={vppFeatureInterfaces}"));
    assert.ok(page.includes('t("table.showingVpp", { shown: items.length, total: vppRows[vppSubTab].length })'));
    assert.ok(source("./VppModal.tsx").includes('numberField(st, "mtu", t("form.mtu"), ranges && vppMtuRange(st, ranges))'));
  });

  it("gates VPP writes on the VPP feature group, through the page's table of types", () => {
    const page = source("../../app/network/interfaces/page.tsx");
    assert.match(source("../../lib/interface-types.ts"), /\n  vpp: \[FeatureGroup\.VPP\],\n/);
    // The row's edit and delete buttons sit under the same gate.
    const rowGate = /\{canWriteType\("vpp"\) && \(\s*<>[\s\S]{0,400}?openVppModal\(\{ data: iface, subType \}\)[\s\S]{0,400}?openDeleteVpp\(\{ name: iface\.name, subType \}\)/;
    assert.match(page, rowGate);
    assert.equal(page.match(/openVppModal\(\{ data: iface, subType \}\)/g)?.length, 1);
    assert.equal(page.match(/openDeleteVpp\(\{ name: iface\.name, subType \}\)/g)?.length, 1);
  });

  it("reads sub-type labels and the sub-type list from the VPP catalog and save ops", () => {
    const page = source("../../app/network/interfaces/page.tsx");
    assert.ok(page.includes("tVpp(`subTypes.${st}.label`)"));
    assert.equal(page.match(/tVpp\(`subTypes\./g)?.length, 1);
    assert.ok(page.includes("type: vppSubTypeLabel(target.subType)"));
    assert.ok(page.includes("ALL_VPP_SUB_TYPES.map((st) => [st, { items: filterVppIface<VppAnyConfig>(vppRows[st]), label: vppSubTypeLabel(st) }])"));
    assert.ok(page.includes("const totalVpp = ALL_VPP_SUB_TYPES.reduce((sum, st) => sum + vppRows[st].length, 0);"));
    assert.ok(page.includes("{ALL_VPP_SUB_TYPES.map((st) => {"));
    assert.ok(page.includes('t("vpp.bridgeMembers", { count: b.members.length, bvi: bviCount })'));
    for (const literal of ['label: "GRE"', 'label: "XConnect"', 'gre: "GRE"', '"vpp.memberCount"', '"vpp.bviCount"']) {
      assert.ok(!page.includes(literal), literal);
    }
  });

  it("opens the VIF tab for a VIF row's description problem and names the row", () => {
    const s = source("./VppModal.tsx");
    assert.ok(
      s.includes('setTab(isDescriptionProblem(issue.key) && issue.values?.vlan !== undefined ? "vif" : VPP_PROBLEM_TAB[issue.key]);'),
    );
    assert.ok(s.includes('tc("rowError", { name: t("vif.row", { vlan }), error: line })'));
    for (const locale of ["en", "zh-CN"]) {
      const catalog = JSON.parse(source(`../../../messages/${locale}/vpp.json`)) as { vif: { row: string } };
      assert.equal(catalog.vif.row, "VIF {vlan}", locale);
    }
  });

  it("uses the shared interface pickers and keeps the tunnel type controlled", () => {
    const s = source("./VppModal.tsx");
    assert.ok(s.includes("<InterfaceMultiSelect"));
    assert.ok(s.includes("<InterfaceSelect"));
    assert.ok(!s.includes("<Badge"));
    assert.ok(s.includes("<Select value={draft.tunnel_type} onValueChange="));
    assert.ok(!s.includes("|| undefined"));
    // Each vif row's add box has its own id, so its datalist id is unique too.
    assert.ok(s.includes("id={`vpp-vif-${i}-addresses`}"));
    assert.ok(source("../ui/multi-value-input.tsx").includes("`${inputId}-options`"));
  });

  it("reads value lists only from capabilities", () => {
    const s = source("./VppModal.tsx");
    for (const literal of ["802.3ad", "layer2", "\"teb\"", "\"erspan\"", "showService"]) assert.ok(!s.includes(literal), literal);
    assert.ok(s.includes("values?.bonding_modes || []"));
    assert.ok(s.includes("values?.gre_tunnel_types || []"));
  });
});
