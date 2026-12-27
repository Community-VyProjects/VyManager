import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isIPv6Host, isWebUrl } from "./web-url";

// Each URL was tried with `set` on 1.4 and 1.5.
describe("isWebUrl", () => {
  it("takes what the labs take: any scheme case, user info, underscores", () => {
    for (const url of [
      "HTTPS://x.example",
      "Http://x.example",
      "http://x_y.example/",
      "http://user@x.example/",
      "http://u:p@x.example/",
      "http://a_b-c.d/",
      "http://1/",
      "http://1.2.3/",
      "http://[::ffff:1.2.3.4]/",
      "http://x.example:65535/",
      `http://a_${"a".repeat(70)}.example/`,
      "http://a.b",
      "https://a",
      "https://a_b/x",
      "https://10.0.0.1:8443/x",
      "https://[2001:db8::1]/x",
      "https://a.b/?q=1#f",
      "https://a.b/证",
    ]) {
      assert.ok(isWebUrl(url), url);
    }
  });

  it("refuses what they refuse", () => {
    for (const url of [
      "",
      "https://a b",
      "https://a.b:/",
      "checkip.dyndns.org",
      "ftp://checkip.dyndns.org",
      "https://",
      "http//x",
      // `new URL` takes these; the lab does not.
      "http:x.example",
      "http:/x.example",
      "http://-x/",
      "http://[192.0.2.1]/",
      "http://x.example:99999/",
      "http://x.example:0/",
      "http://@x.example/",
      "https://api.ipify.org?format=text",
      "http://x.example#f",
      "http://x..example/",
      "http://x.example./",
      "http://a-.example/",
      "http://a--b.example/",
      "http://_x.example/",
      "http://x_.example/",
      "http://x-_y.example/",
      "http://256.1.1.1/",
    ]) {
      assert.ok(!isWebUrl(url), url);
    }
  });
});

describe("isIPv6Host", () => {
  it("takes an address with or without an IPv4 tail, without brackets", () => {
    for (const host of ["2001:db8::1", "::1", "::ffff:192.0.2.1"]) assert.ok(isIPv6Host(host), host);
    for (const host of ["[::1]", "192.0.2.1", "a.b", "::ffff:192.0.2.256", ""]) assert.ok(!isIPv6Host(host), host);
  });
});
