import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { answeredMessage } from "./api-error";
import { RefusedReads, isRefused } from "./refused-reads";

const refusal = { message: "Permission denied", status: 403 };

describe("a read the user's role does not allow", () => {
  it("is told from any other failure by its status", () => {
    assert.equal(isRefused(refusal), true);
    const others = [
      ...[400, 401, 402, 404, 409, 422, 500, 502, 503].map((status) => ({ message: "no", status })),
      { message: "a status that is not a number", status: "403" },
      { message: "no status" }, new Error("403"), null, undefined, "403", 403,
    ];
    for (const other of others) {
      assert.equal(isRefused(other), false);
    }
  });

  it("gives null and is remembered by its kind, while the other reads give what they read", async () => {
    const reads = new RefusedReads<"dummy" | "wireguard" | "bridge">();

    const got = await Promise.all([
      reads.read("dummy", Promise.resolve({ interfaces: ["dum0"] })),
      reads.read("wireguard", Promise.reject(refusal)),
      reads.read("wireguard", Promise.reject(refusal)),
      reads.read("bridge", Promise.resolve(null)),
    ]);

    assert.deepEqual(got, [{ interfaces: ["dum0"] }, null, null, null]);
    assert.deepEqual([...reads.refused], ["wireguard"]);
  });

  it("does not hide a failure that is not a refusal", async () => {
    const reads = new RefusedReads<"dummy">();
    const down = { message: "Failed to connect", status: 503 };

    await assert.rejects(reads.read("dummy", Promise.reject(down)), (err) => err === down);
    await assert.rejects(Promise.all([reads.read("dummy", Promise.resolve(1)), reads.read("dummy", Promise.reject(new Error("boom")))]), /boom/);
    assert.deepEqual([...reads.refused], []);
  });
});

describe("a load of the interfaces page that fails for another reason", () => {
  const fallback = "translated fallback";

  it("shows the message the API gave in its answer, as the client passes it on", () => {
    for (const key of ["detail", "message", "error"]) {
      const failure = { message: "VyOS said no", status: 500, details: { [key]: "VyOS said no" } };
      assert.equal(answeredMessage(failure, fallback), "VyOS said no");
    }
    const shortened = { message: "Failed to connect", status: 503, details: { detail: "Failed to connect to 10.0.0.1: timed out" } };
    assert.equal(answeredMessage(shortened, fallback), "Failed to connect");
  });

  it("shows the translated fallback for a message the client made up itself, or none", () => {
    const made = [
      { message: "HTTP error! status: 500", status: 500, details: {} },
      { message: "HTTP error! status: 500", status: 500, details: undefined },
      { message: "Server returned an error page (502)", status: 502 },
      { message: "<html>bad gateway", status: 502, details: undefined },
      { message: "Network error occurred" },
      { message: "Failed to fetch", details: { detail: "no status: no answer" } },
      { message: "[object Object]", status: 422, details: { detail: [{ msg: "field required" }] } },
      { message: "", status: 500, details: { detail: "said, but the message is empty" } },
      { message: 5, status: 500, details: { detail: "said, but the message is no text" } },
      { message: "a status that is no number", status: "500", details: { detail: "x" } },
      { message: "details is text", status: 500, details: "detail" },
      new Error("thrown by the page's own code"), new TypeError("Failed to fetch"), null, undefined, "text", 500,
    ];
    for (const failure of made) {
      assert.equal(answeredMessage(failure, fallback), fallback);
    }
  });

  it("is what the page's load shows, in the one place its catch sets the error", () => {
    const page = readFileSync("src/app/network/interfaces/page.tsx", "utf8");
    assert.match(page, /^import \{ answeredMessage \} from "@\/lib\/api-error";$/m);
    assert.doesNotMatch(page, /(const|let|var|function)\s+answeredMessage\b/);
    const load = page.slice(page.indexOf("const loadData = async"));
    const caught = load
      .slice(load.indexOf("} catch (err) {"), load.indexOf("} finally {"))
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    assert.deepEqual(caught.match(/\bsetError\(.*$/gm), ['setError(answeredMessage(err, t("page.loadFailed")));']);
    assert.doesNotMatch(caught, /\breturn\b|instanceof Error/);
  });
});
