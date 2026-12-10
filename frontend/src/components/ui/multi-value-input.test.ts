import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { withPendingValue } from "../../lib/multi-value-pending";

// The multi-value chip editor is one shared control. These checks catch a screen
// growing its own copy again, or the control moving back into a feature folder.

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const read = (file: string) => readFileSync(join(FRONTEND, file), "utf8");

const SHARED = "src/components/ui/multi-value-input.tsx";
const OLD_PATH = "src/components/service/webproxy/MultiValueInput.tsx";
const CALLERS = [
  "src/components/vrf/schema/SchemaEditor.tsx",
  "src/components/service/conntrack-sync/ConntrackSyncModal.tsx",
  "src/components/service/dhcp-server/DHCPServerSettingsModal.tsx",
];

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(FRONTEND, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(FRONTEND, rel)).isDirectory()) out.push(...sources(rel));
    else if (/\.tsx?$/.test(name)) out.push(rel);
  }
  return out;
}

describe("multi-value input", () => {
  it("lives in components/ui", () => {
    assert.ok(existsSync(join(FRONTEND, SHARED)));
    assert.ok(!existsSync(join(FRONTEND, OLD_PATH)));
    assert.match(read(SHARED), /export function MultiValueInput\(/);
  });

  it("names its controls when the caller passes no names", () => {
    const src = read(SHARED);
    assert.ok(src.includes("const inputId = id ?? autoId;"));
    assert.ok(src.includes("<Label htmlFor={inputId}>"));
    assert.ok(src.includes('aria-label={addLabel ?? tc("addValue", { label })}'));
    assert.ok(src.includes('aria-label={removeLabel ? removeLabel(v) : tc("removeValue", { value: v })}'));
  });

  it("is imported from components/ui only", () => {
    for (const file of sources("src")) {
      if (file.endsWith("multi-value-input.test.ts")) continue;
      const src = read(file);
      assert.ok(!src.includes("webproxy/MultiValueInput"), file);
      assert.ok(!src.includes('from "./MultiValueInput"'), file);
    }
  });

  it("replaces the local chip editors", () => {
    for (const file of CALLERS) {
      const src = read(file);
      assert.ok(src.includes('import { MultiValueInput } from "@/components/ui/multi-value-input";'), file);
      assert.ok(src.includes("<MultiValueInput"), file);
      assert.ok(!/function ListField\(/.test(src), file);
      // Chips are drawn only by the shared editors, never by the screen itself.
      assert.ok(!src.includes("<Badge"), file);
    }
  });

  it("picks listen interfaces with the shared interface multi-select", () => {
    const src = read("src/components/service/dhcp-server/DHCPServerSettingsModal.tsx");
    assert.ok(src.includes("<InterfaceMultiSelect"));
    assert.ok(!src.includes("<InterfaceSelect"));
  });

  it("gives every service chip list an editor and saves its pending text", () => {
    const lists: [string, string, string][] = [
      ["src/components/service/conntrack-sync/ConntrackSyncModal.tsx", "draft.listen_addresses", "pendingListen"],
      ["src/components/service/conntrack-sync/ConntrackSyncModal.tsx", "draft.ignore_addresses", "pendingIgnore"],
      ["src/components/service/dhcp-server/DHCPServerSettingsModal.tsx", "listenAddresses", "pendingAddress"],
    ];
    for (const [file, values, pending] of lists) {
      const src = read(file);
      assert.ok(src.includes(`values={${values}}`), `${file} ${values}`);
      assert.ok(src.includes(`draft={${pending}}`), `${file} ${pending}`);
      assert.ok(src.includes(`withPendingValue(${values}, ${pending})`), `${file} ${pending} saved`);
      assert.ok(!/addToList|removeFromList|addAddress/.test(src), file);
    }
  });

  it("merges the pending add-box text once, trimmed", () => {
    assert.deepEqual(withPendingValue(["10.0.0.1"], " 10.0.0.2 "), ["10.0.0.1", "10.0.0.2"]);
    assert.deepEqual(withPendingValue(["10.0.0.1"], "10.0.0.1"), ["10.0.0.1"]);
    assert.deepEqual(withPendingValue(["10.0.0.1"], "   "), ["10.0.0.1"]);
    assert.deepEqual(withPendingValue([], ""), []);
  });

  it("lets the conntrack interface pickers load and report their own list", () => {
    const src = read("src/components/service/conntrack-sync/ConntrackSyncModal.tsx");
    assert.ok(!src.includes("getAllInterfaces"));
    assert.ok(!src.includes("interfaces={"));
  });
});
