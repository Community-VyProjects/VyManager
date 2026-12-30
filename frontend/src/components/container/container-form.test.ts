import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { publishedPortsNoteKey } from "./container-form";

const DIR = "src/components/container";

// Lab, 1.4 and 1.5, busybox httpd published as 18080 -> 8080: on a bridge network the port times
// out with no NAT node and no firewall state policy, and answers once either is configured or a
// destination NAT rule points at the container address. On a 1.5 macvlan network it never answers.
describe("the note under a container's published ports", () => {
  it("says what a port on a bridge network waits on, typed or not", () => {
    assert.equal(publishedPortsNoteKey({ network_type: null }, 1), "modal.publishedPortsNote");
    assert.equal(publishedPortsNoteKey({}, 2), "modal.publishedPortsNote");
    assert.equal(publishedPortsNoteKey({ network_type: "bridge" }, 1), "modal.publishedPortsNote");
  });

  it("says a port on a macvlan network does nothing", () => {
    assert.equal(publishedPortsNoteKey({ network_type: "macvlan" }, 1), "modal.publishedPortsMacvlanNote");
  });

  it("stays away without a port or without a network", () => {
    assert.equal(publishedPortsNoteKey({ network_type: null }, 0), null);
    assert.equal(publishedPortsNoteKey({ network_type: "macvlan" }, 0), null);
    assert.equal(publishedPortsNoteKey(undefined, 1), null);
  });

  it("is decided by that rule in the container dialog and the app wizard", () => {
    const modal = readFileSync(`${DIR}/ContainerModal.tsx`, "utf8");
    assert.match(modal, /const attachedNetwork = availableNetworks\.find\(\(n\) => n\.name === attachment\?\.name\);/);
    assert.match(modal, /const portsNoteKey = publishedPortsNoteKey\(attachedNetwork, draft\.ports\.length\);/);
    assert.match(modal, /\{portsNoteKey && <p [^>]*>\{t\(portsNoteKey\)\}<\/p>\}/);
    const wizard = readFileSync(`${DIR}/GenericAppWizard.tsx`, "utf8");
    assert.match(
      wizard,
      /const portsNetwork = !hasNetwork \|\| networkMode === "host"\s*\? undefined\s*: networkMode === "new" \? \{ network_type: null \} : config\.networks\.find\(\(n\) => n\.name === existingNetwork\);/,
    );
    assert.match(wizard, /const portsNoteKey = publishedPortsNoteKey\(portsNetwork, \(ic\.ports \?\? \[\]\)\.length\);/);
    assert.match(wizard, /\{portsNoteKey && <p [^>]*>\{tm\(portsNoteKey\)\}<\/p>\}/);
  });
});

describe("the app wizard after a failed deploy", () => {
  const wizard = readFileSync(`${DIR}/GenericAppWizard.tsx`, "utf8");

  it("shows the reason once, on the failed task", () => {
    assert.match(wizard, /if \(idx < cur\.length\) fail\(idx, msg\);\n\s*else setDeployError\(msg\);/);
  });

  it("drops the old tasks and error when the user steps back", () => {
    assert.match(wizard, /setTasks\(\[\]\);\n\s*setDeployError\(null\);\n\s*setStep\(s => s - 1\);/);
  });

  it("offers the network modes as a radio group", () => {
    assert.match(wizard, /<RadioGroup\s+aria-label=\{t\("wizard\.network"\)\}\s+value=\{networkMode\}/);
    assert.match(wizard, /<RadioGroupItem value=\{mode\} id=\{`wiz-mode-\$\{mode\}`\} \/>/);
  });
});
