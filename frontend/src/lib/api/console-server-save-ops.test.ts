import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  deviceDraftFrom,
  deviceOps,
  deviceProblem,
  deviceValuesFrom,
  normalizeDeviceDraft,
  type ConsoleDeviceDraft,
} from "./console-server-save-ops";
import { consoleServerService, type BatchOperation, type ConsoleDevice } from "./console-server";
import { apiClient } from "./client";

const RANGE = { min: 1, max: 65535 };

const STORED: ConsoleDevice = {
  name: "ttyS1",
  alias: "T-a",
  description: "rack 1",
  speed: "9600",
  data_bits: "8",
  parity: null,
  stop_bits: null,
  ssh: { port: 2300 },
};

const OTHER: ConsoleDevice = { name: "usb0b2.4p1.0", alias: "ups", speed: "115200", ssh: { port: 2301 } };

function draft(patch: Partial<ConsoleDeviceDraft> = {}, device: ConsoleDevice | null = STORED): ConsoleDeviceDraft {
  return { ...deviceDraftFrom(device), ...patch };
}

const originalPost = apiClient.post.bind(apiClient);
afterEach(() => {
  apiClient.post = originalPost;
});

describe("deviceProblem", () => {
  const add = (patch: Partial<ConsoleDeviceDraft>) =>
    deviceProblem(draft({ speed: "9600", ...patch }, null), [STORED, OTHER], true, RANGE)?.problem ?? null;
  const edit = (patch: Partial<ConsoleDeviceDraft>) => deviceProblem(draft(patch), [OTHER], false, RANGE);

  it("checks the name only on create, against the lab tag regex", () => {
    assert.equal(add({ name: " " }), "nameRequired");
    assert.equal(add({ name: "eth0" }), "deviceNameInvalid");
    assert.equal(add({ name: "ttyS" }), "deviceNameInvalid");
    assert.equal(add({ name: " ttyS1 " }), "deviceExists");
    assert.equal(add({ name: "ttyS2" }), null);
    assert.equal(add({ name: "usb0b1,2p1.0" }), null);
    assert.equal(edit({}), null);
  });

  it("checks the alias against the lab validator and the other devices, after trim", () => {
    assert.deepEqual(edit({ alias: "a".repeat(129) }), { problem: "aliasTooLong", params: { max: 128 } });
    assert.equal(edit({ alias: "a".repeat(128) }), null);
    assert.equal(edit({ alias: "two words" })?.problem, "aliasInvalid");
    assert.equal(edit({ alias: " ups " })?.problem, "aliasInUse");
    assert.equal(edit({ alias: " T-a " }), null);
  });

  it("checks the description as the lab does: UTF-8 bytes, one line, no quote", () => {
    assert.deepEqual(edit({ description: "x".repeat(256) }), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(edit({ description: "x".repeat(255) }), null);
    assert.equal(edit({ description: "测".repeat(85) }), null);
    assert.deepEqual(edit({ description: "测".repeat(86) }), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.deepEqual(edit({ description: "it's" }), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(edit({ description: "a\nb" }), { problem: "descriptionMultiline", params: {} });
  });

  it("requires a speed, which verify demands", () => {
    assert.equal(edit({ speed: "" })?.problem, "speedRequired");
  });

  it("checks the SSH port against the served range and the other devices", () => {
    for (const port of ["0", "65536", "1.5", "-1", "1e3", "abc"]) {
      assert.deepEqual(edit({ sshPort: port }), { problem: "sshPortRange", params: RANGE }, port);
    }
    assert.equal(edit({ sshPort: " 2301 " })?.problem, "sshPortInUse");
    assert.equal(edit({ sshPort: "02301" })?.problem, "sshPortInUse");
    assert.equal(edit({ sshPort: "" }), null);
    assert.equal(edit({ sshPort: "65535" }), null);
  });

  it("checks the SSH port as the number the save sends, whatever its padding", () => {
    assert.equal(edit({ sshPort: "00000002300" }), null);
    assert.equal(edit({ sshPort: "065535" }), null);
    assert.deepEqual(edit({ sshPort: "065536" }), { problem: "sshPortRange", params: RANGE });
    assert.deepEqual(edit({ sshPort: "000" }), { problem: "sshPortRange", params: RANGE });
    assert.equal(edit({ sshPort: "00000002301" })?.problem, "sshPortInUse");
  });
});

describe("deviceOps", () => {
  const original = deviceValuesFrom(STORED);
  const ops = (patch: Partial<ConsoleDeviceDraft>) => deviceOps(original, normalizeDeviceDraft(draft(patch)));

  it("adds a device with its set leaves, each naming the device in its own field", () => {
    const added = normalizeDeviceDraft(
      draft({ name: " usb0b1,2p1.0 ", alias: " T-b ", description: " a, b | c ", sshPort: " 02300 " }, STORED),
    );
    assert.deepEqual(deviceOps(null, added), [
      { op: "set_device", device: "usb0b1,2p1.0" },
      { op: "set_device_alias", device: "usb0b1,2p1.0", value: "T-b" },
      { op: "set_device_description", device: "usb0b1,2p1.0", value: "a, b | c" },
      { op: "set_device_speed", device: "usb0b1,2p1.0", value: "9600" },
      { op: "set_device_data_bits", device: "usb0b1,2p1.0", value: "8" },
      { op: "set_device_ssh_port", device: "usb0b1,2p1.0", value: "2300" },
    ]);
  });

  it("emits nothing for an untouched or only re-padded edit", () => {
    assert.deepEqual(ops({}), []);
    assert.deepEqual(ops({ alias: " T-a ", description: "rack 1 ", sshPort: "02300" }), []);
    assert.deepEqual(ops({ sshPort: "00000002300" }), []);
  });

  it("sends a padded new port without its zeros, and text with a leading zero as typed", () => {
    assert.deepEqual(ops({ alias: "007", description: "0042", sshPort: "00000002400" }), [
      { op: "set_device_alias", device: "ttyS1", value: "007" },
      { op: "set_device_description", device: "ttyS1", value: "0042" },
      { op: "set_device_ssh_port", device: "ttyS1", value: "2400" },
    ]);
  });

  it("sets a changed leaf without deleting it first", () => {
    assert.deepEqual(ops({ speed: "115200", parity: "even", stopBits: "2", sshPort: "2400" }), [
      { op: "set_device_speed", device: "ttyS1", value: "115200" },
      { op: "set_device_parity", device: "ttyS1", value: "even" },
      { op: "set_device_stop_bits", device: "ttyS1", value: "2" },
      { op: "set_device_ssh_port", device: "ttyS1", value: "2400" },
    ]);
  });

  it("deletes each cleared leaf, and the ssh node with its port", () => {
    assert.deepEqual(ops({ alias: " ", description: "", dataBits: "", sshPort: " " }), [
      { op: "delete_device_alias", device: "ttyS1" },
      { op: "delete_device_description", device: "ttyS1" },
      { op: "delete_device_data_bits", device: "ttyS1" },
      { op: "delete_device_ssh", device: "ttyS1" },
    ]);
  });
});

describe("consoleServerService", () => {
  function capture(answer: unknown = { success: true }) {
    const posted: BatchOperation[][] = [];
    apiClient.post = (async (_url: string, body: { operations: BatchOperation[] }) => {
      posted.push(body.operations);
      return answer;
    }) as typeof apiClient.post;
    return posted;
  }

  it("posts the save ops and skips an empty edit", async () => {
    const posted = capture();
    const original = deviceValuesFrom(STORED);
    assert.deepEqual(await consoleServerService.saveDevice(original, normalizeDeviceDraft(draft())), { success: true });
    assert.deepEqual(posted, []);
    await consoleServerService.saveDevice(original, normalizeDeviceDraft(draft({ alias: "" })));
    assert.deepEqual(posted, [[{ op: "delete_device_alias", device: "ttyS1" }]]);
  });

  it("deletes one device by its own field and the service with no device", async () => {
    const posted = capture();
    await consoleServerService.deleteDevice("usb0b1,2p1.0");
    await consoleServerService.deleteConsoleServer();
    assert.deepEqual(posted, [
      [{ op: "delete_device", device: "usb0b1,2p1.0" }],
      [{ op: "delete_console_server" }],
    ]);
  });
});
