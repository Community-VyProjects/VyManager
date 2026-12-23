import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { discardKeepsHttpsChanges } from "./discard-kept";

const none = { added: {}, removed: {}, modified: {} };

describe("what Discard leaves alone", () => {
  it("is nothing when no change is under service https", () => {
    assert.equal(discardKeepsHttpsChanges(null), false);
    assert.equal(discardKeepsHttpsChanges(none), false);
    assert.equal(
      discardKeepsHttpsChanges({
        added: { "service.ssh": {}, "service.httpsx": {}, service2: { https: {} } },
        removed: { "system.host-name": "lab" },
        modified: { "service.ssh.port": { old: "22", new: "2222" } },
      }),
      false,
    );
  });

  it("is a change at or under service https, whichever way it changed", () => {
    assert.equal(discardKeepsHttpsChanges({ ...none, added: { "service.https": { api: {} } } }), true);
    assert.equal(discardKeepsHttpsChanges({ ...none, removed: { "service.https.allow-client": {} } }), true);
    assert.equal(
      discardKeepsHttpsChanges({ ...none, modified: { "service.https.api.keys.id.vym.key": { old: "*", new: "k" } } }),
      true,
    );
  });

  it("may be a certificate or a VRF the service uses", () => {
    assert.equal(discardKeepsHttpsChanges({ ...none, added: { pki: { certificate: {} } } }), true);
    assert.equal(discardKeepsHttpsChanges({ ...none, modified: { "pki.certificate.api.certificate": { old: "a", new: "b" } } }), true);
    assert.equal(discardKeepsHttpsChanges({ ...none, removed: { "vrf.name.mgmt": {} } }), true);
    assert.equal(discardKeepsHttpsChanges({ ...none, added: { "interfaces.ethernet.eth0.vrf": "mgmt" } }), false);
  });

  it("is a whole service node that came or went with https in it", () => {
    assert.equal(discardKeepsHttpsChanges({ ...none, added: { service: { https: {}, ssh: {} } } }), true);
    assert.equal(discardKeepsHttpsChanges({ ...none, removed: { service: { https: {} } } }), true);
    assert.equal(discardKeepsHttpsChanges({ ...none, added: { service: { ssh: {} } } }), false);
    assert.equal(discardKeepsHttpsChanges({ ...none, modified: { service: { old: "x", new: "y" } } }), false);
  });
});
