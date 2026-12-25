import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isBracketedIPv6, isWebUrl } from "./web-url";

describe("isWebUrl", () => {
  it("takes what the labs' url validator takes", () => {
    for (const url of [
      "http://a.b", "HTTPS://a.b", "https://a", "https://a_b/x", "https://10.0.0.1:8443/x",
      "https://[2001:db8::1]/x", "https://a.b/?q=1#f", "https://u:p@a.b/",
    ]) {
      assert.ok(isWebUrl(url), url);
    }
  });

  it("refuses what they refuse", () => {
    for (const url of ["", "a.b", "ftp://a.b", "https://", "https://a b", "https://a.b:99999/"]) assert.ok(!isWebUrl(url), url);
  });
});

describe("isBracketedIPv6", () => {
  it("takes an address with or without an IPv4 tail", () => {
    for (const host of ["2001:db8::1", "::1", "::ffff:192.0.2.1"]) assert.ok(isBracketedIPv6(host), host);
    for (const host of ["192.0.2.1", "a.b", "::ffff:192.0.2.256", ""]) assert.ok(!isBracketedIPv6(host), host);
  });
});
