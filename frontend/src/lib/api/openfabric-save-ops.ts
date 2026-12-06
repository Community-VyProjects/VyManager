/**
 * Every OpenFabric emit and save check. The screens build drafts, run the
 * `*Problem` check and post the `*Ops` result through `openfabricService`.
 *
 * Lab rules (1.5; 1.4 has no `protocols openfabric`): a commit needs `net`,
 * at least one domain, an interface in every domain and an address family on
 * every interface. So a first domain carries `set_net`, every new domain
 * carries its first interface, and removing the last domain, interface or
 * address family is a save check; the whole protocol goes with
 * `delete_openfabric`. md5 and plaintext passwords are exclusive: a type
 * switch deletes the old one and sets the new one in one batch.
 */
import type {
  BatchOperation,
  OpenfabricCapabilities,
  OpenfabricConfig,
  OpenfabricDomainConfig,
  OpenfabricInterfaceConfig,
  OpenfabricRangeKey,
} from "./openfabric";
import { first, flag, leaf, pimText, rangeProblem } from "./pim-save-ops";

/** What GET /config returns in place of a stored password. */
export const MASKED_SECRET = "***";

/** The password modes `domain-password` and an interface `password` take. */
export const PASSWORD_TYPES = ["md5", "plaintext"] as const;

type Caps = Pick<OpenfabricCapabilities, "features" | "ranges" | "patterns">;

// ============================================================================
// Drafts and the one normalizer the checks and the emit both read
// ============================================================================

/** The interface form's raw field values. `passwordType` "" = none. */
export interface OpenfabricInterfaceDraft {
  name: string;
  ipv4: boolean;
  ipv6: boolean;
  csnpInterval: string;
  helloInterval: string;
  helloMultiplier: string;
  psnpInterval: string;
  metric: string;
  passive: boolean;
  passwordType: string;
  password: string;
}

/** The domain form's raw field values. `net` and `firstInterface` are read only on a create. */
export interface OpenfabricDomainDraft {
  name: string;
  net: string;
  fabricTier: string;
  logAdjacencyChanges: boolean;
  purgeOriginator: boolean;
  setOverloadBit: boolean;
  lspGenInterval: string;
  lspRefreshInterval: string;
  maxLspLifetime: string;
  spfInterval: string;
  passwordType: string;
  password: string;
  firstInterface: OpenfabricInterfaceDraft;
}

function numberText(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

/** Trimmed; a plain decimal loses its leading zeros, other text stays for the check to reject. */
function wholeText(value: string): string {
  const text = pimText(value);
  return /^\d{1,10}$/.test(text) ? String(Number(text)) : text;
}

function passwordTypeText(value: string): string {
  const text = pimText(value);
  return (PASSWORD_TYPES as readonly string[]).includes(text) ? text : "";
}

export function interfaceDraftFromConfig(iface: OpenfabricInterfaceConfig | null): OpenfabricInterfaceDraft {
  return {
    name: iface?.name ?? "",
    ipv4: iface?.address_family_ipv4 ?? false,
    ipv6: iface?.address_family_ipv6 ?? false,
    csnpInterval: numberText(iface?.csnp_interval),
    helloInterval: numberText(iface?.hello_interval),
    helloMultiplier: numberText(iface?.hello_multiplier),
    psnpInterval: numberText(iface?.psnp_interval),
    metric: numberText(iface?.metric),
    passive: iface?.passive ?? false,
    passwordType: iface?.password_type ?? "",
    password: iface?.password_type ? (iface.password_value ?? MASKED_SECRET) : "",
  };
}

export function domainDraftFromConfig(domain: OpenfabricDomainConfig | null): OpenfabricDomainDraft {
  return {
    name: domain?.name ?? "",
    net: "",
    fabricTier: numberText(domain?.fabric_tier),
    logAdjacencyChanges: domain?.log_adjacency_changes ?? false,
    purgeOriginator: domain?.purge_originator ?? false,
    setOverloadBit: domain?.set_overload_bit ?? false,
    lspGenInterval: numberText(domain?.lsp_gen_interval),
    lspRefreshInterval: numberText(domain?.lsp_refresh_interval),
    maxLspLifetime: numberText(domain?.max_lsp_lifetime),
    spfInterval: numberText(domain?.spf_interval),
    passwordType: domain?.domain_password_type ?? "",
    password: domain?.domain_password_type ? (domain.domain_password_value ?? MASKED_SECRET) : "",
    firstInterface: interfaceDraftFromConfig(null),
  };
}

export function normalizeInterface(draft: OpenfabricInterfaceDraft): OpenfabricInterfaceDraft {
  const passwordType = passwordTypeText(draft.passwordType);
  return {
    name: pimText(draft.name),
    ipv4: draft.ipv4,
    ipv6: draft.ipv6,
    csnpInterval: wholeText(draft.csnpInterval),
    helloInterval: wholeText(draft.helloInterval),
    helloMultiplier: wholeText(draft.helloMultiplier),
    psnpInterval: wholeText(draft.psnpInterval),
    metric: wholeText(draft.metric),
    passive: draft.passive,
    passwordType,
    password: passwordType ? pimText(draft.password) : "",
  };
}

export function normalizeDomain(draft: OpenfabricDomainDraft): OpenfabricDomainDraft {
  const passwordType = passwordTypeText(draft.passwordType);
  return {
    name: pimText(draft.name),
    net: pimText(draft.net),
    fabricTier: wholeText(draft.fabricTier),
    logAdjacencyChanges: draft.logAdjacencyChanges,
    purgeOriginator: draft.purgeOriginator,
    setOverloadBit: draft.setOverloadBit,
    lspGenInterval: wholeText(draft.lspGenInterval),
    lspRefreshInterval: wholeText(draft.lspRefreshInterval),
    maxLspLifetime: wholeText(draft.maxLspLifetime),
    spfInterval: wholeText(draft.spfInterval),
    passwordType,
    password: passwordType ? pimText(draft.password) : "",
    firstInterface: normalizeInterface(draft.firstInterface),
  };
}

// ============================================================================
// Save checks
// ============================================================================

export type OpenfabricProblemKey =
  | "nameRequired"
  | "nameComma"
  | "nameExists"
  | "netRequired"
  | "netInvalid"
  | "fabricTierRange"
  | "lspGenIntervalRange"
  | "lspRefreshIntervalRange"
  | "maxLspLifetimeRange"
  | "spfIntervalRange"
  | "interfaceRequired"
  | "addressFamilyRequired"
  | "csnpIntervalRange"
  | "helloIntervalRange"
  | "helloMultiplierRange"
  | "psnpIntervalRange"
  | "metricRange"
  | "passwordRequired"
  | "passwordMask"
  | "domainPasswordRemove";

/** A keyed error under `validation`; a range key carries the served min and max. */
export interface OpenfabricProblem {
  key: OpenfabricProblemKey;
  min?: number;
  max?: number;
}

function problem(key: OpenfabricProblemKey): OpenfabricProblem {
  return { key };
}

/** A new protocol needs `net` in the same batch as its first domain. */
export function openfabricNeedsNet(config: Pick<OpenfabricConfig, "enabled" | "net">): boolean {
  return !config.enabled || !config.net;
}

/** The served lab regex, matched on the whole value. */
export function isNet(value: string, caps: Pick<Caps, "patterns">): boolean {
  return new RegExp(`^(?:${caps.patterns.net})$`).test(value);
}

function netProblem(net: string, caps: Caps): OpenfabricProblem | null {
  if (!net) return problem("netRequired");
  if (!isNet(net, caps)) return problem("netInvalid");
  return null;
}

/**
 * md5 and plaintext are exclusive. The mask stands for the stored password,
 * so it only means "keep" on the stored type; a new or switched type needs
 * typed text. `removable` is false for a domain: removing a domain password
 * alone fails at FRR apply on 1.5.
 */
function passwordProblem(
  beforeType: string | null | undefined,
  afterType: string,
  password: string,
  removable: boolean,
): OpenfabricProblem | null {
  const before = beforeType ?? "";
  if (!afterType) return before && !removable ? problem("domainPasswordRemove") : null;
  if (!password) return problem("passwordRequired");
  if (password === MASKED_SECRET && afterType !== before) return problem("passwordMask");
  return null;
}

type RangeField<D> = [keyof D & string, OpenfabricRangeKey, OpenfabricProblemKey];

const DOMAIN_RANGES: RangeField<OpenfabricDomainDraft>[] = [
  ["lspGenInterval", "lsp_gen_interval", "lspGenIntervalRange"],
  ["lspRefreshInterval", "lsp_refresh_interval", "lspRefreshIntervalRange"],
  ["maxLspLifetime", "max_lsp_lifetime", "maxLspLifetimeRange"],
  ["spfInterval", "spf_interval", "spfIntervalRange"],
];

const INTERFACE_RANGES: RangeField<OpenfabricInterfaceDraft>[] = [
  ["metric", "metric", "metricRange"],
  ["csnpInterval", "csnp_interval", "csnpIntervalRange"],
  ["helloInterval", "hello_interval", "helloIntervalRange"],
  ["helloMultiplier", "hello_multiplier", "helloMultiplierRange"],
  ["psnpInterval", "psnp_interval", "psnpIntervalRange"],
];

function rangesProblem<D>(fields: RangeField<D>[], draft: D, caps: Caps): OpenfabricProblem | null {
  return first(
    ...fields.map(([field, rangeKey, key]) =>
      rangeProblem<OpenfabricRangeKey, OpenfabricProblemKey>(caps, rangeKey, key, String(draft[field as keyof D])),
    ),
  );
}

/**
 * Blocks an interface save the lab would reject. `original` null is an Add:
 * the picker already leaves out interfaces any domain uses. An interface
 * needs at least one address family (also when it is the last one removed).
 */
export function openfabricInterfaceProblem(
  original: OpenfabricInterfaceConfig | null,
  draft: OpenfabricInterfaceDraft,
  caps: Caps,
): OpenfabricProblem | null {
  const d = normalizeInterface(draft);
  if (!original && !d.name) return problem("interfaceRequired");
  if (caps.features.interface_address_family.supported && !d.ipv4 && !d.ipv6) {
    return problem("addressFamilyRequired");
  }
  return first(
    rangesProblem(INTERFACE_RANGES, d, caps),
    caps.features.interface_password.supported
      ? passwordProblem(original?.password_type, d.passwordType, d.password, true)
      : null,
  );
}

/**
 * Blocks a domain save the lab would reject. A create checks the name (set,
 * no comma: the batch splits values on commas; not configured yet), the NET
 * when the protocol is new, and the first interface.
 */
export function openfabricDomainProblem(
  config: OpenfabricConfig,
  original: OpenfabricDomainConfig | null,
  draft: OpenfabricDomainDraft,
  caps: Caps,
): OpenfabricProblem | null {
  const d = normalizeDomain(draft);
  if (!original) {
    if (!d.name) return problem("nameRequired");
    if (d.name.includes(",")) return problem("nameComma");
    if (config.domains.some((domain) => pimText(domain.name) === d.name)) return problem("nameExists");
    if (openfabricNeedsNet(config)) {
      const net = netProblem(d.net, caps);
      if (net) return net;
    }
  }
  return first(
    caps.features.fabric_tier.supported
      ? rangeProblem<OpenfabricRangeKey, OpenfabricProblemKey>(caps, "fabric_tier", "fabricTierRange", d.fabricTier)
      : null,
    rangesProblem(DOMAIN_RANGES, d, caps),
    caps.features.domain_password.supported
      ? passwordProblem(original?.domain_password_type, d.passwordType, d.password, false)
      : null,
    original ? null : openfabricInterfaceProblem(null, d.firstInterface, caps),
  );
}

/** Changing the NET of a configured protocol; clearing it is not allowed. */
export function openfabricNetProblem(net: string, caps: Caps): OpenfabricProblem | null {
  return netProblem(pimText(net), caps);
}

export type OpenfabricDeleteProblemKey = "lastDomain" | "lastInterface";

/** The last domain cannot go alone (remove OpenFabric instead). */
export function openfabricDeleteDomainProblem(config: OpenfabricConfig): OpenfabricDeleteProblemKey | null {
  return config.domains.length <= 1 ? "lastDomain" : null;
}

/** The last interface of a domain cannot go alone (delete the domain instead). */
export function openfabricDeleteInterfaceProblem(
  domain: OpenfabricDomainConfig,
): OpenfabricDeleteProblemKey | null {
  return domain.interfaces.length <= 1 ? "lastInterface" : null;
}

// ============================================================================
// Emits
// ============================================================================

/**
 * Same type with the mask: keep. Same type with new text: the set replaces
 * it. A type switch: delete the old mode and set the new one in one batch.
 * None: delete (the domain check blocks that case before the emit).
 */
function passwordOps(
  ops: BatchOperation[],
  setPrefix: string,
  deleteOp: string,
  target: string,
  beforeType: string | null | undefined,
  afterType: string,
  password: string,
): void {
  const before = beforeType ?? "";
  if (!afterType) {
    if (before) ops.push({ op: deleteOp, value: target });
    return;
  }
  if (afterType === before && password === MASKED_SECRET) return;
  if (before && before !== afterType) ops.push({ op: deleteOp, value: target });
  ops.push({ op: `${setPrefix}${afterType}`, value: `${target},${password}` });
}

/** The ops that turn `original` (null for an Add) into `draft` under `domain`. */
export function openfabricInterfaceOps(
  domain: string,
  original: OpenfabricInterfaceConfig | null,
  draft: OpenfabricInterfaceDraft,
  caps: Caps,
): BatchOperation[] {
  const d = normalizeInterface(draft);
  const before = normalizeInterface(interfaceDraftFromConfig(original));
  const target = `${domain},${original?.name ?? d.name}`;
  const ops: BatchOperation[] = [];

  if (!original) ops.push({ op: "set_domain_interface", value: target });
  if (caps.features.interface_address_family.supported) {
    flag(ops, "set_domain_interface_address_family_ipv4", "delete_domain_interface_address_family_ipv4",
      target, before.ipv4, d.ipv4);
    flag(ops, "set_domain_interface_address_family_ipv6", "delete_domain_interface_address_family_ipv6",
      target, before.ipv6, d.ipv6);
  }
  leaf(ops, "set_domain_interface_metric", "delete_domain_interface_metric", target, before.metric, d.metric);
  flag(ops, "set_domain_interface_passive", "delete_domain_interface_passive", target, before.passive, d.passive);
  leaf(ops, "set_domain_interface_csnp_interval", "delete_domain_interface_csnp_interval",
    target, before.csnpInterval, d.csnpInterval);
  leaf(ops, "set_domain_interface_hello_interval", "delete_domain_interface_hello_interval",
    target, before.helloInterval, d.helloInterval);
  leaf(ops, "set_domain_interface_hello_multiplier", "delete_domain_interface_hello_multiplier",
    target, before.helloMultiplier, d.helloMultiplier);
  leaf(ops, "set_domain_interface_psnp_interval", "delete_domain_interface_psnp_interval",
    target, before.psnpInterval, d.psnpInterval);
  if (caps.features.interface_password.supported) {
    passwordOps(ops, "set_domain_interface_password_", "delete_domain_interface_password",
      target, original?.password_type, d.passwordType, d.password);
  }
  return ops;
}

/**
 * The ops that turn `original` (null for an Add) into `draft`. An Add also
 * sets the NET when the protocol is new and adds the first interface, all
 * in one batch, because the lab commits none of them alone.
 */
export function openfabricDomainOps(
  config: OpenfabricConfig,
  original: OpenfabricDomainConfig | null,
  draft: OpenfabricDomainDraft,
  caps: Caps,
): BatchOperation[] {
  const d = normalizeDomain(draft);
  const before = normalizeDomain(domainDraftFromConfig(original));
  const name = original?.name ?? d.name;
  const ops: BatchOperation[] = [];

  if (!original) {
    if (openfabricNeedsNet(config)) ops.push({ op: "set_net", value: d.net });
    ops.push({ op: "set_domain", value: name });
  }
  if (caps.features.fabric_tier.supported) {
    leaf(ops, "set_domain_fabric_tier", "delete_domain_fabric_tier", name, before.fabricTier, d.fabricTier);
  }
  flag(ops, "set_domain_log_adjacency_changes", "delete_domain_log_adjacency_changes",
    name, before.logAdjacencyChanges, d.logAdjacencyChanges);
  flag(ops, "set_domain_purge_originator", "delete_domain_purge_originator",
    name, before.purgeOriginator, d.purgeOriginator);
  flag(ops, "set_domain_set_overload_bit", "delete_domain_set_overload_bit",
    name, before.setOverloadBit, d.setOverloadBit);
  leaf(ops, "set_domain_lsp_gen_interval", "delete_domain_lsp_gen_interval",
    name, before.lspGenInterval, d.lspGenInterval);
  leaf(ops, "set_domain_lsp_refresh_interval", "delete_domain_lsp_refresh_interval",
    name, before.lspRefreshInterval, d.lspRefreshInterval);
  leaf(ops, "set_domain_max_lsp_lifetime", "delete_domain_max_lsp_lifetime",
    name, before.maxLspLifetime, d.maxLspLifetime);
  leaf(ops, "set_domain_spf_interval", "delete_domain_spf_interval",
    name, before.spfInterval, d.spfInterval);
  if (caps.features.domain_password.supported) {
    passwordOps(ops, "set_domain_password_", "delete_domain_password",
      name, original?.domain_password_type, d.passwordType, d.password);
  }
  if (!original) ops.push(...openfabricInterfaceOps(name, null, d.firstInterface, caps));
  return ops;
}

/** `net` is a single-value leaf: the set replaces it. An unchanged NET posts nothing. */
export function openfabricNetOps(original: Pick<OpenfabricConfig, "net">, net: string): BatchOperation[] {
  const value = pimText(net);
  return value === pimText(original.net) ? [] : [{ op: "set_net", value }];
}

export function openfabricDeleteDomainOps(name: string): BatchOperation[] {
  return [{ op: "delete_domain", value: name }];
}

export function openfabricDeleteInterfaceOps(domain: string, name: string): BatchOperation[] {
  return [{ op: "delete_domain_interface", value: `${domain},${name}` }];
}

/** `delete protocols openfabric`: the NET, every domain and every interface. */
export function openfabricRemoveOps(): BatchOperation[] {
  return [{ op: "delete_openfabric" }];
}
