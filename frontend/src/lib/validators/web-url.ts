import { isIPv4Address } from "./ipv4-address";
import { isIPv6Address } from "./ipv6-address";
import { inRange } from "./number-range";
import { PORT_RANGE } from "./port-multi";

/**
 * `http://` or `https://` in any case, optional non-empty user info, a host (bracketed IPv6, or
 * text up to `:`, `/`, `?`, `#`), an optional port, then an optional path that starts with `/`
 * (the lab refuses a query or fragment straight after the host).
 */
const WEB_URL = /^https?:\/\/(?:[^@/?#[\]]+@)?(\[[^\]]*\]|[^:/?#[\]@]+)(?::(\d{1,5}))?(?:\/.*)?$/i;

/** One host name label as the lab's URL check takes it: letters and digits, single `-` or `_` between them. */
const HOST_LABEL = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/;

/** An IPv6 host without its URL brackets: an address, also with an IPv4 tail (`::ffff:192.0.2.1`). */
export function isIPv6Host(host: string): boolean {
  const tail = host.lastIndexOf(":");
  if (host.includes(".")) {
    return isIPv4Address(host.slice(tail + 1)) && isIPv6Address(`${host.slice(0, tail + 1)}0:0`);
  }
  return isIPv6Address(host);
}

/**
 * A web URL as the lab's compiled `url --scheme http --scheme https` validator takes it
 * (each rule probed on 1.4 and 1.5): `new URL` alone also takes `http:x.example`, `http://-x/`,
 * `http://x.example?q` and port 0, which the lab refuses.
 */
export function isWebUrl(value: string): boolean {
  const m = WEB_URL.exec(value);
  if (!m) return false;
  const [, host, port] = m;
  if (port !== undefined && !inRange(port, PORT_RANGE)) return false;
  if (host.startsWith("[")) return isIPv6Host(host.slice(1, -1));
  if (/^\d+(?:\.\d+){3}$/.test(host)) return isIPv4Address(host);
  return host.split(".").every((label) => HOST_LABEL.test(label));
}
