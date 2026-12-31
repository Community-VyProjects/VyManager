import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  KEEP,
  acmeCreateForm,
  caProblem,
  generateKeyProblem,
  generateKeyRequest,
  generateSubjectProblem,
  generateSubjectRequest,
  nameProblem,
  newSubject,
  openSSHProblem,
  openVPNSecretProblem,
  pemBody,
  pkiConfirmSubjectPresent,
  pkiItemNames,
  sanProblem,
  signingCAProblem,
  splitCrlList,
  withDefaultPublicType,
  caCreateOps,
  caUpdateOps,
  certificateCreateOps,
  certificateProblem,
  certificateUpdateOps,
  deletePKIOps,
  dhCreateOps,
  dhUpdateOps,
  keyPairCreateOps,
  keyPairUpdateOps,
  openSSHCreateOps,
  openSSHUpdateOps,
  openVPNSecretCreateOps,
  openVPNSecretUpdateOps,
  splitList,
  typed,
  x509DefaultsClearOps,
  x509DefaultsPresent,
  x509DefaultsProblem,
  x509DefaultsUpdateOps,
  type CAForm,
  type CertificateForm,
  dhProblem,
  keyPairProblem,
} from "./pki-save-ops";
import { pkiService, type PKICA, type PKICertificate, type PKIConfigResponse, type BatchOperation } from "./pki";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { MASKED_SECRET } from "../save-ops";

const CA: PKICA = {
  name: "CA1",
  certificate: "MIIC",
  crl: ["CRLA", "CRLB"],
  description: "root",
  private_key: MASKED_SECRET,
  password_protected: true,
  revoke: false,
  system_install: true,
};

function caForm(overrides: Partial<CAForm> = {}): CAForm {
  return {
    certificate: KEEP,
    description: "root",
    privateKey: KEEP,
    passwordProtected: true,
    crl: ["CRLA", "CRLB"],
    revoke: false,
    systemInstall: true,
    ...overrides,
  };
}

const ACME_CERT: PKICertificate = {
  name: "LE",
  password_protected: false,
  revoke: false,
  acme: {
    domain_names: ["a.example.com", "b.example.com"],
    email: "admin@example.com",
    listen_address: "192.0.2.1",
    rsa_key_size: "2048",
    url: "https://acme.example.com/dir",
  },
};

function acmeForm(overrides: Partial<CertificateForm> = {}): CertificateForm {
  return {
    certificate: KEEP,
    description: "",
    privateKey: KEEP,
    passwordProtected: false,
    revoke: false,
    acme: true,
    domainNames: ["a.example.com", "b.example.com"],
    email: "admin@example.com",
    listenAddress: "192.0.2.1",
    rsaKeySize: "2048",
    url: "https://acme.example.com/dir",
    ...overrides,
  };
}

describe("CA ops", () => {
  it("an untouched edit sends nothing", () => {
    assert.deepEqual(caUpdateOps(CA, caForm()), []);
  });

  it("diffs CRLs instead of deleting and re-setting them", () => {
    assert.deepEqual(caUpdateOps(CA, caForm({ crl: ["CRLB", " CRLC ", "CRLC"] })), [
      { op: "delete_ca_crl", value: "CRLA" },
      { op: "set_ca_crl", value: "CRLC" },
    ]);
  });

  it("emptying the CRL list deletes every CRL", () => {
    assert.deepEqual(caUpdateOps(CA, caForm({ crl: [] })), [{ op: "delete_ca_crl_all" }]);
    assert.deepEqual(caUpdateOps({ ...CA, crl: [] }, caForm({ crl: [] })), []);
  });

  it("stored values keep, replace, or delete; the mask is never sent", () => {
    assert.deepEqual(caUpdateOps(CA, caForm({ privateKey: typed(MASKED_SECRET) })), []);
    assert.deepEqual(caUpdateOps(CA, caForm({ privateKey: typed(" NEWKEY ") })), [
      { op: "set_ca_private_key", value: "NEWKEY" },
    ]);
    assert.deepEqual(caUpdateOps(CA, caForm({ certificate: { text: "", remove: true } })), [
      { op: "delete_ca_certificate" },
    ]);
    // Nothing stored: remove is a no-op.
    assert.deepEqual(caUpdateOps({ ...CA, private_key: null }, caForm({ privateKey: { text: "", remove: true } })), []);
  });

  it("text and flag leaves set and delete", () => {
    assert.deepEqual(
      caUpdateOps(CA, caForm({ description: "  ", passwordProtected: false, revoke: true, systemInstall: false })),
      [
        { op: "delete_ca_description" },
        { op: "delete_ca_private_password_protected" },
        { op: "set_ca_revoke" },
        { op: "delete_ca_system_install" },
      ],
    );
  });

  it("create sets every filled leaf after create_ca", () => {
    assert.deepEqual(
      caCreateOps({
        certificate: typed("CERT"),
        description: "d",
        privateKey: typed("KEY"),
        passwordProtected: true,
        crl: ["C1"],
        revoke: true,
        systemInstall: true,
      }),
      [
        { op: "create_ca" },
        { op: "set_ca_certificate", value: "CERT" },
        { op: "set_ca_description", value: "d" },
        { op: "set_ca_private_key", value: "KEY" },
        { op: "set_ca_private_password_protected" },
        { op: "set_ca_crl", value: "C1" },
        { op: "set_ca_revoke" },
        { op: "set_ca_system_install" },
      ],
    );
  });
});

describe("certificate ops", () => {
  it("an untouched ACME edit sends nothing", () => {
    assert.deepEqual(certificateUpdateOps(ACME_CERT, acmeForm()), []);
  });

  it("diffs domain names: deletes removed, sets added", () => {
    assert.deepEqual(certificateUpdateOps(ACME_CERT, acmeForm({ domainNames: ["b.example.com", "c.example.com"] })), [
      { op: "delete_certificate_acme_domain_name", value: "a.example.com" },
      { op: "set_certificate_acme_domain_name", value: "c.example.com" },
    ]);
  });

  it("emptying the domain list deletes every domain", () => {
    assert.deepEqual(certificateUpdateOps(ACME_CERT, acmeForm({ domainNames: [] })), [
      { op: "delete_certificate_acme_domain_name_all" },
    ]);
  });

  it("clears ACME leaves one by one", () => {
    assert.deepEqual(
      certificateUpdateOps(ACME_CERT, acmeForm({ email: "", listenAddress: "", rsaKeySize: "", url: "" })),
      [
        { op: "delete_certificate_acme_email" },
        { op: "delete_certificate_acme_listen_address" },
        { op: "delete_certificate_acme_rsa_key_size" },
        { op: "delete_certificate_acme_url" },
      ],
    );
  });

  it("turning ACME off deletes the acme node and nothing under it", () => {
    assert.deepEqual(certificateUpdateOps(ACME_CERT, acmeForm({ acme: false, email: "" })), [
      { op: "delete_certificate_acme" },
    ]);
  });

  it("turning ACME on sets the bare node first", () => {
    const manual: PKICertificate = { name: "WEB", password_protected: false, revoke: false, acme: null };
    assert.deepEqual(
      certificateUpdateOps(manual, acmeForm({ domainNames: ["a.example.com"], listenAddress: "", rsaKeySize: "", url: "" })),
      [
        { op: "set_certificate_acme" },
        { op: "set_certificate_acme_domain_name", value: "a.example.com" },
        { op: "set_certificate_acme_email", value: "admin@example.com" },
      ],
    );
  });

  it("manual create sends no ACME op; ACME create does", () => {
    assert.deepEqual(
      certificateCreateOps(acmeForm({ acme: false, certificate: typed("CERT"), description: "web" })),
      [
        { op: "create_certificate" },
        { op: "set_certificate_cert", value: "CERT" },
        { op: "set_certificate_description", value: "web" },
      ],
    );
    assert.deepEqual(certificateCreateOps(acmeForm({ domainNames: ["a.example.com"], email: "" })).slice(0, 3), [
      { op: "create_certificate" },
      { op: "set_certificate_acme" },
      { op: "set_certificate_acme_domain_name", value: "a.example.com" },
    ]);
  });

  it("stored certificate and key delete when removed", () => {
    const cert: PKICertificate = { ...ACME_CERT, certificate: "CERT", private_key: MASKED_SECRET };
    assert.deepEqual(
      certificateUpdateOps(cert, acmeForm({ certificate: { text: "", remove: true }, privateKey: { text: "", remove: true } })),
      [{ op: "delete_certificate_cert" }, { op: "delete_certificate_private_key" }],
    );
  });

  it("an IPv6 listen address is a save error only where capabilities say IPv4 only", () => {
    const form = acmeForm({ listenAddress: "2001:db8::1" });
    assert.equal(certificateProblem(form, false)?.problem, "listenAddressIpv4Only");
    assert.equal(certificateProblem(form, true), null);
    assert.equal(certificateProblem({ ...form, acme: false }, false), null);
    assert.equal(certificateProblem(acmeForm(), false), null);
    // 1.5 takes a link-local address too, with or without its zone.
    for (const good of ["fe80::1", "fe80::1%eth0"]) assert.equal(certificateProblem(acmeForm({ listenAddress: good }), true), null, good);
    for (const bad of ["host", "192.0.2.256", "192.0.2.1/24", "::ffff:1.2.3.4", "010.0.0.1"]) {
      assert.equal(certificateProblem(acmeForm({ listenAddress: bad }), true)?.problem, "listenAddressInvalid", bad);
    }
  });

  it("splitList trims, drops blanks and duplicates", () => {
    assert.deepEqual(splitList(" a.example.com, b.example.com,,a.example.com\nc.example.com "), [
      "a.example.com", "b.example.com", "c.example.com",
    ]);
  });
});

describe("DH, key pair, OpenSSH and OpenVPN ops", () => {
  it("DH parameters keep, set, delete", () => {
    assert.deepEqual(dhCreateOps({ parameters: typed("P") }), [
      { op: "create_dh" }, { op: "set_dh_parameters", value: "P" },
    ]);
    assert.deepEqual(dhUpdateOps({ name: "DH1", parameters: MASKED_SECRET }, { parameters: KEEP }), []);
    assert.deepEqual(dhUpdateOps({ name: "DH1", parameters: MASKED_SECRET }, { parameters: { text: "", remove: true } }), [
      { op: "delete_dh_parameters" },
    ]);
  });

  it("key pair leaves", () => {
    assert.deepEqual(
      keyPairCreateOps({ privateKey: typed("PRIV"), publicKey: typed("PUB"), passwordProtected: true }),
      [
        { op: "create_key_pair" },
        { op: "set_key_pair_private_key", value: "PRIV" },
        { op: "set_key_pair_public_key", value: "PUB" },
        { op: "set_key_pair_private_password_protected" },
      ],
    );
    assert.deepEqual(
      keyPairUpdateOps(
        { name: "KP", private_key: MASKED_SECRET, public_key: "PUB", password_protected: true },
        { privateKey: { text: "", remove: true }, publicKey: { text: "", remove: true }, passwordProtected: false },
      ),
      [
        { op: "delete_key_pair_private_key" },
        { op: "delete_key_pair_public_key" },
        { op: "delete_key_pair_private_password_protected" },
      ],
    );
  });

  it("OpenSSH leaves, type from the picker", () => {
    assert.deepEqual(
      openSSHCreateOps({ privateKey: typed("PRIV"), publicKey: typed("PUB"), publicType: "ssh-rsa", passwordProtected: false }),
      [
        { op: "create_openssh" },
        { op: "set_openssh_private_key", value: "PRIV" },
        { op: "set_openssh_public_key", value: "PUB" },
        { op: "set_openssh_public_type", value: "ssh-rsa" },
      ],
    );
    assert.deepEqual(
      openSSHUpdateOps(
        { name: "SSH", private_key: MASKED_SECRET, public_key: "PUB", public_type: "ssh-rsa", password_protected: true },
        { privateKey: { text: "", remove: true }, publicKey: { text: "", remove: true }, publicType: "", passwordProtected: false },
      ),
      [
        { op: "delete_openssh_private_key" },
        { op: "delete_openssh_public_key" },
        { op: "delete_openssh_public_type" },
        { op: "delete_openssh_private_password_protected" },
      ],
    );
  });

  it("OpenVPN shared secret leaves", () => {
    assert.deepEqual(openVPNSecretCreateOps({ key: typed("K"), version: "1" }), [
      { op: "create_openvpn_shared_secret" },
      { op: "set_openvpn_shared_secret_key", value: "K" },
      { op: "set_openvpn_shared_secret_version", value: "1" },
    ]);
    assert.deepEqual(
      openVPNSecretUpdateOps({ name: "OV", key: MASKED_SECRET, version: "1" }, { key: { text: "", remove: true }, version: "" }),
      [{ op: "delete_openvpn_shared_secret_key" }, { op: "delete_openvpn_shared_secret_version" }],
    );
  });
});

describe("global ops", () => {
  const current = { country: "US", locality: null, organization: "Example", state: null };

  it("x509 defaults diff per leaf", () => {
    assert.deepEqual(
      x509DefaultsUpdateOps(current, { country: "DE", locality: "Berlin", organization: "", state: "" }),
      [
        { op: "set_x509_default_country", value: "DE" },
        { op: "set_x509_default_locality", value: "Berlin" },
        { op: "delete_x509_default_organization" },
      ],
    );
  });

  it("clearing every x509 field deletes the section, and only when it exists", () => {
    const cleared = { country: "", locality: "", organization: "", state: "" };
    assert.deepEqual(x509DefaultsUpdateOps(current, cleared), [{ op: "delete_x509_defaults" }]);
    // A bare `x509 default` parses with its keys and still gets the delete.
    assert.deepEqual(
      x509DefaultsUpdateOps({ country: null, locality: null, organization: null, state: null }, cleared),
      [{ op: "delete_x509_defaults" }],
    );
    assert.deepEqual(x509DefaultsUpdateOps({}, cleared), []);
    assert.equal(x509DefaultsPresent({}), false);
    assert.equal(x509DefaultsPresent({ country: null }), true);
  });

  it("clear and delete-all are single global ops", () => {
    assert.deepEqual(x509DefaultsClearOps(), [{ op: "delete_x509_defaults" }]);
    assert.deepEqual(deletePKIOps(), [{ op: "delete_pki" }]);
  });
});

describe("pkiService batch requests", () => {
  async function captured(run: () => Promise<unknown>): Promise<{ endpoint: string; body: unknown }[]> {
    const calls: { endpoint: string; body: unknown }[] = [];
    const original = apiClient.post;
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      calls.push({ endpoint, body });
      return { success: true };
    }) as typeof apiClient.post;
    try {
      await run();
    } finally {
      apiClient.post = original;
    }
    return calls;
  }

  it("global ops are sent without an item_name", async () => {
    const calls = await captured(async () => {
      await pkiService.deleteAllPKI();
      await pkiService.clearX509Defaults();
      await pkiService.updateX509Defaults({}, { country: "US", locality: "", organization: "", state: "" });
    });
    const batches = calls.filter((call) => call.endpoint === "/vyos/pki/batch").map((call) => call.body);
    assert.deepEqual(batches, [
      { operations: [{ op: "delete_pki" }] },
      { operations: [{ op: "delete_x509_defaults" }] },
      { operations: [{ op: "set_x509_default_country", value: "US" }] },
    ]);
  });

  it("item ops carry the item name; an unchanged edit posts nothing", async () => {
    const calls = await captured(async () => {
      await pkiService.updateCertificate("LE", ACME_CERT, acmeForm({ domainNames: ["a.example.com"] }));
      await pkiService.updateCA("CA1", CA, caForm());
    });
    assert.deepEqual(calls.filter((call) => call.endpoint === "/vyos/pki/batch").map((call) => call.body), [
      {
        item_name: "LE",
        operations: [{ op: "delete_certificate_acme_domain_name", value: "b.example.com" }] as BatchOperation[],
      },
    ]);
  });
});

describe("pkiService deletes and refusals", () => {
  async function posted(answer: unknown, run: () => Promise<unknown>): Promise<[string, unknown][]> {
    const calls: [string, unknown][] = [];
    const original = apiClient.post;
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      calls.push([endpoint, body]);
      return answer;
    }) as typeof apiClient.post;
    try {
      await run();
    } finally {
      apiClient.post = original;
    }
    return calls;
  }

  it("each kind deletes through its own op, in one request", async () => {
    const ops = {
      ca: "delete_ca", certificate: "delete_certificate", dh: "delete_dh",
      key_pair: "delete_key_pair", openssh: "delete_openssh", openvpn: "delete_openvpn_shared_secret",
    } as const;
    for (const kind of Object.keys(ops) as (keyof typeof ops)[]) {
      assert.deepEqual(await posted({ success: true }, () => pkiService.deleteItem(kind, "X")), [
        ["/vyos/pki/batch", { item_name: "X", operations: [{ op: ops[kind] }] }],
      ]);
    }
  });

  it("a rejected commit throws the device's text, for every batch and every generate", async () => {
    const refused = { success: false, error: "in use" };
    for (const call of [
      () => pkiService.deleteAllPKI(),
      () => pkiService.deleteItem("ca", "CA1"),
      () => pkiService.createCA("CA2", caForm()),
      () => pkiService.updateCA("CA1", CA, caForm({ crl: [] })),
      () => pkiService.generateCA({ name: "CA2", key_type: "rsa", key_size: 2048, encrypt_key: false, common_name: "cn", days: 1 }),
      () =>
        pkiService.generateCertificate({
          name: "C", ca_name: "CA1", key_type: "rsa", key_size: 2048, encrypt_key: false, common_name: "cn", days: 1,
        }),
      () => pkiService.generateKeyPair({ name: "K", key_type: "rsa", key_size: 2048, encrypt_key: false }),
      () => pkiService.generateOpenSSH({ name: "S", key_size: 2048 }),
      () => pkiService.generateDH({ name: "D", key_size: 2048 }),
      () => pkiService.generateOpenVPNSecret("O"),
    ]) {
      await assert.rejects(posted(refused, call), (err) => caughtMessage(err, "fallback") === "in use");
    }
  });
});

describe("Add-dialog name check", () => {
  it("follows the lab tag syntax and rejects an existing name", () => {
    const problem = (name: string, existing: string[] = []) => nameProblem(name, existing)?.problem ?? null;
    assert.equal(problem("  "), "nameRequired");
    for (const bad of [".x", "a b", "a/b", "a;b", "été", "+x"]) assert.equal(problem(bad), "nameInvalid", bad);
    for (const good of ["a", "-a", "_a", "9", "a.b+c-d_e"]) assert.equal(problem(good), null, good);
    assert.equal(problem("CA1", ["CA1", "CA2"]), "nameExists");
    assert.deepEqual(nameProblem(" CA1 ", ["CA1"]), { problem: "nameExists", params: { name: "CA1" } });
    assert.equal(problem("ca1", ["CA1"]), null);
  });
});

describe("ACME create form", () => {
  it("drops text typed on the Import tab", () => {
    const form = acmeForm({
      certificate: typed("CERT"), privateKey: typed("KEY"), description: "web", passwordProtected: true, revoke: true,
      domainNames: ["a.example.com"], email: "", listenAddress: "", rsaKeySize: "", url: "",
    });
    assert.deepEqual(certificateCreateOps(acmeCreateForm(form)), [
      { op: "create_certificate" },
      { op: "set_certificate_acme" },
      { op: "set_certificate_acme_domain_name", value: "a.example.com" },
    ]);
  });
});

describe("CA CRL text box", () => {
  const pem = [
    "-----BEGIN X509 CRL-----",
    "MIIBLDCB1gIBATANBgkqhkiG9w0BAQsFADA",
    "SMRAwDgYDVQQDDAdsYWItY2EwHhcNMjYx",
    "-----END X509 CRL-----",
  ].join("\n");
  const body = "MIIBLDCB1gIBATANBgkqhkiG9w0BAQsFADASMRAwDgYDVQQDDAdsYWItY2EwHhcNMjYx";

  it("a pasted PEM block is one value, sent whole with its armor", () => {
    assert.deepEqual(splitCrlList(pem), [pem]);
    assert.equal(pemBody(pem), body);
  });

  it("the openssl probe: subject= header dropped, the block with its # note sent whole", () => {
    const block = [
      "-----BEGIN X509 CRL-----",
      "MIIBLDCB1gIBATANBgkqhkiG9w0BAQsFADA",
      "# note",
      "SMRAwDgYDVQQDDAdsYWItY2EwHhcNMjYx",
      "-----END X509 CRL-----",
    ].join("\n");
    assert.deepEqual(splitCrlList(`subject=CN = ca\n${block}\n`), [block]);
    assert.equal(pemBody(block), body);
  });

  it("blocks first, then plain base64 lines and commas are separate values", () => {
    const other = pem.replace("SMRA", "XXXX");
    const text = `CRLA\n${pem}\nCRLB, CRLC\n\n${other}\nCRLA`;
    assert.deepEqual(splitCrlList(text), [pem, other, "CRLA", "CRLB", "CRLC"]);
  });

  it("every other line is sent, so a mistyped line with a space reaches the backend", () => {
    assert.deepEqual(splitCrlList("CRLA\nnot base64 here, CRLB\n# comment"), ["CRLA", "not base64 here", "CRLB"]);
    // Next to a block too: the backend 400s "MIIB kTCC" (no spaces in a bare value).
    assert.deepEqual(splitCrlList(`${pem}\nMIIB kTCC`), [pem, "MIIB kTCC"]);
  });

  it("probe: a BEGIN with no END after a block is sent for the backend to reject", () => {
    assert.deepEqual(splitCrlList(`${pem}\n-----BEGIN X509 CRL-----\nMIIB`), [pem, "-----BEGIN X509 CRL-----", "MIIB"]);
  });

  it("probe: a stray BEGIN CERTIFICATE line before a block is sent", () => {
    assert.deepEqual(splitCrlList(`-----BEGIN CERTIFICATE-----\nAAAA\n${pem}`), [pem, "-----BEGIN CERTIFICATE-----", "AAAA"]);
  });

  it("probe: a stray END line is sent", () => {
    assert.deepEqual(splitCrlList(`${pem}\n-----END X509 CRL-----`), [pem, "-----END X509 CRL-----"]);
    const mismatched = "-----BEGIN X509 CRL-----\nMIIB\n-----END CERTIFICATE-----";
    assert.deepEqual(splitCrlList(mismatched), mismatched.split("\n"));
  });

  it("probe: subject=/CN=ca and the other openssl headers are dropped", () => {
    assert.deepEqual(splitCrlList(`subject=/CN=ca\nissuer=/CN=root\n${pem}`), [pem]);
    const bag = ["Bag Attributes", "    localKeyID: 01 02 03", "    friendlyName: lab-ca", pem, "CRLB"].join("\n");
    assert.deepEqual(splitCrlList(bag), [pem, "CRLB"]);
    // Indented lines are dropped only right after Bag Attributes.
    assert.deepEqual(splitCrlList("CRLA\n    odd: line"), ["CRLA", "odd: line"]);
  });

  it("the stored one-per-line seed round-trips to no ops", () => {
    assert.deepEqual(caUpdateOps(CA, caForm({ crl: splitCrlList(CA.crl.join("\n")) })), []);
  });

  it("a pasted block whose body is stored sends nothing; a new block is sent armored", () => {
    const current = { ...CA, crl: [body] };
    assert.deepEqual(caUpdateOps(current, caForm({ crl: splitCrlList(pem) })), []);
    const other = pem.replace("SMRA", "XXXX");
    assert.deepEqual(caUpdateOps(current, caForm({ crl: splitCrlList(`${pem}\n${other}`) })), [
      { op: "set_ca_crl", value: other },
    ]);
    assert.deepEqual(caUpdateOps(current, caForm({ crl: splitCrlList(other) })), [
      { op: "delete_ca_crl", value: body },
      { op: "set_ca_crl", value: other },
    ]);
  });
});

describe("a mask typed as a PKI value", () => {
  const mask = typed(MASKED_SECRET);
  const refused = (field: string) => ({ problem: "secretIsMask", params: { field } });

  it("is refused by the save check of each kind, naming its field", () => {
    assert.deepEqual(caProblem(caForm({ certificate: mask })), refused("shared.certificatePem"));
    assert.deepEqual(caProblem(caForm({ privateKey: mask })), refused("shared.privateKeyPem"));
    assert.deepEqual(certificateProblem(acmeForm({ acme: false, certificate: mask }), true), refused("shared.certificatePem"));
    assert.deepEqual(certificateProblem(acmeForm({ acme: false, privateKey: mask }), true), refused("shared.privateKeyPem"));
    assert.deepEqual(dhProblem({ parameters: mask }), refused("dh.parametersPem"));
    const pair = { privateKey: KEEP, publicKey: KEEP, passwordProtected: false };
    assert.deepEqual(keyPairProblem({ ...pair, privateKey: mask }), refused("shared.privateKeyPem"));
    assert.deepEqual(keyPairProblem({ ...pair, publicKey: mask }), refused("shared.publicKeyPem"));
    const ssh = { ...pair, publicType: "ssh-rsa" };
    assert.deepEqual(openSSHProblem(null, { ...ssh, privateKey: mask }), refused("shared.privateKeyPem"));
    assert.deepEqual(openSSHProblem(null, { ...ssh, publicKey: mask }), refused("shared.publicKey"));
    assert.deepEqual(openVPNSecretProblem({ key: mask, version: "1" }), refused("shared.key"));
  });

  it("is not read from a value marked for removal, and a kept or typed value passes", () => {
    assert.equal(dhProblem({ parameters: { text: MASKED_SECRET, remove: true } }), null);
    for (const parameters of [KEEP, typed("P")]) assert.equal(dhProblem({ parameters }), null);
  });
});

describe("OpenSSH save check", () => {
  const form = { privateKey: KEEP, publicKey: KEEP, publicType: "", passwordProtected: false };
  const current = { name: "SSH", public_key: "PUB", password_protected: false };

  it("a public key set or kept needs a type", () => {
    assert.equal(openSSHProblem(null, { ...form, publicKey: typed("AAAA") })?.problem, "publicTypeRequired");
    assert.equal(openSSHProblem(current, form)?.problem, "publicTypeRequired");
    assert.equal(openSSHProblem(current, { ...form, publicType: "ssh-rsa" }), null);
    assert.equal(openSSHProblem(current, { ...form, publicKey: { text: "", remove: true } }), null);
    assert.equal(openSSHProblem(null, form), null);
  });

  it("defaults the type to the only capability value only while a public key is set or kept", () => {
    const one = ["ssh-rsa"];
    assert.equal(withDefaultPublicType(null, { ...form, publicKey: typed("AAAA") }, one).publicType, "ssh-rsa");
    assert.equal(withDefaultPublicType(current, form, one).publicType, "ssh-rsa");
    assert.equal(withDefaultPublicType(null, { ...form, publicKey: typed("AAAA") }, []).publicType, "");
    assert.equal(withDefaultPublicType(null, { ...form, publicKey: typed("AAAA") }, ["ssh-rsa", "ssh-x"]).publicType, "");
    assert.equal(withDefaultPublicType(current, { ...form, publicType: "ssh-x" }, one).publicType, "ssh-x");
    assert.equal(withDefaultPublicType(current, { ...form, publicKey: { text: "", remove: true } }, one).publicType, "");
  });

  it("a create or edit with no public key never sends set_openssh_public_type", () => {
    const one = ["ssh-rsa"];
    const create = withDefaultPublicType(null, { ...form, privateKey: typed("PRIV") }, one);
    assert.deepEqual(openSSHCreateOps(create), [
      { op: "create_openssh" },
      { op: "set_openssh_private_key", value: "PRIV" },
    ]);
    const bare = { name: "SSH", private_key: MASKED_SECRET, password_protected: false };
    assert.deepEqual(openSSHUpdateOps(bare, withDefaultPublicType(bare, form, one)), []);
    const withKey = withDefaultPublicType(null, { ...form, publicKey: typed("AAAA") }, one);
    assert.ok(openSSHCreateOps(withKey).some((op) => op.op === "set_openssh_public_type" && op.value === "ssh-rsa"));
  });
});

describe("generate forms", () => {
  const subject = { ...newSubject({ country: "US", state: " Texas " }, "365"), commonName: " cn " };
  const key = { keyType: "rsa", keySize: "2048", encryptKey: false, passphrase: "" } as const;

  it("common name 1..64 UTF-8 bytes and days 1..36500, as the backend", () => {
    const check = (commonName: string, days: string) => generateSubjectProblem({ ...subject, commonName, days })?.problem ?? null;
    assert.equal(check(" ", "365"), "commonNameRequired");
    assert.equal(check("x".repeat(65), "365"), "commonNameTooLong");
    assert.equal(check("x".repeat(64), "36500"), null);
    assert.equal(check("cn", "1"), null);
    for (const bad of ["0", "-5", "", " ", "abc", "1.5", "1e3", "36501"]) assert.equal(check("cn", bad), "daysRange", bad);
    assert.equal(check(`  ${"x".repeat(64)}  `, "365"), null);
    assert.equal(check("😀".repeat(16), "365"), null);
    assert.equal(check("😀".repeat(17), "365"), "commonNameTooLong");
    assert.equal(check("证".repeat(21), "365"), null);
    assert.equal(check("证".repeat(22), "365"), "commonNameTooLong");
  });

  it("the requests carry trimmed text, numbers, and a passphrase only for an encrypted key", () => {
    assert.deepEqual(generateSubjectRequest(subject), {
      country: "US", state: "Texas", locality: undefined, organization: undefined, common_name: "cn", days: 365,
    });
    assert.deepEqual(generateKeyRequest({ ...key, passphrase: "left over" }), {
      key_type: "rsa", key_size: 2048, encrypt_key: false, passphrase: undefined,
    });
    assert.equal(generateKeyRequest({ ...key, encryptKey: true, passphrase: "pw" }).passphrase, "pw");
    assert.equal(generateKeyProblem({ ...key, encryptKey: true })?.problem, "passphraseRequired");
    assert.equal(generateKeyProblem(key), null);
    assert.equal(signingCAProblem("")?.problem, "caRequired");
    assert.equal(signingCAProblem("CA1"), null);
  });

  it("a SAN is an IP address or a DNS hostname, as the generate route takes them", () => {
    assert.equal(sanProblem(["a.example.com", "*.example.com", "localhost", "10.0.0.1", "2001:db8::1", "::ffff:192.0.2.1"]), null);
    for (const bad of ["a b", "10.0.0.256", "a_b.example.com", "-a.com", "a..b", "https://a.b", `${"a.".repeat(127)}aa`]) {
      assert.deepEqual(sanProblem(["ok.example.com", bad]), { problem: "sanInvalid", params: { value: bad } }, bad);
    }
  });
});

// Each value was tried with `set` on both labs (1.4 and 1.5).
describe("save checks follow the labs' validators", () => {
  const acme = (overrides: Partial<CertificateForm>) => certificateProblem(acmeForm(overrides), true)?.problem ?? null;

  it("descriptions hold 255 UTF-8 bytes and no quote", () => {
    const check = (description: string) => caProblem(caForm({ description }))?.problem ?? null;
    assert.equal(check("a".repeat(255)), null);
    assert.equal(check("a".repeat(256)), "descriptionTooLong");
    assert.equal(check("证".repeat(85)), null);
    assert.equal(check("证".repeat(86)), "descriptionTooLong");
    assert.equal(check(`a"b`), "descriptionQuote");
    assert.equal(check("a'b"), "descriptionQuote");
    // The certificate's own description is checked with ACME off too.
    assert.equal(acme({ acme: false, description: "a'b" }), "descriptionQuote");
  });

  it("an ACME request needs a domain name and an email address", () => {
    assert.equal(acme({}), null);
    assert.equal(acme({ domainNames: [] }), "domainRequired");
    assert.equal(acme({ email: " " }), "emailRequired");
    assert.equal(acme({ acme: false, domainNames: [], email: "" }), null);
  });

  it("domain names, email and URL", () => {
    for (const bad of ["*.example.com", "a_b.example.com", "-a.com", "a b"]) assert.equal(acme({ domainNames: [bad] }), "domainInvalid", bad);
    for (const good of ["a@b.co", "a+x@b-c.example", "证@b.co", "a@例.中国"]) assert.equal(acme({ email: good }), null, good);
    for (const bad of ["a@b", "a@b.c", "a b@c.de", "a@b..co", "a@b,c.de", "a@b.co."]) assert.equal(acme({ email: bad }), "emailInvalid", bad);
    for (const good of ["https://a.b/dir", "http://a.b", "https://10.0.0.1:8443/x", "https://[2001:db8::1]/x", ""]) {
      assert.equal(acme({ url: good }), null, good);
    }
    for (const bad of ["ftp://a.b", "https://", "a.b", "https://a b"]) assert.equal(acme({ url: bad }), "urlInvalid", bad);
  });

  it("free text takes anything but a quote", () => {
    const empty = { country: "", state: "", locality: "", organization: "" };
    assert.equal(x509DefaultsProblem({ ...empty, state: "New York" }), null);
    assert.deepEqual(x509DefaultsProblem({ ...empty, organization: `a"b` }), {
      problem: "textQuote", params: { field: "organization", character: '"' },
    });
    assert.equal(openVPNSecretProblem({ key: KEEP, version: "abc" }), null);
    assert.equal(openVPNSecretProblem({ key: KEEP, version: "a'b" })?.problem, "textQuote");
  });
});

describe("page confirm subjects", () => {
  const config: PKIConfigResponse = {
    configured: true, ca: [CA], certificates: [ACME_CERT], dh: [{ name: "D" }], key_pairs: [], openssh: [],
    openvpn_shared_secrets: [], x509_defaults: {},
    totals: { ca: 1, certificates: 1, dh: 1, key_pairs: 0, openssh: 0, openvpn_shared_secrets: 0 },
  };

  it("an item is found by its kind and name", () => {
    assert.ok(pkiConfirmSubjectPresent(config, { kind: "ca", name: "CA1" }));
    assert.ok(!pkiConfirmSubjectPresent(config, { kind: "certificate", name: "CA1" }));
    assert.ok(!pkiConfirmSubjectPresent(config, { kind: "openvpn", name: "D" }));
    assert.deepEqual(pkiItemNames(config, "certificate"), ["LE"]);
  });

  it("the whole tree goes by `configured`, the defaults by any leaf", () => {
    assert.ok(pkiConfirmSubjectPresent(config, { kind: "all" }));
    assert.ok(!pkiConfirmSubjectPresent({ ...config, configured: false }, { kind: "all" }));
    assert.ok(!pkiConfirmSubjectPresent(config, { kind: "x509" }));
    assert.ok(pkiConfirmSubjectPresent({ ...config, x509_defaults: { state: "Texas" } }, { kind: "x509" }));
  });
});
