import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isAllowFrom,
  isListenAddress,
  normalizeConfig,
  sshOps,
  sshProblem,
  sshRanges,
  sshServiceOps,
  type SSHRanges,
} from "./ssh-save-ops";
import { sshService, type BatchOperation, type SSHCapabilities, type SSHConfig } from "./ssh";
import { apiClient } from "./client";

const V14 = { fido: false, trusted_user_ca: false };
const V15 = { fido: true, trusted_user_ca: true };

const RANGE = { min: 1, max: 65535 };
const CAPS: SSHCapabilities = {
  version: "1.4",
  features: V14,
  values: {
    loglevels: ["quiet", "fatal", "error", "info", "verbose"],
    ciphers: ["aes256-ctr", "aes128-ctr"],
    macs: ["hmac-sha2-256", "hmac-sha2-512"],
    key_exchanges: ["curve25519-sha256"],
    hostkey_algorithms: ["ssh-ed25519"],
    pubkey_accepted_algorithms: ["ssh-ed25519"],
  },
  ranges: {
    port: RANGE,
    client_keepalive_interval: RANGE,
    dynamic_protection_block_time: RANGE,
    dynamic_protection_detect_time: RANGE,
    dynamic_protection_threshold: RANGE,
    rekey_data: RANGE,
    rekey_time: RANGE,
  },
  defaults: { port: "22", loglevel: "info" },
};
const RANGES = sshRanges(CAPS) as SSHRanges;

const EMPTY: SSHConfig = {
  configured: true,
  ports: [],
  listen_addresses: [],
  vrfs: [],
  disable_host_validation: false,
  disable_password_authentication: false,
  loglevel: null,
  client_keepalive_interval: null,
  ciphers: [],
  macs: [],
  key_exchanges: [],
  hostkey_algorithms: [],
  pubkey_accepted_algorithms: [],
  trusted_user_ca: null,
  access_control: { allow_users: [], allow_groups: [], deny_users: [], deny_groups: [] },
  dynamic_protection: { enabled: false, allow_from: [], block_time: null, detect_time: null, threshold: null },
  fido: { pin_required: false, touch_required: false },
  rekey: { data: null, time: null },
};

const STORED: SSHConfig = {
  ...EMPTY,
  ports: ["22", "2222"],
  listen_addresses: ["192.0.2.1"],
  vrfs: ["default"],
  disable_host_validation: true,
  disable_password_authentication: true,
  loglevel: "verbose",
  client_keepalive_interval: "180",
  ciphers: ["aes256-ctr", "aes128-ctr"],
  macs: ["hmac-sha2-256"],
  access_control: { allow_users: ["vyos"], allow_groups: ["users"], deny_users: ["guest"], deny_groups: ["tg"] },
  dynamic_protection: { enabled: true, allow_from: ["192.0.2.0/24"], block_time: "120", detect_time: null, threshold: "10" },
  rekey: { data: "100", time: "60" },
};

function edit(patch: Partial<SSHConfig>, from: SSHConfig = STORED): SSHConfig {
  return { ...from, ...patch };
}

describe("ranges", () => {
  it("reads every range from capabilities, or null when one is missing", () => {
    assert.deepEqual(RANGES.port, RANGE);
    assert.equal(sshRanges(null), null);
    assert.equal(sshRanges({ ranges: { port: RANGE } }), null);
  });
});

describe("save check", () => {
  it("passes the stored config and a blank one", () => {
    assert.equal(sshProblem(STORED, RANGES), null);
    assert.equal(sshProblem(EMPTY, RANGES), null);
  });

  it("rejects values the lab validators refuse", () => {
    assert.deepEqual(sshProblem(edit({ ports: ["0"] }), RANGES), {
      key: "portInvalid",
      values: { port: "0", min: 1, max: 65535 },
    });
    assert.deepEqual(sshProblem(edit({ listen_addresses: ["192.0.2"] }), RANGES), {
      key: "listenAddressInvalid",
      values: { address: "192.0.2" },
    });
    assert.deepEqual(
      sshProblem(edit({ access_control: { ...STORED.access_control, allow_users: ["bad name"] } }), RANGES),
      { key: "userInvalid", values: { name: "bad name" } },
    );
    assert.deepEqual(
      sshProblem(edit({ access_control: { ...STORED.access_control, deny_groups: ["Admins"] } }), RANGES),
      { key: "groupInvalid", values: { name: "Admins" } },
    );
    assert.deepEqual(
      sshProblem(edit({ dynamic_protection: { ...STORED.dynamic_protection, allow_from: ["192.0.2.1/24"] } }), RANGES),
      { key: "allowFromInvalid", values: { value: "192.0.2.1/24" } },
    );
    assert.deepEqual(sshProblem(edit({ client_keepalive_interval: "70000" }), RANGES), {
      key: "keepaliveRange",
      values: RANGE,
    });
    assert.deepEqual(sshProblem(edit({ rekey: { data: null, time: "60" } }), RANGES), { key: "rekeyDataRequired" });
  });

  it("takes a port at both bounds, padded or not, and refuses a sign, exponent, fraction or 11 digits", () => {
    for (const port of ["1", "65535", " 2222 ", "022", "065535", "00000000022"]) {
      assert.equal(sshProblem(edit({ ports: [port] }), RANGES), null, port);
    }
    // A blank entry is dropped, not checked.
    assert.equal(sshProblem(edit({ ports: ["22", " "] }), RANGES), null);
    for (const port of ["0", "65536", "-22", "+22", "1e3", "22.5", "12345678901", "2 2"]) {
      assert.deepEqual(sshProblem(edit({ ports: [port] }), RANGES), { key: "portInvalid", values: { port, ...RANGE } }, port);
    }
    // A padded port is checked, and named, by its number.
    for (const [port, named] of [["065536", "65536"], ["000", "0"], [" 012345678901 ", "12345678901"]]) {
      assert.deepEqual(sshProblem(edit({ ports: [port] }), RANGES), { key: "portInvalid", values: { port: named, ...RANGE } }, port);
    }
  });

  it("takes each number at both bounds, padded or not, and refuses a sign, exponent, fraction or 11 digits", () => {
    const dp = STORED.dynamic_protection;
    const fields: [string, (value: string | null) => SSHConfig][] = [
      ["keepaliveRange", (value) => edit({ client_keepalive_interval: value })],
      ["blockTimeRange", (value) => edit({ dynamic_protection: { ...dp, block_time: value } })],
      ["detectTimeRange", (value) => edit({ dynamic_protection: { ...dp, detect_time: value } })],
      ["thresholdRange", (value) => edit({ dynamic_protection: { ...dp, threshold: value } })],
      ["rekeyDataRange", (value) => edit({ rekey: { data: value, time: null } })],
      ["rekeyTimeRange", (value) => edit({ rekey: { data: "100", time: value } })],
    ];
    for (const [key, withValue] of fields) {
      for (const value of [null, "", "  ", "1", "65535", " 180 ", "0180", "065535", "00000000180"]) {
        assert.equal(sshProblem(withValue(value), RANGES), null, `${key} ${value}`);
      }
      for (const value of ["0", "65536", "-180", "+180", "1e3", "18.5", "065536", "000", "12345678901"]) {
        assert.deepEqual(sshProblem(withValue(value), RANGES), { key, values: RANGE }, `${key} ${value}`);
      }
    }
  });

  it("ignores dynamic-protection fields while it is off", () => {
    const off = { enabled: false, allow_from: ["nope"], block_time: "0", detect_time: null, threshold: null };
    assert.equal(sshProblem(edit({ dynamic_protection: off }), RANGES), null);
  });

  it("rejects duplicates after trimming and canonical form", () => {
    assert.deepEqual(sshProblem(edit({ ports: ["22", " 022 "] }), RANGES), {
      key: "duplicate",
      values: { value: "22" },
    });
    assert.deepEqual(sshProblem(edit({ ports: ["02222", "2222"] }), RANGES), {
      key: "duplicate",
      values: { value: "2222" },
    });
    // A name is text: `007` and `7` are two users.
    const users = { ...STORED.access_control, allow_users: ["007", "7"] };
    assert.equal(sshProblem(edit({ access_control: users }), RANGES), null);
    assert.deepEqual(sshProblem(edit({ listen_addresses: ["2001:db8::1", "2001:DB8:0::1"] }), RANGES), {
      key: "duplicate",
      values: { value: "2001:DB8:0::1" },
    });
    assert.deepEqual(sshProblem(edit({ listen_addresses: ["fe80::1%eth0", "FE80:0::1%eth0"] }), RANGES), {
      key: "duplicate",
      values: { value: "FE80:0::1%eth0" },
    });
  });

  it("knows the lab address shapes", () => {
    assert.ok(isListenAddress("fe80::1%eth0"));
    assert.ok(!isListenAddress("fe8::1%eth0"));
    assert.ok(!isListenAddress("fe80::1%"));
    assert.ok(!isListenAddress("2001:db8::1%eth0"));
    assert.ok(!isListenAddress("::ffff:192.0.2.1"));
    assert.ok(isAllowFrom("2001:db8::/32"));
    assert.ok(!isAllowFrom("2001:db8::1/32"));
  });
});

describe("emit", () => {
  it("emits nothing for an untouched save, padded values included", () => {
    assert.deepEqual(sshOps(STORED, STORED, V15), []);
    assert.deepEqual(sshOps(STORED, edit({ ports: [" 22", "2222 "], loglevel: " verbose " }), V14), []);
  });

  it("emits nothing for a number that differs from the stored one only by leading zeros", () => {
    const dp = STORED.dynamic_protection;
    const padded = edit({
      ports: ["022", " 02222 "],
      client_keepalive_interval: "0180",
      dynamic_protection: { ...dp, block_time: "00120", threshold: " 010 " },
      rekey: { data: "0100", time: "060" },
    });
    assert.deepEqual(sshOps(STORED, padded, V14), []);
    // The stored side is read the same way.
    assert.deepEqual(sshOps(padded, STORED, V14), []);
    assert.deepEqual(sshOps(padded, padded, V14), []);
  });

  it("sends a padded number without its zeros, and one port once", () => {
    const dp = STORED.dynamic_protection;
    const next = edit({
      ports: ["22", "02200", "2200", "022"],
      client_keepalive_interval: "0090",
      dynamic_protection: { ...dp, block_time: "0300", detect_time: "0060", threshold: "020" },
      rekey: { data: "0200", time: "000090" },
    });
    assert.deepEqual(sshOps(STORED, next, V14), [
      { op: "delete_port", value: "2222" },
      { op: "set_port", value: "2200" },
      { op: "set_client_keepalive_interval", value: "90" },
      { op: "set_rekey_data", value: "200" },
      { op: "set_rekey_time", value: "90" },
      { op: "set_dynamic_protection_block_time", value: "300" },
      { op: "set_dynamic_protection_detect_time", value: "60" },
      { op: "set_dynamic_protection_threshold", value: "20" },
    ]);
    // A stored padded port is compared by its number and deleted as stored.
    assert.deepEqual(sshOps(edit({ ports: ["022", "02222"] }), edit({ ports: ["22"] }), V14), [
      { op: "delete_port", value: "02222" },
    ]);
    assert.deepEqual(sshOps(edit({ ports: ["022"] }), edit({ ports: ["22", "2200"] }), V14), [
      { op: "set_port", value: "2200" },
    ]);
    // Two stored spellings of one port: the first is kept, the other is deleted.
    assert.deepEqual(sshOps(edit({ ports: ["22", "022"] }), edit({ ports: ["22"] }), V14), [
      { op: "delete_port", value: "022" },
    ]);
  });

  it("sends a text leaf with a leading zero as typed", () => {
    const ac = { ...STORED.access_control, allow_users: ["vyos", "007"], deny_groups: ["tg", "_007"] };
    assert.deepEqual(sshOps(STORED, edit({ vrfs: ["default", "007"], access_control: ac, trusted_user_ca: "007" }), V15), [
      { op: "set_vrf", value: "007" },
      { op: "set_access_control_allow_user", value: "007" },
      { op: "set_access_control_deny_group", value: "_007" },
      { op: "set_trusted_user_ca", value: "007" },
    ]);
  });

  it("deletes removed multi values one by one and appends new ones, trimmed", () => {
    assert.deepEqual(sshOps(STORED, edit({ ports: ["22", " 2200 "], vrfs: [] }), V14), [
      { op: "delete_port", value: "2222" },
      { op: "set_port", value: "2200" },
      { op: "delete_all_vrfs" },
    ]);
  });

  it("sets a changed single value and deletes a cleared one", () => {
    assert.deepEqual(sshOps(STORED, edit({ loglevel: "info", client_keepalive_interval: " " }), V14), [
      { op: "set_loglevel", value: "info" },
      { op: "delete_client_keepalive_interval" },
    ]);
  });

  it("keeps the algorithm preference order", () => {
    assert.deepEqual(sshOps(STORED, edit({ ciphers: ["aes256-ctr", "aes128-ctr", "aes192-ctr"] }), V14), [
      { op: "set_cipher", value: "aes192-ctr" },
    ]);
    assert.deepEqual(sshOps(STORED, edit({ ciphers: ["aes128-ctr", "aes256-ctr"] }), V14), [
      { op: "delete_all_ciphers" },
      { op: "set_cipher", value: "aes128-ctr" },
      { op: "set_cipher", value: "aes256-ctr" },
    ]);
    assert.deepEqual(sshOps(STORED, edit({ macs: ["hmac-sha2-512", "hmac-sha2-256"] }), V14), [
      { op: "delete_all_macs" },
      { op: "set_mac", value: "hmac-sha2-512" },
      { op: "set_mac", value: "hmac-sha2-256" },
    ]);
    assert.deepEqual(sshOps(STORED, edit({ ciphers: ["aes128-ctr"] }), V14), [
      { op: "delete_cipher", value: "aes256-ctr" },
    ]);
    assert.deepEqual(sshOps(STORED, edit({ ciphers: [] }), V14), [{ op: "delete_all_ciphers" }]);
  });

  it("deletes rekey as a whole, or only the cleared time", () => {
    assert.deepEqual(sshOps(STORED, edit({ rekey: { data: "", time: "" } }), V14), [{ op: "delete_rekey" }]);
    assert.deepEqual(sshOps(STORED, edit({ rekey: { data: "200", time: null } }), V14), [
      { op: "set_rekey_data", value: "200" },
      { op: "delete_rekey_time" },
    ]);
  });

  it("deletes an emptied access-control parent instead of leaving a bare node", () => {
    const empty = { allow_users: [], allow_groups: [], deny_users: [], deny_groups: [] };
    assert.deepEqual(sshOps(STORED, edit({ access_control: empty }), V14), [{ op: "delete_access_control" }]);
    assert.deepEqual(
      sshOps(STORED, edit({ access_control: { ...STORED.access_control, allow_users: [], allow_groups: [] } }), V14),
      [{ op: "delete_access_control_allow" }],
    );
    assert.deepEqual(
      sshOps(STORED, edit({ access_control: { ...STORED.access_control, deny_users: [], deny_groups: ["tg", "x"] } }), V14),
      [
        { op: "delete_access_control_deny_user", value: "guest" },
        { op: "set_access_control_deny_group", value: "x" },
      ],
    );
  });

  it("turns dynamic protection on as a bare node and off as a whole", () => {
    const on = { enabled: true, allow_from: [], block_time: null, detect_time: null, threshold: null };
    assert.deepEqual(sshOps(EMPTY, edit({ dynamic_protection: on }, EMPTY), V14), [{ op: "set_dynamic_protection" }]);
    assert.deepEqual(sshOps(STORED, edit({ dynamic_protection: { ...on, enabled: false } }), V14), [
      { op: "delete_dynamic_protection" },
    ]);
    assert.deepEqual(
      sshOps(STORED, edit({ dynamic_protection: { ...STORED.dynamic_protection, allow_from: [], threshold: "" } }), V14),
      [{ op: "delete_all_dynamic_protection_allow_from" }, { op: "delete_dynamic_protection_threshold" }],
    );
  });

  it("emits the 1.5-only leaves only when the device has them", () => {
    const next = edit({ trusted_user_ca: "ca1", fido: { pin_required: true, touch_required: false } });
    assert.deepEqual(sshOps(STORED, next, V14), []);
    assert.deepEqual(sshOps(STORED, next, V15), [
      { op: "set_trusted_user_ca", value: "ca1" },
      { op: "set_fido_pin_required" },
    ]);
    const stored = edit({ trusted_user_ca: "ca1", fido: { pin_required: true, touch_required: true } });
    assert.deepEqual(
      sshOps(stored, edit({ trusted_user_ca: null, fido: { pin_required: true, touch_required: false } }), V15),
      [{ op: "delete_trusted_user_ca" }, { op: "delete_fido_touch_required" }],
    );
    assert.deepEqual(sshOps(stored, edit({ trusted_user_ca: "ca1" }), V15), [{ op: "delete_fido" }]);
  });

  it("flips the valueless flags", () => {
    assert.deepEqual(
      sshOps(STORED, edit({ disable_host_validation: false, disable_password_authentication: false }), V14),
      [{ op: "delete_disable_password_authentication" }, { op: "delete_disable_host_validation" }],
    );
  });

  it("normalizes every field the check and the emit read", () => {
    const padded = normalizeConfig(edit({ trusted_user_ca: "  ", rekey: { data: " 5 ", time: "" } }));
    assert.equal(padded.trusted_user_ca, null);
    assert.deepEqual(padded.rekey, { data: "5", time: null });
    const zeros = normalizeConfig(edit({ ports: [" 022 ", "", "0x16"], rekey: { data: "005", time: " 0 " }, vrfs: ["007"] }));
    assert.deepEqual(zeros.ports, ["22", "0x16"]);
    assert.deepEqual(zeros.rekey, { data: "5", time: "0" });
    assert.deepEqual(zeros.vrfs, ["007"]);
  });

  it("enables and removes the service", () => {
    assert.deepEqual(sshServiceOps(true), [{ op: "set_ssh" }]);
    assert.deepEqual(sshServiceOps(false), [{ op: "delete_ssh" }]);
  });
});

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("posts each save and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await sshService.updateConfig(STORED, edit({ loglevel: null }), CAPS);
      await sshService.setService(false);
      const result = await sshService.updateConfig(STORED, STORED, CAPS);
      assert.deepEqual(result, { success: true });
      assert.deepEqual(
        stub.calls.map(([path, body]) => [path, (body as { operations: BatchOperation[] }).operations]),
        [
          ["/vyos/ssh/batch", [{ op: "delete_loglevel" }]],
          ["/vyos/ssh/batch", [{ op: "delete_ssh" }]],
        ],
      );
    } finally {
      stub.restore();
    }
  });

  it("throws a plain ApiError with the device error on a refused commit", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(sshService.setService(true), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      stub.restore();
    }
  });
});
