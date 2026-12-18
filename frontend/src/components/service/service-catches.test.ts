import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; these service screens use caughtMessage instead. Their
// error lines are the shared FormErrorLine, not a hand-copied block.
const DIRS = [
  "src/components/service/broadcast-relay",
  "src/components/service/dhcp-relay",
  "src/components/service/dhcpv6-relay",
  "src/components/service/monitoring",
];
const sources = DIRS.flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => `${dir}/${name}`),
);

const lines = (pattern: RegExp) => {
  const found: string[] = [];
  for (const path of sources) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(pattern)) {
      found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  return found;
};

describe("the monitoring and relay screens' catches", () => {
  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)\.message/g), []);
  });

  it("render errors through the shared error line", () => {
    assert.deepEqual(lines(/bg-destructive\/10/g), []);
  });
});

describe("the monitoring and relay dialogs while a save runs", () => {
  const modals = sources.filter((path) => /Modal\.tsx$/.test(path) && !path.endsWith("BroadcastRelayInstanceModal.tsx"));

  it("lock their fields", () => {
    assert.equal(modals.length, 12);
    for (const path of modals) {
      assert.match(readFileSync(path, "utf8"), /<fieldset disabled=\{(saving|submitting)\} className="[^"]*">/, path);
    }
  });

  it("pass the flag to their Radix selects, which a disabled fieldset does not stop", () => {
    for (const path of modals) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/<(NamedListSelect|Select|InterfaceSelect|InterfaceMultiSelect|VrfSelect)\b(?:(?!\/>|\n\s*>)[\s\S])*/g)) {
        assert.match(match[0], /disabled=\{(saving|submitting)\}/, `${path}: ${match[0].split("\n")[0]}`);
      }
    }
  });
});

describe("the DHCP relay dialogs", () => {
  it("save a server typed into the add box but not added", () => {
    const v4 = readFileSync("src/components/service/dhcp-relay/DHCPRelayModal.tsx", "utf8");
    assert.match(v4, /const submitted: DHCPRelayDraft = \{ \.\.\.draft, servers: withPendingValue\(draft\.servers, pendingServer\) \};/);
    assert.match(v4, /dhcpRelayProblem\(config, submitted, capabilities\)/);
    assert.match(v4, /updateConfig\(config, normalizeDhcpRelayDraft\(submitted\)\)/);
    assert.match(v4, /draft=\{pendingServer\}/);

    const v6 = readFileSync("src/components/service/dhcpv6-relay/DHCPv6RelayModal.tsx", "utf8");
    assert.match(v6, /addresses: withPendingValue\(row\.addresses, pendingServers\[row\.interface\] \?\? ""\),/);
    assert.match(v6, /dhcpv6RelayProblem\(config, submitted, capabilities\)/);
    assert.match(v6, /updateConfig\(config, normalizeDhcpv6RelayDraft\(submitted\)\)/);
    assert.match(v6, /draft=\{pendingServers\[row\.interface\] \?\? ""\}/);
  });
});
