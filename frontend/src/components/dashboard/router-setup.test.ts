import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { RouterSetupOffer } from "@/lib/api/router-setup";
import {
  initialDraft,
  isSectionId,
  lanAddressOf,
  lanPortFor,
  rememberSkipped,
  sectionPages,
  setupFailureText,
  setupRequest,
  setupSkipped,
  stepProblem,
  suggestedLan,
  wanDefaults,
  type SetupDraft,
} from "./router-setup";

const keys = { own: (key: string) => key, shared: (key: string) => key };

const port = (name: string, configured: string[] = [], addresses: string[] = configured) => ({
  name, description: null, configured, addresses,
});

function offer(changed: Partial<RouterSetupOffer> = {}): RouterSetupOffer {
  return {
    offered: true,
    ports: [port("eth0"), port("eth1")],
    addresses: [],
    published_on: null,
    host_name: "vyos",
    time_zone: null,
    time_zones: ["Europe/Berlin", "UTC"],
    name_servers: [],
    default_gateway: null,
    ranges: { vlan: { min: 1, max: 4094 }, lan_prefix: { min: 8, max: 29 }, prefix_length: { min: 32, max: 64 } },
    limits: { authentication_username: 128, authentication_password: 128 },
    rollback: true,
    ...changed,
  };
}

const draftOf = (on: RouterSetupOffer, changed: Partial<SetupDraft> = {}) => ({
  ...initialDraft(on, "Europe/Berlin"),
  ...changed,
});

const HOSTED = offer({
  ports: [port("eth0"), port("eth1", ["198.51.100.2/24"])],
  addresses: [{ interface: "eth1", address: "198.51.100.2/24" }],
  default_gateway: "198.51.100.1",
  name_servers: ["9.9.9.9"],
});

test("a blank router starts with DHCP on the first port and the usual LAN on the second", () => {
  const on = offer();
  const draft = draftOf(on);
  assert.deepEqual([draft.wanPort, draft.mode, draft.lanPort, draft.timeZone], ["eth0", "dhcp", "eth1", "Europe/Berlin"]);
  assert.equal(lanAddressOf(on, draft), "192.168.1.1/24");
  assert.equal(initialDraft(on, "Mars/Base").timeZone, "UTC");
});

test("the port with the default gateway's network is the WAN and keeps its address", () => {
  const draft = draftOf(HOSTED);
  assert.deepEqual(
    [draft.wanPort, draft.mode, draft.wanAddress, draft.gateway, draft.nameServers, draft.lanPort],
    ["eth1", "static", "198.51.100.2/24", "198.51.100.1", ["9.9.9.9"], "eth0"],
  );
  assert.equal(wanDefaults(HOSTED, "eth0").mode, "dhcp");
});

test("an appliance's published port is the LAN whatever the WAN", () => {
  const on = offer({ published_on: "eth0" });
  assert.deepEqual([draftOf(on).wanPort, draftOf(on).lanPort], ["eth1", "eth0"]);
  assert.equal(lanPortFor(on, "eth1", "eth1"), "eth0");
  assert.equal(lanPortFor(offer(), "eth0", "eth0"), "eth1");
});

test("a LAN that overlaps the WAN's network is replaced, and the change is told", () => {
  const on = offer({
    ports: [port("eth0", ["dhcp"], ["192.168.1.50/24"]), port("eth1")],
    addresses: [{ interface: "eth0", address: "192.168.1.50/24" }],
  });
  assert.deepEqual(suggestedLan(on, draftOf(on)), { address: "192.168.2.1/24", instead: "192.168.1.1/24" });
  assert.deepEqual(stepProblem("lan", on, draftOf(on, { lanAddress: "192.168.1.1/24" })), {
    key: "lanOverlap", values: { name: "eth0" },
  });
  // A static WAN counts as typed; the lease it replaces does not.
  const typed = draftOf(on, { mode: "static", wanAddress: "192.168.2.9/24", lanAddress: "192.168.2.1/24" });
  assert.equal(stepProblem("lan", on, typed)?.key, "lanOverlap");
  assert.equal(stepProblem("lan", on, { ...typed, lanAddress: "192.168.1.1/24" }), null);
});

test("the LAN port's own address stays", () => {
  const on = offer({ ports: [port("eth0"), port("eth1", ["10.20.0.1/16"])] });
  assert.deepEqual(suggestedLan(on, draftOf(on)), { address: "10.20.0.1/16", instead: null });
});

test("each WAN type is checked for its own fields only", () => {
  const on = offer();
  const problem = (changed: Partial<SetupDraft>) => stepProblem("wan", on, draftOf(on, changed))?.key ?? null;
  const fixed = { mode: "static", wanAddress: "203.0.113.2/24", gateway: "203.0.113.1", nameServers: ["9.9.9.9"] } as const;
  const isp = { mode: "pppoe", username: "me@isp", password: "s3cret" } as const;
  const wan = (changed: Partial<SetupDraft>) => problem({ ...fixed, nameServers: [...fixed.nameServers], ...changed });

  assert.equal(problem({}), null);
  assert.equal(wan({}), null);
  assert.equal(problem(isp), null);
  assert.equal(problem({ vlan: "4095" }), "vlan");
  assert.equal(problem({ vlan: "0" }), "vlan");
  assert.equal(problem({ prefixLength: "" }), "prefixLength");
  assert.equal(problem({ prefixLength: "", ipv6: false }), null);
  for (const address of ["", "203.0.113.2", "203.0.113.0/24", "203.0.113.255/24", "2001:db8::1/64"]) {
    assert.equal(wan({ wanAddress: address }), "wanAddress", address);
  }
  for (const gateway of ["", "203.0.113.2", "198.51.100.1"]) assert.equal(wan({ gateway }), "gateway", gateway);
  assert.equal(wan({ nameServers: [] }), "nameServerRequired");
  assert.equal(wan({ nameServers: [], nameServerTyped: "9.9.9.9" }), null);
  assert.equal(wan({ nameServerTyped: "dns" }), "nameServer");
  assert.equal(problem({ ...isp, username: "" }), "username");
  assert.equal(problem({ ...isp, password: "it's" }), "password");
  assert.equal(problem({ ...isp, password: "x".repeat(129) }), "tooLong");
});

test("the LAN and the router are checked", () => {
  const on = offer();
  const lan = (lanAddress: string) => stepProblem("lan", on, draftOf(on, { lanAddress }))?.key ?? null;
  assert.equal(lan(" 192.168.5.1/24 "), null);
  assert.equal(lan("192.168.5.0/24"), "lanAddress");
  assert.equal(lan("192.168.5.1/30"), "lanPrefix");
  assert.equal(stepProblem("lan", on, draftOf(on, { lanPort: "eth0" }))?.key, "lanPort");
  assert.equal(stepProblem("router", on, draftOf(on, { hostName: "-x" }))?.key, "hostName");
  assert.equal(stepProblem("router", on, draftOf(on, { timeZone: "" }))?.key, "timeZone");
  assert.equal(stepProblem("router", on, draftOf(on)), null);
});

test("a request holds the picked WAN type's fields and leaves the others out", () => {
  const on = offer();
  const typed = {
    wanAddress: " 203.0.113.2/24 ", gateway: "203.0.113.1", nameServers: ["9.9.9.9"], nameServerTyped: "1.1.1.1",
    username: "me@isp", password: "s3cret", vlan: "35", hardwareOffload: true,
  };
  const wan = (mode: SetupDraft["mode"]) => setupRequest(on, draftOf(on, { ...typed, mode }), true).wan;

  assert.deepEqual(wan("dhcp"), {
    port: "eth0", mode: "dhcp", vlan: 35, address: null, gateway: null, name_servers: [], username: null,
    password: null, prefix_length: 56,
  });
  assert.deepEqual([wan("static").address, wan("static").name_servers, wan("static").username], [
    "203.0.113.2/24", ["9.9.9.9", "1.1.1.1"], null,
  ]);
  assert.deepEqual([wan("pppoe").username, wan("pppoe").password, wan("pppoe").address], ["me@isp", "s3cret", null]);
  assert.equal(setupRequest(on, draftOf(on, { ipv6: false }), false).wan.prefix_length, null);
});

test("hardware offload is sent only while the ports have it", () => {
  const on = offer();
  const draft = draftOf(on, { hardwareOffload: true });
  assert.equal(setupRequest(on, draft, true).hardware_offload, true);
  assert.equal(setupRequest(on, draft, false).hardware_offload, false);
});

test("the review names the pages whose settings a part holds", () => {
  assert.deepEqual(sectionPages("firewall", ["set firewall ipv4 input filter default-action drop"]), ["policies"]);
  assert.deepEqual(sectionPages("firewall", ["set firewall zone LAN default-action drop"]), ["policies", "zones"]);
  assert.deepEqual(sectionPages("offload", ["set firewall global-options state-policy offload offload-target X"]), [
    "flowtables", "globalOptions",
  ]);
  assert.equal(isSectionId("later"), false);
});

test("a reason is told in words with what it is about, never as its code", () => {
  const text = (reason: string | null, detail: string | null = null) => setupFailureText({ reason, detail }, keys);
  assert.equal(text("cut_off", "eth0: 192.0.2.1"), "cutOff\neth0: 192.0.2.1");
  assert.equal(text("already_pending"), "alreadyPending");
  assert.equal(text("made_up"), "unknown");
  assert.equal(text(null), "unknown");
});

test("every reason the backend's setup gives has a message", (t) => {
  let source: string;
  try {
    source = readFileSync("../backend/router_setup.py", "utf8");
  } catch {
    t.skip("the image build has no backend");
    return;
  }
  const codes = [...source.matchAll(/^[A-Z_]+ = "([a-z_]+)"$/gm)].map((match) => match[1]);
  const reasons = codes.filter((code) => code.includes("_") || code === "unzoned");
  assert.ok(reasons.includes("lan_overlap"));
  for (const code of reasons) {
    assert.notEqual(setupFailureText({ reason: code, detail: null }, keys), "unknown", code);
  }
});

test("skipping is remembered per router, and a browser without storage only asks again", () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
  rememberSkipped("one", storage);
  assert.equal(setupSkipped("one", storage), true);
  assert.equal(setupSkipped("two", storage), false);
  const none = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
  rememberSkipped("one", none);
  assert.equal(setupSkipped("one", none), false);
});
