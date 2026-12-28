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
  "components/interfaces/WirelessSecurityFields.tsx": "WEP keys are chips; the box only adds a new one",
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

/** Any element but SecretInput that asks for the password type: Input, a native input, a wrapper's `type`. */
const typesPassword = (source: string) =>
  /\btype=(?:"password"|'password'|\{[^}]*["'`]password["'`])/.test(
    elements(source, "SecretInput").reduce((rest, element) => rest.replace(element, ""), source),
  );

describe("SecretInput", () => {
  const source = (path: string) => readFileSync(join(SRC, path), "utf8");
  const files = [...screens("app"), ...screens("components")];

  it("selects a loaded mask on focus and keeps the browser's saved login out", () => {
    const input = source("components/ui/secret-input.tsx");
    assert.match(input, /if \(isSecretMask\(e\.target\.value\)\) e\.target\.select\(\);/);
    assert.match(input, /autoComplete="new-password"/);
  });

  it("is the input of every router secret", () => {
    const plain = files.filter((file) => typesPassword(source(file)));
    assert.deepEqual(plain.sort(), Object.keys(OWN).sort());
    assert.ok(files.filter((file) => source(file).includes("<SecretInput")).length > 40);
  });

  it("is told from every other way to write a password input", () => {
    for (const other of [
      '<Input type="password" value={v} />',
      '<input type="password" />',
      '<TextField type="password" value={v} />',
      '<Input type={shown ? "text" : "password"} onChange={(e) => set(e.target.value)} />',
    ]) assert.ok(typesPassword(other), other);
    assert.equal(typesPassword('<SecretInput type={shown ? "text" : "password"} onChange={(e) => set(e.target.value)} />'), false);
  });

  it("is the one place that selects a loaded mask", () => {
    const own = files.filter((file) => /\.select\(\)/.test(source(file)) && /MASKED_SECRET|isSecretMask/.test(source(file)));
    assert.deepEqual(own, ["components/ui/secret-input.tsx"]);
  });

  it("sits in keyed rows that remember the key they were loaded under, and an added row has none", () => {
    // Without it a row renamed onto another stored entry keeps the secret of that entry. The row types require the field,
    // so the compiler finds a row without it; this finds a new list whose rows have no such field at all.
    const NOT_KEYED: Record<string, string> = {
      "components/service/snmp/SNMPGeneralSettingsModal.tsx": "the rekey rows are the stored users; their names cannot be edited",
      "components/service/https/HTTPSModal.tsx": "stored keys are listed read-only; the box adds a new one",
      "components/vpn/l2tp/IPSecSettingsModal.tsx": "single leaves beside a list",
      "app/firewall/global-options/page.tsx": "a single leaf beside a list",
    };
    const inRows = files.filter((file) =>
      /\.map\(\((?:\w+|\{[^}]*\}), (?:i|idx|index)\) =>(?:(?!\n {0,6}\S)[\s\S])*?<(?:SecretInput|SNMPv3CredentialFields)\b/.test(source(file)));
    assert.ok(inRows.length >= 5, inRows.join());
    assert.deepEqual(inRows.filter((file) => !/loaded(?:Id|Name|Server|_name)\b/.test(source(file)) && !(file in NOT_KEYED)), []);
    const ADDED: Record<string, RegExp> = {
      "components/interfaces/MacsecModal.tsx": /key: "", mac: "", disable: false, loadedName: null \}/,
      "components/ospf/OspfAuthFields.tsx": /\{ id: "", value: "", loadedId: null \}/,
      "components/ospf/OspfAreaModal.tsx": /address: "", loadedAddress: null,/,
      "components/rip/RipInterfaceModal.tsx": /password: "", loadedId: null \}/,
      "components/service/dhcp-server/DHCPDdnsModal.tsx": /secret: "", loaded_name: null \}/,
      "components/vpn/ipsec/RemoteAccessModal.tsx": /password: "", disabled: false, loadedName: null \}/,
      "lib/api/wireless-save-ops.ts": /disable: false, loadedServer: null,\n\};/,
    };
    for (const [file, added] of Object.entries(ADDED)) assert.match(source(file), added, file);
    assert.match(source("components/ospf/OspfAreaModal.tsx"),
      /link\.loadedAddress === link\.address\.trim\(\)\n\s*\? existingArea\?\.virtual_links\.find\(\(v\) => v\.address === link\.loadedAddress\)\n\s*: undefined;/);
    assert.match(source("components/ospf/OspfAreaModal.tsx"), /address: v\.address,\n\s*loadedAddress: v\.address,/);
    assert.match(source("components/service/dhcp-server/DHCPDdnsModal.tsx"), /secret: "", loaded_name: k\.name/);
    assert.match(source("components/vpn/ipsec/RemoteAccessModal.tsx"),
      /const stored = !!user\.loadedName && user\.loadedName === user\.username\.trim\(\);/);
    assert.match(source("components/rip/RipInterfaceModal.tsx"),
      /md5Keys\.map\(\(\{ key_id, password, loadedId \}\) => \(\{ key_id, password, loadedId \}\)\)/);
    assert.match(source("components/rip/RipInterfaceModal.tsx"), /loadedId: key\.password === "" \? null : key\.key_id/);
  });

  it("never cuts a typed secret short: the save check reports its length", () => {
    for (const file of files) {
      for (const element of elements(source(file), "SecretInput")) assert.doesNotMatch(element, /maxLength/, file);
    }
  });
});
