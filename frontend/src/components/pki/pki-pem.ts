import type { PKIItemKind } from "@/lib/api/pki-save-ops";

/** Armor label of a certificate, CRL or public key, as the labs' vyos/pki.py wraps it. */
export type PublicPemField = "certificate" | "crl" | "public_key";

const PUBLIC_LABELS: Record<PublicPemField, string> = {
  certificate: "CERTIFICATE",
  crl: "X509 CRL",
  public_key: "PUBLIC KEY",
};

export function publicPemLabel(field: PublicPemField): string {
  return PUBLIC_LABELS[field];
}

/**
 * Armor label of an item's masked value. An encrypted PKCS8 key has its own label, without which no
 * tool asks for its passphrase; an OpenSSH key says so inside its body. An OpenVPN secret with no
 * stored version is V1, as VyOS wraps it.
 */
export function secretPemLabel(
  kind: PKIItemKind,
  item: { name: string; password_protected?: boolean; version?: string | null },
): string {
  switch (kind) {
    case "dh":
      return "DH PARAMETERS";
    case "openssh":
      return "OPENSSH PRIVATE KEY";
    case "openvpn":
      return `OpenVPN Static key V${item.version || "1"}`;
    default:
      return item.password_protected ? "ENCRYPTED PRIVATE KEY" : "PRIVATE KEY";
  }
}

/** The first line of a value's armor; the import fields show it as the form to paste. */
export function pemHeader(label: string): string {
  return `-----BEGIN ${label}-----`;
}

/** A stored one-line value in its armor, 64 characters a line; a value that has armor stays as it is. */
export function formatPem(value: string, label: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("-----BEGIN ")) return trimmed;
  const raw = trimmed.replace(/\s/g, "");
  const lines = raw.match(/.{1,64}/g) ?? [raw];
  return [pemHeader(label), ...lines, `-----END ${label}-----`].join("\n");
}
