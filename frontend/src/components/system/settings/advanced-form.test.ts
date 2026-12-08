import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SECRET_MASK } from "@/lib/api/system-save-ops";
import {
  lcdProblem,
  maskedSecretProblem,
  optionalAutoOrRange,
  optionalCpuSet,
  proxyProblem,
  systemOptionProblem,
} from "./advanced-form";

// Capabilities `ranges` of the 1.5 lab (`option kernel cpu`, `option resource-limits shmmax`); the
// shmmax max 18446744073709551615 parses from JSON as 2 ** 64.
const KERNEL_CPU = { min: 0, max: 511 };
const SHMMAX = { min: 8589934592, max: 2 ** 64 };

describe("advanced settings save checks", () => {
  it("checks CPU sets and auto-or-range limits", () => {
    for (const good of ["", "0", "511", "1-3", "3-3", "1,2", "1,2-5,7"]) assert.equal(optionalCpuSet(good, KERNEL_CPU), true, good);
    for (const bad of ["512", "3-1", "1-512", "1,512", "1,3-1", "1,", ",1", "1, 2", "a", "-1", "1,1", "3,1", "1-3,2", "1-3,3-4"]) {
      assert.equal(optionalCpuSet(bad, KERNEL_CPU), false, bad);
    }
    assert.equal(optionalAutoOrRange("auto", SHMMAX), true);
    assert.equal(optionalAutoOrRange("18446744073709551615", SHMMAX), true);
    assert.equal(optionalAutoOrRange("18446744073709551616", SHMMAX), false);
    assert.equal(optionalAutoOrRange("8589934591", SHMMAX), false);
  });

  it("a masked secret typed with nothing stored, or edited around the mask, is refused", () => {
    assert.equal(maskedSecretProblem("", SECRET_MASK, SECRET_MASK), true);
    assert.equal(maskedSecretProblem(SECRET_MASK, `${SECRET_MASK}x`, SECRET_MASK), true);
    assert.equal(maskedSecretProblem(SECRET_MASK, SECRET_MASK, SECRET_MASK), false);
    assert.equal(maskedSecretProblem(SECRET_MASK, "fresh", SECRET_MASK), false);
  });

  it("http-client source-address and source-interface exclude each other", () => {
    assert.equal(systemOptionProblem({ httpSourceAddress: "192.0.2.1", httpSourceInterface: "eth0" }), "httpSourceExclusive");
    assert.equal(systemOptionProblem({ httpSourceAddress: "", httpSourceInterface: "eth0" }), null);
    assert.equal(systemOptionProblem({ httpSourceAddress: "192.0.2.1", httpSourceInterface: "" }), null);
  });

  it("a proxy needs its url and port once any leaf is set; username and password go together (the mask counts)", () => {
    const empty = { url: "", port: "", username: "", password: "" };
    assert.equal(proxyProblem(empty), null);
    assert.equal(proxyProblem({ ...empty, url: "http://proxy" }), "urlPortRequired");
    assert.equal(proxyProblem({ ...empty, port: "3128" }), "urlPortRequired");
    assert.equal(proxyProblem({ ...empty, username: "u", password: "p" }), "urlPortRequired");
    assert.equal(proxyProblem({ ...empty, username: "u", password: SECRET_MASK }), "urlPortRequired");
    const reachable = { ...empty, url: "http://proxy", port: "3128" };
    assert.equal(proxyProblem(reachable), null);
    assert.equal(proxyProblem({ ...reachable, username: "u" }), "credentialsTogether");
    assert.equal(proxyProblem({ ...reachable, password: "p" }), "credentialsTogether");
    assert.equal(proxyProblem({ ...reachable, username: "u", password: SECRET_MASK }), null);
    assert.equal(proxyProblem({ ...reachable, username: "", password: SECRET_MASK }), "credentialsTogether");
  });

  it("an LCD device needs a model, and every model but sdec needs a device", () => {
    assert.equal(lcdProblem({ model: "", device: "ttyS1" }), "modelRequired");
    assert.equal(lcdProblem({ model: "cfa-533", device: "" }), "deviceRequired");
    assert.equal(lcdProblem({ model: "hd44780", device: "" }), "deviceRequired");
    assert.equal(lcdProblem({ model: "sdec", device: "" }), null);
    assert.equal(lcdProblem({ model: "cfa-533", device: "ttyS1" }), null);
    assert.equal(lcdProblem({ model: "", device: "" }), null);
  });
});
