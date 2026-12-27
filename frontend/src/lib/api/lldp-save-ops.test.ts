import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  interfaceDraftFromConfig,
  isManagementAddress,
  lldpDeleteInterfaceOps,
  lldpInterfaceOps,
  lldpInterfaceProblem,
  lldpServiceOps,
  lldpSettingsOps,
  lldpSettingsProblem,
  normalizeInterface,
  settingsDraftFromConfig,
  type LLDPInterfaceDraft,
  type LLDPSettingsDraft,
} from "./lldp-save-ops";
import { lldpService, type BatchOperation, type LLDPConfig, type LLDPInterface } from "./lldp";
import { apiClient } from "./client";

const V14 = { interface_mode: false, interface_disable: true };
const V15 = { interface_mode: true, interface_disable: false };

const STORED: LLDPConfig = {
  configured: true,
  management_addresses: ["192.0.2.1", "2001:db8::7"],
  snmp_enabled: true,
  legacy_protocols: { cdp: true, edp: false, fdp: false, sonmp: true },
  interfaces: [],
};

const IFACE: LLDPInterface = {
  name: "eth0",
  mode: "rx",
  disable: false,
  location: {
    coordinate_based: {
      altitude: "10",
      datum: "NAD83",
      latitude: "37.524449N",
      longitude: "122.267255W",
    },
    elin: "1234567890",
  },
};

function settings(patch: Partial<LLDPSettingsDraft> = {}): LLDPSettingsDraft {
  return { ...settingsDraftFromConfig(STORED), ...patch };
}

function iface(patch: Partial<LLDPInterfaceDraft> = {}, from: LLDPInterface | null = IFACE): LLDPInterfaceDraft {
  return { ...interfaceDraftFromConfig(from), ...patch };
}

describe("settings", () => {
  it("emits nothing for an untouched save", () => {
    assert.deepEqual(lldpSettingsOps(STORED, settings()), []);
  });

  it("deletes removed addresses one by one and appends new ones, trimmed", () => {
    assert.deepEqual(
      lldpSettingsOps(STORED, settings({ managementAddresses: [" 192.0.2.1 ", "198.51.100.4", ""] })),
      [
        { op: "delete_management_address", value: "2001:db8::7" },
        { op: "set_management_address", value: "198.51.100.4" },
      ],
    );
  });

  it("deletes the whole list when it is emptied", () => {
    assert.deepEqual(lldpSettingsOps(STORED, settings({ managementAddresses: [] })), [
      { op: "delete_all_management_addresses" },
    ]);
  });

  it("toggles snmp and single legacy protocols", () => {
    assert.deepEqual(
      lldpSettingsOps(
        STORED,
        settings({ snmpEnabled: false, legacyProtocols: { cdp: false, edp: true, fdp: false, sonmp: true } }),
      ),
      [
        { op: "delete_snmp" },
        { op: "delete_legacy_protocol", value: "cdp" },
        { op: "set_legacy_protocol", value: "edp" },
      ],
    );
  });

  it("deletes legacy-protocols itself when every protocol is turned off", () => {
    assert.deepEqual(
      lldpSettingsOps(STORED, settings({ legacyProtocols: { cdp: false, edp: false, fdp: false, sonmp: false } })),
      [{ op: "delete_all_legacy_protocols" }],
    );
  });

  it("rejects an address the lab ip-address validator rejects, and duplicates", () => {
    for (const address of ["10.0.0", "fe80::1%eth0", "::ffff:192.0.2.1", "host.example"]) {
      assert.equal(isManagementAddress(address), false, address);
      assert.deepEqual(lldpSettingsProblem(settings({ managementAddresses: [address] })), {
        key: "addressInvalid",
        values: { address },
      });
    }
    assert.deepEqual(lldpSettingsProblem(settings({ managementAddresses: ["2001:db8::7", "2001:DB8:0::7"] })), {
      key: "addressDuplicate",
      values: { address: "2001:DB8:0::7" },
    });
    assert.equal(lldpSettingsProblem(settings({ managementAddresses: ["fe80::1", " 192.0.2.9 "] })), null);
  });
});

describe("interface", () => {
  it("creates an interface with only the leaves that are set", () => {
    assert.deepEqual(
      lldpInterfaceOps(null, iface({ name: " eth1 ", mode: "tx", latitude: "1.5N", elin: "" }, null), V15),
      [
        { op: "set_interface", value: "eth1" },
        { op: "set_interface_mode", value: "eth1,tx" },
        { op: "set_interface_location_coordinate_latitude", value: "eth1,1.5N" },
      ],
    );
    assert.deepEqual(lldpInterfaceOps(null, iface({ name: "all" }, null), V15), [
      { op: "set_interface", value: "all" },
    ]);
  });

  it("emits nothing for an untouched edit on either version", () => {
    assert.deepEqual(lldpInterfaceOps(IFACE, iface(), V15), []);
    const plain: LLDPInterface = { name: "eth2", mode: null, disable: false, location: null };
    assert.deepEqual(lldpInterfaceOps(plain, iface({}, plain), V14), []);
  });

  it("deletes a bare location node a save leaves empty", () => {
    const bare: LLDPInterface = { name: "eth2", mode: null, disable: false, location: { coordinate_based: null, elin: null } };
    assert.deepEqual(lldpInterfaceOps(bare, iface({}, bare), V14), [
      { op: "delete_interface_location", value: "eth2" },
    ]);
  });

  it("sets and clears the 1.5 mode and the 1.4 disable flag only where they exist", () => {
    assert.deepEqual(lldpInterfaceOps(IFACE, iface({ mode: "" }), V15), [
      { op: "delete_interface_mode", value: "eth0" },
    ]);
    assert.deepEqual(lldpInterfaceOps(IFACE, iface({ mode: "disable" }), V15), [
      { op: "set_interface_mode", value: "eth0,disable" },
    ]);
    assert.deepEqual(lldpInterfaceOps(IFACE, iface({ mode: "" }), V14), []);
    const v14: LLDPInterface = { ...IFACE, mode: null, disable: true };
    assert.deepEqual(lldpInterfaceOps(v14, iface({ disable: false }, v14), V14), [
      { op: "delete_interface_disable", value: "eth0" },
    ]);
    assert.deepEqual(lldpInterfaceOps(v14, iface({ disable: false }, v14), V15), []);
  });

  it("replaces changed leaves with a set and deletes cleared ones", () => {
    assert.deepEqual(
      lldpInterfaceOps(IFACE, iface({ latitude: "2.5S", altitude: " ", datum: "", elin: "12345678901" }), V15),
      [
        { op: "set_interface_location_coordinate_latitude", value: "eth0,2.5S" },
        { op: "delete_interface_location_coordinate_altitude", value: "eth0" },
        { op: "delete_interface_location_coordinate_datum", value: "eth0" },
        { op: "set_interface_location_elin", value: "eth0,12345678901" },
      ],
    );
  });

  it("deletes coordinate-based when every coordinate is cleared, and location when all is cleared", () => {
    const cleared = { latitude: "", longitude: "", altitude: "", datum: "" };
    assert.deepEqual(lldpInterfaceOps(IFACE, iface(cleared), V15), [
      { op: "delete_interface_location_coordinate_based", value: "eth0" },
    ]);
    assert.deepEqual(lldpInterfaceOps(IFACE, iface({ ...cleared, elin: "" }), V15), [
      { op: "delete_interface_location", value: "eth0" },
    ]);
    const elinOnly: LLDPInterface = { ...IFACE, location: { coordinate_based: null, elin: "1234567890" } };
    assert.deepEqual(lldpInterfaceOps(elinOnly, iface({ elin: "" }, elinOnly), V15), [
      { op: "delete_interface_location", value: "eth0" },
    ]);
  });

  it("keeps the stored name on an edit", () => {
    assert.deepEqual(lldpInterfaceOps(IFACE, iface({ name: "eth9", elin: "" }), V15), [
      { op: "delete_interface_location_elin", value: "eth0" },
    ]);
  });

  it("blocks values and combinations the lab rejects", () => {
    const cases: [Partial<LLDPInterfaceDraft>, string][] = [
      [{ name: " " }, "nameRequired"],
      [{ latitude: "37.5" }, "latitudeInvalid"],
      [{ latitude: "-37.5N" }, "latitudeInvalid"],
      [{ longitude: "122.2X" }, "longitudeInvalid"],
      [{ altitude: "-5" }, "altitudeInvalid"],
      [{ altitude: "+5" }, "altitudeInvalid"],
      [{ altitude: "2.5" }, "altitudeInvalid"],
      [{ latitude: "" }, "latitudeRequired"],
      [{ latitude: "", longitude: "", altitude: "", datum: "WGS84" }, "latitudeRequired"],
      [{ elin: "123456789" }, "elinInvalid"],
      [{ elin: "12345678901234567890123456" }, "elinInvalid"],
    ];
    for (const [patch, key] of cases) {
      assert.equal(lldpInterfaceProblem(iface(patch))?.key, key, JSON.stringify(patch));
    }
    assert.equal(lldpInterfaceProblem(iface({ latitude: "15n", longitude: "", altitude: "0" })), null);
    assert.equal(lldpInterfaceProblem(iface()), null);
  });

  it("reads every field through the same normalizer", () => {
    assert.deepEqual(normalizeInterface(iface({ latitude: " 1.5N ", elin: " 1234567890 " })), {
      ...interfaceDraftFromConfig(IFACE),
      latitude: "1.5N",
      elin: "1234567890",
    });
  });
});

describe("service and delete ops", () => {
  it("enables, removes, and deletes an interface", () => {
    assert.deepEqual(lldpServiceOps(true), [{ op: "set_lldp" }]);
    assert.deepEqual(lldpServiceOps(false), [{ op: "delete_lldp" }]);
    assert.deepEqual(lldpDeleteInterfaceOps("all"), [{ op: "delete_interface", value: "all" }]);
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

const CAPS = {
  version: "1.4",
  features: V14,
  values: { modes: [], datums: ["WGS84", "NAD83", "MLLW"], legacy_protocols: ["cdp", "edp", "fdp", "sonmp"] },
  defaults: { datum: "WGS84", altitude: "0" },
};

describe("client", () => {
  it("posts each save and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await lldpService.updateSettings(STORED, settings({ snmpEnabled: false }));
      await lldpService.saveInterface(null, iface({ name: "eth1", disable: true }, null), CAPS);
      await lldpService.deleteInterface("eth1");
      await lldpService.setService(false);
      const result = await lldpService.saveInterface(IFACE, iface(), CAPS);
      assert.deepEqual(result, { success: true });
      assert.deepEqual(
        stub.calls.map(([path, body]) => [path, (body as { operations: BatchOperation[] }).operations]),
        [
          ["/vyos/lldp/batch", [{ op: "delete_snmp" }]],
          [
            "/vyos/lldp/batch",
            [
              { op: "set_interface", value: "eth1" },
              { op: "set_interface_disable", value: "eth1" },
            ],
          ],
          ["/vyos/lldp/batch", [{ op: "delete_interface", value: "eth1" }]],
          ["/vyos/lldp/batch", [{ op: "delete_lldp" }]],
        ],
      );
    } finally {
      stub.restore();
    }
  });

  it("throws a plain ApiError with the device error on a refused commit", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(lldpService.setService(true), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      stub.restore();
    }
  });
});
