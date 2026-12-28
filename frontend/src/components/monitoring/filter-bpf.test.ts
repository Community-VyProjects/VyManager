import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildBPF, filterPortProblem, type AttributeKey, type Condition } from "./filter-bpf";

const row = (attribute: AttributeKey, value: string, over: Partial<Condition> = {}): Condition => ({
  id: 1, connector: "AND", attribute, operator: attribute.endsWith("port") ? "equals" : "is", value, ...over,
});

describe("buildBPF", () => {
  it("writes a padded port as its number", () => {
    assert.equal(buildBPF([row("dst_port", " 0443 ")]), "dst port 443");
    assert.equal(buildBPF([row("port", "0443", { operator: "does not equal" })]), "not port 443");
  });

  it("joins the conditions and leaves out a blank one", () => {
    assert.equal(
      buildBPF([row("protocol", "tcp"), row("src_port", " "), row("src_host", "10.0.0.0/8", { operator: "in network", connector: "OR" })]),
      "tcp or src net 10.0.0.0/8",
    );
    assert.equal(buildBPF([row("protocol", "")]), "");
  });
});

describe("filterPortProblem", () => {
  it("refuses a port that is no port, by the position of its condition", () => {
    for (const bad of ["64e", "70000", "0", "1e3", "2.5", "-1"]) {
      assert.deepEqual(filterPortProblem([row("port", "80"), row("port", bad)]), { position: 2, attribute: "port" }, bad);
    }
    assert.deepEqual(filterPortProblem([row("src_port", "64e"), row("src_port", "64e")]), { position: 1, attribute: "src_port" });
  });

  it("accepts a port, a blank value and any text that is no port field", () => {
    assert.equal(filterPortProblem([row("port", "065535"), row("dst_port", ""), row("host", "64e")]), null);
  });
});
