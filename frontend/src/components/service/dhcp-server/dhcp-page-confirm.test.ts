import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DHCPConfigResponse, DHCPLease, DHCPSharedNetwork } from "@/lib/api/dhcp-server";
import { caughtMessage } from "@/lib/api-error";
import {
  confirmSubjectPresent,
  pageConfirmAction,
  type ConfirmDeps,
  type ConfirmService,
  type ConfirmSubject,
} from "./dhcp-page-confirm";

function network(name: string, disable = false): DHCPSharedNetwork {
  return {
    name,
    disable,
    subnets: [
      {
        subnet: "192.0.2.0/24",
        ranges: [{ range_id: "0", start: "192.0.2.10", stop: "192.0.2.20" }],
        static_mappings: [{ name: "host1", ip_address: "192.0.2.5", mac_address: "00:11:22:33:44:55" }],
      },
    ],
  } as unknown as DHCPSharedNetwork;
}

function config(networks: DHCPSharedNetwork[], globalDisable = false): DHCPConfigResponse {
  return {
    shared_networks: networks,
    ddns: { present: false, tsig_keys: [], forward_domains: [], reverse_domains: [] },
    global_config: {
      disable: globalDisable,
      listen_addresses: [],
      listen_interfaces: [],
      hostfile_update: false,
      host_decl_name: false,
    },
  } as unknown as DHCPConfigResponse;
}

const lease = { ip_address: "192.0.2.15", mac_address: "00:11:22:33:44:66", state: "active" } as DHCPLease;

/** A service that records each call by name and arguments. */
function recordingService() {
  const calls: [string, ...unknown[]][] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args]);
      return { success: true };
    };
  const service = {
    setGlobalDisable: record("setGlobalDisable"),
    deleteGlobalDisable: record("deleteGlobalDisable"),
    setSharedNetworkDisable: record("setSharedNetworkDisable"),
    deleteSharedNetworkDisable: record("deleteSharedNetworkDisable"),
    deleteSharedNetwork: record("deleteSharedNetwork"),
    deleteSubnet: record("deleteSubnet"),
    deleteStaticMapping: record("deleteStaticMapping"),
    deleteRange: record("deleteRange"),
    clearLease: record("clearLease"),
  } as unknown as ConfirmService;
  return { service, calls };
}

function deps(overrides: Partial<ConfirmDeps> = {}) {
  const { service, calls } = recordingService();
  const events: string[] = [];
  const base: ConfirmDeps = {
    config: config([network("LAN"), network("GUEST")]),
    service,
    t: (key, values) => (values ? `${key} ${JSON.stringify(values)}` : key),
    rich: (key, values) => `${key} ${JSON.stringify(values)}`,
    tc: (key) => `common.${key}`,
    selectedNetwork: "LAN",
    clearSelection: () => events.push("clearSelection"),
    reloadConfig: () => events.push("reloadConfig"),
    reloadLeases: () => events.push("reloadLeases"),
  };
  return { deps: { ...base, ...overrides }, calls, events };
}

async function runAndFinish(subject: ConfirmSubject, overrides: Partial<ConfirmDeps> = {}) {
  const made = deps(overrides);
  const action = pageConfirmAction(subject, made.deps);
  await action.run();
  action.onSuccess?.();
  return { action, ...made };
}

describe("DHCP page confirm: the call each subject sends", () => {
  it("disabling the server sets the global disable, enabling deletes it", async () => {
    assert.deepEqual((await runAndFinish({ kind: "globalToggle", disable: true })).calls, [["setGlobalDisable"]]);
    assert.deepEqual((await runAndFinish({ kind: "globalToggle", disable: false })).calls, [["deleteGlobalDisable"]]);
  });

  it("a network toggle sets or deletes that network's disable", async () => {
    const off = await runAndFinish({ kind: "networkToggle", network: "LAN", disable: true });
    assert.deepEqual(off.calls, [["setSharedNetworkDisable", "LAN"]]);
    const on = await runAndFinish({ kind: "networkToggle", network: "GUEST", disable: false });
    assert.deepEqual(on.calls, [["deleteSharedNetworkDisable", "GUEST"]]);
  });

  it("disabling the last enabled network is refused without a call", async () => {
    const made = deps({ config: config([network("LAN"), network("GUEST", true)]) });
    const action = pageConfirmAction({ kind: "networkToggle", network: "LAN", disable: true }, made.deps);
    let thrown: unknown = null;
    try {
      await action.run();
    } catch (err) {
      thrown = err;
    }
    assert.equal(caughtMessage(thrown, "fallback"), "page.errors.lastNetwork");
    assert.deepEqual(made.calls, []);
    // Enabling a network is never refused.
    const enable = pageConfirmAction({ kind: "networkToggle", network: "GUEST", disable: false }, made.deps);
    await enable.run();
    assert.deepEqual(made.calls, [["deleteSharedNetworkDisable", "GUEST"]]);
  });

  it("each delete names its object and the lease release sends only the address", async () => {
    const cases: [ConfirmSubject, [string, ...unknown[]]][] = [
      [{ kind: "deleteNetwork", network: "LAN" }, ["deleteSharedNetwork", "LAN"]],
      [{ kind: "deleteSubnet", network: "LAN", subnet: "192.0.2.0/24" }, ["deleteSubnet", "LAN", "192.0.2.0/24"]],
      [
        { kind: "deleteMapping", network: "LAN", subnet: "192.0.2.0/24", mapping: "host1" },
        ["deleteStaticMapping", "LAN", "192.0.2.0/24", "host1"],
      ],
      [
        { kind: "deleteRange", network: "LAN", subnet: "192.0.2.0/24", rangeId: "0", start: "192.0.2.10", stop: "192.0.2.20" },
        ["deleteRange", "LAN", "192.0.2.0/24", "0"],
      ],
      [{ kind: "releaseLease", ip: "192.0.2.15", hostname: "pc" }, ["clearLease", "192.0.2.15"]],
    ];
    for (const [subject, call] of cases) {
      assert.deepEqual((await runAndFinish(subject)).calls, [call], subject.kind);
    }
  });
});

describe("DHCP page confirm: what a success reloads", () => {
  it("toggles and range deletes reload the config, a release reloads the leases, other deletes both", async () => {
    const cases: [ConfirmSubject, string[]][] = [
      [{ kind: "globalToggle", disable: true }, ["reloadConfig"]],
      [{ kind: "networkToggle", network: "GUEST", disable: true }, ["reloadConfig"]],
      [{ kind: "deleteSubnet", network: "LAN", subnet: "192.0.2.0/24" }, ["reloadConfig", "reloadLeases"]],
      [{ kind: "deleteMapping", network: "LAN", subnet: "192.0.2.0/24", mapping: "host1" }, ["reloadConfig", "reloadLeases"]],
      [
        { kind: "deleteRange", network: "LAN", subnet: "192.0.2.0/24", rangeId: "0", start: "", stop: "" },
        ["reloadConfig"],
      ],
      [{ kind: "releaseLease", ip: "192.0.2.15" }, ["reloadLeases"]],
    ];
    for (const [subject, events] of cases) {
      assert.deepEqual((await runAndFinish(subject)).events, events, subject.kind);
    }
  });

  it("deleting the shown network clears the selection; deleting another keeps it", async () => {
    const shown = await runAndFinish({ kind: "deleteNetwork", network: "LAN" }, { selectedNetwork: "LAN" });
    assert.deepEqual(shown.events, ["clearSelection", "reloadConfig", "reloadLeases"]);
    const other = await runAndFinish({ kind: "deleteNetwork", network: "GUEST" }, { selectedNetwork: "LAN" });
    assert.deepEqual(other.events, ["reloadConfig", "reloadLeases"]);
  });
});

describe("DHCP page confirm: the text", () => {
  it("names the direction of a toggle and marks only a disable as destructive", () => {
    const { deps: d } = deps();
    const off = pageConfirmAction({ kind: "networkToggle", network: "LAN", disable: true }, d);
    assert.equal(off.title, 'toggle.disableNetworkTitle {"name":"LAN"}');
    assert.equal(off.confirmLabel, "toggle.disable");
    assert.equal(off.destructive, true);
    const on = pageConfirmAction({ kind: "globalToggle", disable: false }, d);
    assert.equal(on.title, "toggle.enableGlobalTitle");
    assert.equal(on.description, "toggle.enableGlobalDescription");
    assert.equal(on.confirmLabel, "toggle.enable");
    assert.equal(on.destructive, false);
  });

  it("words the lease release with the hostname only when the lease has one", () => {
    const { deps: d } = deps();
    assert.equal(
      pageConfirmAction({ kind: "releaseLease", ip: "192.0.2.15", hostname: "pc" }, d).description,
      'releaseLease.descriptionHost {"ip":"192.0.2.15","hostname":"pc"}',
    );
    assert.equal(
      pageConfirmAction({ kind: "releaseLease", ip: "192.0.2.15" }, d).description,
      'releaseLease.description {"ip":"192.0.2.15"}',
    );
  });
});

describe("DHCP page confirm: a subject a refresh changed", () => {
  const leases = [lease];

  it("is present while the device still holds it as it was", () => {
    const c = config([network("LAN"), network("GUEST")]);
    const present: ConfirmSubject[] = [
      { kind: "globalToggle", disable: true },
      { kind: "networkToggle", network: "LAN", disable: true },
      { kind: "deleteNetwork", network: "LAN" },
      { kind: "deleteSubnet", network: "LAN", subnet: "192.0.2.0/24" },
      { kind: "deleteMapping", network: "LAN", subnet: "192.0.2.0/24", mapping: "host1" },
      { kind: "deleteRange", network: "LAN", subnet: "192.0.2.0/24", rangeId: "0", start: "", stop: "" },
      { kind: "releaseLease", ip: "192.0.2.15" },
    ];
    for (const subject of present) assert.equal(confirmSubjectPresent(c, leases, subject), true, subject.kind);
  });

  it("is gone once the toggle already took effect", () => {
    assert.equal(confirmSubjectPresent(config([network("LAN")], true), leases, { kind: "globalToggle", disable: true }), false);
    assert.equal(confirmSubjectPresent(config([network("LAN")], false), leases, { kind: "globalToggle", disable: false }), false);
    assert.equal(
      confirmSubjectPresent(config([network("LAN", true)]), leases, { kind: "networkToggle", network: "LAN", disable: true }),
      false,
    );
    assert.equal(
      confirmSubjectPresent(config([network("LAN")]), leases, { kind: "networkToggle", network: "LAN", disable: false }),
      false,
    );
  });

  it("is gone once the object disappeared", () => {
    const c = config([network("GUEST")]);
    const gone: ConfirmSubject[] = [
      { kind: "networkToggle", network: "LAN", disable: true },
      { kind: "deleteNetwork", network: "LAN" },
      { kind: "deleteSubnet", network: "GUEST", subnet: "198.51.100.0/24" },
      { kind: "deleteMapping", network: "GUEST", subnet: "192.0.2.0/24", mapping: "host2" },
      { kind: "deleteRange", network: "GUEST", subnet: "192.0.2.0/24", rangeId: "1", start: "", stop: "" },
    ];
    for (const subject of gone) assert.equal(confirmSubjectPresent(c, leases, subject), false, subject.kind);
    assert.equal(confirmSubjectPresent(c, [], { kind: "releaseLease", ip: "192.0.2.15" }), false);
  });
});
