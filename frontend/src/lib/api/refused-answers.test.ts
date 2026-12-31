import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { caughtMessage } from "../api-error";
import { apiClient } from "./client";
import { configService } from "./config";
import { containerService } from "./container";
import { openvpnService } from "./openvpn";
import { systemSettingsService } from "./system-settings";

// The calls that answer a refusal as HTTP 200 with `success: false` throw it, so a screen shows it
// in its catch like any other failure.

const original = { post: apiClient.post.bind(apiClient), get: apiClient.get.bind(apiClient) };
let sent: string[] = [];

function answers(answer: unknown): void {
  sent = [];
  const call = async (endpoint: string) => {
    sent.push(endpoint);
    return answer;
  };
  apiClient.post = call as typeof apiClient.post;
  apiClient.get = call as typeof apiClient.get;
}

afterEach(() => {
  apiClient.post = original.post;
  apiClient.get = original.get;
});

const CALLS: [string, () => Promise<unknown>][] = [
  ["/vyos/config/save", () => configService.saveConfig()],
  ["/vyos/config/discard", () => configService.discardConfig()],
  ["/vyos/config/commit-confirm/confirm", () => configService.confirmCommit()],
  ["/vyos/container/base-dir", () => containerService.createBaseDir()],
  ["/vyos/container/mkdir", () => containerService.createContainerDirs(["/config/containers/web"])],
  ["/vyos/container/touch", () => containerService.touchContainerFiles(["/config/containers/web/a"])],
  ["/vyos/container/file", () => containerService.readContainerFile("/config/containers/web/a")],
  ["/vyos/container/file", () => containerService.writeContainerFile("/config/containers/web/a", "x")],
  ["/vyos/container/rmdir", () => containerService.removeContainerDir("/config/containers/web")],
  ["/vyos/openvpn/client-export", () => openvpnService.exportClientConfig({ interface: "vtun0", certificate: "c" })],
  ["/vyos/system/batch", () => systemSettingsService.deleteTask("backup")],
  ["/vyos/system/config/restore", () => systemSettingsService.restoreFromArchive("scp://host/dir", "config.boot")],
  ["/vyos/system/conntrack/reorder", () => systemSettingsService.reorderConntrackRules("ignore", "ipv4", ["2", "1"])],
];

const refusal = (call: () => Promise<unknown>) =>
  call().then(
    () => assert.fail("the call did not throw"),
    (err: unknown) => caughtMessage(err, "translated"),
  );

describe("a refused answer", () => {
  for (const [endpoint, call] of CALLS) {
    it(`${endpoint} is thrown with the device's text, else the caller's`, async () => {
      answers({ success: false, error: "Commit failed" });
      assert.equal(await refusal(call), "Commit failed");
      assert.deepEqual(sent, [endpoint]);
      answers({ success: false, error: null });
      assert.equal(await refusal(call), "translated");
    });

    it(`${endpoint} returns an answer that went through`, async () => {
      const answer = { success: true };
      answers(answer);
      assert.equal(await call(), answer);
    });
  }

  it("is returned by the container commands whose output is shown", async () => {
    const answer = { success: false, output: "Trying to pull...", error: "manifest unknown" };
    answers(answer);
    for (const command of [
      "pullImage", "updateImage", "updateImageRef", "deleteImage", "deleteImageRef", "restartContainer", "getContainerLog",
    ] as const) {
      assert.equal(await containerService[command]("web"), answer, command);
    }
  });
});
