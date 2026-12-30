import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { caughtMessage } from "../api-error";
import { isDescriptionProblem } from "../validators/description";
import { firewallIndexer } from "../search/indexers/firewall-indexer";
import { createSearchI18n, englishSearchI18n } from "../search/i18n";
import zhNavigation from "../../../messages/zh-CN/navigation.json";
import zhSearchIndex from "../../../messages/zh-CN/searchIndex.json";
import { apiClient } from "./client";
import { firewallGroupsService } from "./firewall-groups";
import {
  allFirewallGroups,
  draftOfType,
  GROUP_TYPES,
  groupDeleteOps,
  groupDraft,
  groupProblem,
  groupSaveOps,
  groupTypeEntry,
  includableGroups,
  isDynamicGroup,
  joinInterfaceMembers,
  NO_DRAFTS,
  PROBLEM_FIELD,
  splitInterfaceMembers,
  supportedGroupTypes,
  withDrafts,
  type GroupDraft,
  type GroupProblemKey,
} from "./firewall-groups-save-ops";
import type { FirewallGroup, FirewallGroupsCapabilities, GroupsConfigResponse, GroupType } from "./types/firewall-groups";

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const read = (file: string) => readFileSync(`${FRONTEND}/${file}`, "utf8");

const INCLUDE_TYPES: GroupType[] = [
  "address-group",
  "ipv6-address-group",
  "network-group",
  "ipv6-network-group",
  "port-group",
  "interface-group",
  "mac-group",
];

/** Two valid members per list type. */
const MEMBERS: Partial<Record<GroupType, [string, string]>> = {
  "address-group": ["10.0.0.1", "10.0.0.1-10.0.0.9"],
  "ipv6-address-group": ["2001:db8::1", "2001:db8::1-2001:db8::9"],
  "network-group": ["10.0.0.0/24", "0.0.0.0/0"],
  "ipv6-network-group": ["2001:db8::/32", "::/0"],
  "port-group": ["80", "http"],
  "interface-group": ["eth0", "eth*"],
  "mac-group": ["00:11:22:33:44:55", "00:11:22:33:44:66"],
  "domain-group": ["example.com", "www.example.com"],
};

/** The name patterns the backend serves (read from its mapper below). */
const NAME = "[-_a-zA-Z0-9][-_.a-zA-Z0-9]*";
const NAMES: Partial<Record<GroupType, string>> = {
  "domain-group": "[a-zA-Z_][-_.a-zA-Z0-9]*",
  "dynamic-ipv6-address-group": "[a-zA-Z0-9][-_.a-zA-Z0-9]*",
};

function caps(version: "1.4" | "1.5" = "1.5"): FirewallGroupsCapabilities {
  const remote = version === "1.5";
  return {
    version,
    group_types: Object.fromEntries(
      GROUP_TYPES.map(({ type, key }) => [
        key,
        {
          supported: type !== "remote-group" || remote,
          description: type,
          member_type: null,
          include: INCLUDE_TYPES.includes(type),
          name_pattern: NAMES[type] ?? NAME,
        },
      ]),
    ) as FirewallGroupsCapabilities["group_types"],
    features: { interface_patterns: !remote },
    ranges: remote ? { remote_group_interval: { min: 60, max: 2419200 } } : {},
    operations: {},
    statistics: { total_group_types: 0, total_operations: 0 },
  };
}

const group = (type: GroupType, patch: Partial<FirewallGroup> = {}): FirewallGroup => ({
  name: "G1",
  type,
  description: null,
  members: [],
  included_groups: [],
  interval: null,
  ...patch,
});

function config(...groups: FirewallGroup[]): GroupsConfigResponse {
  const lists = Object.fromEntries(
    GROUP_TYPES.map(({ type, list }) => [list, groups.filter((entry) => entry.type === type)]),
  );
  return { ...lists, total: groups.length, by_type: {} } as unknown as GroupsConfigResponse;
}

const draft = (type: GroupType, patch: Partial<GroupDraft> = {}): GroupDraft => ({ ...groupDraft(null), type, name: "G1", ...patch });
const edit = (original: FirewallGroup, patch: Partial<GroupDraft>) => groupSaveOps(original, { ...groupDraft(original), ...patch });
const problem = (original: FirewallGroup | null, patch: GroupDraft | Partial<GroupDraft>, groups = config()) =>
  groupProblem(original, { ...groupDraft(original), ...patch }, caps(), groups);

/** Everything a group of the type can hold. */
const full = (type: GroupType): FirewallGroup =>
  group(type, {
    description: "d",
    members: type === "remote-group" ? ["https://example.com/a"] : [...(MEMBERS[type] ?? [])],
    included_groups: INCLUDE_TYPES.includes(type) ? ["G2"] : [],
    interval: type === "remote-group" ? "4h" : null,
  });

describe("group types", () => {
  it("name the backend's capability keys, response lists and include flags, in one order", () => {
    const parse = readFileSync(`${FRONTEND}/../backend/vyos_mappers/firewall/groups_config_parse.py`, "utf8");
    const sections = [...parse.matchAll(/^ {4}\("(\w+)", "([\w-]+)", (?:"[\w-]+"|None), (True|False)\),$/gm)];
    assert.deepEqual(sections.map((m) => [m[1], m[2]]), GROUP_TYPES.map(({ list, type }) => [list, type]));
    assert.deepEqual(sections.filter((m) => m[3] === "True").map((m) => m[2]), INCLUDE_TYPES);
    const builder = readFileSync(`${FRONTEND}/../backend/vyos_builders/firewall/groups_batch_builder.py`, "utf8");
    const rows = [...builder.matchAll(/^ {4}\("(\w+)", "([\w-]+)", "[^"]+", (?:"\w+"|None), (?:"(\w+)"|None), (?:True|False)\),$/gm)];
    assert.deepEqual(
      rows.map((m) => [m[1], m[2], m[3] ?? null]),
      GROUP_TYPES.map(({ key, type, members }) => [key, type, type === "remote-group" ? "url" : (members?.op ?? null)]),
    );
  });

  it("list every group in table order and only the supported types", () => {
    const groups = GROUP_TYPES.map(({ type }) => group(type));
    assert.deepEqual(allFirewallGroups(config(...[...groups].reverse())), groups);
    assert.deepEqual(supportedGroupTypes(caps("1.5")).map(({ type }) => type), GROUP_TYPES.map(({ type }) => type));
    assert.equal(supportedGroupTypes(caps("1.4")).some(({ type }) => type === "remote-group"), false);
    assert.deepEqual(GROUP_TYPES.filter(({ type }) => isDynamicGroup(type)).map(({ type }) => type), [
      "dynamic-address-group",
      "dynamic-ipv6-address-group",
    ]);
  });
});

describe("group ops", () => {
  it("create, leave alone, clear and delete a group of every type", () => {
    for (const { type, key, members } of GROUP_TYPES) {
      const stored = full(type);
      const memberOps = (action: string) => stored.members.map((value) => ({ op: `${action}_${key}_${members?.op}`, value }));
      const remote = type === "remote-group";
      const include = INCLUDE_TYPES.includes(type);
      assert.deepEqual(
        groupSaveOps(null, groupDraft(stored)),
        [
          { op: `set_${key}` },
          { op: `set_${key}_description`, value: "d" },
          ...(remote ? [{ op: "set_remote_group_url", value: "https://example.com/a" }, { op: "set_remote_group_interval", value: "4h" }] : memberOps("set")),
          ...(include ? [{ op: `set_${key}_include`, value: "G2" }] : []),
        ],
        type,
      );
      assert.deepEqual(groupSaveOps(null, draft(type)), [{ op: `set_${key}` }], type);
      assert.deepEqual(groupSaveOps(stored, groupDraft(stored)), [], type);
      assert.deepEqual(
        edit(stored, { description: " ", members: [], interval: "", included_groups: [] }),
        [
          { op: `delete_${key}_description` },
          ...(remote ? [{ op: "delete_remote_group_interval" }] : memberOps("delete")),
          ...(include ? [{ op: `delete_${key}_include`, value: "G2" }] : []),
        ],
        type,
      );
      assert.deepEqual(groupDeleteOps(type), [{ op: `delete_${key}` }]);
    }
  });

  it("send only what an edit adds and removes", () => {
    const stored = group("address-group", { description: "old", members: ["10.0.0.1", "10.0.0.2"], included_groups: ["A", "B"] });
    assert.deepEqual(edit(stored, { description: " new ", members: ["10.0.0.2", " 10.0.0.3 ", ""], included_groups: ["B", "C"] }), [
      { op: "set_address_group_description", value: "new" },
      { op: "delete_address_group_address", value: "10.0.0.1" },
      { op: "set_address_group_address", value: "10.0.0.3" },
      { op: "delete_address_group_include", value: "A" },
      { op: "set_address_group_include", value: "C" },
    ]);
  });

  it("see another spelling of a stored member as no change, delete the stored text and set the typed one", () => {
    const cases: [GroupType, string, string][] = [
      ["ipv6-address-group", "2001:db8::1", "2001:DB8:0::1"],
      ["ipv6-address-group", "2001:db8::1-2001:db8::9", "2001:DB8::1-2001:db8:0::9"],
      ["ipv6-network-group", "2001:db8::/32", "2001:DB8:0::/32"],
      ["mac-group", "aa:bb:cc:dd:ee:ff", "AA:BB:CC:DD:EE:FF"],
      ["domain-group", "example.com", "Example.COM"],
    ];
    for (const [type, stored, typed] of cases) {
      const { key, members } = groupTypeEntry(type);
      const original = group(type, { members: [stored] });
      assert.deepEqual(edit(original, { members: [typed] }), [], typed);
      assert.deepEqual(edit(original, { members: [stored, typed] }), [], typed);
      assert.deepEqual(edit(original, { members: [] }), [{ op: `delete_${key}_${members!.op}`, value: stored }]);
      assert.deepEqual(groupSaveOps(null, draft(type, { members: [typed, stored] })), [
        { op: `set_${key}` },
        { op: `set_${key}_${members!.op}`, value: typed },
      ]);
    }
    // A service name is compared as typed.
    assert.equal(edit(group("port-group", { members: ["http"] }), { members: ["HTTP"] }).length, 2);
  });

  it("remove one of two stored spellings of a member", () => {
    const stored = group("ipv6-address-group", { members: ["2001:db8::1", "2001:DB8::1"] });
    assert.deepEqual(edit(stored, {}), []);
    assert.deepEqual(edit(stored, { members: ["2001:db8::1"] }), [{ op: "delete_ipv6_address_group_address", value: "2001:DB8::1" }]);
    assert.equal(edit(stored, { members: [] }).length, 2);
  });

  it("send nothing for an unchanged URL, masked or not, and never delete it", () => {
    for (const url of ["https://user:***@example.com/a", "https://***@example.com/a", "https://example.com/a"]) {
      const stored = group("remote-group", { members: [url] });
      assert.deepEqual(edit(stored, { url: ` ${url} ` }), []);
      assert.deepEqual(edit(stored, { url: "" }), []);
      assert.deepEqual(edit(stored, { url: "https://user:new@example.com/a" }), [
        { op: "set_remote_group_url", value: "https://user:new@example.com/a" },
      ]);
    }
  });

  it("name only ops the builder has, and all but the URL delete", () => {
    const builder = readFileSync(`${FRONTEND}/../backend/vyos_builders/firewall/groups_batch_builder.py`, "utf8");
    const known = new Set([...builder.matchAll(/def ((?:set|delete)_\w+)\(/g)].map((match) => match[1]));
    const emitted = new Set<string>();
    for (const { type } of GROUP_TYPES) {
      const stored = full(type);
      for (const ops of [
        groupSaveOps(null, groupDraft(stored)),
        edit(stored, { description: "", members: [], url: "", interval: "", included_groups: [] }),
        groupDeleteOps(type),
      ]) {
        ops.forEach(({ op }) => emitted.add(op));
      }
    }
    assert.deepEqual([...emitted].filter((op) => !known.has(op)), []);
    // A remote group without a URL is refused, so the screen changes the URL and never deletes it.
    assert.deepEqual([...known].filter((op) => !emitted.has(op)), ["delete_remote_group_url"]);
    assert.equal(known.size, 78);
  });
});

describe("group draft", () => {
  it("keeps the name and description when the type changes, and nothing else", () => {
    const filled = { ...groupDraft(full("address-group")), url: "x", interval: "4h" };
    assert.deepEqual(draftOfType(filled, "remote-group"), draft("remote-group", { description: "d" }));
  });

  it("shows a remote group's URL in its own field, not as a member", () => {
    const loaded = groupDraft(full("remote-group"));
    assert.deepEqual([loaded.url, loaded.interval, loaded.members], ["https://example.com/a", "4h", []]);
  });

  it("saves the text left in the add box, once whatever its spelling, and checks it", () => {
    const stored = group("ipv6-address-group", { members: ["2001:db8::1"] });
    const typed = (members: string) => withDrafts(groupDraft(stored), { members });
    assert.deepEqual(groupSaveOps(stored, typed(" 2001:db8::2 ")), [{ op: "set_ipv6_address_group_address", value: "2001:db8::2" }]);
    assert.deepEqual(groupSaveOps(stored, typed("2001:DB8::1")), []);
    assert.deepEqual(problem(stored, typed("nope")), { problem: "ipv6AddressInvalid", params: { value: "nope" } });
    assert.deepEqual(withDrafts(groupDraft(stored), NO_DRAFTS), groupDraft(stored));
    // A remote or dynamic group has no add box.
    for (const type of ["remote-group", "dynamic-address-group"] as const) {
      assert.deepEqual(withDrafts(draft(type), { members: "x" }), draft(type));
    }
  });

  it("edits interface names and patterns as one list", () => {
    assert.deepEqual(splitInterfaceMembers(["eth0", "eth*", "wg0"]), { names: ["eth0", "wg0"], patterns: ["eth*"] });
    assert.deepEqual(joinInterfaceMembers(["eth0", "wg0"], ["eth*", "eth0"]), ["eth0", "wg0", "eth*"]);
  });
});

describe("group save check", () => {
  it("passes an empty group of every type but remote", () => {
    for (const { type } of GROUP_TYPES) {
      assert.equal(problem(null, draft(type))?.problem, type === "remote-group" ? "urlRequired" : undefined, type);
      assert.equal(problem(null, groupDraft(full(type))), null, type);
    }
  });

  it("checks each member as the lab does", () => {
    const cases: [GroupType, GroupProblemKey, string[], string[]][] = [
      ["address-group", "addressInvalid", ["10.0.0.1-10.0.0.1"], ["10.0.0.0/24", "!10.0.0.1", "10.0.0.2-10.0.0.1", "10.0.0.1 - 10.0.0.2", "010.0.0.1", "2001:db8::1"]],
      ["ipv6-address-group", "ipv6AddressInvalid", ["::1"], ["fe80::1%eth0", "::ffff:1.2.3.4", "2001:db8::9-2001:db8::1", "2001:db8::/32", "10.0.0.1"]],
      ["network-group", "networkInvalid", ["10.0.0.1/32"], ["10.0.0.0", "10.0.0.1/24", "2001:db8::/32"]],
      ["ipv6-network-group", "ipv6NetworkInvalid", ["2001:db8::1/128"], ["2001:db8::", "2001:db8::1/64", "10.0.0.0/8"]],
      ["port-group", "portInvalid", ["1", "65535", "80-90", "ftp-data"], ["0", "65536", "90-80", "80,443", "!80", "!http"]],
      ["interface-group", "interfaceInvalid", ["eth1.100", "eth*"], ["!eth0", "eth0 eth1", "eth'0", 'eth"0']],
      ["mac-group", "macInvalid", ["AA:bb:cc:00:11:22"], ["aa-bb-cc-00-11-22", "!00:11:22:33:44:55"]],
      ["domain-group", "domainInvalid", ["a.example"], ["*.example.com", "a_b.example.com"]],
    ];
    for (const [type, key, good, bad] of cases) {
      assert.equal(problem(null, draft(type, { members: good })), null, type);
      for (const value of bad) {
        assert.deepEqual(problem(null, draft(type, { members: [...good, value] })), { problem: key, params: { value } }, value);
      }
    }
  });

  it("never blocks an edit on a stored value, and refuses the same value once it is new", () => {
    const stored = group("address-group", { description: "it's", members: ["10.0.0.0/24"] });
    assert.equal(problem(stored, { members: ["10.0.0.0/24", "10.0.0.1"] }), null);
    assert.equal(problem(stored, { members: ["10.0.1.0/24"] })?.problem, "addressInvalid");
    assert.equal(problem(stored, { description: "it's new" })?.problem, "descriptionQuote");
    const remote = group("remote-group", { members: ["ftp://old"], interval: "1s" });
    assert.equal(problem(remote, { description: "x" }), null);
  });

  it("checks a new name against the served pattern as a whole and the groups of its type", () => {
    const taken = config(group("address-group"), group("network-group", { name: "NET" }));
    const named = (type: GroupType, name: string) => problem(null, draft(type, { name }), taken)?.problem ?? null;
    assert.equal(named("address-group", "  "), "nameRequired");
    for (const bad of ["a+b", "a b", ".a", "a\nb", "a'", "ä"]) assert.equal(named("address-group", bad), "nameInvalid", bad);
    for (const good of ["-a", "_a.b", "1", "NET", "g1"]) assert.equal(named("address-group", good), null, good);
    assert.equal(named("address-group", " G1 "), "alreadyConfigured");
    assert.equal(named("domain-group", "1a"), "nameInvalid");
    assert.equal(named("dynamic-ipv6-address-group", "_a"), "nameInvalid");
    // An edit keeps its stored name, whatever the pattern says.
    assert.equal(problem(group("address-group", { name: "a+b" }), { description: "x" }, taken), null);
  });

  it("uses the name patterns the backend serves", () => {
    const mapper = readFileSync(`${FRONTEND}/../backend/vyos_mappers/firewall/groups.py`, "utf8");
    assert.ok(mapper.includes(`GROUP_NAME_PATTERN = r"${NAME}"`));
    for (const [type, pattern] of Object.entries(NAMES)) assert.ok(mapper.includes(`"${type}": r"${pattern}"`), type);
  });

  it("wants a real http(s) URL and the credentials typed again when the URL changes", () => {
    const masked = group("remote-group", { members: ["https://user:***@example.com/a"] });
    const url = (value: string, original: FirewallGroup | null = masked) =>
      problem(original, original ? { url: value } : draft("remote-group", { url: value }))?.problem ?? null;
    assert.equal(url("https://user:***@example.com/a"), null);
    assert.equal(url(" "), "urlRequired");
    for (const value of ["https://user:***@example.com/b", "https://other:***@example.com/a", "https://***@example.com/a", "HTTPS://***@example.com"]) {
      assert.equal(url(value), "urlMasked", value);
    }
    for (const value of ["https://user:new@example.com/b", "http://example.com/***", "https://example.com/?a=@***", "https://[2001:db8::1]/a", "https://tok***@example.com"]) {
      assert.equal(url(value), null, value);
    }
    for (const value of ["example.com/a", "ftp://example.com", "https://", "https:///a", "https://user:pw@/a", "https://:80/a", "https://example.com/a b", "https://example.com/'"]) {
      assert.equal(url(value, null), "urlInvalid", value);
    }
    // The error line shows the URL without its password.
    assert.deepEqual(problem(null, draft("remote-group", { url: "https://user:pw@/a" })), {
      problem: "urlInvalid",
      params: { value: "https://user:***@/a" },
    });
  });

  it("takes an interval in seconds or units inside the served range", () => {
    const interval = (value: string) => problem(null, draft("remote-group", { url: "https://example.com", interval: value }));
    for (const ok of ["", "60", " 060 ", "2419200", "60s", "1m", "4h", "1d12h", "4w", "30s30s"]) assert.equal(interval(ok), null, ok);
    for (const bad of ["59", "0", "2419201", "59s", "5w", "0s", "4w1s", "4H", "4 h", "4h30", "1.5h", "-60", "h", "1y"]) {
      assert.deepEqual(interval(bad), { problem: "intervalInvalid", params: { value: bad, min: 60, max: 2419200 } }, bad);
    }
    assert.deepEqual(edit(full("remote-group"), { interval: " 0120 " }), [{ op: "set_remote_group_interval", value: "120" }]);
  });

  it("refuses a padded count of an interval with units, which the backend does not write", () => {
    const interval = (value: string) => problem(null, draft("remote-group", { url: "https://example.com", interval: value }));
    for (const bad of ["04h", "1d012h", "1d02h", "060s", "00001d012h"]) {
      assert.deepEqual(interval(bad), { problem: "intervalInvalid", params: { value: bad, min: 60, max: 2419200 } }, bad);
    }
    // A plain whole number is sent without its zeros, so it is checked as that number.
    assert.equal(interval("03600"), null);
    assert.deepEqual(edit(full("remote-group"), { interval: "03600" }), [{ op: "set_remote_group_interval", value: "3600" }]);
    // Only a changed interval is checked: a stored padded one does not block another edit.
    const stored = { ...full("remote-group"), interval: "04h" };
    assert.equal(problem(stored, { ...groupDraft(stored), description: "other" }), null);
    assert.equal(problem(stored, { ...groupDraft(stored), interval: "05h" })?.problem, "intervalInvalid");
  });

  it("counts a description in bytes on one line", () => {
    const described = (description: string) => problem(null, draft("dynamic-address-group", { description }))?.problem ?? null;
    assert.equal(described("中".repeat(85)), null);
    assert.equal(described("中".repeat(86)), "descriptionTooLong");
    assert.equal(described('a"b'), "descriptionQuote");
    assert.equal(described("a\nb"), "descriptionMultiline");
  });

  it("has a text in both catalogs for every problem, reading exactly the values it carries", () => {
    const remote = (patch: Partial<GroupDraft>) => draft("remote-group", { url: "https://example.com", ...patch });
    const found = [
      draft("address-group", { name: "" }),
      draft("address-group", { name: "a+b" }),
      draft("address-group"),
      draft("mac-group", { description: "'" }),
      draft("mac-group", { description: "x".repeat(256) }),
      draft("mac-group", { description: "a\nb" }),
      ...GROUP_TYPES.filter(({ members }) => members).map(({ type }) => draft(type, { name: "N", members: ["!"] })),
      remote({ url: "" }),
      remote({ url: "x" }),
      remote({ url: "https://***@example.com" }),
      remote({ interval: "1" }),
    ].map((patch) => problem(null, patch, config(group("address-group")))!);
    assert.deepEqual(found.map((issue) => issue.problem).sort(), Object.keys(PROBLEM_FIELD).sort());
    for (const locale of ["en", "zh-CN"]) {
      const { errors } = JSON.parse(read(`messages/${locale}/firewallGroups.json`));
      const common = JSON.parse(read(`messages/${locale}/common.json`));
      const shared = Object.keys(PROBLEM_FIELD).filter((key) => key === "alreadyConfigured" || isDescriptionProblem(key));
      for (const key of shared) assert.equal(key in errors, false, `${locale} ${key}`);
      const texts = { ...errors, ...Object.fromEntries(shared.map((key) => [key, common[key]])) };
      assert.deepEqual(Object.keys(texts).sort(), Object.keys(PROBLEM_FIELD).sort(), locale);
      for (const { problem: key, params } of found) {
        const reads = [...new Set([...texts[key].matchAll(/\{(\w+)\}/g)].map((match) => match[1]))].sort();
        assert.deepEqual(reads, Object.keys(params).sort(), `${locale} ${key}`);
      }
    }
  });
});

describe("includable groups", () => {
  const named = (name: string, ...included_groups: string[]) => group("interface-group", { name, included_groups });
  const names = (groups: FirewallGroup[], name: string) => includableGroups(config(...groups), "interface-group", name).map((g) => g.name);

  it("leave out the group itself and every group that reaches it, at any depth", () => {
    const chain = [named("A"), named("B", "A"), named("C", "B"), named("D")];
    assert.deepEqual(names(chain, "A"), ["D"]);
    assert.deepEqual(names([...chain].reverse(), "A"), ["D"]);
    assert.deepEqual(names(chain, "B"), ["A", "D"]);
    assert.deepEqual(names(chain, "C"), ["A", "B", "D"]);
    assert.deepEqual(names(chain, ""), ["A", "B", "C", "D"]);
  });

  it("allow two paths to one group", () => {
    assert.deepEqual(names([named("A", "B"), named("B", "C"), named("C")], "A"), ["B", "C"]);
  });

  it("offer only groups of the type, and keep a stored include the config no longer has", () => {
    const groups = config(named("A", "GONE"), group("address-group", { name: "ADDR" }));
    assert.deepEqual(includableGroups(groups, "interface-group", "A"), [{ name: "GONE" }]);
  });
});

describe("firewall groups client", () => {
  const original = { get: apiClient.get, post: apiClient.post };
  afterEach(() => Object.assign(apiClient, original));

  function answer(result: { success: boolean; error?: string }) {
    const sent: unknown[] = [];
    apiClient.post = (async (endpoint: string, body: unknown) => {
      sent.push([endpoint, body]);
      return result;
    }) as typeof apiClient.post;
    return sent;
  }

  it("commits each write once on the stored or trimmed name, with no re-read after it", async () => {
    const sent = answer({ success: true });
    const stored = group("port-group", { members: ["80"] });
    await firewallGroupsService.createGroup(draft("port-group", { name: " NEW " }));
    await firewallGroupsService.updateGroup(stored, { ...groupDraft(stored), name: "OTHER", members: ["443"] });
    await firewallGroupsService.deleteGroup(stored);
    const batch = "/vyos/firewall/groups/batch";
    assert.deepEqual(sent, [
      [batch, { group_name: "NEW", operations: [{ op: "set_port_group" }] }],
      [batch, { group_name: "G1", operations: [{ op: "delete_port_group_port", value: "80" }, { op: "set_port_group_port", value: "443" }] }],
      [batch, { group_name: "G1", operations: [{ op: "delete_port_group" }] }],
    ]);
  });

  it("posts nothing for an untouched group", async () => {
    const sent = answer({ success: false, error: "posted" });
    for (const { type } of GROUP_TYPES) {
      assert.deepEqual(await firewallGroupsService.updateGroup(full(type), groupDraft(full(type))), { success: true });
    }
    assert.deepEqual(sent, []);
  });

  it("throws a refused commit so that the screen shows the device's text", async () => {
    const stored = group("mac-group");
    const writes = [
      () => firewallGroupsService.createGroup(draft("mac-group")),
      () => firewallGroupsService.updateGroup(stored, { ...groupDraft(stored), description: "x" }),
      () => firewallGroupsService.deleteGroup(stored),
    ];
    const shown = async (write: () => Promise<unknown>) => {
      try {
        await write();
      } catch (err) {
        return caughtMessage(err, "fallback");
      }
      return "saved";
    };
    answer({ success: false, error: "Group is in use" });
    for (const write of writes) assert.equal(await shown(write), "Group is in use");
    answer({ success: false });
    for (const write of writes) assert.equal(await shown(write), "fallback");
  });

  it("feeds every type to the search, with no member count for a dynamic group", async () => {
    const groups = config(...GROUP_TYPES.map(({ type }) => group(type)));
    apiClient.get = (async (endpoint: string) => {
      if (endpoint === "/vyos/firewall/groups/config") return groups;
      throw new Error("not under test");
    }) as typeof apiClient.get;
    const warn = console.warn;
    console.warn = () => {};
    try {
      const zh = createSearchI18n("zh-CN", { searchIndex: zhSearchIndex, navigation: zhNavigation });
      const en = await firewallIndexer.index(englishSearchI18n, () => true);
      const cn = await firewallIndexer.index(zh, () => true);
      assert.deepEqual(en.map((result) => result.id), GROUP_TYPES.map(({ type }) => `fw-group-${type}-G1`));
      assert.equal(en[0].description, "Address Group with 0 members");
      assert.deepEqual(en.slice(-2).map((result) => result.description), ["Dynamic Address Group", "Dynamic IPv6 Address Group"]);
      assert.deepEqual(cn.slice(-2).map((result) => result.description), ["动态地址组", "动态 IPv6 地址组"]);
    } finally {
      console.warn = warn;
    }
  });
});
