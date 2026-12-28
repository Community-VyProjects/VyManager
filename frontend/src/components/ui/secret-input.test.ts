import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../", import.meta.url));

/** Password inputs that hold no secret of the router's config, or only one the page made itself. */
const OWN: Record<string, string> = {
  "app/login/page.tsx": "the VyManager login",
  "app/onboarding/page.tsx": "the first VyManager account and instance key",
  "components/auth/TwoFactorEnrollForm.tsx": "the VyManager login",
  "components/auth/TwoFactorSettings.tsx": "the VyManager login",
  "components/authentication/ProviderConfigForm.tsx": "a VyManager sign-in provider",
  "components/session/BackupRestoreModal.tsx": "a backup passphrase",
  "components/sites/InstanceModal.tsx": "an instance key VyManager stores",
  "components/system/settings/UserModal.tsx": "a router login typed twice, never loaded",
  "components/user-management/UserModal.tsx": "a VyManager account",
  "components/vpn/GenerateClientConfigModal.tsx": "a generated key, read-only",
};

function screens(dir: string): string[] {
  return readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return screens(path);
    return entry.name.endsWith(".tsx") ? [path.split(sep).join("/")] : [];
  });
}

const elements = (source: string, name: string) => source.match(new RegExp(`<${name}\\s(?:(?!/>)[\\s\\S])*/>`, "g")) ?? [];

describe("SecretInput", () => {
  const source = (path: string) => readFileSync(join(SRC, path), "utf8");
  const files = [...screens("app"), ...screens("components")];

  it("selects a loaded mask on focus and keeps the browser's saved login out", () => {
    const input = source("components/ui/secret-input.tsx");
    assert.match(input, /if \(isSecretMask\(e\.target\.value\)\) e\.target\.select\(\);/);
    assert.match(input, /autoComplete="new-password"/);
  });

  it("is the input of every router secret", () => {
    const plain = files.filter((file) => elements(source(file), "Input").some((element) => /type=(?:"password"|\{[^}]*"password")/.test(element)));
    assert.deepEqual(plain.sort(), Object.keys(OWN).sort());
    assert.ok(files.filter((file) => source(file).includes("<SecretInput")).length > 40);
  });

  it("never cuts a typed secret short: the save check reports its length", () => {
    for (const file of files) {
      for (const element of elements(source(file), "SecretInput")) assert.doesNotMatch(element, /maxLength/, file);
    }
  });
});
