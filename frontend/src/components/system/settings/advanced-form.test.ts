import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  lcdProblem,
  optionalAutoOrRange,
  cpuSetAllowed,
  optionalCpuSet,
  proxyProblem,
  systemOptionProblem,
} from "./advanced-form";
import { MASKED_SECRET } from "@/lib/save-ops";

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

  it("http-client source-address and source-interface exclude each other", () => {
    assert.equal(systemOptionProblem({ httpSourceAddress: "192.0.2.1", httpSourceInterface: "eth0" }), "httpSourceExclusive");
    assert.equal(systemOptionProblem({ httpSourceAddress: "", httpSourceInterface: "eth0" }), null);
    assert.equal(systemOptionProblem({ httpSourceAddress: "192.0.2.1", httpSourceInterface: "" }), null);
  });

  it("a proxy needs its url and port once any leaf is set; username and password go together (the mask counts)", () => {
    const empty = { url: "", port: "", username: "", password: "" };
    assert.equal(proxyProblem("", empty), null);
    assert.equal(proxyProblem("", { ...empty, url: "http://proxy" }), "urlPortRequired");
    assert.equal(proxyProblem("", { ...empty, port: "3128" }), "urlPortRequired");
    assert.equal(proxyProblem("", { ...empty, username: "u", password: "p" }), "urlPortRequired");
    assert.equal(proxyProblem(MASKED_SECRET, { ...empty, username: "u", password: MASKED_SECRET }), "urlPortRequired");
    const reachable = { ...empty, url: "http://proxy", port: "3128" };
    assert.equal(proxyProblem("", reachable), null);
    assert.equal(proxyProblem("", { ...reachable, username: "u" }), "credentialsTogether");
    assert.equal(proxyProblem("", { ...reachable, password: "p" }), "credentialsTogether");
    assert.equal(proxyProblem(MASKED_SECRET, { ...reachable, username: "u", password: MASKED_SECRET }), null);
    assert.equal(proxyProblem(MASKED_SECRET, { ...reachable, username: "", password: MASKED_SECRET }), "credentialsTogether");
  });

  it("reads a password of only spaces as none, as the save does", () => {
    const draft = { url: "http://proxy", port: "3128", username: "u", password: "  " };
    for (const stored of ["", MASKED_SECRET]) assert.equal(proxyProblem(stored, draft), "credentialsTogether");
    assert.equal(proxyProblem("", { ...draft, username: "" }), null);
    assert.equal(proxyProblem("", { url: "", port: "", username: "", password: "  " }), null);
  });

  it("refuses a proxy password that is the mask with none stored, or text typed around the loaded one", () => {
    const draft = { url: "http://proxy", port: "3128", username: "u", password: MASKED_SECRET };
    assert.equal(proxyProblem("", draft), "secretIsMask");
    assert.equal(proxyProblem(MASKED_SECRET, { ...draft, password: `${MASKED_SECRET}x` }), "secretContainsMask");
    assert.equal(proxyProblem("", { ...draft, password: `${MASKED_SECRET}x` }), null);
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

describe("a CPU list is written without leading zeros", () => {
  it("refuses a padded CPU number, alone or in a range: a save writes no padded number", () => {
    for (const bad of ["01", "00", "1,02", "01-3", "1-03", "1,2-05,7"]) assert.equal(optionalCpuSet(bad, KERNEL_CPU), false, bad);
    for (const good of ["0", "0-3", "10", "100-200"]) assert.equal(optionalCpuSet(good, KERNEL_CPU), true, good);
  });

  it("lets the stored list stand, which the save does not send, and checks any other", () => {
    assert.equal(cpuSetAllowed("01-03", "01-03", KERNEL_CPU), true);
    assert.equal(cpuSetAllowed(" 01-03 ", "01-03", KERNEL_CPU), true);
    assert.equal(cpuSetAllowed("01-04", "01-03", KERNEL_CPU), false);
    assert.equal(cpuSetAllowed("1-4", "01-03", KERNEL_CPU), true);
    assert.equal(cpuSetAllowed("", "01-03", KERNEL_CPU), true);
  });

  it("takes a padded resource limit: the save sends it without the zeros", () => {
    assert.equal(optionalAutoOrRange("08589934592", SHMMAX), true);
  });
});

describe("screen wiring", () => {
  it("the kernel card checks each CPU list against its own loaded value", () => {
    const cards = readFileSync(fileURLToPath(new URL("./SystemOptionCards.tsx", import.meta.url)), "utf8");
    const start = cards.indexOf("export function KernelOptionsCard(");
    const card = cards.slice(start, cards.indexOf("\nexport function ", start + 1));
    assert.match(card, /const loaded = kernelValues\(config\);/);
    for (const field of ["isolateCpus", "nohzFull", "rcuNoCbs"]) {
      assert.ok(card.includes(`[draft.${field}, loaded.${field}, `), field);
    }
    assert.match(card, /for \(const \[cpus, stored, field\] of cpuFields\) \{\s+if \(cpuRange && !cpuSetAllowed\(cpus, stored, cpuRange\)\)/);
    // No CPU list is checked without its stored value.
    assert.doesNotMatch(card, /optionalCpuSet\(/);
  });
});
