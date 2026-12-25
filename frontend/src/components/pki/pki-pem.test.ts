import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatPem, publicPemLabel, secretPemLabel } from "./pki-pem";

describe("PEM text of the detail sheet", () => {
  it("wraps a bare value at 64 characters and leaves an armored one alone", () => {
    const text = formatPem("A".repeat(70), publicPemLabel("certificate"));
    assert.equal(text, `-----BEGIN CERTIFICATE-----\n${"A".repeat(64)}\n${"A".repeat(6)}\n-----END CERTIFICATE-----`);
    assert.equal(formatPem(` ${text}\n`, "PUBLIC KEY"), text);
  });

  it("an encrypted key says so, an OpenSSH key does not", () => {
    const plain = { name: "K", password_protected: false };
    const locked = { name: "K", password_protected: true };
    for (const kind of ["ca", "certificate", "key_pair"] as const) {
      assert.equal(secretPemLabel(kind, plain), "PRIVATE KEY", kind);
      assert.equal(secretPemLabel(kind, locked), "ENCRYPTED PRIVATE KEY", kind);
    }
    assert.equal(secretPemLabel("openssh", locked), "OPENSSH PRIVATE KEY");
    assert.equal(secretPemLabel("dh", plain), "DH PARAMETERS");
  });

  it("an OpenVPN secret names its stored version, else V1", () => {
    assert.equal(secretPemLabel("openvpn", { name: "O", version: "2" }), "OpenVPN Static key V2");
    assert.equal(secretPemLabel("openvpn", { name: "O", version: null }), "OpenVPN Static key V1");
  });
});
