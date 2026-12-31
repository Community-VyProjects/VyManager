import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DHCPServerService,
  type DHCPBatchOperation,
  type DHCPConfigResponse,
  type DHCPServerRanges,
  type DHCPSubnet,
} from "@/lib/api/dhcp-server";
import type { VyOSResponse } from "@/lib/types/api";
import {
  buildServerCreate,
  buildServerUpdate,
  emptyServerDraft,
  isIPInSubnet,
  nextSubnetId,
  serverDraftFrom,
  submitServerCreate,
  submitServerUpdate,
  serverClash,
  validateServerCreate,
  validateServerShared,
  type ServerDraft,
  type ServerFieldSupport,
} from "./dhcp-server-form";

/** As the backend serves them on 1.4. */
const RANGES_1_4: DHCPServerRanges = {
  lease: { min: 0, max: 4294967295 },
  client_prefix_length: { min: 0, max: 32 },
};
/** 1.5 adds the bounds of its own leaves. */
const RANGES = {
  ...RANGES_1_4,
  subnet_id: { min: 1, max: 4294967294 },
  ddns_ttl_percent: { min: 1, max: 100 },
  ddns_dns_server_id: { min: 1, max: 999999 },
  ddns_dns_server_port: { min: 1, max: 65535 },
} satisfies DHCPServerRanges;

const ok: VyOSResponse = { success: true };

const allOn: ServerFieldSupport = {
  hasSubnetId: true,
  pingCheck: true,
  enableFailover: true,
  bootfileName: true,
  bootfileServer: true,
  tftpServerName: true,
  timeServers: true,
  ntpServers: true,
  winsServers: true,
  timeOffset: true,
  clientPrefixLength: true,
  wpadUrl: true,
  subnetDisable: true,
};

const allOff: ServerFieldSupport = {
  hasSubnetId: false,
  pingCheck: false,
  enableFailover: false,
  bootfileName: false,
  bootfileServer: false,
  tftpServerName: false,
  timeServers: false,
  ntpServers: false,
  winsServers: false,
  timeOffset: false,
  clientPrefixLength: false,
  wpadUrl: false,
  subnetDisable: false,
};

function subnet(overrides: Partial<DHCPSubnet> = {}): DHCPSubnet {
  return {
    subnet: "192.168.1.0/24",
    name_servers: ["8.8.8.8"],
    domain_name: "lan.example",
    domain_search: [],
    lease: "86400",
    default_router: "192.168.1.1",
    ranges: [{ range_id: "0", start: "192.168.1.100", stop: "192.168.1.200" }],
    excludes: [],
    static_mappings: [],
    ping_check: false,
    enable_failover: false,
    time_servers: [],
    ntp_servers: [],
    wins_servers: [],
    bootfile_name: "pxelinux.0",
    ...overrides,
  };
}

function configFor(record: DHCPSubnet, network = "LAN"): DHCPConfigResponse {
  return {
    shared_networks: [
      {
        name: network,
        authoritative: false,
        name_servers: [],
        domain_search: [],
        ping_check: false,
        subnets: [record],
      },
    ],
    ddns: { present: false, tsig_keys: [], forward_domains: [], reverse_domains: [] },
    global_config: {
      listen_addresses: [],
      listen_interfaces: [],
      hostfile_update: false,
      host_decl_name: false,
    },
    total_subnets: 1,
    total_static_mappings: 0,
  };
}

class RecordingDhcpService extends DHCPServerService {
  calls: { network_name: string; subnet?: string; operations: DHCPBatchOperation[] }[] = [];
  seen: DHCPConfigResponse;

  constructor(seen: DHCPConfigResponse) {
    super();
    this.seen = seen;
  }

  async getConfig(): Promise<DHCPConfigResponse> {
    return this.seen;
  }

  async batchConfigure(request: {
    network_name: string;
    subnet?: string;
    operations: DHCPBatchOperation[];
  }): Promise<VyOSResponse> {
    this.calls.push(request);
    return ok;
  }
}

function filledCreate(overrides: Partial<ServerDraft> = {}): ServerDraft {
  return {
    ...emptyServerDraft(),
    mode: "new",
    networkName: "LAN",
    subnet: "192.168.1.0/24",
    defaultRouter: "192.168.1.1",
    domainName: "lan.example",
    lease: "86400",
    nameServers: ["8.8.8.8"],
    ranges: [{ range_id: "0", start: "192.168.1.100", stop: "192.168.1.200" }],
    ...overrides,
  };
}

describe("dhcp server form", () => {
  it("asks for the gateway, name server, domain name and lease on create, and clears them on edit", () => {
    const blank = { defaultRouter: "", nameServers: [""], domainName: " ", lease: "" };
    const keys = {
      defaultRouter: "defaultRouterRequired", nameServers: "nameServerRequired", domainName: "domainNameRequired", lease: "leaseRequired",
    };
    for (const [field, key] of Object.entries(keys)) {
      const create = filledCreate({ [field]: blank[field as keyof typeof blank] });
      assert.equal(validateServerCreate(create, RANGES)?.problem, `subnetForm.errors.${key}`);
    }
    assert.equal(validateServerCreate(filledCreate({ networkName: "" }), RANGES)?.problem, "subnetForm.errors.networkNameRequired");

    const stored = subnet();
    const draft = { ...serverDraftFrom("LAN", stored), ...blank };
    assert.equal(validateServerShared(draft, stored, RANGES), null);
    assert.deepEqual(buildServerUpdate({ network: "LAN", subnet: stored }, draft, allOff, []), {
      network_name: "LAN", subnet: stored.subnet,
      delete_default_router: true, delete_domain_name: true, delete_lease: true, name_servers: [],
    });
    const bare = subnet({ default_router: undefined, domain_name: undefined, lease: undefined, name_servers: [] });
    assert.equal(validateServerShared(serverDraftFrom("LAN", bare), bare, RANGES), null);
    assert.equal(buildServerUpdate({ network: "LAN", subnet: bare }, serverDraftFrom("LAN", bare), allOff, []), null);
  });

  it("refuses a range with one address instead of dropping it", () => {
    const first = { range_id: "0", start: "192.168.1.100", stop: "192.168.1.200" };
    const stored = subnet({ ranges: [first, { range_id: "1", start: "192.168.1.10", stop: "192.168.1.20" }] });
    const edit = (start: string, stop: string, range_id = "1") =>
      validateServerShared({ ...serverDraftFrom("LAN", stored), ranges: [first, { range_id, start, stop }] }, stored, RANGES);
    assert.deepEqual(edit("192.168.1.10", ""), { problem: "subnetForm.errors.rangeInvalid", params: { start: "192.168.1.10", stop: "" } });
    assert.equal(edit("", "192.168.1.20")?.problem, "subnetForm.errors.rangeInvalid");
    // A stored range is not removed by blanking it; a new row left blank is nothing.
    assert.equal(edit("", "")?.problem, "subnetForm.errors.rangeInvalid");
    assert.equal(edit("", "", "2"), null);
    const create = filledCreate({ ranges: [first, { range_id: "1", start: "192.168.1.10", stop: "" }] });
    assert.equal(validateServerCreate(create, RANGES)?.problem, "subnetForm.errors.rangeInvalid");
  });

  it("checks the network name and the boot and time fields as the lab leaves do, on create and edit", () => {
    for (const networkName of ["my lan", "é", ".lan"]) {
      assert.equal(validateServerCreate(filledCreate({ networkName }), RANGES)?.problem, "subnetForm.errors.networkNameInvalid");
    }
    const stored = subnet();
    const cases: [keyof ServerDraft, string, string, string][] = [
      ["bootfileName", "bootfile-name", "pxe/a b.0", "a'b"],
      ["bootfileServer", "bootfile-server", "boot.lan", "a b"],
      ["tftpServerName", "tftp-server-name", "192.168.1.5", "2001:db8::1"],
      ["timeOffset", "time-offset", "-18000", "abc"],
      ["wpadUrl", "wpad-url", "http://a/b c", "http://a/'b"],
    ];
    for (const [field, token, good, bad] of cases) {
      const found = (value: string) => [
        validateServerCreate(filledCreate({ [field]: value }), RANGES),
        validateServerShared({ ...serverDraftFrom("LAN", stored), [field]: value }, stored, RANGES),
      ];
      const problem = { problem: "catalog.valueInvalid", params: { value: bad }, token };
      for (const value of [good, ""]) assert.deepEqual(found(value), [null, null], `${field} ${value}`);
      assert.deepEqual(found(bad), [problem, problem], field);
    }
  });

  it("removes a stored range that has only one address", () => {
    const first = { range_id: "0", start: "192.168.1.100", stop: "192.168.1.200" };
    // The API sends null for the unset one.
    const half = JSON.parse('{"range_id": "1", "start": "192.168.1.10", "stop": null}');
    const stored = subnet({ ranges: [first, half] });
    const untouched = serverDraftFrom("LAN", stored);
    assert.deepEqual(untouched.ranges[1], { range_id: "1", start: "192.168.1.10", stop: "" });
    assert.equal(validateServerShared(untouched, stored, RANGES)?.problem, "subnetForm.errors.rangeInvalid");
    const draft = { ...untouched, ranges: [first] };
    assert.equal(validateServerShared(draft, stored, RANGES), null);
    assert.deepEqual(buildServerUpdate({ network: "LAN", subnet: stored }, draft, allOff, []), {
      network_name: "LAN", subnet: stored.subnet, ranges: [first],
    });
  });

  it("wants a range only while the subnet has no static mapping", () => {
    const mapped = subnet({ ranges: [], static_mappings: [{ name: "pc", mac_address: "00:11:22:33:44:55", disable: false }] });
    assert.equal(validateServerShared(serverDraftFrom("LAN", mapped), mapped, RANGES), null);
    const none = subnet({ ranges: [] });
    assert.equal(validateServerShared(serverDraftFrom("LAN", none), none, RANGES)?.problem, "subnetForm.errors.rangeRequired");
  });

  it("refuses a new subnet that overlaps a stored one, and a new network of a stored name", () => {
    const config = configFor(subnet());
    const clash = (cidr: string, networkName = "NEW") => serverClash(filledCreate({ subnet: cidr, networkName }), config);
    for (const cidr of ["192.168.1.0/24", "192.168.1.128/25", "192.168.0.0/16", "0.0.0.0/0"]) {
      assert.deepEqual(clash(cidr), { problem: "subnetForm.errors.subnetOverlap", params: { subnet: "192.168.1.0/24", network: "LAN" } }, cidr);
    }
    assert.equal(clash("192.168.2.0/24"), null);
    assert.deepEqual(clash("192.168.2.0/24", " LAN "), { problem: "subnetForm.errors.networkNameTaken", params: { network: "LAN" } });
    const added = filledCreate({ mode: "existing", networkName: "", selectedNetwork: "LAN", subnet: "192.168.2.0/24" });
    assert.equal(serverClash(added, config), null);
  });

  it("refuses a subnet with host bits and leading-zero addresses (lab ipv4-prefix / ipv4-address)", () => {
    assert.equal(validateServerCreate(filledCreate({ subnet: "10.0.0.1/24" }), RANGES)?.problem, "subnetForm.errors.subnetInvalid");
    assert.equal(validateServerCreate(filledCreate({ subnet: "192.168.001.0/24" }), RANGES)?.problem, "subnetForm.errors.subnetInvalid");
    assert.equal(
      validateServerCreate(filledCreate({ defaultRouter: "192.168.1.01" }), RANGES)?.problem,
      "subnetForm.errors.defaultRouterInvalid",
    );
    assert.deepEqual(validateServerCreate(filledCreate({ nameServers: ["008.8.8.8"] }), RANGES), { problem: "catalog.valueInvalid", params: { value: "008.8.8.8" }, token: "name-server" });
    assert.deepEqual(
      validateServerCreate(filledCreate({ ranges: [{ range_id: "0", start: "192.168.1.099", stop: "192.168.1.200" }] }), RANGES),
      { problem: "subnetForm.errors.rangeInvalid", params: { start: "192.168.1.099", stop: "192.168.1.200" } },
    );
    assert.deepEqual(
      validateServerCreate(filledCreate({ ranges: [{ range_id: "0", start: "192.168.1.100", stop: "192.168.1.020" }] }), RANGES),
      { problem: "subnetForm.errors.rangeInvalid", params: { start: "192.168.1.100", stop: "192.168.1.020" } },
    );
    const two = (start: string, stop: string) =>
      filledCreate({ ranges: [{ range_id: "0", start: "192.168.1.100", stop: "192.168.1.200" }, { range_id: "1", start, stop }] });
    assert.deepEqual(validateServerCreate(two("192.168.1.50", "192.168.1.250"), RANGES), { problem: "subnetForm.errors.rangeOverlap", params: { start: "192.168.1.50", stop: "192.168.1.250" } });
    assert.equal(validateServerCreate(two("192.168.1.201", "192.168.1.250"), RANGES), null);
    assert.equal(validateServerCreate(filledCreate(), RANGES), null);
    assert.equal(validateServerCreate(filledCreate(), RANGES_1_4), null);
  });

  it("takes a description of one line without quotes, up to 255 UTF-8 bytes after trimming", () => {
    const stored = subnet();
    const checks = [
      (description: string) => validateServerCreate(filledCreate({ description }), RANGES),
      (description: string) => validateServerShared({ ...serverDraftFrom("LAN", stored), description }, stored, RANGES),
    ];
    for (const described of checks) {
      assert.equal(described(` ${"中".repeat(85)} `), null);
      assert.deepEqual(described("中".repeat(86)), { problem: "descriptionTooLong", params: { max: 255 } });
      assert.deepEqual(described("it's"), { problem: "descriptionQuote", params: { character: "'" } });
      assert.deepEqual(described("a\nb"), { problem: "descriptionMultiline", params: {} });
    }
  });

  it("create emits only the fields the operator filled in", async () => {
    const service = new RecordingDhcpService(configFor(subnet()));
    const draft = filledCreate({
      excludes: ["192.168.1.50"],
      bootfileName: "pxelinux.0",
      pingCheck: false,
      timeServers: ["10.0.0.1"],
    });
    await submitServerCreate(draft, { ...allOn, timeServers: false }, 3, [], service);
    assert.deepEqual(service.calls, [
      {
        network_name: "LAN",
        subnet: "192.168.1.0/24",
        operations: [
          { op: "set_shared_network" },
          { op: "set_subnet" },
          { op: "set_subnet_subnet_id", value: "3" },
          { op: "set_subnet_default_router", value: "192.168.1.1" },
          { op: "set_subnet_name_server", value: "8.8.8.8" },
          { op: "set_subnet_domain_name", value: "lan.example" },
          { op: "set_subnet_lease", value: "86400" },
          { op: "set_subnet_range", value: "0" },
          { op: "set_subnet_range_start", value: "0|192.168.1.100" },
          { op: "set_subnet_range_stop", value: "0|192.168.1.200" },
          { op: "set_subnet_exclude", value: "192.168.1.50" },
          { op: "set_subnet_bootfile_name", value: "pxelinux.0" },
        ],
      },
    ]);
  });

  it("does not emit an unsupported leaf the draft still holds", () => {
    const config = buildServerCreate(
      filledCreate({ bootfileName: "pxelinux.0", pingCheck: true }),
      allOff,
      9,
      [],
    );
    assert.equal(config.bootfile_name, undefined);
    assert.equal(config.ping_check, undefined);
    assert.equal(config.subnet_id, undefined);
  });

  it("sends nothing when the edit draft matches the stored subnet", async () => {
    const stored = subnet();
    const service = new RecordingDhcpService(configFor(stored));
    const result = await submitServerUpdate(
      { network: "LAN", subnet: stored },
      serverDraftFrom("LAN", stored),
      allOn,
      [],
      service,
    );
    assert.equal(result, null);
    assert.deepEqual(service.calls, []);
  });

  it("emits a delete for a cleared bootfile and nothing for one that was already empty", async () => {
    const stored = subnet({ bootfile_name: "pxelinux.0" });
    const cleared = new RecordingDhcpService(configFor(stored));
    const draft = serverDraftFrom("LAN", stored);
    draft.bootfileName = "";
    await submitServerUpdate({ network: "LAN", subnet: stored }, draft, allOn, [], cleared);
    assert.deepEqual(cleared.calls[0].operations, [{ op: "delete_subnet_bootfile_name" }]);

    const emptyStored = subnet({ bootfile_name: undefined });
    const untouched = new RecordingDhcpService(configFor(emptyStored));
    const emptyDraft = serverDraftFrom("LAN", emptyStored);
    emptyDraft.bootfileName = "";
    const result = await submitServerUpdate(
      { network: "LAN", subnet: emptyStored },
      emptyDraft,
      allOn,
      [],
      untouched,
    );
    assert.equal(result, null);
    assert.deepEqual(untouched.calls, []);
  });

  it("creates a static mapping node before its leaves", async () => {
    const service = new RecordingDhcpService(configFor(subnet()));
    await service.createStaticMapping("LAN", "192.168.1.0/24", "printer", "192.168.1.20", "aa:bb:cc:dd:ee:ff");
    assert.deepEqual(service.calls[0].operations.slice(0, 2), [
      { op: "set_static_mapping", value: "printer" },
      { op: "set_static_mapping_ip_address", value: "printer|192.168.1.20" },
    ]);
  });

  it("keeps a range id it still has and deletes only a removed range", async () => {
    const stored = subnet({
      ranges: [
        { range_id: "0", start: "192.168.1.100", stop: "192.168.1.200" },
        { range_id: "1", start: "192.168.1.210", stop: "192.168.1.220" },
      ],
    });
    const service = new RecordingDhcpService(configFor(stored));
    const draft = serverDraftFrom("LAN", stored);
    draft.ranges = [
      { range_id: "0", start: "192.168.1.100", stop: "192.168.1.150" },
      { range_id: "2", start: "192.168.1.230", stop: "192.168.1.240" },
    ];
    await submitServerUpdate({ network: "LAN", subnet: stored }, draft, allOn, [], service);
    assert.deepEqual(service.calls[0].operations, [
      { op: "delete_subnet_range", value: "1" },
      { op: "set_subnet_range_stop", value: "0|192.168.1.150" },
      { op: "set_subnet_range", value: "2" },
      { op: "set_subnet_range_start", value: "2|192.168.1.230" },
      { op: "set_subnet_range_stop", value: "2|192.168.1.240" },
    ]);
  });

  it("replaces a changed name-server list and leaves the other fields alone", async () => {
    const stored = subnet({ name_servers: ["8.8.8.8"] });
    const service = new RecordingDhcpService(configFor(stored));
    const draft = serverDraftFrom("LAN", stored);
    draft.nameServers = ["1.1.1.1"];
    await submitServerUpdate({ network: "LAN", subnet: stored }, draft, allOn, [], service);
    assert.deepEqual(service.calls[0].operations, [
      { op: "delete_subnet_name_server", value: "8.8.8.8" },
      { op: "set_subnet_name_server", value: "1.1.1.1" },
    ]);
  });

  it("writes the stored network and subnet when the draft identity was altered", async () => {
    const stored = subnet();
    const service = new RecordingDhcpService(configFor(stored));
    const draft = serverDraftFrom("LAN", stored);
    draft.networkName = "OTHER";
    draft.selectedNetwork = "OTHER";
    draft.subnet = "10.0.0.0/24";
    draft.defaultRouter = "192.168.1.2";
    await submitServerUpdate({ network: "LAN", subnet: stored }, draft, allOn, [], service);
    assert.equal(service.calls.length, 1);
    assert.equal(service.calls[0].network_name, "LAN");
    assert.equal(service.calls[0].subnet, "192.168.1.0/24");
    assert.deepEqual(service.calls[0].operations, [
      { op: "set_subnet_default_router", value: "192.168.1.2" },
    ]);
  });
});

describe("numeric fields", () => {
  const BAD = ["12abc", "64e", "1e3", "2.5", "-1", "+1"];

  it("follows the served bounds", () => {
    const served = { ...RANGES, lease: { min: 60, max: 120 }, client_prefix_length: { min: 8, max: 30 } };
    assert.deepEqual(validateServerCreate(filledCreate({ lease: "59" }), served), { problem: "rangeError", params: { min: 60, max: 120 }, field: "lease" });
    assert.deepEqual(validateServerCreate(filledCreate({ lease: "60", clientPrefixLength: "32" }), served), { problem: "rangeError", params: { min: 8, max: 30 }, field: "clientPrefixLength" });
  });

  it("refuses a lease that is not a whole number in range, on create and edit", () => {
    const stored = subnet();
    const problem = { problem: "rangeError", params: RANGES.lease, field: "lease" };
    for (const lease of [...BAD, "4294967296"]) {
      assert.deepEqual(validateServerCreate(filledCreate({ lease }), RANGES), problem, lease);
      assert.deepEqual(validateServerShared({ ...serverDraftFrom("LAN", stored), lease }, stored, RANGES), problem, lease);
    }
    for (const lease of ["0", "010", " 60 ", "4294967295"]) {
      assert.equal(validateServerCreate(filledCreate({ lease }), RANGES), null, lease);
    }
    assert.equal(validateServerCreate(filledCreate({ lease: " " }), RANGES)?.problem, "subnetForm.errors.leaseRequired");
  });

  it("refuses a client prefix length that is not a whole number in range", () => {
    for (const clientPrefixLength of [...BAD, "33"]) {
      assert.deepEqual(
        validateServerCreate(filledCreate({ clientPrefixLength }), RANGES),
        { problem: "rangeError", params: RANGES.client_prefix_length, field: "clientPrefixLength" },
        clientPrefixLength,
      );
    }
    for (const clientPrefixLength of ["", "0", "32"]) {
      assert.equal(validateServerCreate(filledCreate({ clientPrefixLength }), RANGES), null, clientPrefixLength);
    }
  });

  it("sends 0 as 0 and 010 as 10", async () => {
    const sent = async (lease: string) => {
      const service = new RecordingDhcpService(configFor(subnet()));
      await submitServerCreate(filledCreate({ lease }), allOn, 1, [], service);
      return service.calls[0].operations.find((op) => op.op === "set_subnet_lease")?.value;
    };
    assert.equal(await sent("0"), "0");
    assert.equal(await sent("010"), "10");
    assert.equal(buildServerCreate(filledCreate({ clientPrefixLength: " 024 " }), allOn, 1, []).client_prefix_length, "24");

    const stored = subnet({ client_prefix_length: "24" });
    const service = new RecordingDhcpService(configFor(stored));
    const draft = { ...serverDraftFrom("LAN", stored), lease: "0", clientPrefixLength: "" };
    await submitServerUpdate({ network: "LAN", subnet: stored }, draft, allOn, [], service);
    assert.deepEqual(service.calls[0].operations, [
      { op: "set_subnet_lease", value: "0" },
      { op: "delete_subnet_client_prefix_length" },
    ]);
  });

  it("reads a padded stored number as the same number", () => {
    const stored = subnet({ lease: "010", client_prefix_length: "024" });
    const draft = { ...serverDraftFrom("LAN", stored), lease: "10", clientPrefixLength: "24" };
    assert.equal(buildServerUpdate({ network: "LAN", subnet: stored }, draft, allOn, []), null);
  });
});

describe("isIPInSubnet", () => {
  it("matches any prefix length, not only /8, /16 and /24", () => {
    assert.equal(isIPInSubnet("10.0.1.200", "10.0.0.0/23"), true);
    assert.equal(isIPInSubnet("10.0.2.1", "10.0.0.0/23"), false);
    assert.equal(isIPInSubnet("192.168.1.14", "192.168.1.0/28"), true);
    assert.equal(isIPInSubnet("192.168.1.16", "192.168.1.0/28"), false);
    assert.equal(isIPInSubnet("172.16.5.5", "0.0.0.0/0"), true);
    assert.equal(isIPInSubnet("not-an-ip", "10.0.0.0/8"), false);
  });
});

describe("nextSubnetId", () => {
  it("returns the lowest id no subnet uses", () => {
    const config = {
      shared_networks: [
        { subnets: [{ subnet_id: 1 }, { subnet_id: 3 }] },
        { subnets: [{ subnet_id: 2 }, {}] },
      ],
    } as unknown as DHCPConfigResponse;
    assert.equal(nextSubnetId(config, RANGES.subnet_id), 4);
  });
});
