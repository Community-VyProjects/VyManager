import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  generalDraftFromConfig,
  generalProblem,
  listenDraftFrom,
  listenProblem,
  normalizeGeneralDraft,
  normalizeListenDraft,
  tftpCanDeleteListen,
  tftpDeleteListenOps,
  tftpDeleteOps,
  tftpGeneralOps,
  tftpListenOps,
  tftpPortRange,
  tftpSetupOps,
  type TFTPServerGeneralDraft,
} from "./tftp-server-save-ops";
import { tftpServerService, type BatchOperation, type TFTPServerConfig } from "./tftp-server";
import { apiClient } from "./client";

const RANGE = { min: 1, max: 65535 };

const STORED: TFTPServerConfig = {
  configured: true,
  directory: "/config/tftp",
  allow_upload: false,
  port: "69",
  listen_addresses: [
    { address: "192.0.2.1", vrf: null },
    { address: "2001:db8::1", vrf: "mgmt" },
  ],
};

function general(patch: Partial<TFTPServerGeneralDraft> = {}) {
  return normalizeGeneralDraft({ ...generalDraftFromConfig(STORED), ...patch });
}

describe("ranges", () => {
  it("reads the port bounds from capabilities", () => {
    const caps = {
      features: { port: { supported: true, description: "", default: "69", min: 1, max: 65535 } },
    } as unknown as Parameters<typeof tftpPortRange>[0];
    assert.deepEqual(tftpPortRange(caps), RANGE);
    assert.equal(tftpPortRange(null), null);
    assert.equal(tftpPortRange({ features: {} } as unknown as Parameters<typeof tftpPortRange>[0]), null);
  });
});

describe("setup", () => {
  it("commits the directory and the first listen address in one batch", () => {
    const ops = tftpSetupOps(
      normalizeGeneralDraft({ directory: " /config/tftp ", port: " 6969 ", allowUpload: true }),
      normalizeListenDraft({ address: " 192.0.2.1 ", vrf: "mgmt" }),
    );
    assert.deepEqual(ops, [
      { op: "set_directory", value: "/config/tftp" },
      { op: "set_port", value: "6969" },
      { op: "set_allow_upload" },
      { op: "set_listen_address", value: "192.0.2.1" },
      { op: "set_listen_address_vrf", value: "192.0.2.1,mgmt" },
    ]);
    assert.deepEqual(
      tftpSetupOps(
        normalizeGeneralDraft({ directory: "/d", port: "", allowUpload: false }),
        normalizeListenDraft({ address: "::1", vrf: "" }),
      ),
      [
        { op: "set_directory", value: "/d" },
        { op: "set_listen_address", value: "::1" },
      ],
    );
  });
});

describe("settings", () => {
  it("emits nothing for an untouched save, padded values included", () => {
    assert.deepEqual(tftpGeneralOps(STORED, general()), []);
    assert.deepEqual(tftpGeneralOps(STORED, general({ directory: " /config/tftp ", port: " 69 " })), []);
  });

  it("emits nothing for a port that differs from the stored one only by leading zeros", () => {
    assert.deepEqual(tftpGeneralOps(STORED, general({ port: "069" })), []);
    assert.deepEqual(tftpGeneralOps(STORED, general({ port: " 00000000069 " })), []);
    // The stored side is read the same way.
    assert.deepEqual(tftpGeneralOps({ ...STORED, port: "069" }, general({ port: "69" })), []);
    assert.deepEqual(tftpGeneralOps({ ...STORED, port: " 069 " }, general({ port: "0069" })), []);
    assert.deepEqual(tftpGeneralOps({ ...STORED, port: "069" }, general({ port: "" })), [{ op: "delete_port" }]);
  });

  it("sends a padded port without its zeros and a text leaf with a leading zero as typed", () => {
    assert.deepEqual(tftpGeneralOps(STORED, general({ directory: "007", port: " 0070 " })), [
      { op: "set_directory", value: "007" },
      { op: "set_port", value: "70" },
    ]);
    assert.deepEqual(
      tftpSetupOps(
        normalizeGeneralDraft({ directory: "007", port: "06969", allowUpload: false }),
        normalizeListenDraft({ address: "192.0.2.1", vrf: "007" }),
      ),
      [
        { op: "set_directory", value: "007" },
        { op: "set_port", value: "6969" },
        { op: "set_listen_address", value: "192.0.2.1" },
        { op: "set_listen_address_vrf", value: "192.0.2.1,007" },
      ],
    );
  });

  it("sets a changed directory and port, deletes a cleared port, toggles uploads", () => {
    assert.deepEqual(tftpGeneralOps(STORED, general({ directory: "/srv", port: "", allowUpload: true })), [
      { op: "set_directory", value: "/srv" },
      { op: "delete_port" },
      { op: "set_allow_upload" },
    ]);
    assert.deepEqual(tftpGeneralOps({ ...STORED, allow_upload: true }, general({ allowUpload: false })), [
      { op: "delete_allow_upload" },
    ]);
    assert.deepEqual(tftpGeneralOps(STORED, general({ port: "070" })), [{ op: "set_port", value: "70" }]);
  });

  it("never deletes the directory verify requires", () => {
    assert.deepEqual(tftpGeneralOps(STORED, general({ directory: " " })), []);
  });

  it("requires a directory and a port in range", () => {
    const key = (patch: Partial<TFTPServerGeneralDraft>) =>
      generalProblem({ ...generalDraftFromConfig(STORED), ...patch }, RANGE)?.key ?? null;
    assert.equal(key({}), null);
    assert.equal(key({ directory: " " }), "directoryRequired");
    assert.equal(key({ port: "" }), null);
    assert.equal(key({ port: "0" }), "portRange");
    assert.equal(key({ port: "65536" }), "portRange");
    assert.equal(key({ port: "1e3" }), "portRange");
    assert.deepEqual(generalProblem({ ...generalDraftFromConfig(STORED), port: "-1" }, RANGE), {
      key: "portRange",
      values: { min: 1, max: 65535 },
    });
  });

  it("takes a port at both bounds or zero-padded, and refuses a sign, exponent, fraction or an 11-digit number", () => {
    const check = (port: string) => generalProblem({ ...generalDraftFromConfig(STORED), port }, RANGE);
    for (const port of ["", "  ", "1", "65535", " 69 ", "069", "00000000069", "065535"]) {
      assert.equal(check(port), null, port);
    }
    for (const port of ["0", "65536", "-69", "+69", "1e3", "69.5", "12345678901", "6 9", "065536", "000", "012345678901"]) {
      assert.deepEqual(check(port), { key: "portRange", values: RANGE }, port);
    }
  });

  it("writes a whole-number port without its leading zeros, other text as typed", () => {
    assert.equal(general({ port: " 069 " }).port, "69");
    assert.equal(general({ port: "000000069" }).port, "69");
    assert.equal(general({ port: "0000000069" }).port, "69");
    assert.equal(general({ port: "00000000069" }).port, "69");
    assert.equal(general({ port: "1e3" }).port, "1e3");
    assert.equal(general({ port: "000" }).port, "0");
    // A number too long for a float keeps every digit, so the check refuses what was typed.
    assert.equal(general({ port: "012345678901234567891" }).port, "12345678901234567891");
    assert.equal(general({ port: "100000000000000000000000" }).port, "100000000000000000000000");
    assert.equal(general({ port: "  " }).port, null);
  });
});

describe("listen addresses", () => {
  it("adds an address with its VRF, or changes the VRF of a stored one", () => {
    assert.deepEqual(tftpListenOps(null, normalizeListenDraft({ address: " 192.0.2.9 ", vrf: " " })), [
      { op: "set_listen_address", value: "192.0.2.9" },
    ]);
    const stored = STORED.listen_addresses[1];
    assert.deepEqual(tftpListenOps(stored, normalizeListenDraft(listenDraftFrom(stored))), []);
    assert.deepEqual(tftpListenOps(stored, normalizeListenDraft({ address: stored.address, vrf: "blue" })), [
      { op: "set_listen_address_vrf", value: "2001:db8::1,blue" },
    ]);
    assert.deepEqual(tftpListenOps(stored, normalizeListenDraft({ address: stored.address, vrf: "" })), [
      { op: "delete_listen_address_vrf", value: "2001:db8::1" },
    ]);
  });

  it("checks the address and refuses one already configured", () => {
    const existing = STORED.listen_addresses.map((a) => a.address);
    const key = (address: string) => listenProblem({ address, vrf: "" }, existing)?.key ?? null;
    assert.equal(key(" "), "addressRequired");
    assert.equal(key("192.0.2.300"), "addressInvalid");
    assert.equal(key("fe80::1%eth0"), "addressInvalid");
    assert.equal(key("1.2.3.4/24"), "addressInvalid");
    assert.equal(key(" 192.0.2.1 "), "addressExists");
    assert.deepEqual(listenProblem({ address: "2001:DB8:0::1", vrf: "" }, existing), {
      key: "addressExists",
      values: { address: "2001:db8::1" },
    });
    assert.equal(key("192.0.2.2"), null);
    assert.equal(key("2001:db8::2"), null);
    assert.equal(key("::"), null);
    assert.equal(key("gggg::1"), "addressInvalid");
  });

  it("keeps the last address, which verify requires", () => {
    assert.equal(tftpCanDeleteListen(STORED), true);
    assert.equal(tftpCanDeleteListen({ listen_addresses: [STORED.listen_addresses[0]] }), false);
    assert.deepEqual(tftpDeleteListenOps("192.0.2.1"), [{ op: "delete_listen_address", value: "192.0.2.1" }]);
    assert.deepEqual(tftpDeleteOps(), [{ op: "delete_tftp_server" }]);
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
      await tftpServerService.setup(general(), normalizeListenDraft({ address: "192.0.2.1", vrf: "" }));
      await tftpServerService.updateGeneral(STORED, general({ port: "" }));
      await tftpServerService.saveListenAddress(null, normalizeListenDraft({ address: "192.0.2.5", vrf: "" }));
      await tftpServerService.deleteListenAddress("192.0.2.1");
      await tftpServerService.deleteService();
      const result = await tftpServerService.updateGeneral(STORED, general());
      assert.deepEqual(result, { success: true });
      assert.deepEqual(
        stub.calls.map(([path, body]) => [path, (body as { operations: BatchOperation[] }).operations]),
        [
          [
            "/vyos/tftp-server/batch",
            [
              { op: "set_directory", value: "/config/tftp" },
              { op: "set_port", value: "69" },
              { op: "set_listen_address", value: "192.0.2.1" },
            ],
          ],
          ["/vyos/tftp-server/batch", [{ op: "delete_port" }]],
          ["/vyos/tftp-server/batch", [{ op: "set_listen_address", value: "192.0.2.5" }]],
          ["/vyos/tftp-server/batch", [{ op: "delete_listen_address", value: "192.0.2.1" }]],
          ["/vyos/tftp-server/batch", [{ op: "delete_tftp_server" }]],
        ],
      );
    } finally {
      stub.restore();
    }
  });

  it("throws an ApiError with the device text on a rejected commit", async () => {
    const stub = stubPost({ success: false, error: "TFTP root directory must be configured!" });
    try {
      await assert.rejects(tftpServerService.deleteListenAddress("192.0.2.1"), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "TFTP root directory must be configured!", status: 200, details: { detail: "TFTP root directory must be configured!" } });
        return true;
      });
    } finally {
      stub.restore();
    }
    const empty = stubPost({ success: false, error: null });
    try {
      await assert.rejects(tftpServerService.deleteService(), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      empty.restore();
    }
  });
});
