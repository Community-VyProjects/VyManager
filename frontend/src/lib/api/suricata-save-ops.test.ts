import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  blockers,
  buildOps,
  buildSetupConfig,
  cloneConfig,
  configsEqual,
  emptyConfig,
  findCycle,
  isNewPortValue,
  isSuricataInterfaceName,
  mergeMissingStandardGroups,
  reviewConfig,
  setLoggingEnabled,
  variableName,
  withLogTypes,
  type EveValues,
  type SuricataConfig,
  type SuricataOp,
} from "./suricata-save-ops.ts";
import { suricataService } from "./suricata.ts";
import { apiClient } from "./client.ts";

const EVE: EveValues = {
  filetypes: ["regular", "syslog"],
  types: ["alert", "anomaly", "drop", "files", "http", "dns", "tls", "flow", "netflow"],
};

function setup(overrides: Partial<Parameters<typeof buildSetupConfig>[0]> = {}): SuricataConfig {
  return buildSetupConfig({
    interfaces: ["eth0"],
    homeNet: ["10.0.0.0/8"],
    includeStandardVariables: false,
    logAlerts: true,
    ...overrides,
  });
}

describe("suricata setup", () => {
  it("creates the variables rules and the capture config need", () => {
    const config = setup({ homeNet: ["192.0.2.0/24"], includeStandardVariables: true });
    const home = config.address_groups.find((group) => group.name === "home-net");
    assert.deepEqual(home?.members.map((member) => member.value), ["192.0.2.0/24"]);
    assert.equal(
      config.address_groups.find((group) => group.name === "external-net")?.groups[0]?.exclude,
      true,
    );
    for (const name of ["geneve-ports", "vxlan-ports", "teredo-ports", "http-ports"]) {
      assert.ok(config.port_groups.some((group) => group.name === name), name);
    }
    assert.equal(variableName("home-net"), "HOME_NET");
    assert.deepEqual(blockers(config, EVE, null), []);
  });

  it("still creates the capture port groups when the extra variables are off", () => {
    const config = setup({ homeNet: ["10.1.0.0/16"], logAlerts: false });
    assert.deepEqual(
      config.port_groups.map((group) => group.name).sort(),
      ["geneve-ports", "teredo-ports", "vxlan-ports"],
    );
    assert.equal(config.address_groups.length, 2);
    assert.equal(config.log.enabled, false);
  });

  it("logs alerts without writing the default file name or destination", () => {
    const ops = buildOps(emptyConfig(), setup());
    assert.deepEqual(ops.filter((op) => op.op.includes("log")), [
      { op: "set_log_eve_type", value: "alert" },
    ]);
  });
});

describe("suricata review", () => {
  it("blocks a save the device would reject with a message key", () => {
    const reasons = blockers(setup({ interfaces: [], logAlerts: false }), EVE, null);
    assert.deepEqual(reasons.map((issue) => issue.problem), ["noInterface"]);
  });

  it("warns when the capture variables are missing but does not block a custom group", () => {
    const config = setup({ logAlerts: false });
    config.port_groups = [{ name: "http-ports", members: [{ value: "80", exclude: false }], groups: [] }];
    const issues = reviewConfig(config, EVE, null);
    assert.equal(issues.some((issue) => issue.level === "block"), false);
    const ports = issues.find((issue) => issue.problem === "missingCapturePorts");
    assert.equal(ports?.params?.variables, "$GENEVE_PORTS, $VXLAN_PORTS, $TEREDO_PORTS");
  });

  it("checks the log destination and types against the capability lists", () => {
    const config = setup();
    config.log = { ...config.log, filetype: "redis", types: ["alert", "geoip"], types_set: true };
    const keys = blockers(config, EVE, null).map((issue) => [issue.problem, issue.params.type]);
    assert.deepEqual(keys, [["badFiletype", undefined], ["badLogType", "geoip"]]);
    assert.deepEqual(
      blockers(setup(), { filetypes: [], types: [] }, null).map((issue) => issue.problem),
      ["badLogType"],
    );
  });

  it("refuses a member that is no address or prefix, and one that is no port", () => {
    const refused = (kind: "address_groups" | "port_groups", value: string) => {
      const config = setup();
      const [first, ...rest] = config[kind];
      const group = { ...first, members: [{ value, exclude: false }] };
      return blockers({ ...config, [kind]: [group, ...rest] }, EVE, null).map((issue) => [issue.problem, issue.params.value]);
    };
    for (const ok of ["10.0.0.0/8", "192.0.2.1", "2001:db8::1", "2001:db8::/32"]) assert.deepEqual(refused("address_groups", ok), [], ok);
    for (const bad of ["192.168.1.1/24", "010.0.0.0/8", "10.0.0.0/08", "192.0.2.01", "2001:db8::1/32", "fe80::1%eth0", "10.0.0.1,10.0.0.2", ""]) {
      assert.deepEqual(refused("address_groups", bad), [["badAddress", bad]], bad);
    }
    assert.deepEqual(refused("port_groups", "80-90"), []);
    for (const bad of ["90-80", "10.0.0.1", "65536"]) assert.deepEqual(refused("port_groups", bad), [["badPort", bad]], bad);
  });

  it("accepts any existing interface name the device takes", () => {
    for (const name of ["eth0", "eth0.10.20", "tailscale0", "pim6reg", "lo"]) {
      assert.equal(isSuricataInterfaceName(name), true, name);
    }
    for (const name of ["", "eth0 eth1", "eth0,eth1", "eth'0", "eth\"0", "eth\u00000", "eth0\u007f", "eth0\u00a0eth1", "eth0.\u0661\u0660"]) {
      assert.equal(isSuricataInterfaceName(name), false, name);
    }
    const config = setup({ interfaces: ["eth0,eth1"] });
    assert.deepEqual(
      blockers(config, EVE, null).map((issue) => [issue.problem, issue.params.name]),
      [["badInterface", "eth0,eth1"]],
    );
  });

  it("refuses the log file names the mapper refuses", () => {
    for (const filename of ["a,b.json", "eve\n.json", "eve\u007f.json", "eve\u0085.json", "eve\u2028.json", "eve\u2029.json"]) {
      const config = setup();
      config.log = { ...config.log, filename };
      assert.deepEqual(blockers(config, EVE, null).map((issue) => issue.problem), ["badFilename"], JSON.stringify(filename));
    }
    const config = setup();
    config.log = { ...config.log, filename: "/var/log/alerts.json" };
    assert.deepEqual(blockers(config, EVE, null), []);
  });

  it("names a group cycle", () => {
    const cycle = findCycle([
      { name: "a", members: [], groups: [{ value: "b", exclude: false }] },
      { name: "b", members: [], groups: [{ value: "a", exclude: true }] },
    ]);
    assert.equal(cycle, "a");
  });
});

describe("suricata ops", () => {
  it("emits nothing when the draft matches", () => {
    const config = setup();
    assert.deepEqual(buildOps(config, structuredClone(config)), []);
  });

  it("does not invent an alert type when the device left it implicit", () => {
    const original = setup();
    original.log.types = [];
    original.log.types_set = false;
    assert.deepEqual(buildOps(original, cloneConfig(original)), []);
  });

  it("does not write default log file fields the user did not change", () => {
    const original = setup();
    original.log.types = [];
    original.log.types_set = false;
    const draft = cloneConfig(original);
    assert.equal(draft.log.filename, null);
    assert.equal(draft.log.filetype, null);
    assert.deepEqual(buildOps(original, draft), []);
  });

  it("clearing the file name or the destination deletes the leaf", () => {
    const original = setup();
    original.log.filename = "alerts.json";
    original.log.filetype = "syslog";
    const cleared = structuredClone(original);
    cleared.log.filename = "  ";
    cleared.log.filetype = null;
    assert.equal(configsEqual(original, cleared), false);
    assert.deepEqual(buildOps(original, cleared), [
      { op: "delete_log_eve_filename" },
      { op: "delete_log_eve_filetype" },
    ]);
  });

  it("sets a changed file name trimmed and a changed destination", () => {
    const original = setup();
    const edited = structuredClone(original);
    edited.log.filename = " alerts.json ";
    edited.log.filetype = "syslog";
    assert.deepEqual(buildOps(original, edited), [
      { op: "set_log_eve_filename", value: "alerts.json" },
      { op: "set_log_eve_filetype", value: "syslog" },
    ]);
    original.log.filename = "alerts.json";
    edited.log.filetype = original.log.filetype;
    assert.deepEqual(buildOps(original, edited), []);
    assert.equal(configsEqual(original, edited), true);
  });

  it("turning logging off and back on does not invent file defaults", () => {
    const original = setup();
    const back = setLoggingEnabled(setLoggingEnabled(original, false), true);
    assert.equal(back.log.filename, null);
    assert.equal(back.log.filetype, null);
    assert.equal(configsEqual(original, back), true);
    assert.deepEqual(buildOps(original, back), []);
  });

  it("turning logging off deletes the log node", () => {
    const original = setup();
    assert.deepEqual(buildOps(original, setLoggingEnabled(original, false)), [{ op: "delete_log" }]);
  });

  it("turning logging off again drops unsaved log edits", () => {
    const original = setup({ logAlerts: false });
    const edited = setLoggingEnabled(original, true);
    edited.log.filename = "alerts.json";
    edited.log.types = ["alert"];
    edited.log.types_set = true;
    const back = setLoggingEnabled(edited, false);
    assert.equal(configsEqual(original, back), true);
    assert.deepEqual(buildOps(original, back), []);
  });

  it("explicit alert-only matches an implicit alert log", () => {
    const original = setup();
    original.log.types = [];
    original.log.types_set = false;
    const draft = structuredClone(original);
    draft.log = withLogTypes(draft.log, ["alert"]);
    assert.equal(configsEqual(original, draft), true);
    assert.deepEqual(buildOps(original, draft), []);
  });

  it("sets alert explicitly once another event type is added", () => {
    const original = setup();
    original.log.types = [];
    original.log.types_set = false;
    const updated = structuredClone(original);
    updated.log = withLogTypes(updated.log, ["alert", "http"]);
    const ops = buildOps(original, updated).filter((op) => op.op.includes("type"));
    assert.deepEqual(ops.map((op) => op.value).sort(), ["alert", "http"]);
  });

  it("removes an event type", () => {
    const original = setup();
    original.log = withLogTypes(original.log, ["alert", "dns"]);
    const updated = structuredClone(original);
    updated.log = withLogTypes(updated.log, ["alert"]);
    assert.deepEqual(buildOps(original, updated), [{ op: "delete_log_eve_type", value: "dns" }]);
  });

  it("adds a watched interface and an excluded address", () => {
    const original = setup({ logAlerts: false });
    const updated = structuredClone(original);
    updated.interfaces.push("eth0.10.20");
    updated.address_groups[0].members.push({ value: "192.0.2.1", exclude: true });
    assert.deepEqual(buildOps(original, updated), [
      { op: "set_interface", value: "eth0.10.20" },
      { op: "set_address", value: "home-net,!192.0.2.1" },
    ]);
  });

  it("fills missing standard groups without replacing home-net", () => {
    const original = setup({ homeNet: ["192.0.2.0/24"], logAlerts: false });
    const merged = mergeMissingStandardGroups(original);
    const home = merged.address_groups.find((group) => group.name === "home-net");
    assert.deepEqual(home?.members.map((member) => member.value), ["192.0.2.0/24"]);
    assert.ok(merged.address_groups.some((group) => group.name === "dns-servers"));
    assert.ok(merged.port_groups.some((group) => group.name === "ssh-ports"));
  });
});

describe("op coverage", () => {
  const BUILDER = fileURLToPath(
    new URL("../../../../backend/vyos_builders/suricata/suricata_batch_builder.py", import.meta.url),
  );

  // The frontend image is built from frontend/ alone, so the backend file is only there in the repo.
  it("emits every builder op and nothing else", { skip: !existsSync(BUILDER) }, async () => {
    const emitted = new Set<string>();
    const add = (ops: SuricataOp[]) => ops.forEach((op) => emitted.add(op.op));
    const full = setup({ includeStandardVariables: true });
    full.log = { enabled: true, filename: "alerts.json", filetype: "syslog", types: ["alert", "dns"], types_set: true };
    add(buildOps(emptyConfig(), full));
    const emptied = cloneConfig(full);
    emptied.interfaces = [];
    emptied.address_groups = emptied.address_groups.map((group) => ({ ...group, members: [], groups: [] }));
    emptied.port_groups = emptied.port_groups.map((group) => ({ ...group, members: [], groups: [] }));
    emptied.log = { ...emptied.log, filename: null, filetype: null, types: ["alert"] };
    add(buildOps(full, emptied));
    add(buildOps(full, { ...emptied, address_groups: [], port_groups: [] }));
    add(buildOps(emptyConfig(), {
      ...emptied,
      address_groups: [{ name: "a", members: [], groups: [] }],
      port_groups: [{ name: "p", members: [], groups: [] }],
    }));
    add(buildOps(full, setLoggingEnabled(full, false)));
    const service = Object.create(suricataService) as typeof suricataService;
    service.batchConfigure = async (ops: SuricataOp[]) => {
      add(ops);
      return { success: true };
    };
    await service.remove();
    const source = readFileSync(BUILDER, "utf8");
    const builder = new Set([...source.matchAll(/def ((?:set|delete|create)_\w+)\(/g)].map((m) => m[1]));
    assert.deepEqual([...emitted].sort(), [...builder].sort());
  });
});

describe("service", () => {
  it("skips an unchanged save and posts one batch for a change", async () => {
    const posts: unknown[] = [];
    const original = apiClient.post;
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return { success: true };
    }) as typeof apiClient.post;
    try {
      const config = setup();
      await suricataService.save(config, cloneConfig(config));
      const edited = cloneConfig(config);
      edited.interfaces = ["eth1"];
      await suricataService.save(config, edited);
      assert.deepEqual(posts, [[
        "/vyos/suricata/batch",
        {
          operations: [
            { op: "delete_interface", value: "eth0" },
            { op: "set_interface", value: "eth1" },
          ],
        },
      ]]);
    } finally {
      apiClient.post = original;
    }
  });

  it("throws the device error (or an empty message) on success:false", async () => {
    const original = apiClient.post;
    let error: string | null = "Commit failed";
    apiClient.post = (async () => ({ success: false, error })) as typeof apiClient.post;
    try {
      await assert.rejects(suricataService.remove(), { message: "Commit failed" });
      error = null;
      await assert.rejects(suricataService.remove(), { message: "" });
    } finally {
      apiClient.post = original;
    }
  });
});

describe("port numbers", () => {
  const withPort = (base: SuricataConfig, value: string, exclude = false): SuricataConfig => {
    const next = structuredClone(base);
    next.port_groups[0].members.push({ value, exclude });
    return next;
  };
  const badPorts = (config: SuricataConfig, stored: SuricataConfig | null = null) =>
    blockers(config, EVE, stored).filter((issue) => issue.problem === "badPort").map((issue) => issue.params.value);

  it("a new port or range end with a leading zero is refused: a save writes no padded number", () => {
    for (const bad of ["080", "00080", "080-90", "80-090", "0"]) {
      assert.equal(isNewPortValue(bad), false, bad);
      assert.deepEqual(badPorts(withPort(setup(), bad)), [bad], bad);
      assert.deepEqual(badPorts(withPort(setup(), bad), setup()), [bad], bad);
    }
    for (const ok of ["80", "80-90", "65535", "http", "3com-tsmux"]) {
      assert.equal(isNewPortValue(ok), true, ok);
      assert.deepEqual(badPorts(withPort(setup(), ok), setup()), [], ok);
    }
    for (const bad of ["90-80", "65536", "80-", "HTTP", ""]) assert.equal(isNewPortValue(bad), false, bad);
  });

  it("a stored padded port does not block the save, and its delete names it as stored", () => {
    const stored = withPort(withPort(setup(), "080"), "0100-0200", true);
    assert.deepEqual(badPorts(stored, stored), []);
    const edited = withPort(stored, "443");
    assert.deepEqual(badPorts(edited, stored), []);
    const group = stored.port_groups[0].name;
    assert.deepEqual(buildOps(stored, edited), [{ op: "set_port", value: `${group},443` }]);
    const removed = structuredClone(stored);
    removed.port_groups[0].members = removed.port_groups[0].members.filter((item) => !item.value.startsWith("0"));
    assert.deepEqual(buildOps(stored, removed), [
      { op: "delete_port", value: `${group},080` },
      { op: "delete_port", value: `${group},!0100-0200` },
    ]);
    // The same padded text under the other sign, or in another group, is a new value.
    assert.deepEqual(badPorts(withPort(stored, "080", true), stored), ["080"]);
    const elsewhere = structuredClone(stored);
    elsewhere.port_groups[1].members.push({ value: "080", exclude: false });
    assert.deepEqual(badPorts(elsewhere, stored), ["080"]);
  });
});

describe("screen wiring", () => {
  const read = (file: string) =>
    readFileSync(fileURLToPath(new URL(`../../components/service/suricata/${file}`, import.meta.url)), "utf8");

  it("the page checks a save against the loaded config, and hands it to the editor", () => {
    const content = read("SuricataContent.tsx");
    // Every check of the page names a loaded config: the one a save is made against, and the one on screen.
    assert.deepEqual([...content.matchAll(/\bblockers\(([^)]*)\)/g)].map((m) => m[1]), ["next, eve, base", "draft, eve, original"]);
    assert.match(content, /onClick=\{\(\) => draft && original && save\(draft, original\)\}/);
    assert.match(content, /<SuricataEditor\s+draft=\{draft\}\s+stored=\{original\}/);
  });

  it("the editor reviews the draft against the stored config it is given", () => {
    const editor = read("SuricataEditor.tsx");
    assert.match(editor, /^  stored: SuricataConfig \| null;$/m);
    assert.deepEqual([...editor.matchAll(/\breviewConfig\(([^)]*)\)/g)].map((m) => m[1]), ["draft, eve, stored"]);
  });

  it("the setup has no stored config, and says so", () => {
    assert.deepEqual([...read("SuricataSetup.tsx").matchAll(/\bblockers\(([^)]*)\)/g)].map((m) => m[1]), ["config, eve, null"]);
  });

  it("the group dialog checks a port it adds as a new value", () => {
    assert.match(read("GroupDialog.tsx"), /const check = kind === "address" \? isIPAddressOrPrefix : isNewPortValue;/);
  });
});
