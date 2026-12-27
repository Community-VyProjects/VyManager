import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { thrownMessage } from "../api-error";
import { apiClient } from "./client";
import { consoleServerService } from "./console-server";
import { deviceDraftFrom, normalizeDeviceDraft } from "./console-server-save-ops";

const originalPost = apiClient.post.bind(apiClient);

function postAnswers(answer: unknown): void {
  apiClient.post = (async () => answer) as typeof apiClient.post;
}

async function failure(call: () => Promise<unknown>): Promise<unknown> {
  try {
    await call();
  } catch (err) {
    return err;
  }
  assert.fail("the call did not throw");
}

afterEach(() => {
  apiClient.post = originalPost;
});

describe("consoleServerService refused commits", () => {
  it("show the device's error", async () => {
    postAnswers({ success: false, error: "Commit failed" });
    assert.equal(thrownMessage(await failure(() => consoleServerService.deleteDevice("ttyS0")), "translated"), "Commit failed");
    assert.equal(thrownMessage(await failure(() => consoleServerService.deleteConsoleServer()), "translated"), "Commit failed");
  });

  it("give the caller's text when the device gave none", async () => {
    postAnswers({ success: false });
    assert.equal(thrownMessage(await failure(() => consoleServerService.deleteDevice("ttyS0")), "translated"), "translated");
    postAnswers({ success: false, error: null });
    assert.equal(
      thrownMessage(await failure(() => consoleServerService.saveDevice(null, normalizeDeviceDraft({ ...deviceDraftFrom(null), name: "ttyS0", speed: "9600" }))), "translated"),
      "translated",
    );
  });

  it("return a committed answer", async () => {
    postAnswers({ success: true });
    assert.deepEqual(await consoleServerService.deleteDevice("ttyS0"), { success: true });
  });
});
