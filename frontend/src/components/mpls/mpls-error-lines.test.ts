import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(dir, file), "utf8");
const screens = readdirSync(dir).filter((name) => name.endsWith(".tsx"));

describe("MPLS error lines", () => {
  for (const file of screens) {
    it(`${file} has no hand copy of the shared error line`, () => {
      assert.doesNotMatch(read(file), /AlertCircle|AlertTriangle|MplsErrorLine|bg-destructive\/10/);
    });
  }

  it("the page's load banners render the shared error line", () => {
    assert.match(read("MplsContent.tsx"), /<div key=\{index\} className="mb-4">\s*<FormErrorLine message=\{message\} \/>/);
  });

  it("the delete confirm refuses the last LDP interface with its save check", () => {
    assert.match(
      read("MplsContent.tsx"),
      /if \(problem\) throw new Error\(t\(`problems\.\$\{problem\.key\}`, problem\.values\)\);\n\s*await runDelete\(target\);/,
    );
  });

  it("the inline Edit footer renders the shared error line", () => {
    assert.match(read("MplsFields.tsx"), /<FormErrorLine message=\{message\} \/>/);
  });

  for (const file of ["MplsInterfaceModal.tsx", "MplsLdpInterfaceModal.tsx"]) {
    it(`${file} renders the shared error line`, () => {
      assert.match(read(file), /<FormErrorLine message=\{error\} \/>/);
    });
  }

  for (const file of ["MplsLdpSetupModal.tsx", "MplsLdpTargetedModal.tsx"]) {
    it(`${file} renders the shared error line for its save check and device error`, () => {
      assert.match(
        read(file),
        /<FormErrorLine message=\{problem \? t\(`problems\.\$\{problem\.key\}`, problem\.values\) : error\} \/>/,
      );
    });
  }

  it("MplsLdpNeighborModal.tsx renders it too, a mask problem with the shared text", () => {
    const modal = read("MplsLdpNeighborModal.tsx");
    assert.match(modal, /<FormErrorLine message=\{problemText \?\? error\} \/>/);
    assert.match(modal, /isSecretMaskProblem\(problem\.key\)\n\s*\? tc\(problem\.key, \{ field: t\("neighbors\.password"\) \}\)\n\s*: t\(`problems/);
  });
});
