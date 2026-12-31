import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTranslator } from "next-intl";

import en from "../../messages/en/wireguard.json";
import zhCN from "../../messages/zh-CN/wireguard.json";
import { handshakeAge } from "./wireguard-handshake";

const translator = (locale: string, wireguard: typeof en) =>
  createTranslator({ locale, messages: { wireguard }, namespace: "wireguard" }) as unknown as Parameters<typeof handshakeAge>[1];

describe("the age of a WireGuard handshake", () => {
  it("is told in its two largest units", () => {
    const t = translator("en", en);
    const ages: [number, string][] = [
      [0, "0 seconds ago"],
      [59, "59 seconds ago"],
      [60, "1 minute ago"],
      [90, "1m 30s ago"],
      [3600, "1 hour ago"],
      [86399, "23h 59m ago"],
      [86400, "1 day ago"],
      [86430, "1 day ago"],
      [183845, "2d 3h ago"],
      [31708800, "367 days ago"],
    ];
    for (const [seconds, text] of ages) assert.equal(handshakeAge(seconds, t), text, String(seconds));
  });

  it("is told in the reader's language", () => {
    assert.equal(handshakeAge(183845, translator("zh-CN", zhCN)), "2 天 3 小时前");
  });
});
