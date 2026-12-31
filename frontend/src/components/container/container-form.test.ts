import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { publishedPortsNoteKey } from "./container-form";

const DIR = "src/components/container";

// Lab, 1.4 and 1.5, busybox httpd with the port mapping 18080 -> 8080: on a bridge network 18080
// times out with no NAT node and no firewall state policy, and answers once either is configured or
// a destination NAT rule points at the container address. On a 1.5 macvlan network it never
// answers. With host networking the commit takes the mapping, 18080 never answers and 8080 does.
describe("the note under a container's port mappings", () => {
  it("says what a port on a bridge network waits on, typed or not", () => {
    assert.equal(publishedPortsNoteKey(false, { network_type: null }, 1), "modal.publishedPortsNote");
    assert.equal(publishedPortsNoteKey(false, {}, 2), "modal.publishedPortsNote");
    assert.equal(publishedPortsNoteKey(false, { network_type: "bridge" }, 1), "modal.publishedPortsNote");
  });

  it("says a port on a macvlan network does nothing", () => {
    assert.equal(publishedPortsNoteKey(false, { network_type: "macvlan" }, 1), "modal.publishedPortsMacvlanNote");
  });

  it("says a port mapping does nothing with host networking", () => {
    assert.equal(publishedPortsNoteKey(true, undefined, 1), "modal.publishedPortsHostNote");
  });

  it("stays away without a port, and without a network or host networking", () => {
    assert.equal(publishedPortsNoteKey(false, { network_type: null }, 0), null);
    assert.equal(publishedPortsNoteKey(false, { network_type: "macvlan" }, 0), null);
    assert.equal(publishedPortsNoteKey(true, undefined, 0), null);
    assert.equal(publishedPortsNoteKey(false, undefined, 1), null);
  });

  it("is decided by that rule in the container dialog and the app wizard", () => {
    const modal = readFileSync(`${DIR}/ContainerModal.tsx`, "utf8");
    assert.match(modal, /const attachedNetwork = availableNetworks\.find\(\(n\) => n\.name === attachment\?\.name\);/);
    assert.match(
      modal,
      /const portsNoteKey = publishedPortsNoteKey\(draft\.allow_host_networks, attachedNetwork, draft\.ports\.length\);/,
    );
    assert.match(modal, /\{portsNoteKey && <p [^>]*>\{t\(portsNoteKey\)\}<\/p>\}/);
    const wizard = readFileSync(`${DIR}/GenericAppWizard.tsx`, "utf8");
    assert.match(
      wizard,
      /const portsNetwork = networkMode === "new" \? \{ network_type: null \} : config\.networks\.find\(\(n\) => n\.name === existingNetwork\);/,
    );
    // Host mode sends no port, so the wizard has nothing to say there.
    assert.match(wizard, /const ports = hostNetworks \? \[\] : /);
    assert.match(
      wizard,
      /const portsNoteKey = hasNetwork && networkMode !== "host"\s*\? publishedPortsNoteKey\(false, portsNetwork, \(ic\.ports \?\? \[\]\)\.length\)\s*: null;/,
    );
    assert.match(wizard, /\{portsNoteKey && <p [^>]*>\{tm\(portsNoteKey\)\}<\/p>\}/);
  });
});

describe("the app wizard's network step", () => {
  it("offers the network modes as a radio group", () => {
    const wizard = readFileSync(`${DIR}/GenericAppWizard.tsx`, "utf8");
    assert.match(wizard, /<RadioGroup\s+aria-label=\{t\("wizard\.network"\)\}\s+value=\{networkMode\}/);
    assert.match(wizard, /<RadioGroupItem value=\{mode\} id=\{`wiz-mode-\$\{mode\}`\} \/>/);
  });
});
