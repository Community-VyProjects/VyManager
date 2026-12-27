import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { apiClient } from "./client";
import { vrfService, type VrfBatchOperation, type VrfCapabilities, type VrfInstance } from "./vrf";
import { vrfInstanceForm, vrfInstanceOps, vrfInstanceProblem, type VrfInstanceForm } from "./vrf-save-ops";

const CAPS = {
  instance: {
    name_max_length: 15,
    name_pattern: "[A-Za-z0-9_-]+",
    reserved_names: ["lo", "default", "inet"],
    reserved_prefixes: ["eth", "br"],
    reserved_tables: [254],
    description_max_length: 255,
  },
  ranges: { table: { min: 100, max: 65535 }, vni: { min: 1, max: 16777214 } },
} satisfies Pick<VrfCapabilities, "instance" | "ranges">;
const CAPS14 = { ...CAPS, instance: { ...CAPS.instance, name_pattern: "[A-Za-z0-9_][A-Za-z0-9_.-]*" } };

const ip = { disable_forwarding: false, nht_no_resolve_via_default: false, protocol_route_maps: [] };
function vrf(over: Partial<VrfInstance>): VrfInstance {
  return { name: "RED", description: null, disabled: false, table: 200, vni: null, ip, ipv6: ip, ...over } as VrfInstance;
}
const create = (over: Partial<VrfInstanceForm> = {}): VrfInstanceForm => ({ ...vrfInstanceForm(null), name: "BLUE", table: "300", ...over });
const RED = vrf({ vni: 77 });
const key = (form: VrfInstanceForm, original: VrfInstance | null = null, caps: typeof CAPS = CAPS) =>
  vrfInstanceProblem(original, form, [RED], caps)?.problem ?? null;

describe("vrfInstanceProblem", () => {
  it("passes a valid create, padded or not", () => {
    assert.equal(key(create()), null);
    assert.equal(key(create({ name: " BLUE ", table: " 0300 ", vni: " 5 ", description: "a, b" })), null);
    assert.equal(key(create({ name: "_x" })), null);
  });

  it("refuses the names the lab refuses", () => {
    assert.equal(key(create({ name: " " })), "nameRequired");
    assert.equal(key(create({ name: "A234567890123456" })), "nameTooLong");
    assert.equal(key(create({ name: "1x" })), "nameDigit");
    for (const name of ["lo", "inet"]) assert.equal(key(create({ name })), "nameReserved", name);
    assert.deepEqual(vrfInstanceProblem(null, create({ name: "branch" }), [RED], CAPS), {
      problem: "namePrefix",
      params: { prefix: "br" },
    });
    // Refused on both versions; the 1.4 commit puts the name into a shell command.
    for (const name of ["a b", "a,b", "it's", "T/x", "T:x", "x;id", "$(id)", "`id`", "a|b", "a&b", "a\\b", "a\u0001b", "T\u00e9"]) {
      for (const caps of [CAPS, CAPS14]) assert.equal(key(create({ name }), null, caps), "nameCharacters", name);
    }
    assert.equal(key(create({ name: "RED " })), "nameExists");
  });

  it("reads the character rule from the device", () => {
    assert.equal(key(create({ name: "T.x" }), null, CAPS14), null);
    assert.equal(key(create({ name: "T.x" })), "nameCharacters");
    assert.equal(key(create({ name: "-x" })), null);
    assert.equal(key(create({ name: "-x" }), null, CAPS14), "nameCharacters");
  });

  it("refuses a table or VNI out of range, reserved or taken", () => {
    assert.equal(key(create({ table: "" })), "tableRequired");
    for (const table of ["99", "65536", "1e3", "12abc", "-200"]) assert.equal(key(create({ table })), "tableRange", table);
    assert.equal(key(create({ table: "0254" })), "tableReserved");
    assert.deepEqual(vrfInstanceProblem(null, create({ table: "0200" }), [RED], CAPS), {
      problem: "tableTaken",
      params: { table: "200", name: "RED" },
    });
    for (const vni of ["0", "16777215", "1e3"]) assert.equal(key(create({ vni })), "vniRange", vni);
    assert.equal(key(create({ vni: "077" })), "vniTaken");
  });

  it("refuses a description the device refuses", () => {
    assert.equal(key(create({ description: "it's" })), "descriptionQuote");
    assert.equal(key(create({ description: "x".repeat(256) })), "descriptionTooLong");
  });

  it("does not hold the loaded instance against itself, or check its fixed name and table", () => {
    assert.equal(key(vrfInstanceForm(RED), RED), null);
    // Stored on the device by another tool: the screen cannot change either.
    const odd = vrf({ name: "RED", table: 254 });
    assert.equal(vrfInstanceProblem(odd, { ...vrfInstanceForm(odd), description: "a" }, [odd], CAPS), null);
  });
});

describe("vrfInstanceOps", () => {
  it("creates with every set leaf, normalized", () => {
    const form = create({
      name: " BLUE ", table: " 0300", vni: "5 ", description: " a, b ", disabled: true,
      ipDisableForwarding: true, ipNhtNoResolve: true, ipv6DisableForwarding: true, ipv6NhtNoResolve: true,
    });
    assert.deepEqual(vrfInstanceOps(null, form), [
      { op: "set_vrf", value: "BLUE" },
      { op: "set_vrf_table", value: "BLUE,300" },
      { op: "set_vrf_description", value: "BLUE,a, b" },
      { op: "set_vrf_vni", value: "BLUE,5" },
      { op: "set_vrf_disable", value: "BLUE" },
      { op: "set_vrf_ip_disable_forwarding", value: "BLUE" },
      { op: "set_vrf_ip_nht_no_resolve_via_default", value: "BLUE" },
      { op: "set_vrf_ipv6_disable_forwarding", value: "BLUE" },
      { op: "set_vrf_ipv6_nht_no_resolve_via_default", value: "BLUE" },
    ]);
  });

  it("sends only what changed, and deletes a cleared leaf", () => {
    const stored = vrf({ vni: 77, description: "old", disabled: true });
    assert.deepEqual(vrfInstanceOps(stored, { ...vrfInstanceForm(stored), vni: " 077 ", description: "old " }), []);
    assert.deepEqual(vrfInstanceOps(stored, { ...vrfInstanceForm(stored), vni: "", description: "", disabled: false }), [
      { op: "delete_vrf_description", value: "RED" },
      { op: "delete_vrf_vni", value: "RED" },
      { op: "delete_vrf_disable", value: "RED" },
    ]);
  });

  it("never changes the table of an instance that has one", () => {
    assert.deepEqual(vrfInstanceOps(RED, { ...vrfInstanceForm(RED), table: "201" }), []);
    const bare = vrf({ table: null });
    assert.deepEqual(vrfInstanceOps(bare, { ...vrfInstanceForm(bare), table: "201" }), [{ op: "set_vrf_table", value: "RED,201" }]);
  });
});

describe("vrfService batches", () => {
  function stub() {
    const sent: VrfBatchOperation[][] = [];
    const service = Object.create(vrfService) as typeof vrfService;
    service.batchConfigure = async (operations: VrfBatchOperation[]) => {
      sent.push(operations);
      return { success: true };
    };
    return { service, sent };
  }

  it("sends the RPKI save ops below the VRF", async () => {
    const { service, sent } = stub();
    const rpki = service.rpki("RED");
    await rpki.updateGlobalSettings(
      { configured: true, cache_servers: [], expire_interval: 7200, polling_period: null, retry_interval: null },
      { expire_interval: "", polling_period: "300", retry_interval: "" },
    );
    await rpki.deleteCacheServer("192.0.2.1");
    await rpki.deleteRpki();
    assert.deepEqual(sent, [
      [{ op: "delete_vrf_rpki_expire_interval", value: "RED" }, { op: "set_vrf_rpki_polling_period", value: "RED,300" }],
      [{ op: "delete_vrf_rpki_cache", value: "RED,192.0.2.1" }],
      [{ op: "delete_vrf_rpki", value: "RED" }],
    ]);
  });

  it("runs a VRF's commits through the screen's busy tracker", async () => {
    const { service, sent } = stub();
    let running = 0;
    const run = async <T,>(commit: () => Promise<T>): Promise<T> => {
      running += 1;
      return commit();
    };
    await service.rpki("RED", run).deleteRpki();
    await service.failover("RED", run).deleteRoute("10.0.0.0/24");
    await service.ospf("RED", run).deleteOspf();
    await service.ospfv3("RED", run).deleteOspfv3();
    await service.isis("RED", run).deleteIsis();
    await service.bgp("RED", run).deleteBgp();
    assert.deepEqual([running, sent.length], [6, 6]);
  });

  it("sends the failover save ops below the VRF, the destination after the VRF", async () => {
    const { service, sent } = stub();
    const failover = service.failover("RED");
    await failover.batchConfigure("10.0.0.0/24", [
      { op: "set_route" },
      { op: "set_next_hop_metric", value: "192.0.2.1,10" },
      { op: "delete_dhcp_interface", value: "eth1" },
    ]);
    await failover.deleteRoute("10.0.0.0/24");
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_failover_route", value: "RED,10.0.0.0/24" },
        { op: "set_vrf_failover_route_next_hop_metric", value: "RED,10.0.0.0/24,192.0.2.1,10" },
        { op: "delete_vrf_failover_route_dhcp_interface", value: "RED,10.0.0.0/24,eth1" },
      ],
      [{ op: "delete_vrf_failover_route", value: "RED,10.0.0.0/24" }],
    ]);
  });

  it("removes a VRF's DHCP servers whole", async () => {
    const { service, sent } = stub();
    await service.deleteDhcpService("RED", "dhcp");
    await service.deleteDhcpService("RED", "dhcpv6");
    assert.deepEqual(sent, [[{ op: "delete_vrf_dhcp", value: "RED" }], [{ op: "delete_vrf_dhcpv6", value: "RED" }]]);
  });

  it("throws a refused commit without a refresh, and sends no empty batch", async () => {
    const posts: string[] = [];
    const original = apiClient.post;
    apiClient.post = (async (endpoint: string) => {
      posts.push(endpoint);
      return { success: false, error: "Commit failed" };
    }) as typeof apiClient.post;
    try {
      assert.deepEqual(await vrfService.updateVrf(RED, vrfInstanceForm(RED)), { success: true, data: null });
      assert.deepEqual(posts, []);
      await assert.rejects(vrfService.setBindToAll(true), { message: "Commit failed" });
      assert.deepEqual(posts, ["/vyos/vrf/batch"]);
    } finally {
      apiClient.post = original;
    }
  });
});

describe("the VRF screens", () => {
  const src = fileURLToPath(new URL("../..", import.meta.url));
  const read = (file: string) => readFileSync(join(src, file), "utf8");
  const files = readdirSync(join(src, "components/vrf"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
  const PROTOCOL_TABS = ["Ospf", "Ospfv3", "Isis", "Bgp", "Rpki", "Failover"];

  it("run every shared protocol on its global screen", () => {
    for (const name of PROTOCOL_TABS) {
      const tab = read(`components/vrf/Vrf${name}Tab.tsx`);
      assert.match(tab, new RegExp(`<${name}Content\\n\\s*key=\\{vrf\\.name\\}\\n\\s*scope=`), name);
    }
  });

  it("show every raw config in the one scrolling dialog", () => {
    for (const name of [...PROTOCOL_TABS, "Dhcp", "Dhcpv6"]) {
      assert.match(read(`components/vrf/Vrf${name}Tab.tsx`), /<VrfRawConfig title=/, name);
    }
    for (const file of files.filter((f) => f !== "VrfRawConfig.tsx")) {
      assert.doesNotMatch(read(`components/vrf/${file}`), /<pre\b|<ScrollArea\b/, file);
    }
    assert.match(read("components/vrf/VrfRawConfig.tsx"), /className="max-h-\[60vh\] overflow-y-auto"/);
  });

  it("read a refused commit from the thrown error only", () => {
    for (const file of files) assert.doesNotMatch(read(`components/vrf/${file}`), /\.success\b|throwIfFailed/, file);
    assert.doesNotMatch(read("app/network/vrf/page.tsx"), /catch \{|as ApiError/);
  });

  it("start every tab over for another VRF", () => {
    const content = read("components/vrf/VrfContent.tsx");
    for (const name of ["Settings", "StaticRoutes", "Dhcp", "Dhcpv6"]) {
      assert.match(content, new RegExp(`<Vrf${name}Tab\\n\\s*key=\\{vrf\\.name\\}`), name);
    }
  });

  it("lock every tab and page control while a commit or a re-read runs", () => {
    const content = read("components/vrf/VrfContent.tsx");
    const tabs = /<fieldset disabled=\{screen\.busy\}[^>]*>([\s\S]*?)<\/fieldset>/.exec(content)?.[1] ?? "";
    assert.equal(tabs.match(/<TabsContent\b/g)?.length, 10);
    assert.equal(content.match(/<TabsContent\b/g)?.length, 10);
    for (const name of PROTOCOL_TABS) {
      assert.match(read(`components/vrf/Vrf${name}Tab.tsx`), /vrfService\.\w+\(vrf\.name, run\), \[vrf\.name, run\]\)/, name);
    }
    assert.match(read("components/vrf/VrfSettingsTab.tsx"), /await run\(\(\) => vrfService\.updateVrf\(original, form\)\);/);
    const page = read("app/network/vrf/page.tsx");
    assert.match(page, /const screen = useScreenBusy\(loading\);/);
    // Leaving the form mid-commit would lose a refused commit's error.
    assert.match(page, /disabled=\{screen\.busy && !loading\}/);
    assert.match(content, /<fieldset disabled=\{committing\}[^>]*>\s*<TabsList/);
    assert.match(content, /if \(!committing\) setActiveTab\(tab\);/);
    // The nested entity lists are portals, outside the fieldset.
    for (const name of ["Dhcp", "Dhcpv6"]) assert.match(read(`components/vrf/Vrf${name}Tab.tsx`), /locked=\{locked\}/, name);
    assert.match(read("components/vrf/schema/EntityListEditor.tsx"), /const busy = deleting \|\| locked;/);
  });

  it("lock every picker of the failover dialog while it saves", () => {
    // A disabled fieldset does not stop a Radix select, which opens on pointerdown.
    const modal = read("components/failover/FailoverRouteModal.tsx");
    const pickers = [...modal.matchAll(/<(?:NamedListSelect|InterfaceSelect|VrfSelect)\n[\s\S]*?\/>/g)];
    assert.equal(pickers.length, 7);
    for (const [picker] of pickers) assert.match(picker, /disabled=\{loading\}/);
  });

  it("diff an edit against what it started from, not against a later read", () => {
    assert.match(read("components/rpki/RpkiContent.tsx"), /updateGlobalSettings\(settingsOriginal, timers\)/);
    assert.doesNotMatch(read("components/vrf/schema/SchemaEditor.tsx"), /useMemo/);
  });

  it("show no confirm failure in the API client's own words", () => {
    for (const file of [...files.map((f) => `components/vrf/${f}`), "app/network/vrf/page.tsx", "components/rpki/RpkiContent.tsx", "components/failover/FailoverContent.tsx"]) {
      for (const [, run] of read(file).matchAll(/^\s*run: (?!ScreenBusy)(.*)$/gm)) {
        assert.match(run, /^answeredRun\(|^\(\) => deleteEntity\(id\)/, file);
      }
    }
  });
});
