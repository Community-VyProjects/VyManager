import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DHCPServerService,
  type DHCPRange,
  type DHCPSharedNetwork,
  type DHCPStaticMapping,
} from "@/lib/api/dhcp-server";
import type { VyOSResponse } from "@/lib/types/api";
import { caughtMessage, throwIfFailed } from "@/lib/api-error";
import {
  emptyMappingDraft,
  emptyRangeDraft,
  mappingDraftFrom,
  nextRangeId,
  rangeDraftFrom,
  submitMappingCreate,
  submitMappingUpdate,
  submitRangeCreate,
  submitRangeUpdate,
  type MappingRules,
  validateMappingCreate,
  validateMappingShared,
  validateRangeCreate,
  validateRangeShared,
} from "./dhcp-form";

const ok: VyOSResponse = { success: true };

class RecordingDhcpService extends DHCPServerService {
  batches: {
    network: string;
    subnet?: string;
    operations: { op: string; value?: string }[];
  }[] = [];
  createdRanges: {
    network: string;
    subnet: string;
    rangeId: string;
    start: string;
    stop: string;
  }[] = [];
  deletedRanges: { network: string; subnet: string; rangeId: string }[] = [];
  createdMappings: {
    network: string;
    subnet: string;
    name: string;
    ip: string;
    mac: string;
    description?: string;
    duid?: string;
  }[] = [];
  updatedMappings: {
    network: string;
    subnet: string;
    name: string;
    config: Record<string, unknown>;
  }[] = [];

  failure: VyOSResponse | null = null;

  async createRange(
    network_name: string,
    subnet: string,
    range_id: string,
    start: string,
    stop: string,
  ): Promise<VyOSResponse> {
    this.createdRanges.push({
      network: network_name,
      subnet,
      rangeId: range_id,
      start,
      stop,
    });
    return throwIfFailed(this.failure ?? ok);
  }

  async batchConfigure(config: {
    network_name: string;
    subnet?: string;
    operations: { op: string; value?: string }[];
  }): Promise<VyOSResponse> {
    this.batches.push({
      network: config.network_name,
      subnet: config.subnet,
      operations: config.operations,
    });
    return throwIfFailed(this.failure ?? ok);
  }

  async deleteRange(
    network_name: string,
    subnet: string,
    range_id: string,
  ): Promise<VyOSResponse> {
    this.deletedRanges.push({
      network: network_name,
      subnet,
      rangeId: range_id,
    });
    return ok;
  }

  async createStaticMapping(
    network_name: string,
    subnet: string,
    mapping_name: string,
    ip_address: string,
    mac_address: string,
    description?: string,
    duid?: string,
  ): Promise<VyOSResponse> {
    this.createdMappings.push({
      network: network_name,
      subnet,
      name: mapping_name,
      ip: ip_address,
      mac: mac_address,
      description,
      duid,
    });
    return ok;
  }

  async updateStaticMapping(
    network_name: string,
    subnet: string,
    mapping_name: string,
    config: Record<string, unknown>,
  ): Promise<VyOSResponse> {
    this.updatedMappings.push({
      network: network_name,
      subnet,
      name: mapping_name,
      config,
    });
    return ok;
  }
}

const storedRange: DHCPRange = {
  range_id: "2",
  start: "192.168.1.100",
  stop: "192.168.1.200",
};

const network: DHCPSharedNetwork = {
  name: "LAN",
  authoritative: false,
  name_servers: [],
  domain_search: [],
  ping_check: false,
  subnets: [
    {
      subnet: "192.168.1.0/24",
      name_servers: [],
      domain_search: [],
      ranges: [storedRange],
      excludes: [],
      static_mappings: [],
      ping_check: false,
      enable_failover: false,
      time_servers: [],
      ntp_servers: [],
      wins_servers: [],
    },
  ],
};

const storedMapping: DHCPStaticMapping = {
  name: "printer",
  ip_address: "192.168.1.50",
  mac_address: "aa:bb:cc:dd:ee:ff",
  duid: "00:01:02",
  disable: false,
  description: "Office printer",
};

describe("validateRangeCreate", () => {
  it("rejects a missing subnet on create only", () => {
    const draft = emptyRangeDraft();
    draft.startIp = "192.168.1.10";
    draft.stopIp = "192.168.1.20";
    assert.equal(validateRangeCreate(draft, network), "validation.selectSubnet");
    assert.equal(validateRangeCreate({ ...draft, subnet: "192.168.1.0/24" }, network), null);
  });

  it("requires start and stop on both modes", () => {
    const draft = emptyRangeDraft();
    draft.subnet = "192.168.1.0/24";
    assert.equal(validateRangeCreate(draft, network), "validation.startIpRequired");
    assert.equal(validateRangeShared(draft, network), "validation.startIpRequired");
  });

  it("names the octets only for an octet above 255; a leading zero is invalid", () => {
    const draft = { subnet: "10.0.0.0/24", startIp: "10.0.0.300", stopIp: "10.0.0.20" };
    assert.equal(validateRangeShared(draft, network), "validation.startIpOctets");
    assert.equal(validateRangeShared({ ...draft, startIp: "010.0.0.1" }, network), "validation.startIpInvalid");
    assert.equal(validateRangeShared({ ...draft, startIp: "10.0.0.1", stopIp: "10.0.0.256" }, network), "validation.stopIpOctets");
    assert.equal(validateRangeShared({ ...draft, startIp: "10.0.0.1", stopIp: "10.0.0.020" }, network), "validation.stopIpInvalid");
    assert.equal(validateRangeShared({ ...draft, startIp: " 10.0.0.1 ", stopIp: "10.0.0.20" }, network), null);
  });
});

describe("a range beside the others of its subnet", () => {
  const range = (startIp: string, stopIp: string) => ({ subnet: "192.168.1.0/24", startIp, stopIp });
  const key = (startIp: string, stopIp: string, id?: string) => {
    const found = validateRangeShared(range(startIp, stopIp), network, id);
    return found && (typeof found === "string" ? found : found.problem.replace("subnetForm.errors.", ""));
  };

  it("lies in the subnet, start first", () => {
    assert.equal(key("192.168.1.10", "192.168.1.10"), null);
    assert.equal(key("192.168.1.20", "192.168.1.10"), "rangeInvalid");
    assert.equal(key("192.168.2.10", "192.168.2.20"), "rangeInvalid");
  });

  it("overlaps none of them, itself aside (stored: 100 to 200)", () => {
    for (const [start, stop] of [["90", "100"], ["200", "210"], ["120", "130"], ["50", "250"]]) {
      assert.equal(key(`192.168.1.${start}`, `192.168.1.${stop}`), "rangeOverlap");
      assert.equal(key(`192.168.1.${start}`, `192.168.1.${stop}`, "2"), null);
    }
    assert.equal(key("192.168.1.90", "192.168.1.99"), null);
    assert.equal(key("192.168.1.201", "192.168.1.210"), null);
  });
});

describe("nextRangeId", () => {
  it("picks the lowest unused numeric id", () => {
    assert.equal(nextRangeId(network, "192.168.1.0/24"), "0");
  });

  it("skips a range with a name and starts at 0 for an unknown subnet", () => {
    const ranges = ["0", "1a", "LAN", "2"].map((range_id) => ({ range_id, start: "", stop: "" }));
    const named = { ...network, subnets: [{ ...network.subnets[0], ranges }] };
    assert.equal(nextRangeId(named, network.subnets[0].subnet), "1");
    assert.equal(nextRangeId(named, "203.0.113.0/24"), "0");
  });
});

describe("range create", () => {
  it("emits only the filled start and stop under the chosen subnet", async () => {
    const service = new RecordingDhcpService();
    const draft = emptyRangeDraft();
    draft.subnet = "192.168.1.0/24";
    draft.startIp = "192.168.1.10";
    draft.stopIp = "192.168.1.20";
    await submitRangeCreate("LAN", draft, "0", service);
    assert.deepEqual(service.createdRanges, [
      {
        network: "LAN",
        subnet: "192.168.1.0/24",
        rangeId: "0",
        start: "192.168.1.10",
        stop: "192.168.1.20",
      },
    ]);
    assert.equal(service.deletedRanges.length, 0);
  });

  it("rejects a failed commit with the device text so the modal stays open", async () => {
    const service = new RecordingDhcpService();
    service.failure = { success: false, error: "commit failed" };
    const draft = emptyRangeDraft();
    draft.subnet = "192.168.1.0/24";
    draft.startIp = "192.168.1.10";
    draft.stopIp = "192.168.1.20";
    const shows = (err: unknown) => caughtMessage(err, "Failed to save range") === "commit failed";
    await assert.rejects(
      submitRangeCreate("LAN", draft, "0", service, [{ op: "set_range_catalog", value: "0|bootfile-size|4" }]),
      shows,
    );
    await assert.rejects(
      submitRangeUpdate(
        "LAN",
        { subnet: "192.168.1.0/24", range: storedRange },
        rangeDraftFrom("192.168.1.0/24", storedRange),
        service,
        [{ op: "set_range_catalog", value: "2|bootfile-size|4" }],
      ),
      shows,
    );
  });
});

describe("range update", () => {
  it("sends nothing when the operator changed nothing", async () => {
    const service = new RecordingDhcpService();
    const result = await submitRangeUpdate(
      "LAN",
      { subnet: "192.168.1.0/24", range: storedRange },
      rangeDraftFrom("192.168.1.0/24", storedRange),
      service,
    );
    assert.equal(result, null);
    assert.equal(service.deletedRanges.length, 0);
    assert.equal(service.createdRanges.length, 0);
  });

  it("rewrites only the changed address and keeps the range", async () => {
    const service = new RecordingDhcpService();
    const draft = rangeDraftFrom("192.168.1.0/24", storedRange);
    draft.startIp = "192.168.1.110";
    await submitRangeUpdate(
      "LAN",
      { subnet: "192.168.1.0/24", range: storedRange },
      draft,
      service,
    );
    assert.deepEqual(service.batches, [
      {
        network: "LAN",
        subnet: "192.168.1.0/24",
        operations: [{ op: "set_subnet_range_start", value: "2|192.168.1.110" }],
      },
    ]);
    assert.equal(service.deletedRanges.length, 0);
    assert.equal(service.createdRanges.length, 0);
  });

  it("writes the stored range id and subnet when the draft identity was altered", async () => {
    const service = new RecordingDhcpService();
    const draft = rangeDraftFrom("192.168.1.0/24", storedRange);
    draft.subnet = "10.0.0.0/24";
    draft.startIp = "192.168.1.111";
    await submitRangeUpdate(
      "LAN",
      { subnet: "192.168.1.0/24", range: storedRange },
      draft,
      service,
    );
    assert.equal(service.batches[0].subnet, "192.168.1.0/24");
    assert.equal(service.batches[0].operations[0].value, `${storedRange.range_id}|192.168.1.111`);
  });

  it("puts a catalog change in the same batch when start and stop are unchanged", async () => {
    const service = new RecordingDhcpService();
    const result = await submitRangeUpdate(
      "LAN",
      { subnet: "192.168.1.0/24", range: storedRange },
      rangeDraftFrom("192.168.1.0/24", storedRange),
      service,
      [{ op: "set_range_catalog", value: "2|bootfile-size|4" }],
    );
    assert.equal(result?.success, true);
    assert.equal(service.deletedRanges.length, 0);
    assert.equal(service.createdRanges.length, 0);
    assert.deepEqual(service.batches, [
      {
        network: "LAN",
        subnet: "192.168.1.0/24",
        operations: [{ op: "set_range_catalog", value: "2|bootfile-size|4" }],
      },
    ]);
  });

  it("puts the address and catalog changes in one batch", async () => {
    const service = new RecordingDhcpService();
    const draft = rangeDraftFrom("192.168.1.0/24", storedRange);
    draft.startIp = "192.168.1.110";
    await submitRangeUpdate(
      "LAN",
      { subnet: "192.168.1.0/24", range: storedRange },
      draft,
      service,
      [{ op: "set_range_catalog", value: "2|bootfile-size|4" }],
    );
    assert.equal(service.deletedRanges.length, 0);
    assert.equal(service.createdRanges.length, 0);
    assert.deepEqual(service.batches[0].operations.map((op) => op.op), [
      "set_subnet_range_start",
      "set_range_catalog",
    ]);
  });
});

const RULES: MappingRules = { duid: true, namePattern: "[A-Za-z0-9][-.A-Za-z0-9]*" };
const NO_DUID: MappingRules = { duid: false, namePattern: "[-_a-zA-Z0-9.]+" };

describe("validateMappingCreate", () => {
  it("checks the name with the version's syntax", () => {
    const draft = { ...emptyMappingDraft(), subnet: "192.168.1.0/24", ipAddress: "192.168.1.50", macAddress: "AA:BB:CC:DD:EE:FF" };
    const named = (name: string, rules: MappingRules) => validateMappingCreate({ ...draft, name }, network, rules);
    assert.equal(named("pc.lan", RULES), null);
    assert.equal(named("pc.lan", NO_DUID), null);
    assert.equal(named("my_pc", NO_DUID), null);
    for (const name of ["my_pc", "-pc", "a b"]) assert.equal(named(name, RULES), "validation.mappingNameInvalid");
  });

  it("rejects a missing name on create only", () => {
    const draft = emptyMappingDraft();
    draft.subnet = "192.168.1.0/24";
    draft.ipAddress = "192.168.1.50";
    draft.macAddress = "AA:BB:CC:DD:EE:FF";
    assert.equal(validateMappingCreate(draft, network, NO_DUID), "validation.mappingNameRequired");
    assert.equal(validateMappingShared(draft, network, NO_DUID), null);
  });

  it("requires an IP on create only", () => {
    const draft = emptyMappingDraft();
    draft.subnet = "192.168.1.0/24";
    draft.name = "printer";
    draft.macAddress = "AA:BB:CC:DD:EE:FF";
    assert.equal(validateMappingCreate(draft, network, NO_DUID), "validation.ipRequired");
    assert.equal(validateMappingShared(draft, network, NO_DUID), null);
  });

  it("names the octets only for an octet above 255; a leading zero is invalid", () => {
    const draft = { ...emptyMappingDraft(), subnet: "192.168.1.0/24", name: "printer", macAddress: "AA:BB:CC:DD:EE:FF" };
    assert.equal(validateMappingShared({ ...draft, ipAddress: "192.168.1.256" }, network, NO_DUID), "validation.ipOctets");
    assert.equal(validateMappingShared({ ...draft, ipAddress: "010.0.0.1" }, network, NO_DUID), "validation.ipInvalid");
    assert.equal(validateMappingShared({ ...draft, ipAddress: "192.168.1.050" }, network, NO_DUID), "validation.ipInvalid");
    assert.equal(validateMappingShared({ ...draft, ipAddress: "192.168.1.50" }, network, NO_DUID), null);
  });

  it("takes a description of one line without quotes, up to 255 UTF-8 bytes after trimming", () => {
    const draft = { ...emptyMappingDraft(), subnet: "192.168.1.0/24", name: "printer", ipAddress: "192.168.1.50", macAddress: "AA:BB:CC:DD:EE:FF" };
    for (const check of [validateMappingShared, validateMappingCreate].map((f) => (d: typeof draft) => f(d, network, NO_DUID))) {
      assert.equal(check({ ...draft, description: ` ${"中".repeat(85)} ` }), null);
      assert.deepEqual(check({ ...draft, description: "中".repeat(86) }), { problem: "descriptionTooLong", params: { max: 255 } });
      assert.deepEqual(check({ ...draft, description: "it's" }), { problem: "descriptionQuote", params: { character: "'" } });
      assert.deepEqual(check({ ...draft, description: "a\nb" }), { problem: "descriptionMultiline", params: {} });
    }
  });

  it("wants one identifier for an address and never two, on create and edit", () => {
    const mac = "AA:BB:CC:DD:EE:FF";
    const draft = { ...emptyMappingDraft(), subnet: "192.168.1.0/24", name: "printer", ipAddress: "192.168.1.50" };
    for (const check of [validateMappingShared, validateMappingCreate]) {
      assert.equal(check(draft, network, RULES), "validation.macOrDuidRequired");
      assert.equal(check(draft, network, NO_DUID), "validation.macRequired");
      assert.equal(check({ ...draft, duid: "00:01" }, network, RULES), null);
      assert.equal(check({ ...draft, macAddress: mac }, network, RULES), null);
      assert.equal(check({ ...draft, macAddress: mac, duid: "00:01" }, network, RULES), "validation.macAndDuid");
    }
    // A stored mapping without an address commits with one identifier or none.
    assert.equal(validateMappingShared({ ...draft, ipAddress: "" }, network, RULES), null);
    assert.equal(validateMappingShared({ ...draft, ipAddress: "", macAddress: mac, duid: "00:01" }, network, RULES), "validation.macAndDuid");
  });

  it("shares no value with another enabled mapping of the subnet", () => {
    const other: DHCPStaticMapping = { name: "nas", ip_address: "192.168.1.60", mac_address: "aa:bb:cc:00:00:01", disable: false };
    const twin: DHCPStaticMapping = { name: "cam", ip_address: "192.168.1.61", duid: "00:01:aa", disable: false };
    const holding = (...static_mappings: DHCPStaticMapping[]) => ({ ...network, subnets: [{ ...network.subnets[0], static_mappings }] });
    const net = holding(other, twin);
    const draft = { ...emptyMappingDraft(), subnet: "192.168.1.0/24", name: "new", ipAddress: "192.168.1.70", macAddress: "aa:bb:cc:00:00:02" };
    const byDuid = { ...draft, macAddress: "", duid: "00:01:AA" };
    assert.equal(validateMappingCreate(draft, net, RULES), null);
    assert.equal(validateMappingCreate({ ...draft, name: " nas " }, net, RULES), "validation.mappingNameTaken");
    for (const check of [validateMappingCreate, validateMappingShared]) {
      assert.equal(check({ ...draft, ipAddress: "192.168.2.70" }, net, RULES), "validation.ipOutside");
      assert.equal(check({ ...draft, ipAddress: "192.168.1.60" }, net, RULES), "validation.ipTaken");
      assert.equal(check({ ...draft, macAddress: "AA:BB:CC:00:00:01" }, net, RULES), "validation.macTaken");
      assert.equal(check(byDuid, net, RULES), "validation.duidTaken");
      assert.equal(check({ ...byDuid, duid: "zz" }, net, RULES), "validation.duidInvalid");
      assert.equal(check({ ...draft, ipAddress: "192.168.1.60" }, holding({ ...other, disable: true }), RULES), null);
    }
    // An edit is not compared with itself, and a disabled mapping with none.
    const same = { ...draft, name: "nas", ipAddress: "192.168.1.60", macAddress: "aa:bb:cc:00:00:01" };
    assert.equal(validateMappingShared(same, net, RULES, "nas"), null);
    assert.equal(validateMappingShared({ ...same, name: "x", disabled: true }, net, RULES, "x"), null);
  });

  it("takes a colon-separated MAC only (the lab mac-address leaf)", () => {
    const draft = { ...emptyMappingDraft(), subnet: "192.168.1.0/24", name: "printer", ipAddress: "192.168.1.50" };
    assert.equal(validateMappingShared({ ...draft, macAddress: "00-11-22-33-44-55" }, network, NO_DUID), "validation.macInvalid");
    assert.equal(validateMappingShared({ ...draft, macAddress: "0011.2233.4455" }, network, NO_DUID), "validation.macInvalid");
    assert.equal(validateMappingShared({ ...draft, macAddress: " 00:11:22:33:44:55 " }, network, NO_DUID), null);
  });
});

describe("mapping create", () => {
  it("emits only the fields the operator filled in", async () => {
    const service = new RecordingDhcpService();
    const draft = emptyMappingDraft();
    draft.subnet = "192.168.1.0/24";
    draft.name = "printer";
    draft.ipAddress = "192.168.1.50";
    draft.macAddress = "AA:BB:CC:DD:EE:FF";
    draft.disabled = true;
    await submitMappingCreate("LAN", draft, service);
    assert.equal(service.createdMappings.length, 1);
    assert.deepEqual(service.createdMappings[0], {
      network: "LAN",
      subnet: "192.168.1.0/24",
      name: "printer",
      ip: "192.168.1.50",
      mac: "AA:BB:CC:DD:EE:FF",
      description: undefined,
      duid: undefined,
    });
  });
});

describe("mapping update", () => {
  const stored = {
    network: "LAN",
    subnet: "192.168.1.0/24",
    mapping: storedMapping,
  };

  it("sends nothing when the operator changed nothing", async () => {
    const service = new RecordingDhcpService();
    const result = await submitMappingUpdate(
      stored,
      mappingDraftFrom(stored.subnet, stored.mapping),
      service,
    );
    assert.equal(result, null);
    assert.equal(service.updatedMappings.length, 0);
  });

  it("deletes a cleared description", async () => {
    const service = new RecordingDhcpService();
    const draft = mappingDraftFrom(stored.subnet, stored.mapping);
    draft.description = "";
    await submitMappingUpdate(stored, draft, service);
    assert.deepEqual(service.updatedMappings[0].config, {
      delete_description: true,
    });
  });

  it("does not emit a delete for an already-empty description", async () => {
    const service = new RecordingDhcpService();
    const current = {
      ...stored,
      mapping: { ...stored.mapping, description: undefined },
    };
    const result = await submitMappingUpdate(
      current,
      mappingDraftFrom(current.subnet, current.mapping),
      service,
    );
    assert.equal(result, null);
    assert.equal(service.updatedMappings.length, 0);
  });

  it("writes the stored name when the draft name was altered", async () => {
    const service = new RecordingDhcpService();
    const draft = mappingDraftFrom(stored.subnet, stored.mapping);
    draft.name = "tampered";
    draft.ipAddress = "192.168.1.51";
    await submitMappingUpdate(stored, draft, service);
    assert.equal(service.updatedMappings.length, 1);
    assert.equal(service.updatedMappings[0].name, storedMapping.name);
    assert.equal(service.updatedMappings[0].subnet, stored.subnet);
    assert.deepEqual(service.updatedMappings[0].config, {
      ip_address: "192.168.1.51",
    });
  });

  it("sends disable only when the operator toggles it", async () => {
    const service = new RecordingDhcpService();
    const draft = mappingDraftFrom(stored.subnet, stored.mapping);
    draft.disabled = true;
    await submitMappingUpdate(stored, draft, service);
    assert.deepEqual(service.updatedMappings[0].config, { disable: true });
  });
});
