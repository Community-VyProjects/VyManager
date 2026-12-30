import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";
import { apiClient } from "./client";
import { loopbackService, type LoopbackCapabilities, type LoopbackInterface } from "./loopback";
import {
  LOOPBACK_NAME,
  NO_DRAFTS,
  loopbackCreateOps,
  loopbackDeleteOps,
  loopbackForm,
  loopbackProblem,
  loopbackUpdateOps,
  withDrafts,
  type LoopbackForm,
} from "./loopback-save-ops";

/** Capabilities as the 1.4.3 and the 1.5 rolling lab serve them. */
function caps(v15: boolean): LoopbackCapabilities {
  return {
    version: v15 ? "2026.09.23-0027-rolling" : "1.4.3",
    features: { address_ipv6_network: { supported: v15, description: "" } },
    values: { source_validation: ["strict", "loose", "disable"] },
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);

function lo(over: Partial<LoopbackInterface> = {}): LoopbackInterface {
  return {
    name: "lo",
    type: "loopback",
    addresses: [],
    description: null,
    ip_source_validation: null,
    mirror_configured: false,
    mirror_ingress: null,
    mirror_egress: null,
    redirect: null,
    ...over,
  };
}

const FULL = lo({
  addresses: ["192.0.2.1/32", "2001:db8::1/128"],
  description: "router-id",
  ip_source_validation: "strict",
  mirror_configured: true,
  mirror_ingress: "eth1",
  mirror_egress: "eth2",
});

function edit(loaded: LoopbackInterface | null, change: (f: LoopbackForm) => void): LoopbackForm {
  const f = loopbackForm(loaded);
  change(f);
  return f;
}

describe("loopback ops", () => {
  it("creates with every leaf, trimmed, and with none", () => {
    assert.deepEqual(loopbackCreateOps(loopbackForm(null)), [{ op: "set_interface" }]);
    const form = edit(null, (f) => {
      f.description = " router-id ";
      f.addresses = [" 192.0.2.1/32 ", "2001:db8::1/128", "2001:DB8:0::1/128"];
      f.ip_source_validation = "strict";
      f.mirror_ingress = "eth1";
      f.mirror_egress = "eth2";
    });
    assert.deepEqual(loopbackCreateOps(form), [
      { op: "set_interface" },
      { op: "set_interface_description", value: "router-id" },
      { op: "set_interface_address", value: "192.0.2.1/32" },
      { op: "set_interface_address", value: "2001:db8::1/128" },
      { op: "set_ip_source_validation", value: "strict" },
      { op: "set_mirror_ingress", value: "eth1" },
      { op: "set_mirror_egress", value: "eth2" },
    ]);
  });

  it("sends nothing for an untouched edit or a respelled address, and a delete for each cleared leaf", () => {
    assert.deepEqual(loopbackUpdateOps(FULL, loopbackForm(FULL)), []);
    assert.deepEqual(loopbackUpdateOps(FULL, edit(FULL, (f) => { f.addresses = ["2001:DB8::1/128", "192.0.2.1/32"]; })), []);
    assert.deepEqual(loopbackUpdateOps(FULL, loopbackForm(null)), [
      { op: "delete_interface_description" },
      { op: "delete_interface_address", value: "192.0.2.1/32" },
      { op: "delete_interface_address", value: "2001:db8::1/128" },
      { op: "delete_ip_source_validation" },
      { op: "delete_mirror" },
    ]);
    assert.deepEqual(loopbackUpdateOps(FULL, edit(FULL, (f) => { f.addresses = ["2001:db8::1/128", "192.0.2.2/32"]; })), [
      { op: "delete_interface_address", value: "192.0.2.1/32" },
      { op: "set_interface_address", value: "192.0.2.2/32" },
    ]);
    const redirecting = lo({ redirect: "eth3" });
    assert.deepEqual(loopbackUpdateOps(redirecting, loopbackForm(null)), [{ op: "delete_redirect" }]);
    assert.deepEqual(loopbackDeleteOps(), [{ op: "delete_interface" }]);
  });

  it("deletes the one of two stored spellings that was taken off, and both of a cleared list", () => {
    const twice = lo({ addresses: ["2001:DB8::1/128", "2001:db8::1/128"] });
    assert.deepEqual(loopbackUpdateOps(twice, loopbackForm(twice)), []);
    assert.deepEqual(loopbackUpdateOps(twice, edit(twice, (f) => { f.addresses = ["2001:db8::1/128"]; })), [
      { op: "delete_interface_address", value: "2001:DB8::1/128" },
    ]);
    assert.equal(loopbackUpdateOps(twice, loopbackForm(null)).length, 2);
  });

  it("swaps a mirror, or the bare node it left, for a redirect in one batch", () => {
    const swap = [{ op: "delete_mirror" }, { op: "set_redirect", value: "eth3" }];
    const toRedirect = (f: LoopbackForm) => Object.assign(f, { mirror_ingress: "", mirror_egress: "", redirect: "eth3" });
    assert.deepEqual(loopbackUpdateOps(FULL, edit(FULL, toRedirect)), swap);
    const bare = lo({ mirror_configured: true });
    assert.deepEqual(loopbackUpdateOps(bare, edit(bare, toRedirect)), swap);
    assert.deepEqual(loopbackUpdateOps(bare, edit(bare, (f) => { f.description = "x"; })), [
      { op: "set_interface_description", value: "x" },
    ]);
  });

  it("merges the typed address that was never added", () => {
    assert.deepEqual(withDrafts(loopbackForm(FULL), { addresses: " 192.0.2.9/32 " }).addresses, [...FULL.addresses, "192.0.2.9/32"]);
    assert.deepEqual(withDrafts(loopbackForm(FULL), { addresses: "2001:DB8::1/128" }).addresses, FULL.addresses);
    assert.deepEqual(withDrafts(loopbackForm(FULL), NO_DRAFTS), loopbackForm(FULL));
  });
});

describe("loopbackProblem", () => {
  const key = (change: (f: LoopbackForm) => void, original: LoopbackInterface | null = FULL, c: LoopbackCapabilities | null = CAPS15) =>
    loopbackProblem(original, edit(original, change), c)?.key ?? null;

  it("passes an untouched edit and an empty create, and needs the capabilities", () => {
    for (const c of [CAPS14, CAPS15]) {
      assert.equal(key(() => {}, FULL, c), null);
      assert.equal(key(() => {}, null, c), null);
    }
    assert.equal(key(() => {}, FULL, null), "capabilitiesMissing");
  });

  it("refuses a mirror to itself and a mirror beside a redirect", () => {
    assert.deepEqual(loopbackProblem(FULL, edit(FULL, (f) => { f.mirror_egress = " lo "; }), CAPS15), {
      key: "mirrorSelf",
      values: { name: "lo" },
    });
    assert.equal(key((f) => { f.mirror_ingress = "lo"; }, null), "mirrorSelf");
    assert.equal(key((f) => { f.redirect = "eth3"; }), "mirrorWithRedirect");
    // Both labs commit a redirect to itself.
    assert.equal(key((f) => { f.redirect = "lo"; }, null), null);
  });

  it("checks the addresses the save adds, by the device's version", () => {
    for (const value of ["192.0.2.0/24", "192.0.2.1", "x"]) {
      assert.deepEqual(loopbackProblem(null, edit(null, (f) => { f.addresses = [value]; }), CAPS15), {
        key: "addressInvalid",
        values: { value },
      });
    }
    const network = (f: LoopbackForm) => { f.addresses = [...f.addresses, "2001:db8:5::/64"]; };
    assert.equal(key(network, FULL, CAPS14), "addressInvalid");
    assert.equal(key(network, FULL, CAPS15), null);
    const hostPair = (f: LoopbackForm) => { f.addresses = ["2001:db8:5::/127"]; };
    assert.equal(key(hostPair, null, CAPS14), null);
    // 1.4 stores a broadcast address the check refuses; it does not hold an unrelated edit up.
    const stored = lo({ addresses: ["192.0.2.255/24"] });
    assert.equal(key((f) => { f.description = "x"; }, stored, CAPS14), null);
  });

  it("checks the description", () => {
    assert.equal(key((f) => { f.description = "it's"; }), "descriptionQuote");
    assert.equal(key((f) => { f.description = "x".repeat(256); }), "descriptionTooLong");
  });
});

describe("loopback service", () => {
  it("posts one batch for the one interface and nothing for no change", async () => {
    const posts: unknown[] = [];
    const post = mock.method(apiClient, "post", async (url: string, body: unknown) => {
      posts.push([url, body]);
      return { success: true };
    });
    try {
      await loopbackService.createInterface(loopbackForm(null));
      await loopbackService.updateInterface(FULL, loopbackForm(FULL));
      await loopbackService.updateInterface(FULL, edit(FULL, (f) => { f.description = ""; }));
    } finally {
      post.mock.restore();
    }
    const batch = (op: string) => ["/vyos/loopback/batch", { interface: LOOPBACK_NAME, operations: [{ op }] }];
    assert.deepEqual(posts, [batch("set_interface"), batch("delete_interface_description")]);
  });
});

describe("LoopbackModal", () => {
  const modal = readFileSync("src/components/interfaces/LoopbackModal.tsx", "utf8");
  const page = readFileSync("src/app/network/interfaces/page.tsx", "utf8");

  it("runs the check on the merged form before the save and shows the problem's tab", () => {
    assert.ok(modal.includes("const saved = withDrafts(form, drafts);"));
    assert.ok(modal.includes("loopbackProblem(original, saved, capabilities)"));
    assert.ok(modal.includes("setTab(PROBLEM_TAB[issue.key]);"));
    assert.ok(modal.includes("loopbackService.updateInterface(original, saved)"));
    assert.ok(modal.includes("loopbackService.createInterface(saved)"));
  });

  it("offers every interface for the redirect, itself included", () => {
    const start = modal.indexOf('id="redirect"');
    assert.notEqual(start, -1);
    assert.equal(modal.slice(start, modal.indexOf("/>", start)).includes("filter="), false);
  });

  it("is remounted per open from the page", () => {
    const mount = page.indexOf("<LoopbackModal");
    assert.notEqual(mount, -1);
    assert.ok(page.slice(mount, mount + 80).includes("key={loopbackModalKey}"));
    const opener = page.indexOf("const openLoopbackModal = ");
    assert.ok(page.slice(opener, page.indexOf("};", opener)).includes("setLoopbackModalKey((key) => key + 1);"));
  });
});
