import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; these service screens use caughtMessage instead. Their
// error lines are the shared FormErrorLine, not a hand-copied block.
const DIRS = [
  "src/app/service/ipoe-server",
  "src/components/service/broadcast-relay",
  "src/components/service/conntrack-sync",
  "src/components/service/console-server",
  "src/components/service/dhcp-relay",
  "src/components/service/dhcpv6-relay",
  "src/components/service/event-handler",
  "src/components/service/ipoe-server",
  "src/components/service/lldp",
  "src/components/service/monitoring",
  "src/components/service/ndp-proxy",
  "src/components/service/router-advert",
  "src/components/service/sla",
  "src/components/service/ssh",
  "src/components/service/tftp-server",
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

describe("the service screens' catches", () => {
  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)\.message/g), []);
  });

  it("render errors through the shared error line", () => {
    assert.deepEqual(lines(/bg-destructive\/10/g), []);
  });
});

describe("the service dialogs while a save runs", () => {
  const modals = sources.filter((path) => /Modal\.tsx$/.test(path));
  const FIELD_LOCKED = "src/components/service/broadcast-relay/BroadcastRelayInstanceModal.tsx";

  it("lock their fields", () => {
    assert.equal(modals.length, 37);
    for (const path of modals.filter((path) => path !== FIELD_LOCKED)) {
      assert.match(readFileSync(path, "utf8"), /<fieldset disabled=\{(saving|submitting|loading)\} className="[^"]*">/, path);
    }
    // The broadcast relay instance dialog locks each control by itself.
    const instance = readFileSync(FIELD_LOCKED, "utf8");
    const controls = [...instance.matchAll(/<(NumberField|Input|Checkbox|InterfaceMultiSelect)\b(?:(?!\/>)[\s\S])*\/>/g)];
    assert.equal(controls.length, 6);
    for (const [control] of controls) {
      assert.match(control, /disabled=\{(isEditMode \|\| )?loading\}/, control.split("\n")[0]);
    }
  });

  it("pass the flag to their Radix selects, which a disabled fieldset does not stop", () => {
    for (const path of modals) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/<(NamedListSelect|Select|InterfaceSelect|InterfaceMultiSelect|VrfSelect)\b(?:(?!\/>|\n\s*>)[\s\S])*/g)) {
        assert.match(match[0], /disabled=\{(saving|submitting|loading)\}/, `${path}: ${match[0].split("\n")[0]}`);
      }
    }
  });
});

describe("the conntrack sync, console server, event handler, IPoE server, LLDP, NDP proxy, router advertisement, SLA, SSH and TFTP server screens", () => {
  const swept = sources.filter((path) =>
    /\/(conntrack-sync|console-server|event-handler|ipoe-server|lldp|ndp-proxy|router-advert|sla|ssh|tftp-server)\//.test(path),
  );

  it("take numbers as text and show errors through the shared error line", () => {
    assert.equal(swept.length, 35);
    const found = swept.flatMap((path) => {
      const source = readFileSync(path, "utf8");
      // A hand-styled error element (`<p className="text-xs text-destructive">`) counts; a red icon button does not.
      // The class may come as a string, a `cn(...)` call or a template literal, with or without an opacity.
      const pattern =
        /type="number"|\bAlertCircle\b|\bAlertTriangle\b|<(?:p|span|div)\b[^>]*className=(?:"[^"]*|\{[^}]*)(?<![\w:-])text-destructive(?![\w-])/g;
      return [...source.matchAll(pattern)].map(
        (match) => `${path}:${source.slice(0, match.index).split("\n").length}`,
      );
    });
    assert.deepEqual(found, []);
  });
});

describe("the SSH algorithms dialog", () => {
  it("locks its badge pickers while it saves, which a disabled fieldset does not stop", () => {
    const modal = readFileSync("src/components/service/ssh/SSHAlgorithmsModal.tsx", "utf8");
    const pickers = [...modal.matchAll(/<SSHAlgorithmSelect\b(?:(?!\/>)[\s\S])*\/>/g)];
    assert.equal(pickers.length, 5);
    for (const [picker] of pickers) assert.match(picker, /disabled=\{submitting\}/);
    const select = readFileSync("src/components/service/ssh/SSHAlgorithmSelect.tsx", "utf8");
    assert.match(select, /const toggle = \(value: string\) => \{\n\s*if \(disabled\) return;/);
    assert.match(select, /tabIndex=\{disabled \? -1 : 0\}/);
  });
});

describe("the DHCP relay dialogs", () => {
  // dhcpRelayTypedCheck / dhcpv6RelayTypedCheck are tested in the save-ops tests; these lock their use.
  it("save a server typed into the add box but not added, and check it on Save", () => {
    const v4 = readFileSync("src/components/service/dhcp-relay/DHCPRelayModal.tsx", "utf8");
    assert.match(v4, /const \{ submitted, onSave, shown: problem \} = dhcpRelayTypedCheck\(config, draft, pendingServer, capabilities\);/);
    assert.match(v4, /if \(onSave\) \{\n\s*setError\(t\(`modal\.errors\.\$\{onSave\.key\}`, onSave\.values\)\);\n\s*return;/);
    assert.match(v4, /updateConfig\(config, normalizeDhcpRelayDraft\(submitted\)\)/);
    assert.match(v4, /draft=\{pendingServer\}/);

    const v6 = readFileSync("src/components/service/dhcpv6-relay/DHCPv6RelayModal.tsx", "utf8");
    assert.match(v6, /const \{ submitted, onSave, shown: problem \} = dhcpv6RelayTypedCheck\(config, draft, pendingServers, capabilities\);/);
    assert.match(v6, /if \(onSave\) \{\n\s*setError\(t\(`modal\.errors\.\$\{onSave\.key\}`, onSave\.values\)\);\n\s*return;/);
    assert.match(v6, /updateConfig\(config, normalizeDhcpv6RelayDraft\(submitted\)\)/);
    assert.match(v6, /draft=\{pendingServers\[row\.interface\] \?\? ""\}/);
    // Text typed for a removed upstream row does not come back with the interface.
    assert.match(v6, /const rest = \{ \.\.\.prev \};\n\s*delete rest\[row\.interface\];/);
  });
});
