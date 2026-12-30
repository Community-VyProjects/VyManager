import type { DdnsForm } from "@/lib/api/dhcp-server";
import { secretMaskProblem, text } from "@/lib/save-ops";
import { isFqdn, isIPAddress } from "@/lib/validators/ip-address";
import { isPlainName } from "@/lib/validators/tag-name";
import { leafValueProblem, type CatalogValueProblem } from "./dhcp-catalog";

export type DdnsValueProblem =
  | CatalogValueProblem
  /** `label` is the message key of the field. */
  | {
      key: "catalog.valueInvalid";
      label: "ddns.tsigKeyName" | "ddns.forwardDomains" | "ddns.reverseDomains" | "ddns.dnsServerAddress";
      value: string;
    }
  /** Names the key, never its secret. */
  | { key: "ddns.errors.secretInvalid"; name: string };

/** Padded base64: the lab validator takes no other length, and Kea no other character. */
const isBase64 = (value: string) => value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);

/** The first dynamic DNS value the device refuses by its syntax, or null; `ddnsProblem` checks what belongs together. */
export function ddnsValueProblem(form: DdnsForm): DdnsValueProblem | null {
  if (!form.present) return null;
  const option =
    leafValueProblem("generated-prefix", [form.generated_prefix ?? ""]) ??
    leafValueProblem("qualifying-suffix", [form.qualifying_suffix ?? ""]) ??
    leafValueProblem("hostname-char-set", [form.hostname_char_set ?? ""]) ??
    leafValueProblem("hostname-char-replacement", [form.hostname_char_replacement ?? ""]);
  if (option) return option;
  for (const key of form.tsig_keys) {
    const name = key.name.trim();
    // `ddnsProblem` words a row without a name.
    if (!name) continue;
    if (!isPlainName(name)) return { key: "catalog.valueInvalid", label: "ddns.tsigKeyName", value: name };
    const secret = text(key.secret);
    // `ddnsProblem` words a typed mask.
    if (secret && !secretMaskProblem(null, secret) && !isBase64(secret)) return { key: "ddns.errors.secretInvalid", name };
  }
  for (const [domains, label] of [
    [form.forward_domains, "ddns.forwardDomains"],
    [form.reverse_domains, "ddns.reverseDomains"],
  ] as const) {
    for (const domain of domains) {
      const name = domain.name.trim();
      if (name && !isFqdn(name)) return { key: "catalog.valueInvalid", label, value: name };
      const address = domain.dns_servers.map((server) => text(server.address)).find((typed) => typed && !isIPAddress(typed));
      if (address) return { key: "catalog.valueInvalid", label: "ddns.dnsServerAddress", value: address };
    }
  }
  return null;
}
