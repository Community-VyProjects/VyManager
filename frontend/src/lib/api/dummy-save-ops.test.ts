import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DESCRIPTION_MAX,
  MTU_RANGE,
  NO_DRAFTS,
  dummyCreateOps,
  dummyDeleteOps,
  dummyForm,
  dummyProblem,
  dummyUpdateOps,
  nextDummyName,
  withDrafts,
  type DummyForm,
  type DummyProblemKey,
  type DummySaveContext,
} from "./dummy-save-ops";
import {
  dummyService,
  type DummyBatchOperation,
  type DummyCapabilities,
  type DummyInterface,
} from "./dummy";
import { apiClient } from "./client";

function caps(v15: boolean): DummyCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  return {
    version: v15 ? "1.5" : "1.4",
    features: { address: f(true), mac: f(v15), netns: f(v15) },
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);

/** A loaded interface with nothing but its name and one address. */
function bare(over: Partial<DummyInterface> = {}): DummyInterface {
  return {
    name: "dum0",
    type: "dummy",
    addresses: ["10.0.0.1/32"],
    description: null,
    vrf: null,
    mtu: null,
    disable: false,
    ip_disable_forwarding: false,
    ip_source_validation: null,
    ipv6_disable_forwarding: false,
    ipv6_address_eui64: [],
    ipv6_address_no_default_link_local: false,
    mirror_configured: false,
    mirror_ingress: null,
    mirror_egress: null,
    redirect: null,
    mac: null,
    netns: null,
    ...over,
  };
}

/** Every leaf filled (mirror rather than redirect: the lab rejects both). */
function full(): DummyInterface {
  return bare({
    addresses: ["10.0.0.1/32", "2001:db8::1/64"],
    description: "loopback-ish",
    vrf: "blue",
    mtu: "9000",
    disable: true,
    ip_disable_forwarding: true,
    ip_source_validation: "strict",
    ipv6_disable_forwarding: true,
    ipv6_address_eui64: ["2001:db8:1::/64"],
    ipv6_address_no_default_link_local: true,
    mirror_configured: true,
    mirror_ingress: "eth0",
    mirror_egress: "eth1",
    mac: "00:11:22:33:44:55",
    netns: "ns1",
  });
}

function edit(loaded: DummyInterface | null, change: (f: DummyForm) => void): DummyForm {
  const f = dummyForm(loaded);
  change(f);
  return f;
}

const names = (ops: DummyBatchOperation[]) => ops.map((o) => o.op);

describe("dummyForm", () => {
  it("defaults the name to the next free dumN", () => {
    assert.equal(nextDummyName([]), "dum0");
    assert.equal(nextDummyName(["dum0", "dum2"]), "dum1");
    assert.equal(dummyForm(null, ["dum0"]).name, "dum1");
  });

  it("reads every loaded leaf", () => {
    const f = dummyForm(full());
    assert.equal(f.netns, "ns1");
    assert.equal(f.mac, "00:11:22:33:44:55");
    assert.deepEqual(f.ipv6_address_eui64, ["2001:db8:1::/64"]);
    assert.equal(f.disable, true);
  });
});

describe("dummyCreateOps", () => {
  it("emits only the filled leaves, trimmed", () => {
    const form = edit(null, (f) => {
      f.name = "dum3";
      f.description = "  core ";
      f.addresses = [" 10.0.0.1/32 ", "10.0.0.1/32", " "];
      f.mtu = " 1500 ";
      f.disable = true;
    });
    assert.deepEqual(dummyCreateOps(form, CAPS14), [
      { op: "set_interface" },
      { op: "set_interface_description", value: "core" },
      { op: "set_interface_address", value: "10.0.0.1/32" },
      { op: "set_interface_mtu", value: "1500" },
      { op: "set_interface_disable" },
    ]);
  });

  it("sends mac and netns only where the device has them", () => {
    const form = edit(null, (f) => {
      f.mac = "00:11:22:33:44:55";
      f.netns = "ns1";
    });
    assert.deepEqual(dummyCreateOps(form, CAPS14), [{ op: "set_interface" }]);
    assert.deepEqual(dummyCreateOps(form, null), [{ op: "set_interface" }]);
    assert.deepEqual(dummyCreateOps(form, CAPS15), [
      { op: "set_interface" },
      { op: "set_mac", value: "00:11:22:33:44:55" },
      { op: "set_netns", value: "ns1" },
    ]);
  });
});

describe("dummyUpdateOps", () => {
  it("emits nothing for an untouched form", () => {
    assert.deepEqual(dummyUpdateOps(full(), dummyForm(full()), CAPS15), []);
    assert.deepEqual(dummyUpdateOps(full(), dummyForm(full()), CAPS14), []);
  });

  it("diffs multi leaves by value and never re-sets kept values", () => {
    const loaded = bare({ addresses: ["10.0.0.1/32", "10.0.0.2/32"], ipv6_address_eui64: ["2001:db8::/64"] });
    const form = edit(loaded, (f) => {
      f.addresses = ["10.0.0.2/32", "10.0.0.3/32"];
      f.ipv6_address_eui64 = [];
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [
      { op: "delete_interface_address", value: "10.0.0.1/32" },
      { op: "set_interface_address", value: "10.0.0.3/32" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8::/64" },
    ]);
  });

  it("sets a changed leaf without deleting it first, deletes a cleared one", () => {
    const loaded = bare({ mtu: "1500", vrf: "blue", ip_source_validation: "loose" });
    const form = edit(loaded, (f) => {
      f.mtu = "9000";
      f.vrf = "";
      f.ip_source_validation = "";
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [
      { op: "set_interface_mtu", value: "9000" },
      { op: "delete_interface_vrf" },
      { op: "delete_ip_source_validation" },
    ]);
  });

  it("deletes the whole mirror node when it ends empty", () => {
    const loaded = bare({ mirror_configured: true, mirror_ingress: "eth0", mirror_egress: "eth1" });
    const form = edit(loaded, (f) => {
      f.mirror_ingress = "";
      f.mirror_egress = "";
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [{ op: "delete_mirror" }]);
  });

  it("removes a bare mirror node so redirect can be set", () => {
    const loaded = bare({ mirror_configured: true });
    const form = edit(loaded, (f) => {
      f.redirect = "eth2";
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [
      { op: "delete_mirror" },
      { op: "set_redirect", value: "eth2" },
    ]);
  });

  it("deletes one mirror leaf while the other stays", () => {
    const loaded = bare({ mirror_configured: true, mirror_ingress: "eth0", mirror_egress: "eth1" });
    const form = edit(loaded, (f) => {
      f.mirror_egress = "";
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [{ op: "delete_mirror_egress" }]);
  });

  it("clears every leaf of a full interface", () => {
    const loaded = full();
    const form = { ...dummyForm(null), name: "dum0" };
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS15), [
      { op: "delete_interface_description" },
      { op: "delete_interface_address", value: "10.0.0.1/32" },
      { op: "delete_interface_address", value: "2001:db8::1/64" },
      { op: "delete_interface_mtu" },
      { op: "delete_interface_vrf" },
      { op: "delete_interface_disable" },
      { op: "delete_ip_disable_forwarding" },
      { op: "delete_ip_source_validation" },
      { op: "delete_ipv6_disable_forwarding" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8:1::/64" },
      { op: "delete_ipv6_address_no_default_link_local" },
      { op: "delete_mirror" },
      { op: "delete_mac" },
      { op: "delete_netns" },
    ]);
  });

  it("leaves hidden 1.5 leaves alone on 1.4 or with no capabilities", () => {
    const loaded = full();
    const form = edit(loaded, (f) => {
      f.mac = "";
      f.netns = "";
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), []);
    assert.deepEqual(dummyUpdateOps(loaded, form, null), []);
  });

  it("turns flags on and off", () => {
    const loaded = bare({ ipv6_address_no_default_link_local: true });
    const form = edit(loaded, (f) => {
      f.ipv6_address_no_default_link_local = false;
      f.ipv6_disable_forwarding = true;
      f.ip_disable_forwarding = true;
    });
    assert.deepEqual(names(dummyUpdateOps(loaded, form, CAPS14)), [
      "set_ip_disable_forwarding",
      "set_ipv6_disable_forwarding",
      "delete_ipv6_address_no_default_link_local",
    ]);
  });
});

describe("withDrafts", () => {
  it("adds text typed but not added", () => {
    const f = withDrafts(dummyForm(null), { addresses: " 10.0.0.9/32 ", ipv6_address_eui64: "" });
    assert.deepEqual(f.addresses, [" 10.0.0.9/32 "]);
    assert.deepEqual(dummyCreateOps(f, CAPS14), [
      { op: "set_interface" },
      { op: "set_interface_address", value: "10.0.0.9/32" },
    ]);
    assert.deepEqual(withDrafts(dummyForm(null), NO_DRAFTS).addresses, []);
  });
});

describe("dummyProblem", () => {
  const key = (
    original: DummyInterface | null,
    form: DummyForm,
    ctx: DummySaveContext = {},
    c: DummyCapabilities | null = CAPS15,
  ): DummyProblemKey | null => dummyProblem(original, form, c, ctx)?.key ?? null;
  const create = (change: (f: DummyForm) => void) =>
    edit(null, (f) => {
      f.addresses = ["10.0.0.1/32"];
      change(f);
    });

  it("checks the name on create only", () => {
    assert.equal(key(null, create((f) => (f.name = " "))), "nameRequired");
    assert.equal(key(null, create((f) => (f.name = "dummy0"))), "namePattern");
    assert.equal(key(null, create((f) => (f.name = "dum"))), "namePattern");
    assert.deepEqual(dummyProblem(null, create((f) => (f.name = " dum0 ")), CAPS15, { others: [bare()] }), {
      key: "nameExists",
      values: { name: "dum0" },
    });
    assert.equal(key(null, create((f) => (f.name = " dum1 ")), { others: [bare()] }), null);
    assert.equal(key(bare(), dummyForm(bare()), { others: [] }), null);
  });

  it("creates a bare interface with set_interface alone", () => {
    assert.equal(key(null, dummyForm(null)), null);
    assert.deepEqual(dummyCreateOps(dummyForm(null), CAPS15), [{ op: "set_interface" }]);
  });

  it("limits the description to DESCRIPTION_MAX characters after trim", () => {
    assert.deepEqual(dummyProblem(null, create((f) => (f.description = "x".repeat(DESCRIPTION_MAX + 1))), CAPS15), {
      key: "descriptionTooLong",
      values: { max: DESCRIPTION_MAX },
    });
    assert.equal(key(null, create((f) => (f.description = ` ${"x".repeat(DESCRIPTION_MAX)} `))), null);
    const loaded = bare();
    assert.equal(
      key(loaded, edit(loaded, (f) => (f.description = "x".repeat(DESCRIPTION_MAX + 1)))),
      "descriptionTooLong",
    );
  });

  it("checks addresses like the lab validator", () => {
    for (const bad of ["10.0.0.0/24", "10.0.0.1", "10.0.0.1/33", "10.0.0.1/024", "fe80::1", "x/24"]) {
      assert.equal(key(null, create((f) => (f.addresses = [bad]))), "addressInvalid", bad);
    }
    for (const good of ["10.0.0.1/24", "10.0.0.0/31", "10.0.0.0/32", "2001:db8::1/64", "2001:db8::/64"]) {
      assert.equal(key(null, create((f) => (f.addresses = [good]))), null, good);
    }
  });

  it("checks the MTU range with digits only", () => {
    for (const bad of ["67", "16001", "1.5e3", "1500.0", "abc"]) {
      assert.deepEqual(dummyProblem(null, create((f) => (f.mtu = bad)), CAPS15), {
        key: "mtuRange",
        values: { min: MTU_RANGE.min, max: MTU_RANGE.max },
      }, bad);
    }
    assert.equal(key(null, create((f) => (f.mtu = " 68 "))), null);
    assert.equal(key(null, create((f) => (f.mtu = "16000"))), null);
  });

  it("accepts only an IPv6 /64 network as an EUI-64 prefix", () => {
    for (const bad of ["2001:db8::/48", "2001:db8::1/64", "10.0.0.0/64", "2001:db8::"]) {
      assert.equal(key(null, create((f) => (f.ipv6_address_eui64 = [bad]))), "eui64Invalid", bad);
    }
    assert.equal(key(null, create((f) => (f.ipv6_address_eui64 = ["2001:db8:0:1::/64"]))), null);
  });

  it("checks the MAC only where the device has it", () => {
    assert.equal(key(null, create((f) => (f.mac = "00:11:22:33:44"))), "macInvalid");
    assert.equal(key(null, create((f) => (f.mac = "00:11:22:33:44:5G"))), "macInvalid");
    assert.equal(key(null, create((f) => (f.mac = " 00:11:22:33:44:55 "))), null);
    assert.equal(key(null, create((f) => (f.mac = "00:11:22:33:44")), {}, CAPS14), null);
  });

  it("rejects mirror with redirect", () => {
    assert.equal(
      key(null, create((f) => {
        f.mirror_ingress = "eth0";
        f.redirect = "eth1";
      })),
      "mirrorWithRedirect",
    );
  });

  it("rejects a VRF or an address on a bridge member", () => {
    const loaded = bare({ addresses: [] });
    assert.equal(key(loaded, edit(loaded, (f) => (f.vrf = "blue")), { bridgeMember: true }), "bridgeMemberVrf");
    assert.equal(
      key(loaded, edit(loaded, (f) => (f.addresses = ["10.0.0.1/32"])), { bridgeMember: true }),
      "bridgeMemberAddress",
    );
    assert.equal(key(loaded, edit(loaded, (f) => (f.description = "x")), { bridgeMember: true }), null);
  });
});

describe("service", () => {
  function stub() {
    const sent: [string, DummyBatchOperation[]][] = [];
    const service = Object.create(dummyService) as typeof dummyService;
    service.batchConfigure = async (name: string, operations: DummyBatchOperation[]) => {
      sent.push([name, operations]);
      return { success: true };
    };
    return { service, sent };
  }

  it("sends the exact normalized diff", async () => {
    const { service, sent } = stub();
    const loaded = bare();
    await service.updateInterface(loaded, dummyForm(loaded), CAPS15);
    await service.updateInterface(
      loaded,
      edit(loaded, (f) => {
        f.description = "  uplink ";
        f.addresses = [" 10.0.0.1/32 ", " 10.0.0.2/32"];
        f.netns = " ns1 ";
      }),
      CAPS15,
    );
    await service.createInterface(edit(null, (f) => {
      f.name = " dum3 ";
      f.disable = true;
    }), CAPS14);
    await service.deleteInterface("dum0");
    assert.deepEqual(sent, [
      ["dum0", []],
      [
        "dum0",
        [
          { op: "set_interface_description", value: "uplink" },
          { op: "set_interface_address", value: "10.0.0.2/32" },
          { op: "set_netns", value: "ns1" },
        ],
      ],
      ["dum3", [{ op: "set_interface" }, { op: "set_interface_disable" }]],
      ["dum0", [{ op: "delete_interface" }]],
    ]);
  });

  it("deletes the interface with a name-only op", () => {
    assert.deepEqual(dummyDeleteOps(), [{ op: "delete_interface" }]);
  });
});

describe("batchConfigure", () => {
  async function withPost(reply: { success: boolean; error?: string }, run: (posts: unknown[]) => Promise<void>) {
    const posts: unknown[] = [];
    const originalPost = apiClient.post;
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return reply;
    }) as typeof apiClient.post;
    try {
      await run(posts);
    } finally {
      apiClient.post = originalPost;
    }
  }

  it("makes no POST for an empty op list", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await dummyService.batchConfigure("dum0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts once and returns the result, with no refresh after it", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await dummyService.batchConfigure("dum0", [{ op: "set_interface_disable" }]), { success: true });
      assert.deepEqual(posts, [
        ["/vyos/dummy/batch", { interface: "dum0", operations: [{ op: "set_interface_disable" }] }],
      ]);
    });
  });

  it("throws the device error on a rejected commit", async () => {
    await withPost({ success: false, error: "Commit failed" }, async () => {
      await assert.rejects(dummyService.batchConfigure("dum0", [{ op: "delete_interface" }]), {
        message: "Commit failed",
      });
    });
  });
});
