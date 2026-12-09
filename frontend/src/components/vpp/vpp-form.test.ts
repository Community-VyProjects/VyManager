import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { NO_VPP_ROWS, VPP_NAME_EXAMPLES, VPP_NAME_PATTERNS, ALL_VPP_SUB_TYPES, type VppRows } from "@/lib/api/vpp-save-ops";
import type { VppLoopbackConfig } from "@/lib/api/vpp";
import { VPP_PROBLEM_TAB, nextVppName, vppTabs } from "./vpp-form";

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
  const SHARED = new Set(["nameRequired", "nameExists", "mtuRange", "keyRange", "vniRange"]);

  it("every problem key has a message in both locales and a tab", () => {
    for (const locale of ["en", "zh-CN"]) {
      const { validation } = catalog(locale);
      for (const key of Object.keys(VPP_PROBLEM_TAB)) {
        if (SHARED.has(key)) assert.equal(validation[key], undefined, `${locale} ${key}`);
        else assert.equal(typeof validation[key], "string", `${locale} ${key}`);
      }
      assert.deepEqual(Object.keys(validation).filter((k) => !(k in VPP_PROBLEM_TAB)), [], locale);
    }
  });
});

describe("VPP dialogs", () => {
  const source = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

  it("guard close while saving, show errors with FormErrorLine and thrownMessage, cap the height", () => {
    const s = source("./VppModal.tsx");
    assert.ok(s.includes("if (!next && loading) return;"));
    assert.ok(s.includes("onOpenChange={handleOpenChange}"));
    assert.ok(s.includes("<FormErrorLine message={error} />"));
    assert.ok(s.includes("thrownMessage(err,"));
    assert.ok(s.includes("max-h-[85vh] overflow-y-auto"));
    assert.ok(!s.includes("instanceof Error"));
    assert.ok(!s.includes("useEffect"));
  });

  it("deletes through the shared page confirm dialog", () => {
    const page = source("../../app/network/interfaces/page.tsx");
    assert.ok(page.includes("<PageConfirmDialog open={deleteVppOpen} onOpenChange={setDeleteVppOpen} action={deleteVppAction} />"));
    assert.ok(page.includes("run: () => vppService.deleteInterface(target.subType, target.name),"));
    assert.ok(!page.includes("DeleteVppModal"));
  });

  it("reads value lists only from capabilities", () => {
    const s = source("./VppModal.tsx");
    for (const literal of ["802.3ad", "layer2", "\"teb\"", "\"erspan\"", "showService"]) assert.ok(!s.includes(literal), literal);
    assert.ok(s.includes("values?.bonding_modes || []"));
    assert.ok(s.includes("values?.gre_tunnel_types || []"));
  });
});
