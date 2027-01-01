import assert from "node:assert/strict";
import { mock, describe, it } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import accelPpp from "../../messages/en/accelPpp.json";
import type { AccelPppConfig } from "@/lib/api/accel-ppp-rules";
import { useCheckedAccelPppDelete } from "./useCheckedAccelPppDelete";

const config: AccelPppConfig = {
  client_ip_pools: [{ name: "P", ranges: ["10.0.0.0/24"] }, { name: "Q", ranges: ["10.0.1.0/24"], next_pool: "P" }],
  client_ipv6_pools: [],
  authentication: { mode: "noauth", local_users: [], radius: { servers: [] } },
};

/** What the hook returns on a page. */
function checkedDelete() {
  let result: ReturnType<typeof useCheckedAccelPppDelete> | undefined;
  function Probe() {
    const value = useCheckedAccelPppDelete();
    result = value;
    return null;
  }
  renderToString(createElement(NextIntlClientProvider, { locale: "en", timeZone: "UTC", messages: { accelPpp }, children: createElement(Probe) }));
  assert.ok(result);
  return result;
}

describe("a checked delete", () => {
  it("rejects with the reason and sends nothing when the router would refuse it", async () => {
    const send = mock.fn(async () => "sent");
    const run = checkedDelete()(config, { kind: "ipPool", name: "P" }, send);
    await assert.rejects(run, new Error("Pool P is the next pool of Q; change that pool first"));
    assert.equal(send.mock.callCount(), 0);
  });

  it("sends a delete nothing holds back, when it runs", async () => {
    const send = mock.fn(async () => "sent");
    const run = checkedDelete()(config, { kind: "ipPool", name: "Q" }, send);
    assert.equal(send.mock.callCount(), 0);
    assert.equal(await run(), "sent");
    assert.equal(send.mock.callCount(), 1);
  });
});
