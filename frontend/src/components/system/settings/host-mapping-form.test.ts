import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildHostMappingCreate,
  hostMappingProblem,
  invalidHostAddress,
  listWithDraft,
  type HostMappingDraft,
} from "./host-mapping-form";

const draft = (over: Partial<HostMappingDraft> = {}): HostMappingDraft => ({
  hostname: "srv.local",
  inet: [],
  inetInput: "",
  aliases: [],
  aliasInput: "",
  ...over,
});

describe("listWithDraft", () => {
  it("adds a typed value, trimmed, after those already added", () => {
    assert.deepEqual(listWithDraft([], " 10.0.0.1 "), ["10.0.0.1"]);
    assert.deepEqual(listWithDraft(["10.0.0.1"], "10.0.0.2"), ["10.0.0.1", "10.0.0.2"]);
  });

  it("leaves the list as is for a blank value or one already in it", () => {
    assert.deepEqual(listWithDraft(["10.0.0.1"], "  "), ["10.0.0.1"]);
    assert.deepEqual(listWithDraft(["10.0.0.1"], " 10.0.0.1"), ["10.0.0.1"]);
    assert.deepEqual(listWithDraft([], ""), []);
  });
});

describe("hostMappingProblem", () => {
  it("accepts an IP typed but not added with +", () => {
    assert.equal(hostMappingProblem(draft({ inetInput: "10.0.0.1" })), null);
    assert.equal(hostMappingProblem(draft({ inet: ["10.0.0.1"] })), null);
  });

  it("asks for an IP when none was added and the field is blank", () => {
    assert.equal(hostMappingProblem(draft()), "ipRequired");
    assert.equal(hostMappingProblem(draft({ inetInput: "   " })), "ipRequired");
    // A typed alias is no IP.
    assert.equal(hostMappingProblem(draft({ aliasInput: "srv" })), "ipRequired");
  });

  it("asks for the hostname first", () => {
    assert.equal(hostMappingProblem(draft({ hostname: "  " })), "hostnameRequired");
    assert.equal(hostMappingProblem(draft({ hostname: "", inetInput: "10.0.0.1" })), "hostnameRequired");
  });

  it("refuses an Add of a configured host name, trimmed", () => {
    assert.equal(hostMappingProblem(draft({ hostname: " srv.local ", inet: ["10.0.0.1"] }), ["srv.local"]), "exists");
    assert.equal(hostMappingProblem(draft({ inet: ["10.0.0.1"] }), ["other.local"]), null);
    // Editing passes no names: the host is its own.
    assert.equal(hostMappingProblem(draft({ inet: ["10.0.0.1"] }), null), null);
  });

  it("refuses an address that is neither IPv4 nor IPv6, typed or added", () => {
    assert.equal(hostMappingProblem(draft({ inet: ["10.0.0.1", "300.1.1.1"] })), "ipInvalid");
    assert.equal(hostMappingProblem(draft({ inetInput: "srv" })), "ipInvalid");
    assert.equal(hostMappingProblem(draft({ inet: ["2001:db8::1"] })), null);
  });

  it("names the first address that is not an IP, the typed value included", () => {
    assert.equal(invalidHostAddress(draft({ inet: ["10.0.0.1", "300.1.1.1"] })), "300.1.1.1");
    assert.equal(invalidHostAddress(draft({ inet: ["10.0.0.1"], inetInput: " srv " })), "srv");
    assert.equal(invalidHostAddress(draft({ inet: ["10.0.0.1", "2001:db8::1"] })), null);
  });
});

describe("buildHostMappingCreate", () => {
  it("sends the typed IP and the typed alias with those already added", () => {
    assert.deepEqual(
      buildHostMappingCreate(
        draft({ hostname: " srv.local ", inet: ["10.0.0.1"], inetInput: "10.0.0.2", aliases: ["a"], aliasInput: " srv " }),
      ),
      { hostname: "srv.local", inet: ["10.0.0.1", "10.0.0.2"], aliases: ["a", "srv"] },
    );
  });

  it("sends a value typed again only once", () => {
    assert.deepEqual(
      buildHostMappingCreate(draft({ inet: ["10.0.0.1"], inetInput: "10.0.0.1", aliases: ["srv"], aliasInput: "srv" })),
      { hostname: "srv.local", inet: ["10.0.0.1"], aliases: ["srv"] },
    );
  });

  it("sends no alias when none was given", () => {
    assert.deepEqual(buildHostMappingCreate(draft({ inet: ["10.0.0.1"] })).aliases, []);
  });
});
