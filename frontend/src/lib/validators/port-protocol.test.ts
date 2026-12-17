import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PORT_PROTOCOLS, isPortProtocol } from "./port-protocol.ts";

describe("isPortProtocol", () => {
  it("accepts the protocols VyOS verify allows a port with", () => {
    assert.deepEqual([...PORT_PROTOCOLS], ["tcp", "udp", "tcp_udp"]);
    for (const ok of ["tcp", "udp", "tcp_udp", " udp "]) {
      assert.equal(isPortProtocol(ok), true, ok);
    }
  });

  it("rejects every other protocol, a negation, a number and a blank", () => {
    for (const bad of ["", " ", "all", "icmp", "gre", "!tcp", "6", "TCP"]) {
      assert.equal(isPortProtocol(bad), false, bad);
    }
  });
});

describe("save-ops files", () => {
  it("read the shared list instead of keeping their own copy", () => {
    const dir = fileURLToPath(new URL("../api", import.meta.url));
    const copies = readdirSync(dir)
      .filter((name) => name.endsWith("-save-ops.ts"))
      .filter((name) => {
        const source = readFileSync(join(dir, name), "utf8");
        return /PORT_PROTOCOLS\s*(:[^=]*)?=/.test(source) || source.includes('"tcp_udp"');
      });
    assert.deepEqual(copies, []);
  });
});
