import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { apiClient } from "./client";
import { inputService } from "./input";
import { lbService } from "./load-balancing";
import { loopbackService } from "./loopback";
import { sstpcService } from "./sstpc";

let posts: { url: string; body: { interface: string; operations: { op: string; value?: string }[] } }[] = [];
let answer: { success: boolean; error?: string | null } = { success: true };
mock.method(apiClient, "post", async (url: string, body: (typeof posts)[number]["body"]) => {
  posts.push({ url, body });
  return answer;
});

const ops = () => posts.map(({ body }) => body.operations);
const ifb = { name: "ifb0", type: "input", description: "a", disable: false, redirect: "eth1" };
const lo = {
  name: "lo", type: "loopback", description: "a", addresses: ["192.0.2.1/32", "192.0.2.2/32"],
  ip_source_validation: null, mirror_ingress: null, mirror_egress: null, redirect: null,
} as unknown as Parameters<typeof loopbackService.updateInterface>[1];

describe("input and loopback saves", () => {
  beforeEach(() => {
    posts = [];
    answer = { success: true };
  });

  it("creates an interface that has only a name", async () => {
    await inputService.createInterface({ name: "ifb0" });
    await loopbackService.createInterface({ name: "lo" });
    assert.deepEqual(ops(), [[{ op: "set_interface" }], [{ op: "set_interface" }]]);
  });

  it("sends nothing when an edit changed nothing", async () => {
    await inputService.updateInterface("ifb0", ifb, { description: "a", redirect: "eth1", disabled: false });
    await loopbackService.updateInterface("lo", lo, { description: "a", addresses: ["192.0.2.1/32", "192.0.2.2/32"], redirect: null });
    assert.deepEqual(posts, []);
  });

  it("sends only what changed, in the one commit and with no refresh after it", async () => {
    await inputService.updateInterface("ifb0", ifb, { description: "b", redirect: null, disabled: false });
    await loopbackService.updateInterface("lo", lo, { description: "a", addresses: ["192.0.2.2/32", "2001:db8::1/128"] });
    assert.deepEqual(ops(), [
      [{ op: "set_interface_description", value: "b" }, { op: "delete_redirect" }],
      [{ op: "delete_interface_address", value: "192.0.2.1/32" }, { op: "set_interface_address", value: "2001:db8::1/128" }],
    ]);
  });

  it("throws the device error of a refused commit, and no English text without one", async () => {
    const commits = [
      () => inputService.deleteInterface("ifb0"),
      () => loopbackService.deleteInterface("lo"),
      () => sstpcService.deleteInterface("sstpc0"),
      () => lbService.deleteBackend("web"),
    ];
    for (const commit of commits) {
      answer = { success: false, error: "device says no" };
      await assert.rejects(commit(), { message: "device says no" });
      answer = { success: false, error: null };
      await assert.rejects(commit(), { message: "" });
    }
  });

  it("replaces a typed sstpc password as typed, never deletes it, and skips one of only spaces", async () => {
    const stored = {
      name: "sstpc0", type: "sstpc", authentication: { username: "u", password: "***" },
    } as unknown as Parameters<typeof sstpcService.updateInterface>[1];
    for (const password of ["new ", "   "]) await sstpcService.updateInterface("sstpc0", stored, { password });
    await sstpcService.updateInterface("sstpc0", stored, { username: "v" });
    assert.deepEqual(ops(), [
      [{ op: "set_authentication_password", value: "new " }],
      // The batch route refuses "   " as a missing value, so nothing is sent for it.
      [{ op: "set_authentication_username", value: "v" }],
    ]);
  });
});
