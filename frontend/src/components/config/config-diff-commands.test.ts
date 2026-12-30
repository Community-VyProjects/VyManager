import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ConfigModification, ConfigNode } from "@/lib/api/config";
import { diffCommands } from "./config-diff-commands";
import { MASK } from "./pending-changes";

const node = (path: string, value: unknown): ConfigNode => ({ path: path.split(" "), value });
const added = (...nodes: ConfigNode[]) => diffCommands({ added: nodes, modified: [], removed: [] });
const removed = (...nodes: ConfigNode[]) => diffCommands({ added: [], modified: [], removed: nodes });
const modified = (path: string, before: unknown, after: unknown) => {
  const change: ConfigModification = { path: path.split(" "), old: before, new: after };
  return diffCommands({ added: [], modified: [change], removed: [] });
};

describe("diffCommands", () => {
  it("keeps a name with dots one word", () => {
    assert.deepEqual(added(node("protocols static route 172.16.0.0/12", { blackhole: {} })), [
      "set protocols static route 172.16.0.0/12 blackhole",
    ]);
    assert.deepEqual(modified("system static-host-mapping host-name nas.example.com inet", "192.0.2.1", "192.0.2.2"), [
      "delete system static-host-mapping host-name nas.example.com inet 192.0.2.1",
      "set system static-host-mapping host-name nas.example.com inet 192.0.2.2",
    ]);
    assert.deepEqual(removed(node("system domain-search example.com", {})), ["delete system domain-search example.com"]);
  });

  it("quotes a name that is not one plain word", () => {
    assert.deepEqual(added({ path: ["service", "x", "my name"], value: { "it's": "a b" } }), [
      "set service x 'my name' 'it'\\''s' 'a b'",
    ]);
  });

  it("lists what was added, then modified, then removed, two changes at one path both", () => {
    assert.deepEqual(
      diffCommands({
        added: [node(`service snmp community ${MASK}`, {}), node(`service snmp community ${MASK}`, {})],
        modified: [{ path: ["system", "host-name"], old: "r1", new: "r2" }],
        removed: [node("service ntp", {})],
      }),
      [
        `set service snmp community ${MASK}`,
        `set service snmp community ${MASK}`,
        "delete system host-name r1",
        "set system host-name r2",
        "delete service ntp",
      ],
    );
  });

  it("sets an added subtree leaf by leaf, a multi-value leaf once per value, a valueless node by its path", () => {
    assert.deepEqual(
      added(
        node("system name-server", ["192.0.2.1", "192.0.2.2"]),
        node("system option", { "reboot-on-panic": {} }),
        node("system host-name", "r1"),
      ),
      [
        "set system name-server 192.0.2.1",
        "set system name-server 192.0.2.2",
        "set system option reboot-on-panic",
        "set system host-name r1",
      ],
    );
  });

  it("deletes a removed subtree or leaf by its path, whatever values it holds", () => {
    assert.deepEqual(
      removed(node("system option", { "reboot-on-panic": {} }), node("system host-name", "r1"), node("system name-server", ["a", "b"])),
      ["delete system option", "delete system host-name", "delete system name-server"],
    );
  });

  it("takes a block that is twice in a backup file as one node", () => {
    const twice = [{ address: "192.0.2.1/24" }, { mtu: "1400" }];
    assert.deepEqual(added(node("interfaces dummy dum0", twice)), [
      "set interfaces dummy dum0 address 192.0.2.1/24",
      "set interfaces dummy dum0 mtu 1400",
    ]);
    assert.deepEqual(removed(node("interfaces dummy dum0", twice)), ["delete interfaces dummy dum0"]);
    assert.deepEqual(modified("interfaces dummy dum0", { mtu: "1500" }, twice), [
      "delete interfaces dummy dum0",
      "set interfaces dummy dum0 address 192.0.2.1/24",
      "set interfaces dummy dum0 mtu 1400",
    ]);
  });

  it("turns a modified multi-value leaf into deletes of the dropped values and sets of the new ones", () => {
    assert.deepEqual(modified("system name-server", ["a", "b"], ["a", "c"]), [
      "delete system name-server b",
      "set system name-server c",
    ]);
    assert.deepEqual(modified("system host-name", "r1", "r2"), ["delete system host-name r1", "set system host-name r2"]);
    // A one-value multi leaf parses as a plain value: the old value goes before the new one is set.
    assert.deepEqual(modified("system name-server", "b", "a"), ["delete system name-server b", "set system name-server a"]);
  });

  it("rewrites a multi-value leaf whose order changed", () => {
    assert.deepEqual(modified("system name-server", ["a", "b"], ["b", "a"]), [
      "delete system name-server",
      "set system name-server b",
      "set system name-server a",
    ]);
    assert.deepEqual(modified("system name-server", ["a", "b"], ["c", "a"]), [
      "delete system name-server",
      "set system name-server c",
      "set system name-server a",
    ]);
  });

  it("rewrites a multi-value leaf with a hidden value, which reads the same when it changed", () => {
    const path = "system config-management commit-archive location";
    const [hidden, other] = [`sftp://vyos:${MASK}@192.0.2.9/cfg`, "scp://192.0.2.8/cfg"];
    assert.deepEqual(modified(path, [hidden, other], [hidden, other]), [
      `delete ${path}`,
      `set ${path} 'sftp://vyos:${MASK}@192.0.2.9/cfg'`,
      `set ${path} ${other}`,
    ]);
  });

  it("prints an empty value as ''", () => {
    assert.deepEqual(added(node("system description", "")), ["set system description ''"]);
  });

  it("quotes a value the shell would split or expand, and leaves the mask of a hidden one bare", () => {
    assert.deepEqual(added(node("system login banner pre-login", "it's $HOME; ok"), node("system note", "a[1]")), [
      "set system login banner pre-login 'it'\\''s $HOME; ok'",
      "set system note 'a[1]'",
    ]);
    assert.deepEqual(added(node("system login user a authentication encrypted-password", MASK)), [
      `set system login user a authentication encrypted-password ${MASK}`,
    ]);
  });

  it("deletes a changed value that is hidden by the leaf's path, not by its mask", () => {
    const password = "system login user a authentication encrypted-password";
    assert.deepEqual(modified(password, MASK, MASK), [`delete ${password}`, `set ${password} ${MASK}`]);
    const location = "system config-management commit-archive location";
    assert.deepEqual(modified(location, `sftp://vyos:${MASK}@192.0.2.9/cfg`, "scp://192.0.2.8/cfg"), [
      `delete ${location}`,
      `set ${location} scp://192.0.2.8/cfg`,
    ]);
    // What only the boot file gave is hidden with a longer mask.
    assert.deepEqual(modified("system host-name", "****************", "r2"), ["delete system host-name", "set system host-name r2"]);
  });
});
