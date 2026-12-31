import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";

import { apiClient } from "./api/client";
import { emptyPickLists, errorLines, pkiNames, readPickLists, type PickListKind } from "./pick-lists";
import { messageCatalog } from "@/lib/test-messages";

const text = (kind: PickListKind) => `failed ${kind}`;
const get = apiClient.get;

/** Answers each GET whose path holds a key with that value; an Error-like value is thrown. */
function serve(answers: Record<string, unknown>) {
  const asked: string[] = [];
  apiClient.get = (async (path: string) => {
    asked.push(path);
    const key = Object.keys(answers).find((part) => path.includes(part));
    assert.ok(key, `unexpected read ${path}`);
    const answer = answers[key];
    if (answer && typeof answer === "object" && "status" in answer) throw answer;
    return answer;
  }) as typeof apiClient.get;
  return asked;
}

const REFUSED = { message: "no", status: 403, details: { detail: "Permission denied" } };
const down = (detail?: string) => ({ message: "HTTP error! status: 503", status: 503, details: detail ? { detail } : {} });
const LISTS = { ipv4_lists: [{ name: "P4" }], ipv6_lists: [{ name: "P6" }] };

describe("readPickLists", () => {
  afterEach(() => {
    apiClient.get = get;
  });

  it("gives the lists asked for, and reads no other", async () => {
    const asked = serve({ "route-map": { route_maps: [{ name: "RM" }] }, "prefix-list": LISTS });
    const { lists, errors } = await readPickLists(["routeMaps", "prefixLists"], text);
    assert.deepEqual(lists, { routeMaps: ["RM"], prefixLists: { ipv4: ["P4"], ipv6: ["P6"] } });
    assert.deepEqual(errors, []);
    assert.equal(asked.length, 2);
  });

  it("leaves a refused list empty without a word", async () => {
    serve({ "route-map": REFUSED, "prefix-list": LISTS });
    const { lists, errors } = await readPickLists(["routeMaps", "prefixLists"], text);
    assert.deepEqual(lists.routeMaps, []);
    assert.deepEqual(lists.prefixLists.ipv4, ["P4"]);
    assert.deepEqual(errors, []);
  });

  it("names every other failed list, then says the backend's reason once", async () => {
    serve({ "route-map": down("VyOS timed out"), "prefix-list": down("VyOS timed out"), bfd: down() });
    const { lists, errors } = await readPickLists(["routeMaps", "prefixLists", "bfdProfiles"], text);
    assert.deepEqual(lists, emptyPickLists(["routeMaps", "prefixLists", "bfdProfiles"]));
    // The client's own English ("HTTP error!") is not a reason.
    assert.deepEqual(errors, ["failed routeMaps", "failed prefixLists", "failed bfdProfiles", "VyOS timed out"]);
  });

  it("tells a PKI that was read and is empty from one that was not", async () => {
    const none = { certificates: [], ca: [], key_pairs: [], dh: [], openvpn_shared_secrets: [], openssh: [] };
    serve({ pki: none });
    assert.equal((await readPickLists(["pki"], text)).lists.pki.loaded, true);
    serve({ pki: REFUSED });
    assert.equal((await readPickLists(["pki"], text)).lists.pki.loaded, false);
  });
});

describe("errorLines", () => {
  it("says a shared line once and nothing without an error", () => {
    assert.equal(errorLines("a\nwhy", null, "b\nwhy"), "a\nwhy\nb");
    assert.equal(errorLines(null, null), null);
  });
});

describe("the PKI names", () => {
  it("offer a certificate only with a private key, and apart those a service can use without a password or ACME", () => {
    const certificate = (name: string, private_key: string | null, password_protected = false, acme: object | null = null) => ({
      name, private_key, password_protected, acme,
    });
    const names = pkiNames({
      certificates: [
        certificate("bare", null), certificate("open", "***"), certificate("locked", "***", true),
        certificate("acme", null, false, { domain_name: ["a.example"] }),
      ],
      ca: [{ name: "CA" }],
      key_pairs: [{ name: "both", private_key: "***", public_key: "k" }, { name: "remote", private_key: null, public_key: "k" }],
      dh: [{ name: "DH" }],
      openvpn_shared_secrets: [{ name: "S" }],
      openssh: [{ name: "O" }],
    } as unknown as Parameters<typeof pkiNames>[0]);
    assert.deepEqual(names, {
      loaded: true,
      cas: ["CA"],
      certificates: ["open", "locked", "acme"],
      unlockedCertificates: ["open", "acme"],
      storedCertificates: ["open"],
      privateKeys: ["both"],
      publicKeys: ["both", "remote"],
      dh: ["DH"],
      sharedSecrets: ["S"],
      openssh: ["O"],
    });
  });
});

const FRONTEND = process.cwd();
const sources = (readdirSync(join(FRONTEND, "src"), { recursive: true }) as string[])
  .map((path) => `src/${path.replaceAll("\\", "/")}`)
  .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".test.ts"));
const read = (path: string) => readFileSync(join(FRONTEND, path), "utf8");

/** The clients the readers ask, and the screens that also read one themselves, with why. */
const READ_ELSEWHERE: Record<string, Record<string, string>> = {
  accessListService: { "src/app/policies/access-list/page.tsx": "its own page" },
  // The four policy lists: their shared page reads POLICY_LIST_SERVICES.
  asPathListService: {},
  communityListService: {},
  extcommunityListService: {},
  largeCommunityListService: {},
  bfdService: { "src/components/bfd/BfdContent.tsx": "its own page" },
  bgpService: { "src/components/bgp/BgpContent.tsx": "its own page" },
  firewallGroupsService: {
    "src/app/firewall/groups/page.tsx": "its own page",
    "src/app/firewall/zones/page.tsx": "shows the groups beside the policies, each under its own permission (RefusedReads)",
  },
  flowtablesService: { "src/app/firewall/flowtables/page.tsx": "its own page" },
  ipsecService: { "src/app/vpn/ipsec/page.tsx": "its own page" },
  pkiService: { "src/app/pki/page.tsx": "its own page" },
  prefixListService: { "src/app/policies/prefix-list/page.tsx": "its own page" },
  routeMapService: { "src/app/policies/route-map/page.tsx": "its own page" },
  showService: {},
  staticRoutesService: { "src/app/routing/static-failover/static-routes/page.tsx": "its own page" },
  vrfService: { "src/app/network/vrf/page.tsx": "its own page" },
};

describe("a list a picker takes from another feature", () => {
  it("is read in lib/pick-lists.ts only", () => {
    const screens = sources.filter((path) => /^src\/(app|components|hooks)\//.test(path));
    const asked = new Set([...read("src/lib/pick-lists.ts").matchAll(/\b(\w+Service)\.(?:getConfig|getAllInterfaces)\(/g)].map(([, service]) => service));
    assert.deepEqual([...asked].sort(), Object.keys(READ_ELSEWHERE).sort());
    for (const [service, elsewhere] of Object.entries(READ_ELSEWHERE)) {
      const call = new RegExp(`\\b${service}\\s*\\.\\s*(?:getConfig|getAllInterfaces)\\(`);
      assert.deepEqual(screens.filter((path) => call.test(read(path))).sort(), Object.keys(elsewhere).sort(), service);
    }
  });

  it("has its failed read shown by every screen that reads it", () => {
    const readers = sources.filter((path) => /^src\/(app|components)\//.test(path) && read(path).includes("readPickLists("));
    assert.ok(readers.length >= 15);
    for (const path of readers) {
      const source = read(path);
      const kept = /set(\w*(?:Error|Errors|Notice))\((?:picks\.)?errors(?:\)|\.join\("\\n"\))/.exec(source);
      assert.ok(kept, path);
      const state = kept[1][0].toLowerCase() + kept[1].slice(1);
      assert.match(source, new RegExp(`(?:message|\\w*Errors?)=\\{[^}\\n]*\\b${state}\\b`), `${path}: ${state}`);
    }
  });

  it("has one text for its failed read, in both locales", () => {
    const kinds = Object.keys(messageCatalog("en", "common").pickLists).sort();
    const readersBlock = read("src/lib/pick-lists.ts").split("const READERS")[1].split("\n};")[0];
    assert.deepEqual([...readersBlock.matchAll(/^ {2}(\w+): /gm)].map(([, kind]) => kind).sort(), kinds);
    assert.deepEqual(Object.keys(messageCatalog("zh-CN", "common").pickLists).sort(), kinds);
  });

  it("is asked for with a constant, so a render does not read it again", () => {
    const callers = sources.filter((path) => path !== "src/hooks/usePickLists.ts" && read(path).includes("usePickLists("));
    assert.ok(callers.length > 10);
    for (const path of callers) {
      const source = read(path);
      for (const [, kinds] of source.matchAll(/\busePickLists\(\s*([^,)\s]+)/g)) {
        assert.match(source, new RegExp(`^const ${kinds} = \\[[^\\]]+\\] as const;$`, "m"), `${path}: ${kinds}`);
      }
    }
  });
});

describe("the VRF DHCP certificates", () => {
  it("are picked from the PKI", () => {
    const schema = read("src/components/vrf/schema/schemas.ts");
    assert.match(schema, /op: "vrf_dhcp_ha_ca_certificate",.*pki: "cas" \}/);
    assert.match(schema, /op: "vrf_dhcp_ha_certificate",.*pki: "storedCertificates" \}/);
    const editor = read("src/components/vrf/schema/SchemaEditor.tsx");
    assert.match(editor, /: field\.pki \? pki\[field\.pki\] : field\.clientClass \? clientClasses : undefined\}/);
    assert.match(editor, /if \(field\.type === "select" \|\| \(field\.type === "text" && names\)\) \{\n\s*return \(\n\s*<div[^>]*>\n\s*<Label[^\n]*\n\s*<NamedListSelect/);
  });
});

describe("a form whose save runs", () => {
  it("takes no edit in the static route dialog", () => {
    const modal = read("src/components/routing/StaticRouteModal.tsx");
    assert.match(modal, /<fieldset disabled=\{saving\} className="min-w-0">\n\s*<Tabs/);
    const pickers = modal.match(/<(?:InterfaceSelect|InterfaceMultiSelect|VrfSelect|NamedListSelect)\n[\s\S]*?\n\s*\/>/g) ?? [];
    assert.ok(pickers.length >= 8);
    for (const picker of pickers) assert.match(picker, /disabled=\{saving[ }]/, picker);
  });

  it("takes no edit in the OSPF and OSPFv3 sections", () => {
    for (const path of ["src/components/ospf/OspfContent.tsx", "src/components/ospfv3/Ospfv3Content.tsx"]) {
      const source = read(path);
      for (const section of ["overview", "di", "advanced"]) {
        assert.ok(source.includes(`const ${section}Locked = !${section}Editing || ${section}Saving;`), `${path} ${section}`);
        assert.ok(!source.includes(`disabled={!${section}Editing`), `${path} ${section}`);
      }
      // The router ids of the graceful-restart helper: each one's remove, the add box and its button.
      const ids = source.slice(source.indexOf('{t("advanced.helperRouterIds")}'));
      assert.equal(ids.slice(0, ids.indexOf("<Plus")).match(/disabled=\{advancedLocked\}/g)?.length, 3, path);
    }
  });

  it("keeps the BGP tab, whose card shows the save's error", () => {
    const tabs = read("src/components/bgp/BgpContent.tsx").match(/<TabsTrigger [^>]*>/g) ?? [];
    assert.equal(tabs.length, 6);
    for (const tab of tabs) assert.match(tab, /disabled=\{writeBusy\}/);
  });
});
