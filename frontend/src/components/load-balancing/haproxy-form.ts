import { rpServerPortProblem, type LBBackend, type LBRanges, type LBServer, type LBService } from "@/lib/api/load-balancing";
import { firstRangeIssue, saveIssue, type FieldRangeIssue, type SaveIssue } from "@/lib/save-issue";
import { textOrNull } from "@/lib/save-ops";
import { wholeOrNull, wholeText } from "@/lib/validators/number-range";

/** A number the save refuses; `server` is the backend server a port belongs to. */
interface HaproxyRangeIssue extends FieldRangeIssue<"port" | "check_port" | "expect_status"> {
  server?: string;
}

// ============================================================================
// Backend dialog
// ============================================================================

export interface BackendServerForm {
  name: string;
  address: string;
  port: string;
  backup: boolean;
  check: boolean;
  check_port: string;
  send_proxy: boolean;
}

export interface BackendForm {
  name: string;
  description: string;
  mode: string;
  balance: string;
  health_check: string;
  http_check_method: string;
  http_check_uri: string;
  http_check_expect_status: string;
  http_check_expect_string: string;
  ssl_ca_certificate: string;
  ssl_no_verify: boolean;
  servers: BackendServerForm[];
}

export const emptyBackendServer = (): BackendServerForm => ({
  name: "", address: "", port: "", backup: false, check: false,
  check_port: "", send_proxy: false,
});

export const emptyBackendForm = (): BackendForm => ({
  name: "", description: "", mode: "http", balance: "round-robin",
  health_check: "", http_check_method: "", http_check_uri: "",
  http_check_expect_status: "", http_check_expect_string: "",
  ssl_ca_certificate: "", ssl_no_verify: false,
  servers: [emptyBackendServer()],
});

export function backendToForm(b: LBBackend): BackendForm {
  return {
    name: b.name,
    description: b.description ?? "",
    mode: b.mode ?? "http",
    balance: b.balance ?? "round-robin",
    health_check: b.health_check ?? "",
    http_check_method: b.http_check?.method ?? "",
    http_check_uri: b.http_check?.uri ?? "",
    http_check_expect_status: b.http_check?.expect?.status ?? "",
    http_check_expect_string: b.http_check?.expect?.string ?? "",
    ssl_ca_certificate: b.ssl?.ca_certificate ?? "",
    ssl_no_verify: b.ssl?.no_verify ?? false,
    servers: b.servers.length > 0
      ? b.servers.map((s) => ({
          name: s.name, address: s.address ?? "", port: s.port ?? "",
          backup: s.backup, check: s.check, check_port: s.check_port ?? "",
          send_proxy: s.send_proxy,
        }))
      : [emptyBackendServer()],
  };
}

/** The HTTP check; the expected status or text is a leaf of its own: both labs commit it with no method or URI. */
function formHttpCheck(f: BackendForm): LBBackend["http_check"] {
  const method = textOrNull(f.http_check_method);
  const uri = textOrNull(f.http_check_uri);
  const status = wholeOrNull(f.http_check_expect_status);
  // Text the server answers with: its outer spaces are part of the match.
  const string = f.http_check_expect_string.trim() ? f.http_check_expect_string : null;
  return method || uri || status || string ? { method, uri, expect: { status, string } } : null;
}

/** `checkPort`: this version has the check port. Its field shows only while the server's health check is on. */
export function formToBackend(f: BackendForm, rules: LBBackend["rules"], checkPort: boolean): LBBackend {
  const hasSsl = !!(f.ssl_ca_certificate || f.ssl_no_verify);
  return {
    name: f.name.trim(),
    description: f.description || null,
    mode: f.mode || null,
    balance: f.balance || null,
    health_check: f.health_check || null,
    http_check: formHttpCheck(f),
    ssl: hasSsl ? { ca_certificate: f.ssl_ca_certificate || null, no_verify: f.ssl_no_verify } : null,
    timeout: { check: null, connect: null, server: null },
    servers: f.servers
      .filter((s) => s.name.trim())
      .map((s): LBServer => ({
        name: s.name.trim(),
        address: s.address || null,
        port: wholeOrNull(s.port),
        backup: s.backup,
        check: s.check,
        check_port: checkPort && s.check ? wholeOrNull(s.check_port) : null,
        send_proxy: s.send_proxy,
        send_proxy_v2: false,
      })),
    rules,
  };
}

/** The position (from 1) of the first server row that holds data but no name; the save skips only a blank row. */
export function unnamedServerRow(servers: readonly Partial<BackendServerForm>[]): number | null {
  // The check port shows only while `check` is on, which marks the row by itself.
  const index = servers.findIndex(({ name, address, port, backup, check, send_proxy }) =>
    !name?.trim() && [address, port, backup, check, send_proxy].some((value) => (typeof value === "string" ? value.trim() !== "" : value)));
  return index < 0 ? null : index + 1;
}

/** The first number of a backend outside its served range. */
export function backendRangeProblem(
  backend: LBBackend, ranges: LBRanges | null | undefined,
): HaproxyRangeIssue | SaveIssue<"capabilitiesMissing"> | null {
  if (!ranges) return saveIssue("capabilitiesMissing");
  return rpServerPortProblem(backend.servers, ranges)
    ?? firstRangeIssue({ expect_status: wholeText(backend.http_check?.expect.status) }, { expect_status: ranges.rp_expect_status });
}

// ============================================================================
// Service dialog
// ============================================================================

export interface ServiceForm {
  name: string;
  description: string;
  mode: string;
  port: string;
  listen_addresses: string[];
  backends: string[];
  redirect_http_to_https: boolean;
  ssl_certificates: string[];
  http_compression_algorithm: string;
  http_compression_mime_types: string[];
}

export const emptyServiceForm = (): ServiceForm => ({
  name: "", description: "", mode: "http", port: "", listen_addresses: [],
  backends: [], redirect_http_to_https: false, ssl_certificates: [],
  http_compression_algorithm: "", http_compression_mime_types: [],
});

export function serviceToForm(s: LBService): ServiceForm {
  return {
    name: s.name,
    description: s.description ?? "",
    mode: s.mode ?? "http",
    port: s.port ?? "",
    listen_addresses: s.listen_addresses.map((la) => la.address),
    backends: [...s.backends],
    redirect_http_to_https: s.redirect_http_to_https,
    ssl_certificates: s.ssl?.certificates ?? [],
    http_compression_algorithm: s.http_compression?.algorithm ?? "",
    http_compression_mime_types: s.http_compression?.mime_types ?? [],
  };
}

export function formToService(f: ServiceForm, rules: LBService["rules"]): LBService {
  const hasSsl = f.ssl_certificates.length > 0;
  const hasCompression = !!(f.http_compression_algorithm || f.http_compression_mime_types.length);
  return {
    name: f.name.trim(),
    description: f.description || null,
    mode: f.mode || null,
    port: wholeOrNull(f.port),
    listen_addresses: f.listen_addresses.map((a) => ({ address: a, accept_proxy: false })),
    backends: [...f.backends],
    redirect_http_to_https: f.redirect_http_to_https,
    ssl: hasSsl ? { certificates: f.ssl_certificates } : null,
    http_compression: hasCompression ? {
      algorithm: f.http_compression_algorithm || null,
      mime_types: f.http_compression_mime_types,
    } : null,
    http_response_headers: {},
    logging: {},
    tcp_request: null,
    timeout: { client: null },
    rules,
  };
}

/** The port of a service outside its served range. A blank one has its own "required" error. */
export function servicePortProblem(
  port: string, ranges: LBRanges | null | undefined,
): HaproxyRangeIssue | SaveIssue<"capabilitiesMissing"> | null {
  if (!ranges) return saveIssue("capabilitiesMissing");
  return firstRangeIssue({ port: wholeText(port) }, { port: ranges.rp_service_port });
}

// ============================================================================
// Quick setup dialog: one backend and one service
// ============================================================================

export type QuickSetupServerForm = Pick<BackendServerForm, "name" | "address" | "port" | "check">;

export interface QuickSetupForm {
  backendName: string;
  backendMode: string;
  backendBalance: string;
  servers: QuickSetupServerForm[];
  serviceName: string;
  serviceMode: string;
  servicePort: string;
  listenAddress: string;
  sslCert: string;
}

export const emptyQuickSetupServer = (): QuickSetupServerForm => ({ name: "", address: "", port: "", check: false });

export const emptyQuickSetupForm = (): QuickSetupForm => ({
  backendName: "backend1",
  backendMode: "http",
  backendBalance: "round-robin",
  servers: [emptyQuickSetupServer()],
  serviceName: "frontend1",
  serviceMode: "http",
  servicePort: "80",
  listenAddress: "",
  sslCert: "",
});

export function quickSetupObjects(f: QuickSetupForm): { backend: LBBackend; service: LBService } {
  const listenAddress = f.listenAddress.trim();
  const sslCert = f.sslCert.trim();
  return {
    backend: formToBackend({
      ...emptyBackendForm(),
      name: f.backendName,
      mode: f.backendMode,
      balance: f.backendBalance,
      servers: f.servers.map((s) => ({ ...emptyBackendServer(), ...s })),
    }, [], false),
    service: formToService({
      ...emptyServiceForm(),
      name: f.serviceName,
      mode: f.serviceMode,
      port: f.servicePort,
      listen_addresses: listenAddress ? [listenAddress] : [],
      backends: [f.backendName.trim()],
      ssl_certificates: sslCert ? [sslCert] : [],
    }, []),
  };
}
