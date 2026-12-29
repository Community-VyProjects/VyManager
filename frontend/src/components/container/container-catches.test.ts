import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; the container screens use caughtMessage instead. Their
// error lines are the shared FormErrorLine, not a hand-copied block.
const DIR = "src/components/container";
const sources = readdirSync(DIR)
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => `${DIR}/${name}`);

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

describe("the container screens' catches", () => {
  it("render errors through the shared error line", () => {
    assert.deepEqual(lines(/bg-destructive\/10/g), []);
  });
});

describe("the container dialogs' numbers", () => {
  it("are checked by the interval mode shown, and reviewed as they are deployed", () => {
    assert.match(readFileSync(`${DIR}/ContainerModal.tsx`, "utf8"), /intervalInSeconds: intervalSeconds,/);
    const wizard = readFileSync(`${DIR}/GenericAppWizard.tsx`, "utf8");
    const review = wizard.slice(wizard.indexOf('t("wizard.review")'));
    assert.match(review, /\{resolvedValues\[f\.name\] \|\| "—"\}/);
    assert.doesNotMatch(review, /fieldValues/);
  });
});

describe("the container dialogs while a save runs", () => {
  it("lock their fields", () => {
    for (const name of ["ContainerModal.tsx", "NetworkModal.tsx", "RegistryModal.tsx"]) {
      assert.match(readFileSync(`${DIR}/${name}`, "utf8"), /<fieldset disabled=\{saving\} className="[^"]*">/, name);
    }
    // A disabled fieldset does not stop a Radix select, which opens on pointerdown: each one gets the flag itself.
    for (const name of ["ContainerModal.tsx", "NetworkModal.tsx"]) {
      const source = readFileSync(`${DIR}/${name}`, "utf8");
      for (const match of source.matchAll(/<(NamedListSelect|Select|InterfaceSelect|VrfSelect|AttachmentMacSelect)\b(?:(?!\/>|\n\s*>)[\s\S])*/g)) {
        assert.match(match[0], /disabled=\{saving\}/, `${name}: ${match[0].split("\n")[0]}`);
      }
    }
    const files = readFileSync(`${DIR}/ContainerFilesModal.tsx`, "utf8");
    assert.match(files, /<textarea\n\s*value=\{content\}\n\s*disabled=\{saving\}/);
    // A read still running for one file must not land under another file's path.
    assert.match(files, /onClick=\{backToList\}\n\s*disabled=\{saving \|\| loading\}/);
  });
});

describe("the container dialogs' warnings", () => {
  it("are the shared warning block, not a hand-copied one", () => {
    const copies = lines(/bg-amber-500\/10 border/g);
    assert.deepEqual(copies, [`${DIR}/ContainerWarning.tsx:6`]);
  });

  // Lab, 1.4 and 1.5: a port published on a container network answers only while connection
  // tracking is on (a NAT node or a stateful firewall); with host networking no port is published.
  it("say when a published port on a container network may not answer", () => {
    const modal = readFileSync(`${DIR}/ContainerModal.tsx`, "utf8");
    assert.match(
      modal,
      /\{attachment && draft\.ports\.length > 0 && \(\s*<ContainerWarning>\{t\("modal\.publishedPortsNote"\)\}<\/ContainerWarning>/,
    );
    const wizard = readFileSync(`${DIR}/GenericAppWizard.tsx`, "utf8");
    assert.match(
      wizard,
      /\{networkMode !== "host" && \(ic\.ports \?\? \[\]\)\.length > 0 && \(\s*<ContainerWarning>\{tm\("modal\.publishedPortsNote"\)\}<\/ContainerWarning>/,
    );
  });
});
