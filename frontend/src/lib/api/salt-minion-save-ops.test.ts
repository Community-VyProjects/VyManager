import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  draftFromConfig,
  isSaltMasterAddress,
  normalizeDraft,
  saltMinionDeleteOps,
  saltMinionOps,
  saltMinionProblem,
  type SaltMinionDraft,
} from "./salt-minion-save-ops";
import { saltMinionService, type BatchOperation, type SaltMinionConfig } from "./salt-minion";
import { apiClient } from "./client";
import { withPendingValue } from "../multi-value-pending";
import { canonicalAddress } from "../validators/ip-address";

const RANGE = { min: 1, max: 1440 };

const EMPTY: SaltMinionConfig = {
  configured: false,
  hash: null,
  id: null,
  interval: null,
  master_key: null,
  masters: [],
  source_interface: null,
};

const STORED: SaltMinionConfig = {
  configured: true,
  hash: "sha384",
  id: "edge-1",
  interval: 30,
  master_key: "https://salt.example.com/master.pub",
  masters: ["salt.example.com", "192.0.2.10"],
  source_interface: "eth0",
};

function draft(patch: Partial<SaltMinionDraft> = {}): SaltMinionDraft {
  return { ...draftFromConfig(STORED), ...patch };
}

describe("draft", () => {
  it("loads unset leaves as empty strings and trims on normalize", () => {
    assert.deepEqual(draftFromConfig(EMPTY), {
      masters: [],
      id: "",
      interval: "",
      hash: "",
      masterKey: "",
      sourceInterface: "",
    });
    assert.deepEqual(
      normalizeDraft({
        masters: [" salt ", " "],
        id: " edge ",
        interval: " 5 ",
        hash: " md5 ",
        masterKey: " k ",
        sourceInterface: " eth1 ",
      }),
      { masters: ["salt"], id: "edge", interval: "5", hash: "md5", masterKey: "k", sourceInterface: "eth1" },
    );
  });
});

describe("save check", () => {
  it("accepts what the lab validators accept", () => {
    assert.equal(saltMinionProblem(draft(), RANGE), null);
    assert.equal(saltMinionProblem(draftFromConfig(EMPTY), RANGE), null);
    for (const master of ["192.0.2.1", "2001:db8::1", "salt", "salt-1.example.com", "1.2.3.04"]) {
      assert.ok(isSaltMasterAddress(master), master);
    }
  });

  it("rejects a master the lab rejects", () => {
    for (const master of ["-salt", "salt_master", "a b", "10.0.0.1,10.0.0.2", "::ffff:192.0.2.1", "fe80::1%eth0"]) {
      assert.deepEqual(saltMinionProblem(draft({ masters: [master] }), RANGE), {
        key: "masterInvalid",
        values: { master },
      });
    }
  });

  it("rejects a master listed twice, after trim and in another spelling", () => {
    assert.deepEqual(saltMinionProblem(draft({ masters: ["salt", " salt "] }), RANGE), {
      key: "masterDuplicate",
      values: { master: "salt" },
    });
    assert.deepEqual(saltMinionProblem(draft({ masters: ["2001:db8::1", "2001:DB8:0::1"] }), RANGE), {
      key: "masterDuplicate",
      values: { master: "2001:DB8:0::1" },
    });
  });

  it("rejects an interval out of range", () => {
    for (const interval of ["0", "1441", "-1", "1.5", "abc"]) {
      assert.deepEqual(saltMinionProblem(draft({ interval }), RANGE), {
        key: "intervalRange",
        values: RANGE,
      });
    }
    assert.equal(saltMinionProblem(draft({ interval: " 1440 " }), RANGE), null);
    assert.equal(saltMinionProblem(draft({ interval: "" }), RANGE), null);
  });

  it("checks and saves a master typed into the add box but not added", () => {
    // The modal merges the add-box text by the key the check dedups masters by.
    const typed = (text: string) => draft({ masters: withPendingValue(draft().masters, text, canonicalAddress) });
    assert.deepEqual(saltMinionProblem(typed(" -bad "), RANGE), { key: "masterInvalid", values: { master: "-bad" } });
    assert.deepEqual(typed(" 192.0.2.10 ").masters, ["salt.example.com", "192.0.2.10"]);
    assert.deepEqual(draft({ masters: withPendingValue(["2001:db8::1"], "2001:DB8:0::1", canonicalAddress) }).masters, ["2001:db8::1"]);
    assert.equal(saltMinionProblem(typed("salt2.example.com"), RANGE), null);
    assert.deepEqual(saltMinionOps(STORED, typed("salt2.example.com")), [{ op: "set_master", value: "salt2.example.com" }]);
  });
});

describe("ops", () => {
  it("emits nothing for an untouched save", () => {
    assert.deepEqual(saltMinionOps(STORED, draft()), []);
    assert.deepEqual(saltMinionOps(EMPTY, draftFromConfig(EMPTY)), []);
  });

  it("creates every leaf against an empty config", () => {
    assert.deepEqual(saltMinionOps(EMPTY, draftFromConfig(STORED)), [
      { op: "set_master", value: "salt.example.com" },
      { op: "set_master", value: "192.0.2.10" },
      { op: "set_id", value: "edge-1" },
      { op: "set_interval", value: "30" },
      { op: "set_hash", value: "sha384" },
      { op: "set_master_key", value: "https://salt.example.com/master.pub" },
      { op: "set_source_interface", value: "eth0" },
    ]);
  });

  it("deletes each cleared leaf and replaces changed ones with a set", () => {
    assert.deepEqual(
      saltMinionOps(STORED, draft({ id: " ", interval: "", hash: "", masterKey: "", sourceInterface: "" })),
      [
        { op: "delete_id" },
        { op: "delete_interval" },
        { op: "delete_hash" },
        { op: "delete_master_key" },
        { op: "delete_source_interface" },
      ],
    );
    assert.deepEqual(
      saltMinionOps(STORED, draft({ id: " edge-2 ", interval: "45", hash: "sha512", sourceInterface: "eth1" })),
      [
        { op: "set_id", value: "edge-2" },
        { op: "set_interval", value: "45" },
        { op: "set_hash", value: "sha512" },
        { op: "set_source_interface", value: "eth1" },
      ],
    );
  });

  it("deletes removed masters by value and appends new ones", () => {
    assert.deepEqual(saltMinionOps(STORED, draft({ masters: ["192.0.2.10", " salt2 "] })), [
      { op: "delete_master", value: "salt.example.com" },
      { op: "set_master", value: "salt2" },
    ]);
  });

  it("deletes the whole list when every master is removed", () => {
    assert.deepEqual(saltMinionOps(STORED, draft({ masters: [] })), [{ op: "delete_all_masters" }]);
  });

  it("deletes the service", () => {
    assert.deepEqual(saltMinionDeleteOps(), [{ op: "delete_salt_minion" }]);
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
      await saltMinionService.updateSettings(STORED, draft({ masters: ["salt.example.com"], hash: "" }));
      await saltMinionService.deleteService();
      const result = await saltMinionService.updateSettings(STORED, draft());
      assert.deepEqual(result, { success: true });
      assert.deepEqual(
        stub.calls.map(([path, body]) => [path, (body as { operations: BatchOperation[] }).operations]),
        [
          [
            "/vyos/salt-minion/batch",
            [
              { op: "delete_master", value: "192.0.2.10" },
              { op: "delete_hash" },
            ],
          ],
          ["/vyos/salt-minion/batch", [{ op: "delete_salt_minion" }]],
        ],
      );
    } finally {
      stub.restore();
    }
  });

  it("throws a plain ApiError with the device error on a refused commit", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(saltMinionService.deleteService(), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      stub.restore();
    }
    const empty = stubPost({ success: false, error: null });
    try {
      await assert.rejects(saltMinionService.deleteService(), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      empty.restore();
    }
  });
});

describe("interval padding", () => {
  it("sends a typed interval without its leading zeros and reads a padded one as the stored number", () => {
    assert.deepEqual(saltMinionOps(STORED, draft({ interval: "010" })), [{ op: "set_interval", value: "10" }]);
    assert.deepEqual(saltMinionOps(STORED, draft({ interval: "030" })), []);
    assert.equal(saltMinionProblem(draft({ interval: "030" }), RANGE), null);
    assert.equal(saltMinionProblem(draft({ interval: "01441" }), RANGE)?.key, "intervalRange");
  });

  it("keeps a text leaf of digits as typed", () => {
    assert.deepEqual(saltMinionOps(STORED, draft({ id: "007" })), [{ op: "set_id", value: "007" }]);
  });
});
