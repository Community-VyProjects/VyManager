import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { caughtMessage } from "../api-error";
import { apiClient } from "./client";
import { natService } from "./nat";

const originalPost = apiClient.post.bind(apiClient);
const refusal = { message: "x", status: 400, details: { detail: "Rule 10 does not exist" } };

function postAnswers(answer: () => Promise<unknown>): void {
  apiClient.post = (async () => answer()) as typeof apiClient.post;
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

describe("natService failures", () => {
  it("pass an API failure on as the client threw it", async () => {
    postAnswers(() => Promise.reject(refusal));
    assert.equal(await failure(() => natService.deleteSourceRule(10)), refusal);
    assert.equal(await failure(() => natService.reorderRules("source", [])), refusal);
  });

  it("show the backend's text, and the fallback for a 422 list", async () => {
    postAnswers(() => Promise.reject(refusal));
    assert.equal(caughtMessage(await failure(() => natService.deleteSourceRule(10)), "translated"), "Rule 10 does not exist");
    const list = { message: "x", status: 422, details: { detail: [{ loc: ["body", "rule_number"], msg: "bad" }] } };
    postAnswers(() => Promise.reject(list));
    assert.equal(caughtMessage(await failure(() => natService.deleteSourceRule(10)), "translated"), "translated");
  });

  it("throw VyOS's error for a success: false answer", async () => {
    postAnswers(() => Promise.resolve({ success: false, error: "Commit failed" }));
    assert.equal(caughtMessage(await failure(() => natService.deleteSourceRule(10)), "translated"), "Commit failed");
    assert.equal(caughtMessage(await failure(() => natService.reorderRules("source", [])), "translated"), "Commit failed");
  });

  it("give the caller's text for a success: false answer with no error", async () => {
    postAnswers(() => Promise.resolve({ success: false }));
    assert.equal(caughtMessage(await failure(() => natService.deleteSourceRule(10)), "translated"), "translated");
    assert.equal(caughtMessage(await failure(() => natService.createStaticRule(10, {})), "translated"), "translated");
    assert.equal(caughtMessage(await failure(() => natService.reorderRules("source", [])), "translated"), "translated");
  });
});
