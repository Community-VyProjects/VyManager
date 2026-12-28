/**
 * Pure PKI save ops. Every create and edit in the PKI screens goes through
 * these helpers, which diff the loaded item against the form so an edit only
 * sends what changed:
 *
 * - a text leaf sets when the trimmed value changed and deletes when cleared;
 * - a stored value (certificate, key, DH parameters, shared secret) is left
 *   empty in the form to keep it, sets when text is typed, and deletes when
 *   its remove box is ticked; the config response masks secrets as `***`,
 *   and that mask is never sent;
 * - a `multi:` leaf (CA CRLs, ACME domain names) deletes removed values and
 *   sets added ones, and emptying the list deletes the whole leaf;
 * - turning ACME off deletes the `acme` node; turning it on sets the bare
 *   node first.
 *
 * Item ops go to the batch with the item name; the x509 defaults and
 * delete_pki are global ops sent without one.
 */

import { saveIssue, type SaveIssue } from "../save-issue";
import { quoteIn } from "../validators/config-value";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { isFqdn, isIPAddressOrLinkLocal } from "../validators/ip-address";
import { isIPv4Address } from "../validators/ipv4-address";
import { inRange, type NumberRange } from "../validators/number-range";
import { utf8Length } from "../validators/utf8-length";
import { isIPv6Host, isWebUrl } from "../validators/web-url";
import { isTagName } from "../validators/tag-name";
import type {
  BatchOperation,
  PKICA,
  PKICertificate,
  PKICertificateACME,
  PKIConfigResponse,
  PKIDH,
  PKIKeyPair,
  PKIOpenSSH,
  PKIOpenVPNSharedSecret,
  PKIX509Defaults,
} from "./pki";
import { flag, isSecretMask, leaf, multi, requiredSecretLeaf, secretMaskProblem, type SecretMaskProblem, textList } from "../save-ops";

/** The labs' `.{0,255}` description limit, counted in UTF-8 bytes. */
const PKI_DESCRIPTION_MAX = 255;

/** Labels a problem text names a free-text field by; keys of the `pki` `shared` namespace. */
export type PkiTextField = "state" | "locality" | "organization" | "version";

/** Every problem a PKI save check reports; a key of the `pki` `problem` namespace. */
type PkiProblemKey =
  | DescriptionProblemKey
  | "nameRequired"
  | "nameInvalid"
  | "nameExists"
  | "textQuote"
  | "passphraseRequired"
  | "commonNameRequired"
  | "commonNameTooLong"
  | "daysRange"
  | "caRequired"
  | "sanInvalid"
  | "domainRequired"
  | "domainInvalid"
  | "emailRequired"
  | "emailInvalid"
  | "listenAddressInvalid"
  | "listenAddressIpv4Only"
  | "urlInvalid"
  | "publicTypeRequired"
  | SecretMaskProblem;

/** Labels a refused mask names its field by; keys of the `pki` namespace. */
export type PkiValueField =
  | "shared.certificatePem"
  | "shared.privateKeyPem"
  | "shared.publicKeyPem"
  | "shared.publicKey"
  | "shared.key"
  | "dh.parametersPem";

export type PkiIssue = SaveIssue<PkiProblemKey>;

/** Add-dialog name check: the tag syntax of `ca`, `certificate` and `dh`, which the backend asks of every kind. */
export function nameProblem(name: string, existingNames: readonly string[]): PkiIssue | null {
  const value = name.trim();
  if (!value) return saveIssue("nameRequired");
  if (!isTagName(value)) return saveIssue("nameInvalid");
  if (existingNames.includes(value)) return saveIssue("nameExists", { name: value });
  return null;
}

/** A free-text leaf the labs check for nothing but the quote no config value takes. */
function textProblem(field: PkiTextField, value: string): PkiIssue | null {
  const quote = quoteIn(value);
  return quote ? saveIssue("textQuote", { field, character: quote }) : null;
}

/** A value the edit form does not show (empty = keep, or remove the stored one). */
export interface StoredValue {
  text: string;
  remove: boolean;
}

export const KEEP: StoredValue = { text: "", remove: false };

export function typed(text: string): StoredValue {
  return { text, remove: false };
}

/** The first typed value that is only the mask: the save would skip it. The fields load blank, so none shows one. */
function storedValuesProblem(values: Partial<Record<PkiValueField, StoredValue>>): PkiIssue | null {
  for (const [field, value] of Object.entries(values)) {
    const mask = value.remove ? null : secretMaskProblem(null, value.text);
    if (mask) return saveIssue(mask, { field });
  }
  return null;
}

function storedLeaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  before: string | null | undefined,
  after: StoredValue,
): void {
  if (after.remove && before) {
    ops.push({ op: deleteOp });
    return;
  }
  requiredSecretLeaf(ops, setOp, after.text.trim());
}

// ============================================================================
// Certificate Authority
// ============================================================================

export interface CAForm {
  certificate: StoredValue;
  description: string;
  privateKey: StoredValue;
  passwordProtected: boolean;
  crl: string[];
  revoke: boolean;
  systemInstall: boolean;
}

const EMPTY_CA: PKICA = {
  name: "",
  crl: [],
  password_protected: false,
  revoke: false,
  system_install: false,
};

export function caUpdateOps(current: PKICA, form: CAForm): BatchOperation[] {
  const ops: BatchOperation[] = [];
  storedLeaf(ops, "set_ca_certificate", "delete_ca_certificate", current.certificate, form.certificate);
  leaf(ops, "set_ca_description", "delete_ca_description", current.description, form.description);
  storedLeaf(ops, "set_ca_private_key", "delete_ca_private_key", current.private_key, form.privateKey);
  flag(ops, "set_ca_private_password_protected", "delete_ca_private_password_protected",
    current.password_protected, form.passwordProtected);
  const storedCrl = current.crl ?? [];
  multi(ops, "set_ca_crl", "delete_ca_crl", storedCrl, crlValues(storedCrl, form.crl), { clearOp: "delete_ca_crl_all" });
  flag(ops, "set_ca_revoke", "delete_ca_revoke", current.revoke, form.revoke);
  flag(ops, "set_ca_system_install", "delete_ca_system_install", current.system_install, form.systemInstall);
  return ops;
}

export function caProblem(form: CAForm): PkiIssue | null {
  return (
    storedValuesProblem({ "shared.certificatePem": form.certificate, "shared.privateKeyPem": form.privateKey }) ??
    descriptionIssue(form.description.trim(), PKI_DESCRIPTION_MAX)
  );
}

export function caCreateOps(form: CAForm): BatchOperation[] {
  return [{ op: "create_ca" }, ...caUpdateOps(EMPTY_CA, form)];
}

// ============================================================================
// Certificate (manual and ACME)
// ============================================================================

export interface CertificateForm {
  certificate: StoredValue;
  description: string;
  privateKey: StoredValue;
  passwordProtected: boolean;
  revoke: boolean;
  acme: boolean;
  domainNames: string[];
  email: string;
  listenAddress: string;
  rsaKeySize: string;
  url: string;
}

const EMPTY_CERTIFICATE: PKICertificate = {
  name: "",
  password_protected: false,
  revoke: false,
  acme: null,
};

const EMPTY_ACME: PKICertificateACME = { domain_names: [] };

export function certificateUpdateOps(current: PKICertificate, form: CertificateForm): BatchOperation[] {
  const ops: BatchOperation[] = [];
  storedLeaf(ops, "set_certificate_cert", "delete_certificate_cert", current.certificate, form.certificate);
  leaf(ops, "set_certificate_description", "delete_certificate_description", current.description, form.description);
  storedLeaf(
    ops, "set_certificate_private_key", "delete_certificate_private_key", current.private_key, form.privateKey,
  );
  flag(ops, "set_certificate_private_password_protected", "delete_certificate_private_password_protected",
    current.password_protected, form.passwordProtected);
  flag(ops, "set_certificate_revoke", "delete_certificate_revoke", current.revoke, form.revoke);

  const acme = current.acme;
  if (!form.acme) {
    if (acme) ops.push({ op: "delete_certificate_acme" });
    return ops;
  }
  if (!acme) ops.push({ op: "set_certificate_acme" });
  const before = acme ?? EMPTY_ACME;
  multi(ops, "set_certificate_acme_domain_name", "delete_certificate_acme_domain_name",
    before.domain_names ?? [], form.domainNames, { clearOp: "delete_certificate_acme_domain_name_all" });
  leaf(ops, "set_certificate_acme_email", "delete_certificate_acme_email", before.email, form.email);
  leaf(
    ops, "set_certificate_acme_listen_address", "delete_certificate_acme_listen_address",
    before.listen_address, form.listenAddress,
  );
  leaf(
    ops, "set_certificate_acme_rsa_key_size", "delete_certificate_acme_rsa_key_size",
    before.rsa_key_size, form.rsaKeySize,
  );
  leaf(ops, "set_certificate_acme_url", "delete_certificate_acme_url", before.url, form.url);
  return ops;
}

export function certificateCreateOps(form: CertificateForm): BatchOperation[] {
  return [{ op: "create_certificate" }, ...certificateUpdateOps(EMPTY_CERTIFICATE, form)];
}

// ============================================================================
// Generated keys and certificates
// ============================================================================

export type KeyType = "rsa" | "ec";

/** Key sizes the generate routes take, per key type; the first is the default. */
export const KEY_SIZES: Record<KeyType, readonly string[]> = {
  rsa: ["2048", "3072", "4096"],
  ec: ["256", "384", "521"],
};

export interface GenerateKeyForm {
  keyType: KeyType;
  keySize: string;
  encryptKey: boolean;
  passphrase: string;
}

export const NEW_KEY: GenerateKeyForm = {
  keyType: "rsa",
  keySize: KEY_SIZES.rsa[0],
  encryptKey: false,
  passphrase: "",
};

export function generateKeyProblem(form: GenerateKeyForm): PkiIssue | null {
  return form.encryptKey && !form.passphrase ? saveIssue("passphraseRequired") : null;
}

/** The key part of a generate request. */
export function generateKeyRequest(form: GenerateKeyForm) {
  return {
    key_type: form.keyType,
    key_size: Number(form.keySize),
    encrypt_key: form.encryptKey,
    passphrase: form.encryptKey ? form.passphrase : undefined,
  };
}

export interface GenerateSubjectForm extends X509DefaultsForm {
  commonName: string;
  days: string;
}

/** A new subject, seeded from the x509 defaults. */
export function newSubject(defaults: PKIX509Defaults, days: string): GenerateSubjectForm {
  return { ...x509DefaultsForm(defaults), commonName: "", days };
}

/** Backend limits for the generate forms (routers/pki/pki.py MAX_DAYS, MAX_COMMON_NAME in UTF-8 bytes). */
export const DAYS_RANGE: NumberRange = { min: 1, max: 36500 };
const MAX_COMMON_NAME = 64;

/** CA and certificate generate check. */
export function generateSubjectProblem(form: GenerateSubjectForm): PkiIssue | null {
  const commonName = form.commonName.trim();
  if (!commonName) return saveIssue("commonNameRequired");
  if (utf8Length(commonName) > MAX_COMMON_NAME) return saveIssue("commonNameTooLong", { max: MAX_COMMON_NAME });
  if (!form.days.trim() || !inRange(form.days, DAYS_RANGE)) return saveIssue("daysRange", { ...DAYS_RANGE });
  return null;
}

/** The subject part of a generate request. */
export function generateSubjectRequest(form: GenerateSubjectForm) {
  return {
    country: form.country || undefined,
    state: form.state.trim() || undefined,
    locality: form.locality.trim() || undefined,
    organization: form.organization.trim() || undefined,
    common_name: form.commonName.trim(),
    days: Number(form.days),
  };
}

// The DNS hostname the generate route takes as a SAN (routers/pki/pki.py `_san_entries`).
const DNS_LABEL = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
const DNS_NAME = new RegExp(`^(?:\\*\\.)?${DNS_LABEL}(?:\\.${DNS_LABEL})*$`);
const MAX_DNS_NAME = 253;

/** The save check of the CA that signs a generated certificate. */
export function signingCAProblem(name: string): PkiIssue | null {
  return name ? null : saveIssue("caRequired");
}

/** The first SAN that is neither an IP address nor a DNS hostname. An all-digit last label is a mistyped address. */
export function sanProblem(names: readonly string[]): PkiIssue | null {
  const bad = names.find(
    (name) =>
      !isIPv4Address(name) &&
      !isIPv6Host(name) &&
      (name.length > MAX_DNS_NAME || !DNS_NAME.test(name) || /(?:^|\.)\d+$/.test(name)),
  );
  return bad === undefined ? null : saveIssue("sanInvalid", { value: bad });
}

/**
 * ACME create: only the ACME fields. Text typed on the Import tab of the
 * same dialog is not sent.
 */
export function acmeCreateForm(form: CertificateForm): CertificateForm {
  return {
    ...form,
    certificate: KEEP,
    description: "",
    privateKey: KEEP,
    passwordProtected: false,
    revoke: false,
    acme: true,
  };
}

/** The labs' `email` regex. */
const EMAIL = /^[^\s@]+@([^\s@.,]+\.)+[^\s@.,]{2,}$/;

/** Save check for the certificate form. Both labs refuse an ACME request without a domain name and an email address. */
export function certificateProblem(form: CertificateForm, listenAddressIpv6: boolean): PkiIssue | null {
  const mask = storedValuesProblem({
    "shared.certificatePem": form.certificate, "shared.privateKeyPem": form.privateKey,
  });
  if (mask) return mask;
  const description = descriptionIssue(form.description.trim(), PKI_DESCRIPTION_MAX);
  if (description) return description;
  if (!form.acme) return null;

  const domains = textList(form.domainNames);
  if (domains.length === 0) return saveIssue("domainRequired");
  const badDomain = domains.find((name) => !isFqdn(name));
  if (badDomain !== undefined) return saveIssue("domainInvalid", { value: badDomain });

  const email = form.email.trim();
  if (!email) return saveIssue("emailRequired");
  if (!EMAIL.test(email) || quoteIn(email)) return saveIssue("emailInvalid", { value: email });

  const address = form.listenAddress.trim();
  if (address && !isIPv4Address(address)) {
    if (!isIPAddressOrLinkLocal(address)) return saveIssue("listenAddressInvalid", { value: address });
    if (!listenAddressIpv6) return saveIssue("listenAddressIpv4Only");
  }

  const url = form.url.trim();
  if (url && (!isWebUrl(url) || quoteIn(url))) return saveIssue("urlInvalid", { value: url });
  return null;
}

/** Split a comma- or newline-separated text box into list values. */
export function splitList(text: string): string[] {
  return textList(text.split(/[,\n]/));
}

// A whole armored block; the END label matches BEGIN (as the backend checks).
const PEM_BLOCK = /-----BEGIN ([^\n]*?)-----[\s\S]*?-----END \1-----/g;
const PEM_ARMOR = /-----(?:BEGIN|END) [^\n]*?-----/g;

/** A PEM block's body as the backend stores it: armor, `#` lines and whitespace removed. */
export function pemBody(block: string): string {
  return block
    .replace(PEM_ARMOR, "\n")
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("")
    .replace(/\s+/g, "");
}

/** openssl header lines around a pasted block; dropped from the CRL box. */
const HEADER_LINE = /^(?:subject=|issuer=|#)/;
const BAG_ATTRIBUTES = /^Bag Attributes\b/;
const INDENTED_ATTRIBUTE = /^\s+\S[^:]*:/;

/**
 * CA CRL text box.
 * - Every matched BEGIN…END block is one value, sent whole with its armor;
 *   the backend picks the `X509 CRL` block and normalizes it.
 * - Every other non-empty line is sent, comma-split, as its own value, except
 *   openssl header shapes: `subject=` / `issuer=` lines, `Bag Attributes` and
 *   the indented `key: value` lines right after it, and `#` lines.
 * - A stray BEGIN or END line outside a matched block is always sent whole,
 *   so the backend rejects it.
 */
export function splitCrlList(text: string): string[] {
  const blocks = (text.match(PEM_BLOCK) ?? []).map((block) => block.trim());
  const values: string[] = [];
  let inBagAttributes = false;
  for (const line of text.replace(PEM_BLOCK, "\n").split(/\r?\n/)) {
    if (inBagAttributes && INDENTED_ATTRIBUTE.test(line)) continue;
    inBagAttributes = false;
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (BAG_ATTRIBUTES.test(trimmed)) {
      inBagAttributes = true;
      continue;
    }
    if (HEADER_LINE.test(trimmed)) continue;
    if (trimmed.includes("-----BEGIN ") || trimmed.includes("-----END ")) {
      values.push(trimmed);
      continue;
    }
    values.push(...trimmed.split(","));
  }
  return textList([...blocks, ...values]);
}

/** A pasted CRL block whose body is already stored counts as that stored value. */
function crlValues(before: string[], after: string[]): string[] {
  return after.map((value) => {
    if (!value.includes("-----BEGIN ")) return value;
    const body = pemBody(value);
    return before.includes(body) ? body : value;
  });
}

// ============================================================================
// Diffie-Hellman, key pairs, OpenSSH, OpenVPN
// ============================================================================

export interface DHForm {
  parameters: StoredValue;
}

export function dhUpdateOps(current: PKIDH, form: DHForm): BatchOperation[] {
  const ops: BatchOperation[] = [];
  storedLeaf(ops, "set_dh_parameters", "delete_dh_parameters", current.parameters, form.parameters);
  return ops;
}

export function dhProblem(form: DHForm): PkiIssue | null {
  return storedValuesProblem({ "dh.parametersPem": form.parameters });
}

export function dhCreateOps(form: DHForm): BatchOperation[] {
  return [{ op: "create_dh" }, ...dhUpdateOps({ name: "" }, form)];
}

export interface KeyPairForm {
  privateKey: StoredValue;
  publicKey: StoredValue;
  passwordProtected: boolean;
}

export function keyPairUpdateOps(current: PKIKeyPair, form: KeyPairForm): BatchOperation[] {
  const ops: BatchOperation[] = [];
  storedLeaf(ops, "set_key_pair_private_key", "delete_key_pair_private_key", current.private_key, form.privateKey);
  storedLeaf(ops, "set_key_pair_public_key", "delete_key_pair_public_key", current.public_key, form.publicKey);
  flag(ops, "set_key_pair_private_password_protected", "delete_key_pair_private_password_protected",
    current.password_protected, form.passwordProtected);
  return ops;
}

export function keyPairProblem(form: KeyPairForm): PkiIssue | null {
  return storedValuesProblem({ "shared.privateKeyPem": form.privateKey, "shared.publicKeyPem": form.publicKey });
}

export function keyPairCreateOps(form: KeyPairForm): BatchOperation[] {
  return [{ op: "create_key_pair" }, ...keyPairUpdateOps({ name: "", password_protected: false }, form)];
}

export interface OpenSSHForm {
  privateKey: StoredValue;
  publicKey: StoredValue;
  publicType: string;
  passwordProtected: boolean;
}

export function openSSHUpdateOps(current: PKIOpenSSH, form: OpenSSHForm): BatchOperation[] {
  const ops: BatchOperation[] = [];
  storedLeaf(ops, "set_openssh_private_key", "delete_openssh_private_key", current.private_key, form.privateKey);
  storedLeaf(ops, "set_openssh_public_key", "delete_openssh_public_key", current.public_key, form.publicKey);
  leaf(ops, "set_openssh_public_type", "delete_openssh_public_type", current.public_type, form.publicType);
  flag(ops, "set_openssh_private_password_protected", "delete_openssh_private_password_protected",
    current.password_protected, form.passwordProtected);
  return ops;
}

/** The form sets or keeps a public key. */
function hasOpenSSHPublicKey(current: PKIOpenSSH | null, form: OpenSSHForm): boolean {
  const typedKey = !!form.publicKey.text.trim() && !isSecretMask(form.publicKey.text);
  const keptKey = !!current?.public_key && !form.publicKey.remove;
  return typedKey || keptKey;
}

/** OpenSSH save check: a typed mask is no key, and a public key that will be set or kept needs a type. */
export function openSSHProblem(current: PKIOpenSSH | null, form: OpenSSHForm): PkiIssue | null {
  const mask = storedValuesProblem({ "shared.privateKeyPem": form.privateKey, "shared.publicKey": form.publicKey });
  if (mask) return mask;
  return hasOpenSSHPublicKey(current, form) && !form.publicType.trim() ? saveIssue("publicTypeRequired") : null;
}

/**
 * The form with the public type defaulted to the only value the version
 * offers, and only while a public key is set or kept, so a form with no
 * public key never sends `set_openssh_public_type`.
 */
export function withDefaultPublicType(
  current: PKIOpenSSH | null,
  form: OpenSSHForm,
  publicTypes: readonly string[],
): OpenSSHForm {
  if (form.publicType.trim() || publicTypes.length !== 1 || !hasOpenSSHPublicKey(current, form)) return form;
  return { ...form, publicType: publicTypes[0] };
}

export function openSSHCreateOps(form: OpenSSHForm): BatchOperation[] {
  return [{ op: "create_openssh" }, ...openSSHUpdateOps({ name: "", password_protected: false }, form)];
}

export interface OpenVPNSecretForm {
  key: StoredValue;
  version: string;
}

export function openVPNSecretUpdateOps(current: PKIOpenVPNSharedSecret, form: OpenVPNSecretForm): BatchOperation[] {
  const ops: BatchOperation[] = [];
  storedLeaf(ops, "set_openvpn_shared_secret_key", "delete_openvpn_shared_secret_key", current.key, form.key);
  leaf(
    ops, "set_openvpn_shared_secret_version", "delete_openvpn_shared_secret_version", current.version, form.version,
  );
  return ops;
}

export function openVPNSecretProblem(form: OpenVPNSecretForm): PkiIssue | null {
  return storedValuesProblem({ "shared.key": form.key }) ?? textProblem("version", form.version);
}

export function openVPNSecretCreateOps(form: OpenVPNSecretForm): BatchOperation[] {
  return [{ op: "create_openvpn_shared_secret" }, ...openVPNSecretUpdateOps({ name: "" }, form)];
}

// ============================================================================
// Global: x509 defaults and the whole PKI tree
// ============================================================================

export interface X509DefaultsForm {
  country: string;
  locality: string;
  organization: string;
  state: string;
}

export function x509DefaultsForm(current: PKIX509Defaults): X509DefaultsForm {
  return {
    country: current.country ?? "",
    locality: current.locality ?? "",
    organization: current.organization ?? "",
    state: current.state ?? "",
  };
}

export function x509DefaultsProblem(form: X509DefaultsForm): PkiIssue | null {
  return (
    textProblem("state", form.state) ??
    textProblem("locality", form.locality) ??
    textProblem("organization", form.organization)
  );
}

/** `x509 default` exists when the parse returns its keys (an empty object means absent). */
export function x509DefaultsPresent(current: PKIX509Defaults): boolean {
  return Object.keys(current).length > 0;
}

export function x509DefaultsUpdateOps(current: PKIX509Defaults, form: X509DefaultsForm): BatchOperation[] {
  const cleared = !form.country.trim() && !form.locality.trim() && !form.organization.trim() && !form.state.trim();
  if (cleared) return x509DefaultsPresent(current) ? x509DefaultsClearOps() : [];
  const ops: BatchOperation[] = [];
  leaf(ops, "set_x509_default_country", "delete_x509_default_country", current.country, form.country);
  leaf(ops, "set_x509_default_locality", "delete_x509_default_locality", current.locality, form.locality);
  leaf(
    ops, "set_x509_default_organization", "delete_x509_default_organization", current.organization, form.organization,
  );
  leaf(ops, "set_x509_default_state", "delete_x509_default_state", current.state, form.state);
  return ops;
}

export function x509DefaultsClearOps(): BatchOperation[] {
  return [{ op: "delete_x509_defaults" }];
}

export function deletePKIOps(): BatchOperation[] {
  return [{ op: "delete_pki" }];
}

// ============================================================================
// Deletes and their page confirms
// ============================================================================

/** The kinds of PKI item, named as the backend's /reveal names them. */
export type PKIItemKind = "ca" | "certificate" | "dh" | "key_pair" | "openssh" | "openvpn";

const DELETE_OPS: Record<PKIItemKind, string> = {
  ca: "delete_ca",
  certificate: "delete_certificate",
  dh: "delete_dh",
  key_pair: "delete_key_pair",
  openssh: "delete_openssh",
  openvpn: "delete_openvpn_shared_secret",
};

export function deletePKIItemOps(kind: PKIItemKind): BatchOperation[] {
  return [{ op: DELETE_OPS[kind] }];
}

/** Names of one kind already configured. */
export function pkiItemNames(config: PKIConfigResponse, kind: PKIItemKind): string[] {
  const items = {
    ca: config.ca,
    certificate: config.certificates,
    dh: config.dh,
    key_pair: config.key_pairs,
    openssh: config.openssh,
    openvpn: config.openvpn_shared_secrets,
  }[kind];
  return items.map((item) => item.name);
}

/** What a page confirm removes: one item, the x509 defaults, or the whole PKI tree. */
export type PKIConfirmSubject = { kind: PKIItemKind; name: string } | { kind: "x509" } | { kind: "all" };

/** Whether the loaded config still holds what the confirm would remove. */
export function pkiConfirmSubjectPresent(config: PKIConfigResponse, subject: PKIConfirmSubject): boolean {
  switch (subject.kind) {
    case "all":
      return config.configured;
    case "x509":
      return x509DefaultsPresent(config.x509_defaults);
    default:
      return pkiItemNames(config, subject.kind).includes(subject.name);
  }
}
