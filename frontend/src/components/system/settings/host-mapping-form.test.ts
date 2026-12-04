import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildHostMappingCreate,
  hostMappingProblem,
  staticHostListWithDraft,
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

describe("staticHostListWithDraft", () => {
  it("adds a typed value, trimmed, after those already added", () => {
    assert.deepEqual(staticHostListWithDraft([], " 10.0.0.1 "), ["10.0.0.1"]);
    assert.deepEqual(staticHostListWithDraft(["10.0.0.1"], "10.0.0.2"), ["10.0.0.1", "10.0.0.2"]);
  });

  it("leaves the list as is for a blank value or one already in it", () => {
    assert.deepEqual(staticHostListWithDraft(["10.0.0.1"], "  "), ["10.0.0.1"]);
    assert.deepEqual(staticHostListWithDraft(["10.0.0.1"], " 10.0.0.1"), ["10.0.0.1"]);
    assert.deepEqual(staticHostListWithDraft([], ""), []);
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
