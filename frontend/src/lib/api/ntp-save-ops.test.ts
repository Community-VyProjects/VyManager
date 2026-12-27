import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import {
  isAllowClient,
  isListenAddress,
  normalizeSettings,
  ntpDeleteServerOps,
  ntpDeleteServiceOps,
  ntpRange,
  ntpServerOps,
  ntpServerProblem,
  ntpSettingsOps,
  ntpSettingsProblem,
  ntpSettingsWithDrafts,
  serverDraftFromConfig,
  settingsDraftFromConfig,
  type NTPServerDraft,
  type NTPSettingsDraft,
} from "./ntp-save-ops";
import { ntpService, type BatchOperation, type NTPCapabilities, type NTPConfig, type NTPServer } from "./ntp";
import { apiClient } from "./client";

const FEATURE = { supported: true, description: "" };
const OFF = { supported: false, description: "" };

const V15: NTPCapabilities = {
  version: "1.5",
  features: {
    ntp: FEATURE,
    allow_client: { ...FEATURE, multi_value: true },
    interface: { ...FEATURE, multi_value: false },
    leap_second: { ...FEATURE, values: ["ignore", "smear", "system", "timezone"], default: "timezone" },
    listen_address: { ...FEATURE, multi_value: true },
    local_stratum: FEATURE,
    ptp: FEATURE,
    server: FEATURE,
    server_interleave: FEATURE,
    server_ptp: FEATURE,
    source_address: { ...FEATURE, multi_value: true },
    source_interface: FEATURE,
    vrf: FEATURE,
    timestamp: { ...FEATURE, values: ["all", "ntp", "ptp", "none"] },
  },
  ranges: { local_stratum: { min: 1, max: 15 }, ptp_port: { min: 1, max: 65535 } },
};

const V14: NTPCapabilities = {
  version: "1.4",
  features: {
    ...V15.features,
    local_stratum: OFF,
    ptp: OFF,
    server_interleave: OFF,
    server_ptp: OFF,
    source_address: { ...OFF, multi_value: true },
    source_interface: OFF,
    timestamp: { ...OFF, values: [] },
  },
  ranges: {},
};

const SERVER: NTPServer = {
  name: "pool.ntp.org",
  interleave: true,
  noselect: false,
  nts: true,
  pool: true,
  prefer: false,
  ptp: true,
};

const STORED: NTPConfig = {
  configured: true,
  allow_clients: ["192.0.2.0/24", "2001:db8::/32"],
  interface: "eth0",
  leap_second: "smear",
  listen_addresses: ["192.0.2.1", "2001:DB8::1"],
  local_stratum: "10",
  ptp: true,
  ptp_port: "320",
  servers: [SERVER, { ...SERVER, name: "2001:db8::123", interleave: false, ptp: false, pool: false, nts: false }],
  source_addresses: ["192.0.2.9"],
  source_interface: "eth1",
  timestamp: true,
  timestamp_interfaces: [
    { interface: "eth2", receive_filter: "ntp" },
    { interface: "all", receive_filter: null },
  ],
  vrf: "MGMT",
};

const EMPTY: NTPConfig = {
  configured: false,
  allow_clients: [],
  interface: null,
  leap_second: null,
  listen_addresses: [],
  local_stratum: null,
  ptp: false,
  ptp_port: null,
  servers: [],
  source_addresses: [],
  source_interface: null,
  timestamp: false,
  timestamp_interfaces: [],
  vrf: null,
};

function settings(patch: Partial<NTPSettingsDraft> = {}, from: NTPConfig = STORED): NTPSettingsDraft {
  return { ...settingsDraftFromConfig(from), ...patch };
}

function server(patch: Partial<NTPServerDraft> = {}, from: NTPServer | null = SERVER): NTPServerDraft {
  return { ...serverDraftFromConfig(from), ...patch };
}

/** Every op the cases below emit, for the op-coverage test. */
const emitted = new Set<string>();
function record(ops: BatchOperation[]): BatchOperation[] {
  ops.forEach((o) => emitted.add(o.op));
  return ops;
}

describe("settings ops", () => {
  it("emits nothing for an untouched save on either version", () => {
    assert.deepEqual(ntpSettingsOps(STORED, settings(), V15), []);
    assert.deepEqual(ntpSettingsOps(STORED, settings(), V14), []);
    assert.deepEqual(ntpSettingsOps(EMPTY, settings({}, EMPTY), V15), []);
  });

  it("emits every set on an empty service, sending the typed text", () => {
    const ops = record(
      ntpSettingsOps(
        EMPTY,
        settings(
          {
            listenAddresses: [" 192.0.2.1 ", ""],
            allowClients: ["10.0.0.0/8"],
            interface: " eth0 ",
            leapSecond: "smear",
            vrf: "MGMT",
            localStratum: " 5 ",
            ptp: true,
            ptpPort: "320",
            sourceAddresses: ["2001:DB8::9"],
            sourceInterface: "eth1",
            timestampInterfaces: [
              { interface: "eth2", receiveFilter: "none" },
              { interface: "all", receiveFilter: "" },
            ],
          },
          EMPTY,
        ),
        V15,
      ),
    );
    assert.deepEqual(ops, [
      { op: "set_listen_address", value: "192.0.2.1" },
      { op: "set_allow_client", value: "10.0.0.0/8" },
      { op: "set_interface", value: "eth0" },
      { op: "set_leap_second", value: "smear" },
      { op: "set_vrf", value: "MGMT" },
      { op: "set_local_stratum", value: "5" },
      { op: "set_ptp" },
      { op: "set_ptp_port", value: "320" },
      { op: "set_source_address", value: "2001:DB8::9" },
      { op: "set_source_interface", value: "eth1" },
      { op: "set_timestamp_interface", value: "eth2" },
      { op: "set_timestamp_interface_receive_filter", value: "eth2,none" },
      { op: "set_timestamp_interface", value: "all" },
    ]);
  });

  it("diffs multi lists by value and clears single leaves with a delete", () => {
    const ops = record(
      ntpSettingsOps(
        STORED,
        settings({
          listenAddresses: ["2001:db8:0::1", "198.51.100.1"],
          allowClients: ["2001:db8::/32"],
          interface: "",
          leapSecond: "",
          vrf: "",
          localStratum: "",
          ptpPort: "",
          sourceAddresses: ["192.0.2.10"],
          sourceInterface: "",
        }),
        V15,
      ),
    );
    assert.deepEqual(ops, [
      { op: "delete_listen_address", value: "192.0.2.1" },
      { op: "set_listen_address", value: "198.51.100.1" },
      { op: "delete_allow_client", value: "192.0.2.0/24" },
      { op: "delete_interface" },
      { op: "delete_leap_second" },
      { op: "delete_vrf" },
      { op: "delete_local_stratum" },
      { op: "delete_ptp_port" },
      { op: "delete_source_address", value: "192.0.2.9" },
      { op: "set_source_address", value: "192.0.2.10" },
      { op: "delete_source_interface" },
    ]);
  });

  it("deletes a whole multi list when it is emptied", () => {
    const ops = record(
      ntpSettingsOps(STORED, settings({ listenAddresses: [], allowClients: [" "], sourceAddresses: [] }), V15),
    );
    assert.deepEqual(ops, [
      { op: "delete_all_listen_addresses" },
      { op: "delete_all_allow_clients" },
      { op: "delete_all_source_addresses" },
    ]);
  });

  it("replaces a single value with a set", () => {
    assert.deepEqual(ntpSettingsOps(STORED, settings({ interface: "eth3", localStratum: "11" }), V15), [
      { op: "set_interface", value: "eth3" },
      { op: "set_local_stratum", value: "11" },
    ]);
  });

  it("turns PTP off with one delete, never a port delete", () => {
    const noPtpServers = { ...STORED, servers: [] };
    assert.deepEqual(record(ntpSettingsOps(noPtpServers, settings({ ptp: false }, noPtpServers), V15)), [
      { op: "delete_ptp" },
    ]);
  });

  it("edits timestamp rows without deleting and re-setting a kept row", () => {
    const ops = record(
      ntpSettingsOps(
        STORED,
        settings({
          timestampInterfaces: [
            { interface: "eth2", receiveFilter: "" },
            { interface: "all", receiveFilter: "ptp" },
            { interface: "eth4", receiveFilter: "" },
          ],
        }),
        V15,
      ),
    );
    assert.deepEqual(ops, [
      { op: "delete_timestamp_interface_receive_filter", value: "eth2" },
      { op: "set_timestamp_interface_receive_filter", value: "all,ptp" },
      { op: "set_timestamp_interface", value: "eth4" },
    ]);
    assert.deepEqual(
      record(ntpSettingsOps(STORED, settings({ timestampInterfaces: [{ interface: "all", receiveFilter: "" }] }), V15)),
      [{ op: "delete_timestamp_interface", value: "eth2" }],
    );
  });

  it("deletes timestamp when the list is empty and the node exists, also a bare node", () => {
    assert.deepEqual(record(ntpSettingsOps(STORED, settings({ timestampInterfaces: [] }), V15)), [
      { op: "delete_timestamp" },
    ]);
    const bare = { ...STORED, timestamp_interfaces: [] };
    assert.deepEqual(ntpSettingsOps(bare, settings({}, bare), V15), [{ op: "delete_timestamp" }]);
    const none = { ...STORED, timestamp: false, timestamp_interfaces: [] };
    assert.deepEqual(ntpSettingsOps(none, settings({}, none), V15), []);
  });

  it("never emits 1.5 ops with 1.4 capabilities", () => {
    const ops = ntpSettingsOps(
      EMPTY,
      settings(
        {
          localStratum: "5",
          ptp: true,
          ptpPort: "320",
          sourceAddresses: ["192.0.2.9"],
          sourceInterface: "eth1",
          timestampInterfaces: [{ interface: "eth2", receiveFilter: "ntp" }],
          interface: "eth0",
        },
        EMPTY,
      ),
      V14,
    );
    assert.deepEqual(ops, [{ op: "set_interface", value: "eth0" }]);
    assert.deepEqual(ntpSettingsOps(STORED, settings({ ptp: false, timestampInterfaces: [] }), V14), []);
    assert.equal(ntpRange(V14, "local_stratum"), null);
    assert.equal(ntpRange(V14, "ptp_port"), null);
    assert.equal(ntpSettingsProblem(STORED, settings({ localStratum: "99", ptp: false }), V14), null);
  });
});

describe("settings problems", () => {
  it("rejects bad numeric text instead of deleting the leaf", () => {
    for (const value of ["64e", "1.5", "0", "16", "-1", "+5"]) {
      assert.deepEqual(
        ntpSettingsProblem(STORED, settings({ localStratum: value }), V15),
        { key: "range", field: "localStratum", values: { min: 1, max: 15 } },
        value,
      );
    }
    for (const value of ["64e", "0", "65536", "3.2"]) {
      assert.deepEqual(
        ntpSettingsProblem(STORED, settings({ ptpPort: value }), V15),
        { key: "range", field: "ptpPort", values: { min: 1, max: 65535 } },
        value,
      );
    }
    assert.equal(ntpSettingsProblem(STORED, settings({ localStratum: " 15 ", ptpPort: "" }), V15), null);
  });

  it("ignores the port while PTP is off", () => {
    const noPtpServers = { ...STORED, servers: [] };
    assert.equal(ntpSettingsProblem(noPtpServers, settings({ ptp: false, ptpPort: "64e" }, noPtpServers), V15), null);
  });

  it("blocks turning PTP off while a server uses it", () => {
    assert.deepEqual(ntpSettingsProblem(STORED, settings({ ptp: false }), V15), {
      key: "ptpInUse",
      servers: ["pool.ntp.org"],
    });
  });

  it("rejects addresses the lab validators reject, and duplicates", () => {
    const cases: [Partial<NTPSettingsDraft>, string, string][] = [
      [{ listenAddresses: ["192.0.2.0/24"] }, "listenAddressInvalid", "192.0.2.0/24"],
      [{ listenAddresses: ["2001:db8::1%eth0"] }, "listenAddressInvalid", "2001:db8::1%eth0"],
      [{ listenAddresses: ["fe80::1%"] }, "listenAddressInvalid", "fe80::1%"],
      [{ listenAddresses: ["010.0.0.1"] }, "listenAddressInvalid", "010.0.0.1"],
      [{ allowClients: ["10.0.0.0/33"] }, "allowClientInvalid", "10.0.0.0/33"],
      [{ allowClients: ["10.0.0.0/08"] }, "allowClientInvalid", "10.0.0.0/08"],
      [{ allowClients: ["host.example"] }, "allowClientInvalid", "host.example"],
      [{ sourceAddresses: ["2001:db8::/64"] }, "sourceAddressInvalid", "2001:db8::/64"],
      [{ listenAddresses: ["2001:db8::1", " 2001:DB8:0::1 "] }, "addressDuplicate", "2001:DB8:0::1"],
    ];
    for (const [patch, key, address] of cases) {
      assert.deepEqual(ntpSettingsProblem(STORED, settings(patch), V15), { key, values: { address } }, key);
    }
    assert.equal(isAllowClient("2001:db8::/32"), true);
    assert.equal(isAllowClient("10.0.0.1/8"), true);
    assert.equal(isAllowClient("192.0.2.7"), true);
    assert.equal(
      ntpSettingsProblem(STORED, settings({ listenAddresses: ["fe80::1"], allowClients: [" 10.0.0.0/8 "] }), V15),
      null,
    );
  });

  it("accepts a link-local listen address with a zone, and one address per family", () => {
    assert.equal(isListenAddress("fe80::1%eth2"), true);
    assert.equal(isListenAddress("FEBF::1%eth2.10"), true);
    assert.equal(isListenAddress("fec0::1%eth2"), false);
    assert.equal(isListenAddress("fe8::1%eth2"), false);
    assert.equal(isListenAddress("192.0.2.1%eth2"), false);
    assert.equal(
      ntpSettingsProblem(STORED, settings({ listenAddresses: ["192.0.2.1", "fe80::1%eth2"] }), V15),
      null,
    );
    assert.deepEqual(ntpSettingsProblem(STORED, settings({ listenAddresses: ["192.0.2.1", "192.0.2.2"] }), V15), {
      key: "listenAddressFamily",
      values: { first: "192.0.2.1", second: "192.0.2.2" },
    });
    assert.deepEqual(ntpSettingsProblem(STORED, settings({ listenAddresses: ["::1", "fe80::1%lo"] }), V14), {
      key: "listenAddressFamily",
      values: { first: "::1", second: "fe80::1%lo" },
    });
  });

  it("reads every field through one normalizer", () => {
    const d = normalizeSettings(
      settings({ interface: " eth0 ", vrf: " ", timestampInterfaces: [{ interface: " ", receiveFilter: "ntp" }] }),
    );
    assert.equal(d.interface, "eth0");
    assert.equal(d.vrf, "");
    assert.deepEqual(d.timestampInterfaces, []);
  });
});

describe("server ops", () => {
  it("creates a server with only the flags that are set, trimmed", () => {
    const ops = record(
      ntpServerOps(
        null,
        server({ name: " time.example ", interleave: true, noselect: true, nts: true, pool: true, prefer: true, ptp: true }, null),
        V15.features,
      ),
    );
    assert.deepEqual(ops, [
      { op: "set_server", value: "time.example" },
      { op: "set_server_interleave", value: "time.example" },
      { op: "set_server_noselect", value: "time.example" },
      { op: "set_server_nts", value: "time.example" },
      { op: "set_server_pool", value: "time.example" },
      { op: "set_server_prefer", value: "time.example" },
      { op: "set_server_ptp", value: "time.example" },
    ]);
  });

  it("emits nothing for an untouched edit", () => {
    assert.deepEqual(ntpServerOps(SERVER, server(), V15.features), []);
    assert.deepEqual(ntpServerOps(SERVER, server(), V14.features), []);
  });

  it("turns flags off on the stored name", () => {
    const ops = record(
      ntpServerOps(
        { ...SERVER, noselect: true, prefer: true },
        server({ name: "other", interleave: false, noselect: false, nts: false, pool: false, prefer: false, ptp: false }),
        V15.features,
      ),
    );
    assert.deepEqual(ops, [
      { op: "delete_server_interleave", value: "pool.ntp.org" },
      { op: "delete_server_noselect", value: "pool.ntp.org" },
      { op: "delete_server_nts", value: "pool.ntp.org" },
      { op: "delete_server_pool", value: "pool.ntp.org" },
      { op: "delete_server_prefer", value: "pool.ntp.org" },
      { op: "delete_server_ptp", value: "pool.ntp.org" },
    ]);
  });

  it("never emits interleave or ptp with 1.4 capabilities", () => {
    assert.deepEqual(ntpServerOps(null, server({ name: "192.0.2.5", interleave: true, ptp: true }, null), V14.features), [
      { op: "set_server", value: "192.0.2.5" },
    ]);
  });

  it("deletes a server and the service", () => {
    assert.deepEqual(record(ntpDeleteServerOps("pool.ntp.org")), [{ op: "delete_server", value: "pool.ntp.org" }]);
    assert.deepEqual(record(ntpDeleteServiceOps()), [{ op: "delete_ntp" }]);
  });
});

describe("server problems", () => {
  it("checks the trimmed name on a create", () => {
    const cases: [string, unknown][] = [
      ["  ", { key: "nameRequired" }],
      ["bad name", { key: "nameInvalid", values: { name: "bad name" } }],
      ["-lead.example", { key: "nameInvalid", values: { name: "-lead.example" } }],
      [" pool.ntp.org ", { key: "nameExists", values: { name: "pool.ntp.org" } }],
      ["2001:DB8:0::123", { key: "nameExists", values: { name: "2001:DB8:0::123" } }],
    ];
    for (const [name, expected] of cases) {
      assert.deepEqual(ntpServerProblem(null, server({ name }, null), STORED, V15.features), expected, name);
    }
    assert.equal(ntpServerProblem(null, server({ name: " 192.0.2.50 " }, null), STORED, V15.features), null);
    assert.equal(ntpServerProblem(SERVER, server(), STORED, V15.features), null);
  });

  it("blocks server PTP while the service has no PTP", () => {
    const noPtp = { ...STORED, ptp: false, servers: [] };
    assert.deepEqual(ntpServerProblem(null, server({ name: "192.0.2.50", ptp: true }, null), noPtp, V15.features), {
      key: "ptpDisabled",
    });
    assert.equal(ntpServerProblem(null, server({ name: "192.0.2.50", ptp: true }, null), noPtp, V14.features), null);
    assert.equal(ntpServerProblem(null, server({ name: "192.0.2.50", ptp: true }, null), STORED, V15.features), null);
  });
});

describe("op coverage", () => {
  const BUILDER = fileURLToPath(new URL("../../../../backend/vyos_builders/ntp/ntp_batch_builder.py", import.meta.url));

  // The frontend image is built from frontend/ alone, so the backend file is only there in the repo.
  it("emits every builder op and nothing else", { skip: !existsSync(BUILDER) }, () => {
    const source = readFileSync(BUILDER, "utf8");
    const builder = new Set([...source.matchAll(/def ((?:set|delete|create)_\w+)\(/g)].map((m) => m[1]));
    assert.deepEqual([...emitted].sort(), [...builder].sort());
  });
});

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("routes each save through batchConfigure with the save-ops output", async () => {
    const sent: BatchOperation[][] = [];
    const service = Object.create(ntpService) as typeof ntpService;
    service.batchConfigure = async (ops: BatchOperation[]) => {
      if (ops.length) sent.push(ops);
      return { success: true };
    };
    await service.updateGlobalSettings(STORED, settings({ vrf: " " }), V15);
    await service.updateGlobalSettings(STORED, settings(), V15);
    await service.saveServer(null, server({ name: " 192.0.2.50 ", prefer: true }, null), V15);
    await service.saveServer(SERVER, server(), V15);
    await service.deleteServer("pool.ntp.org");
    await service.deleteService();
    assert.deepEqual(sent, [
      [{ op: "delete_vrf" }],
      [
        { op: "set_server", value: "192.0.2.50" },
        { op: "set_server_prefer", value: "192.0.2.50" },
      ],
      [{ op: "delete_server", value: "pool.ntp.org" }],
      [{ op: "delete_ntp" }],
    ]);
  });

  it("skips an empty batch and posts the rest", async () => {
    const stub = stubPost({ success: true });
    try {
      assert.deepEqual(await ntpService.updateGlobalSettings(STORED, settings(), V15), { success: true });
      await ntpService.deleteServer("pool.ntp.org");
      assert.deepEqual(stub.calls, [
        ["/vyos/ntp/batch", { operations: [{ op: "delete_server", value: "pool.ntp.org" }] }],
      ]);
    } finally {
      stub.restore();
    }
  });

  it("throws a plain ApiError with the device error on a refused commit", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(ntpService.deleteService(), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      stub.restore();
    }
  });
});

describe("NTP address add boxes", () => {
  const NONE = { listenAddresses: "", allowClients: "", sourceAddresses: "" };

  it("merges each typed address once, trimmed, and the source addresses only where the device has them", () => {
    const draft = settings({ listenAddresses: ["192.0.2.1"], allowClients: [], sourceAddresses: [] });
    const typed = { listenAddresses: " 192.0.2.2 ", allowClients: " 198.51.100.0/24 ", sourceAddresses: " 192.0.2.9 " };
    const merged = ntpSettingsWithDrafts(draft, typed, V15);
    assert.deepEqual(merged.listenAddresses, ["192.0.2.1", "192.0.2.2"]);
    assert.deepEqual(merged.allowClients, ["198.51.100.0/24"]);
    assert.deepEqual(merged.sourceAddresses, V15.features.source_address.supported ? ["192.0.2.9"] : []);
    assert.deepEqual(ntpSettingsWithDrafts(draft, typed, V14).sourceAddresses, V14.features.source_address.supported ? ["192.0.2.9"] : []);
    assert.notEqual(V14.features.source_address.supported, V15.features.source_address.supported);
    assert.deepEqual(ntpSettingsWithDrafts(draft, NONE, V15), draft);
  });

  it("adds nothing for a listed address typed in another spelling, so Save sees no duplicate", () => {
    const draft = settings({ listenAddresses: ["2001:db8::1"], allowClients: ["2001:db8::/32"], sourceAddresses: ["2001:db8::9"] });
    const typed = { listenAddresses: "2001:DB8:0::1", allowClients: " 2001:DB8:0::/32 ", sourceAddresses: "2001:DB8:0::9" };
    for (const caps of [V14, V15]) {
      const merged = ntpSettingsWithDrafts(draft, typed, caps);
      assert.deepEqual(merged, draft);
      assert.deepEqual(ntpSettingsProblem(STORED, merged, caps), ntpSettingsProblem(STORED, draft, caps));
    }
  });
});
