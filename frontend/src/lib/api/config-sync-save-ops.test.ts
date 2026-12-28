import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  configSyncDeleteOps,
  configSyncOps,
  configSyncProblem,
  configSyncRanges,
  draftFromConfig,
  normalizeDraft,
  withSectionChild,
  withWholeSection,
  type ConfigSyncDraft,
} from "./config-sync-save-ops";
import { configSyncService, type BatchOperation, type ConfigSyncConfig } from "./config-sync";
import { apiClient } from "./client";

const RANGES = { port: { min: 1, max: 65535 }, timeout: { min: 1, max: 3600 } };

const EMPTY: ConfigSyncConfig = {
  configured: false,
  mode: null,
  secondary: { address: null, key: null, port: null, timeout: null },
  sections: {},
};

const STORED: ConfigSyncConfig = {
  configured: true,
  mode: "set",
  secondary: { address: "192.0.2.1", key: "***", port: 8443, timeout: 5 },
  sections: {
    firewall: [],
    interfaces: ["bonding", "ethernet"],
    protocols: [],
    system: ["login"],
  },
};

function draft(patch: Partial<ConfigSyncDraft> = {}): ConfigSyncDraft {
  return { ...draftFromConfig(STORED), ...patch };
}

function sections(patch: Record<string, string[] | undefined>): Record<string, string[]> {
  const result = { ...draftFromConfig(STORED).sections };
  for (const [name, children] of Object.entries(patch)) {
    if (children === undefined) delete result[name];
    else result[name] = children;
  }
  return result;
}

describe("ranges", () => {
  it("reads the port and timeout bounds from capabilities", () => {
    const caps = {
      features: {
        secondary: {
          port: { range: { min: 1, max: 65535 }, default: 443 },
          timeout: { range: { min: 1, max: 3600 }, default: 60 },
        },
      },
    } as unknown as Parameters<typeof configSyncRanges>[0];
    assert.deepEqual(configSyncRanges(caps), RANGES);
    assert.equal(configSyncRanges(null), null);
    assert.equal(
      configSyncRanges({ features: { secondary: {} } } as unknown as Parameters<typeof configSyncRanges>[0]),
      null,
    );
  });
});

describe("draft", () => {
  it("loads the stored key as blank and copies the section lists", () => {
    const loaded = draftFromConfig(STORED);
    assert.equal(loaded.key, "");
    assert.equal(loaded.port, "8443");
    assert.equal(loaded.timeout, "5");
    loaded.sections.interfaces.push("vti");
    assert.deepEqual(STORED.sections.interfaces, ["bonding", "ethernet"]);
  });

  it("trims every field but the key and dedupes children", () => {
    assert.deepEqual(
      normalizeDraft({
        mode: " load ",
        address: " 192.0.2.9 ",
        key: " K1 ",
        port: " 22 ",
        timeout: " 9 ",
        sections: { interfaces: ["vti", "bonding", "vti"] },
      }),
      {
        mode: "load",
        address: "192.0.2.9",
        key: " K1 ",
        port: "22",
        timeout: "9",
        sections: { interfaces: ["bonding", "vti"] },
      },
    );
  });
});

describe("configSyncProblem", () => {
  const fresh: ConfigSyncDraft = {
    mode: "load",
    address: "192.0.2.1",
    key: "T-key",
    port: "",
    timeout: "",
    sections: { firewall: [] },
  };

  it("accepts a full create and an untouched edit", () => {
    assert.equal(configSyncProblem(EMPTY, fresh, RANGES), null);
    assert.equal(configSyncProblem(STORED, draft(), RANGES), null);
  });

  it("requires mode, address and a key on create", () => {
    assert.deepEqual(configSyncProblem(EMPTY, { ...fresh, mode: " " }, RANGES), { key: "modeRequired" });
    assert.deepEqual(configSyncProblem(EMPTY, { ...fresh, address: " " }, RANGES), { key: "addressRequired" });
    assert.deepEqual(configSyncProblem(EMPTY, { ...fresh, key: "  " }, RANGES), { key: "keyRequired" });
    assert.deepEqual(configSyncProblem(STORED, draft({ address: "" }), RANGES), { key: "addressRequired" });
  });

  it("rejects the mask as a typed key", () => {
    assert.deepEqual(configSyncProblem(STORED, draft({ key: " *** " }), RANGES), { key: "secretIsMask" });
  });

  it("checks port and timeout against the capability ranges", () => {
    for (const port of ["0", "65536", "4.5", "x", "64e", "1e3", "-1"]) {
      assert.deepEqual(configSyncProblem(STORED, draft({ port }), RANGES), {
        key: "portRange",
        values: RANGES.port,
      });
    }
    for (const timeout of ["0", "3601", "2.5", "64e", "1e3", "-1"]) {
      assert.deepEqual(configSyncProblem(STORED, draft({ timeout }), RANGES), {
        key: "timeoutRange",
        values: RANGES.timeout,
      });
    }
    assert.equal(configSyncProblem(STORED, draft({ port: " 65535 ", timeout: "1" }), RANGES), null);
  });

  it("requires at least one section", () => {
    assert.deepEqual(configSyncProblem(EMPTY, { ...fresh, sections: {} }, RANGES), { key: "sectionRequired" });
  });
});

describe("section toggles", () => {
  it("ticks a whole section or all of one, and unticks it", () => {
    assert.deepEqual(withWholeSection({ interfaces: ["vti"] }, "interfaces", true), { interfaces: [] });
    assert.deepEqual(withWholeSection({ firewall: [], vrf: [] }, "vrf", false), { firewall: [] });
  });

  it("narrows a section to the ticked child, also from all", () => {
    assert.deepEqual(withSectionChild({}, "interfaces", "vti", true), { interfaces: ["vti"] });
    assert.deepEqual(withSectionChild({ interfaces: [] }, "interfaces", "vti", true), { interfaces: ["vti"] });
    assert.deepEqual(withSectionChild({ interfaces: ["bonding"] }, "interfaces", "vti", true), {
      interfaces: ["bonding", "vti"],
    });
  });

  it("unticking the last child stops syncing the section instead of syncing all of it", () => {
    assert.deepEqual(withSectionChild({ interfaces: ["vti", "bonding"] }, "interfaces", "vti", false), {
      interfaces: ["bonding"],
    });
    assert.deepEqual(withSectionChild({ interfaces: ["vti"], firewall: [] }, "interfaces", "vti", false), {
      firewall: [],
    });
  });

  it("does not change the sections it was given", () => {
    const before = { interfaces: ["vti"] };
    withSectionChild(before, "interfaces", "bonding", true);
    withWholeSection(before, "interfaces", false);
    assert.deepEqual(before, { interfaces: ["vti"] });
  });
});

describe("configSyncOps", () => {
  it("emits nothing for an untouched edit; a blank key keeps the stored one", () => {
    assert.deepEqual(configSyncOps(STORED, draft()), []);
  });

  it("builds a create against the empty config", () => {
    assert.deepEqual(
      configSyncOps(EMPTY, {
        mode: "load",
        address: " 192.0.2.1 ",
        key: " T-key ",
        port: "",
        timeout: "30",
        sections: { firewall: [], interfaces: ["ethernet"], system: ["login", "conntrack"] },
      }),
      [
        { op: "set_mode", value: "load" },
        { op: "set_secondary_address", value: "192.0.2.1" },
        { op: "set_secondary_key", value: " T-key " },
        { op: "set_secondary_timeout", value: "30" },
        { op: "set_section", value: "firewall" },
        { op: "set_section_sub", value: "interfaces,ethernet" },
        { op: "set_section_sub", value: "system,conntrack" },
        { op: "set_section_system_login" },
      ],
    );
  });

  it("sets a changed leaf, deletes a cleared optional leaf and sets a typed key", () => {
    assert.deepEqual(configSyncOps(STORED, draft({ mode: "load", key: "new", port: "", timeout: " 5 " })), [
      { op: "set_mode", value: "load" },
      { op: "set_secondary_key", value: "new" },
      { op: "delete_secondary_port" },
    ]);
  });

  it("reads a padded number as the same number and sends a new one without padding", () => {
    assert.deepEqual(configSyncOps(STORED, draft({ port: "08443", timeout: "005" })), []);
    assert.deepEqual(configSyncOps(STORED, draft({ port: "0443" })), [{ op: "set_secondary_port", value: "443" }]);
  });

  it("removes a section with its children and adds a whole one", () => {
    assert.deepEqual(configSyncOps(STORED, draft({ sections: sections({ interfaces: undefined, vrf: [] }) })), [
      { op: "delete_section", value: "interfaces" },
      { op: "set_section", value: "vrf" },
    ]);
  });

  it("unticks a section with children that synced all of it, and adds one that syncs all", () => {
    assert.deepEqual(
      configSyncOps(STORED, draft({ sections: sections({ protocols: undefined, service: [] }) })),
      [
        { op: "delete_section", value: "protocols" },
        { op: "set_section", value: "service" },
      ],
    );
  });

  it("never emits the mask as the key", () => {
    assert.deepEqual(configSyncOps(STORED, draft({ key: " *** " })), []);
  });

  it("narrows an all-section and widens a narrowed one back to all", () => {
    assert.deepEqual(
      configSyncOps(STORED, draft({ sections: sections({ protocols: ["bgp"], interfaces: [] }) })),
      [
        { op: "delete_section_sub", value: "interfaces,bonding" },
        { op: "delete_section_sub", value: "interfaces,ethernet" },
        { op: "set_section_sub", value: "protocols,bgp" },
      ],
    );
  });

  it("swaps children and uses the login ops for system login", () => {
    assert.deepEqual(
      configSyncOps(STORED, draft({ sections: sections({ interfaces: ["ethernet", "vti"], system: ["sysctl"] }) })),
      [
        { op: "delete_section_sub", value: "interfaces,bonding" },
        { op: "set_section_sub", value: "interfaces,vti" },
        { op: "delete_section_system_login" },
        { op: "set_section_sub", value: "system,sysctl" },
      ],
    );
  });

  it("deletes the whole service", () => {
    assert.deepEqual(configSyncDeleteOps(), [{ op: "delete_config_sync" }]);
  });
});

describe("service", () => {
  function stubbed(): { service: typeof configSyncService; sent: BatchOperation[][] } {
    const sent: BatchOperation[][] = [];
    const service = Object.create(configSyncService) as typeof configSyncService;
    service.batchConfigure = async (operations: BatchOperation[]) => {
      sent.push(operations);
      return { success: true };
    };
    return { service, sent };
  }

  it("posts the normalized emit, never the mask or padding", async () => {
    const { service, sent } = stubbed();
    await service.saveConfig(STORED, draft({ address: " 192.0.2.7 ", key: " *** ", port: " 8443 " }));
    assert.deepEqual(sent, [[{ op: "set_secondary_address", value: "192.0.2.7" }]]);
  });

  it("keeps the stored key when the key field is blank", async () => {
    const { service, sent } = stubbed();
    await service.saveConfig(STORED, draft({ key: "  ", timeout: "6" }));
    assert.deepEqual(sent, [[{ op: "set_secondary_timeout", value: "6" }]]);
  });

  it("posts the delete", async () => {
    const { service, sent } = stubbed();
    await service.deleteConfigSync();
    assert.deepEqual(sent, [[{ op: "delete_config_sync" }]]);
  });

  it("skips the post when nothing changed and throws the device error on a refused commit", async () => {
    const original = apiClient.post;
    const posted: unknown[] = [];
    apiClient.post = (async (_url: string, body: unknown) => {
      posted.push(body);
      return { success: false, error: "secondary key is mandatory!" };
    }) as typeof apiClient.post;
    try {
      assert.deepEqual(await configSyncService.saveConfig(STORED, draft()), { success: true });
      assert.deepEqual(posted, []);
      await assert.rejects(configSyncService.deleteConfigSync(), { message: "secondary key is mandatory!" });
      assert.deepEqual(posted, [{ operations: [{ op: "delete_config_sync" }] }]);
    } finally {
      apiClient.post = original;
    }
  });
});
