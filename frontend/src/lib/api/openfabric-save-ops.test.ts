/**
 * OpenFabric diff saves: every emit and save check in openfabric-save-ops.ts,
 * plus the service posting nothing for an empty diff and throwing on a
 * refused commit.
 * Run: node --experimental-test-module-mocks --import tsx --test src/lib/api/openfabric-save-ops.test.ts
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { apiClient } from "./client";
import {
  openfabricService,
  type BatchOperation,
  type OpenfabricCapabilities,
  type OpenfabricConfig,
  type OpenfabricDomainConfig,
  type OpenfabricInterfaceConfig,
} from "./openfabric";
import {
  domainDraftFromConfig,
  interfaceDraftFromConfig,
  isNet,
  openfabricDeleteDomainOps,
  openfabricDeleteDomainProblem,
  openfabricDeleteInterfaceOps,
  openfabricDeleteInterfaceProblem,
  openfabricDomainOps,
  openfabricDomainProblem,
  openfabricInterfaceOps,
  openfabricInterfaceProblem,
  openfabricNeedsNet,
  openfabricNetOps,
  openfabricNetProblem,
  openfabricRemoveOps,
  type OpenfabricDomainDraft,
  type OpenfabricInterfaceDraft,
} from "./openfabric-save-ops";
import { MASKED_SECRET } from "../save-ops";

const feature = { supported: true, description: "" };
const CAPS: OpenfabricCapabilities = {
  version: "1.5",
  features: { openfabric: feature },
  ranges: {
    fabric_tier: { min: 0, max: 14 },
    lsp_gen_interval: { min: 1, max: 120 },
    lsp_refresh_interval: { min: 1, max: 65235 },
    max_lsp_lifetime: { min: 360, max: 65535 },
    spf_interval: { min: 1, max: 120 },
    csnp_interval: { min: 1, max: 600 },
    hello_interval: { min: 1, max: 600 },
    hello_multiplier: { min: 2, max: 100 },
    psnp_interval: { min: 0, max: 120 },
    metric: { min: 0, max: 16777215 },
  },
  patterns: { net: "[a-fA-F0-9]{2}(\\.[a-fA-F0-9]{4}){3,9}\\.[a-fA-F0-9]{2}" },
};

const NET = "49.0001.1921.6800.1001.00";
const NET2 = "49.0001.1921.6800.1002.00";

const ETH0: OpenfabricInterfaceConfig = {
  name: "eth0",
  address_family_ipv4: true,
  address_family_ipv6: false,
  csnp_interval: 10,
  hello_interval: 3,
  hello_multiplier: 10,
  psnp_interval: 2,
  metric: 100,
  passive: false,
  password_type: "md5",
  password_value: MASKED_SECRET,
};

const ETH1: OpenfabricInterfaceConfig = {
  name: "eth1",
  address_family_ipv4: true,
  address_family_ipv6: true,
  csnp_interval: null,
  hello_interval: null,
  hello_multiplier: null,
  psnp_interval: null,
  metric: null,
  passive: true,
  password_type: null,
  password_value: null,
};

const FAB: OpenfabricDomainConfig = {
  name: "FAB",
  fabric_tier: 2,
  log_adjacency_changes: true,
  purge_originator: false,
  set_overload_bit: false,
  lsp_gen_interval: 30,
  lsp_refresh_interval: null,
  max_lsp_lifetime: 1200,
  spf_interval: null,
  domain_password_type: "plaintext",
  domain_password_value: MASKED_SECRET,
  interfaces: [ETH0, ETH1],
};

const LONE: OpenfabricDomainConfig = {
  ...FAB,
  name: "LONE",
  domain_password_type: null,
  domain_password_value: null,
  interfaces: [{ ...ETH1, name: "eth2" }],
};

const CONFIGURED: OpenfabricConfig = { enabled: true, net: NET, domains: [FAB, LONE] };
const EMPTY: OpenfabricConfig = { enabled: false, net: null, domains: [] };

function domain(patch: Partial<OpenfabricDomainDraft> = {}, from: OpenfabricDomainConfig | null = FAB): OpenfabricDomainDraft {
  return { ...domainDraftFromConfig(from), ...patch };
}

function iface(
  patch: Partial<OpenfabricInterfaceDraft> = {},
  from: OpenfabricInterfaceConfig | null = ETH0,
): OpenfabricInterfaceDraft {
  return { ...interfaceDraftFromConfig(from), ...patch };
}

const names = (ops: BatchOperation[]) => ops.map((o) => o.op);

describe("drafts", () => {
  it("loads a stored password as the mask and none as blank", () => {
    assert.equal(domainDraftFromConfig(FAB).password, MASKED_SECRET);
    assert.equal(domainDraftFromConfig(FAB).passwordType, "plaintext");
    assert.equal(domainDraftFromConfig(LONE).password, "");
    assert.equal(interfaceDraftFromConfig(ETH0).password, MASKED_SECRET);
    assert.equal(interfaceDraftFromConfig(ETH1).passwordType, "");
  });

  it("emits nothing for an untouched domain or interface save", () => {
    assert.deepEqual(openfabricDomainOps(CONFIGURED, FAB, domain()), []);
    assert.deepEqual(openfabricInterfaceOps("FAB", ETH0, iface()), []);
    assert.deepEqual(openfabricInterfaceOps("FAB", ETH1, iface({}, ETH1)), []);
  });
});

describe("domain create", () => {
  const first = iface({ name: "eth3", ipv6: true }, null);

  it("sets the NET, the domain and its first interface in one batch on a new protocol", () => {
    const draft = domain(
      { name: " NEW ", net: ` ${NET} `, fabricTier: "3", purgeOriginator: true, passwordType: "md5", password: "s3cret",
        firstInterface: first },
      null,
    );
    assert.equal(openfabricDomainProblem(EMPTY, null, draft, CAPS), null);
    assert.deepEqual(openfabricDomainOps(EMPTY, null, draft), [
      { op: "set_net", value: NET },
      { op: "set_domain", value: "NEW" },
      { op: "set_domain_fabric_tier", value: "NEW,3" },
      { op: "set_domain_purge_originator", value: "NEW" },
      { op: "set_domain_password_md5", value: "NEW,s3cret" },
      { op: "set_domain_interface", value: "NEW,eth3" },
      { op: "set_domain_interface_address_family_ipv6", value: "NEW,eth3" },
    ]);
  });

  it("does not set the NET again on a configured protocol", () => {
    const draft = domain({ name: "NEW", firstInterface: iface({ name: "eth3", ipv4: true }, null) }, null);
    assert.deepEqual(names(openfabricDomainOps(CONFIGURED, null, draft)), [
      "set_domain",
      "set_domain_interface",
      "set_domain_interface_address_family_ipv4",
    ]);
  });

  it("needs a NET only when OpenFabric is not configured", () => {
    assert.equal(openfabricNeedsNet(EMPTY), true);
    assert.equal(openfabricNeedsNet(CONFIGURED), false);
    const draft = domain({ name: "NEW", firstInterface: first }, null);
    assert.deepEqual(openfabricDomainProblem(EMPTY, null, draft, CAPS), { problem: "netRequired", params: {} });
    assert.deepEqual(openfabricDomainProblem(EMPTY, null, { ...draft, net: "49.1" }, CAPS), { problem: "netInvalid", params: {} });
    assert.equal(openfabricDomainProblem(CONFIGURED, null, draft, CAPS), null);
  });

  it("rejects a blank, comma or configured (trimmed) name", () => {
    const base = { firstInterface: first };
    assert.deepEqual(openfabricDomainProblem(CONFIGURED, null, domain({ ...base, name: "  " }, null), CAPS), { problem: "nameRequired", params: {} });
    assert.deepEqual(openfabricDomainProblem(CONFIGURED, null, domain({ ...base, name: "a,b" }, null), CAPS), { problem: "nameComma", params: {} });
    assert.deepEqual(openfabricDomainProblem(CONFIGURED, null, domain({ ...base, name: " FAB " }, null), CAPS), { problem: "nameExists", params: {} });
  });

  it("requires the first interface and an address family on it", () => {
    const draft = domain({ name: "NEW" }, null);
    assert.deepEqual(openfabricDomainProblem(CONFIGURED, null, draft, CAPS), { problem: "interfaceRequired", params: {} });
    assert.deepEqual(
      openfabricDomainProblem(CONFIGURED, null, { ...draft, firstInterface: iface({ name: "eth3" }, null) }, CAPS),
      { problem: "addressFamilyRequired", params: {} },
    );
  });

  it("rejects the mask as a new password", () => {
    const draft = domain({ name: "NEW", passwordType: "md5", password: MASKED_SECRET, firstInterface: first }, null);
    assert.deepEqual(openfabricDomainProblem(CONFIGURED, null, draft, CAPS), { problem: "secretIsMask", params: {} });
  });
});

describe("domain edit", () => {
  it("sets changed leaves, deletes cleared ones and toggles flags", () => {
    const draft = domain({
      fabricTier: "",
      logAdjacencyChanges: false,
      setOverloadBit: true,
      lspGenInterval: " 045 ",
      lspRefreshInterval: "900",
      maxLspLifetime: "",
      spfInterval: "5",
    });
    assert.equal(openfabricDomainProblem(CONFIGURED, FAB, draft, CAPS), null);
    assert.deepEqual(openfabricDomainOps(CONFIGURED, FAB, draft), [
      { op: "delete_domain_fabric_tier", value: "FAB" },
      { op: "delete_domain_log_adjacency_changes", value: "FAB" },
      { op: "set_domain_set_overload_bit", value: "FAB" },
      { op: "set_domain_lsp_gen_interval", value: "FAB,45" },
      { op: "set_domain_lsp_refresh_interval", value: "FAB,900" },
      { op: "delete_domain_max_lsp_lifetime", value: "FAB" },
      { op: "set_domain_spf_interval", value: "FAB,5" },
    ]);
  });

  it("turns flags off with their deletes", () => {
    const on = { ...FAB, purge_originator: true, set_overload_bit: true };
    assert.deepEqual(
      openfabricDomainOps(CONFIGURED, on, domain({ purgeOriginator: false, setOverloadBit: false }, on)),
      [
        { op: "delete_domain_purge_originator", value: "FAB" },
        { op: "delete_domain_set_overload_bit", value: "FAB" },
      ],
    );
  });

  it("treats bad numeric text as a problem, never a delete", () => {
    for (const bad of ["64e", "1.5", "-1", "15"]) {
      assert.deepEqual(openfabricDomainProblem(CONFIGURED, FAB, domain({ fabricTier: bad }), CAPS), { problem: "fabricTierRange", params: { min: 0, max: 14 } });
    }
    assert.deepEqual(openfabricDomainProblem(CONFIGURED, FAB, domain({ maxLspLifetime: "359" }), CAPS), { problem: "maxLspLifetimeRange", params: { min: 360, max: 65535 } });
  });

  it("replaces the password on the same type, untrimmed, and keeps the mask", () => {
    assert.equal(openfabricDomainProblem(CONFIGURED, FAB, domain({ password: " new " }), CAPS), null);
    assert.deepEqual(openfabricDomainOps(CONFIGURED, FAB, domain({ password: " new " })), [
      { op: "set_domain_password_plaintext", value: "FAB, new " },
    ]);
    assert.deepEqual(openfabricDomainOps(CONFIGURED, FAB, domain({ password: MASKED_SECRET })), []);
  });

  it("switches the password type with a delete and a set in one batch", () => {
    const draft = domain({ passwordType: "md5", password: "a,b" });
    assert.equal(openfabricDomainProblem(CONFIGURED, FAB, draft, CAPS), null);
    assert.deepEqual(openfabricDomainOps(CONFIGURED, FAB, draft), [
      { op: "delete_domain_password", value: "FAB" },
      { op: "set_domain_password_md5", value: "FAB,a,b" },
    ]);
  });

  it("needs new text for a switched type and any text for a kept one", () => {
    assert.deepEqual(openfabricDomainProblem(CONFIGURED, FAB, domain({ passwordType: "md5" }), CAPS), { problem: "secretIsMask", params: {} });
    assert.deepEqual(openfabricDomainProblem(CONFIGURED, FAB, domain({ password: " " }), CAPS), { problem: "passwordRequired", params: {} });
  });

  it("blocks removing a stored domain password (FRR apply fails on 1.5)", () => {
    assert.deepEqual(openfabricDomainProblem(CONFIGURED, FAB, domain({ passwordType: "" }), CAPS), { problem: "domainPasswordRemove", params: {} });
    assert.equal(openfabricDomainProblem(CONFIGURED, LONE, domain({ passwordType: "" }, LONE), CAPS), null);
  });
});

describe("interface", () => {
  it("adds an interface with every leaf set", () => {
    const draft = iface(
      {
        name: "eth5",
        ipv4: true,
        ipv6: true,
        metric: "0",
        passive: true,
        csnpInterval: "20",
        helloInterval: "4",
        helloMultiplier: "5",
        psnpInterval: "0",
        passwordType: "plaintext",
        password: "pw",
      },
      null,
    );
    assert.equal(openfabricInterfaceProblem(null, draft, CAPS), null);
    assert.deepEqual(openfabricInterfaceOps("FAB", null, draft), [
      { op: "set_domain_interface", value: "FAB,eth5" },
      { op: "set_domain_interface_address_family_ipv4", value: "FAB,eth5" },
      { op: "set_domain_interface_address_family_ipv6", value: "FAB,eth5" },
      { op: "set_domain_interface_metric", value: "FAB,eth5,0" },
      { op: "set_domain_interface_passive", value: "FAB,eth5" },
      { op: "set_domain_interface_csnp_interval", value: "FAB,eth5,20" },
      { op: "set_domain_interface_hello_interval", value: "FAB,eth5,4" },
      { op: "set_domain_interface_hello_multiplier", value: "FAB,eth5,5" },
      { op: "set_domain_interface_psnp_interval", value: "FAB,eth5,0" },
      { op: "set_domain_interface_password_plaintext", value: "FAB,eth5,pw" },
    ]);
  });

  it("diffs an edit: address families, cleared leaves, passive and password removal", () => {
    const draft = iface({
      ipv4: false,
      ipv6: true,
      metric: "",
      csnpInterval: "",
      helloInterval: "",
      helloMultiplier: "",
      psnpInterval: "",
      passive: true,
      passwordType: "",
    });
    assert.equal(openfabricInterfaceProblem(ETH0, draft, CAPS), null);
    assert.deepEqual(openfabricInterfaceOps("FAB", ETH0, draft), [
      { op: "delete_domain_interface_address_family_ipv4", value: "FAB,eth0" },
      { op: "set_domain_interface_address_family_ipv6", value: "FAB,eth0" },
      { op: "delete_domain_interface_metric", value: "FAB,eth0" },
      { op: "set_domain_interface_passive", value: "FAB,eth0" },
      { op: "delete_domain_interface_csnp_interval", value: "FAB,eth0" },
      { op: "delete_domain_interface_hello_interval", value: "FAB,eth0" },
      { op: "delete_domain_interface_hello_multiplier", value: "FAB,eth0" },
      { op: "delete_domain_interface_psnp_interval", value: "FAB,eth0" },
      { op: "delete_domain_interface_password", value: "FAB,eth0" },
    ]);
  });

  it("turns passive off and switches the password type in one batch", () => {
    const draft = iface({ passive: false, passwordType: "md5", password: "k" }, ETH1);
    assert.deepEqual(openfabricInterfaceOps("FAB", ETH1, draft), [
      { op: "delete_domain_interface_passive", value: "FAB,eth1" },
      { op: "set_domain_interface_password_md5", value: "FAB,eth1,k" },
    ]);
    const switched = iface({ passwordType: "plaintext", password: "p" });
    assert.deepEqual(openfabricInterfaceOps("FAB", ETH0, switched), [
      { op: "delete_domain_interface_password", value: "FAB,eth0" },
      { op: "set_domain_interface_password_plaintext", value: "FAB,eth0,p" },
    ]);
  });

  it("blocks removing the last address family", () => {
    assert.deepEqual(openfabricInterfaceProblem(ETH0, iface({ ipv4: false }), CAPS), { problem: "addressFamilyRequired", params: {} });
  });

  it("rejects bad numeric text and the mask on a new or switched type", () => {
    assert.deepEqual(openfabricInterfaceProblem(ETH0, iface({ helloMultiplier: "1" }), CAPS), { problem: "helloMultiplierRange", params: { min: 2, max: 100 } });
    assert.deepEqual(openfabricInterfaceProblem(ETH0, iface({ metric: "1e3" }), CAPS), { problem: "metricRange", params: { min: 0, max: 16777215 } });
    assert.deepEqual(openfabricInterfaceProblem(ETH0, iface({ passwordType: "plaintext" }), CAPS), { problem: "secretIsMask", params: {} });
    assert.deepEqual(
      openfabricInterfaceProblem(ETH1, iface({ passwordType: "md5", password: MASKED_SECRET }, ETH1), CAPS),
      { problem: "secretIsMask", params: {} },
    );
    // Typed around the loaded mask of the stored type (#1877).
    for (const typed of ["***new", "new***"]) {
      assert.deepEqual(openfabricInterfaceProblem(ETH0, iface({ password: typed }), CAPS), { problem: "secretContainsMask", params: {} }, typed);
      assert.deepEqual(openfabricDomainProblem(CONFIGURED, FAB, domain({ password: typed }), CAPS), { problem: "secretContainsMask", params: {} }, typed);
      // The field still shows the mask after a type switch.
      const switched = { passwordType: "plaintext", password: typed };
      assert.deepEqual(openfabricInterfaceProblem(ETH0, iface(switched), CAPS), { problem: "secretContainsMask", params: {} }, typed);
    }
    assert.deepEqual(openfabricInterfaceProblem(null, iface({ name: " " }, null), CAPS), { problem: "interfaceRequired", params: {} });
  });
});

describe("net, deletes and remove", () => {
  it("replaces the NET and posts nothing when unchanged", () => {
    assert.deepEqual(openfabricNetOps(CONFIGURED, ` ${NET2} `), [{ op: "set_net", value: NET2 }]);
    assert.deepEqual(openfabricNetOps(CONFIGURED, ` ${NET} `), []);
  });

  it("does not clear the NET of a configured protocol", () => {
    assert.deepEqual(openfabricNetProblem(" ", CAPS), { problem: "netRequired", params: {} });
    assert.deepEqual(openfabricNetProblem("49.0001.00", CAPS), { problem: "netInvalid", params: {} });
    assert.equal(openfabricNetProblem(NET2, CAPS), null);
    assert.equal(isNet(`${NET}x`, CAPS), false);
  });

  it("deletes a domain or an interface unless it is the last one", () => {
    assert.deepEqual(openfabricDeleteDomainOps("FAB"), [{ op: "delete_domain", value: "FAB" }]);
    assert.deepEqual(openfabricDeleteInterfaceOps("FAB", "eth0"), [
      { op: "delete_domain_interface", value: "FAB,eth0" },
    ]);
    assert.equal(openfabricDeleteDomainProblem(CONFIGURED), null);
    assert.equal(openfabricDeleteDomainProblem({ ...CONFIGURED, domains: [FAB] }), "lastDomain");
    assert.equal(openfabricDeleteInterfaceProblem(FAB), null);
    assert.equal(openfabricDeleteInterfaceProblem(LONE), "lastInterface");
  });

  it("removes the whole protocol with one valueless op", () => {
    assert.deepEqual(openfabricRemoveOps(), [{ op: "delete_openfabric" }]);
  });
});

describe("service", () => {
  type Call = { endpoint: string; body: unknown };
  let calls: Call[] = [];
  let reply: { success: boolean; error?: string } = { success: true };
  const originalPost = apiClient.post.bind(apiClient);

  beforeEach(() => {
    calls = [];
    reply = { success: true };
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      calls.push({ endpoint, body });
      return reply;
    }) as typeof apiClient.post;
  });

  afterEach(() => {
    apiClient.post = originalPost;
  });

  it("posts nothing for an empty diff", async () => {
    assert.deepEqual(await openfabricService.saveDomain(CONFIGURED, FAB, domain()), { success: true });
    assert.deepEqual(await openfabricService.saveInterface("FAB", ETH0, iface()), { success: true });
    assert.deepEqual(await openfabricService.updateNet(CONFIGURED, NET), { success: true });
    assert.equal(calls.length, 0);
  });

  it("trims numbers, keeps the mask and sends a padded password as typed", async () => {
    const service = Object.create(openfabricService) as typeof openfabricService;
    const sent: BatchOperation[][] = [];
    service.batchConfigure = async (operations: BatchOperation[]) => {
      sent.push(operations);
      return { success: true };
    };
    await service.saveInterface("FAB", ETH0, iface({ metric: " 7 ", password: MASKED_SECRET }));
    await service.saveInterface("FAB", ETH1, iface({ passwordType: "md5", password: "  k y  " }, ETH1));
    await service.saveDomain(CONFIGURED, FAB, domain({ spfInterval: " 9 ", password: MASKED_SECRET }));
    await service.deleteDomain("LONE");
    await service.deleteInterface("FAB", "eth1");
    await service.removeOpenfabric();
    assert.deepEqual(sent, [
      [{ op: "set_domain_interface_metric", value: "FAB,eth0,7" }],
      [{ op: "set_domain_interface_password_md5", value: "FAB,eth1,  k y  " }],
      [{ op: "set_domain_spf_interval", value: "FAB,9" }],
      [{ op: "delete_domain", value: "LONE" }],
      [{ op: "delete_domain_interface", value: "FAB,eth1" }],
      [{ op: "delete_openfabric" }],
    ]);
  });

  it("posts one batch to the batch route", async () => {
    await openfabricService.updateNet(CONFIGURED, NET2);
    assert.deepEqual(calls, [
      { endpoint: "/vyos/openfabric/batch", body: { operations: [{ op: "set_net", value: NET2 }] } },
    ]);
  });

  it("rejects with the device error of a refused batch, or an empty message", async () => {
    reply = { success: false, error: "Commit failed" };
    await assert.rejects(openfabricService.removeOpenfabric(), { message: "Commit failed" });
    reply = { success: false };
    await assert.rejects(openfabricService.removeOpenfabric(), { message: "" });
  });
});

describe("shared range check", () => {
  const multiplier = (helloMultiplier: string) => openfabricInterfaceProblem(ETH0, iface({ helloMultiplier }), CAPS);
  const metric = (value: string) => openfabricInterfaceProblem(ETH0, iface({ metric: value }), CAPS);
  const tier = (fabricTier: string) => openfabricDomainProblem(CONFIGURED, FAB, domain({ fabricTier }), CAPS);

  it("takes a blank and both edges of the served range", () => {
    for (const ok of ["", "  ", "2", "100", " 50 ", "002", "0100", "00000000005"]) assert.equal(multiplier(ok), null, ok);
    for (const ok of ["", "0", "16777215"]) assert.equal(metric(ok), null, ok);
    for (const ok of ["", "0", "14", "014", "000"]) assert.equal(tier(ok), null, ok);
    assert.equal(metric("016777215"), null);
  });

  it("emits nothing for a number that differs from the stored one only by leading zeros", () => {
    const padded = iface({ metric: "0100", csnpInterval: " 010 ", helloInterval: "03", helloMultiplier: "00000000010", psnpInterval: "002" });
    assert.equal(openfabricInterfaceProblem(ETH0, padded, CAPS), null);
    assert.deepEqual(openfabricInterfaceOps("FAB", ETH0, padded), []);
    const fab = domain({ fabricTier: "02", lspGenInterval: "030", maxLspLifetime: " 01200 " });
    assert.equal(openfabricDomainProblem(CONFIGURED, FAB, fab, CAPS), null);
    assert.deepEqual(openfabricDomainOps(CONFIGURED, FAB, fab), []);
    // A stored zero is a value, so `00` is no change and no delete.
    assert.deepEqual(openfabricInterfaceOps("FAB", { ...ETH0, metric: 0 }, iface({ metric: "00" })), []);
  });

  it("sends a padded number without its zeros", () => {
    assert.deepEqual(
      openfabricInterfaceOps("FAB", ETH0, iface({ metric: "007", csnpInterval: "00000000020", psnpInterval: "000" })),
      [
        { op: "set_domain_interface_metric", value: "FAB,eth0,7" },
        { op: "set_domain_interface_csnp_interval", value: "FAB,eth0,20" },
        { op: "set_domain_interface_psnp_interval", value: "FAB,eth0,0" },
      ],
    );
    assert.deepEqual(openfabricDomainOps(CONFIGURED, FAB, domain({ fabricTier: "003", spfInterval: "09" })), [
      { op: "set_domain_fabric_tier", value: "FAB,3" },
      { op: "set_domain_spf_interval", value: "FAB,9" },
    ]);
  });

  it("sends a name and a password with a leading zero as typed", () => {
    const draft = domain(
      { name: "007", passwordType: "md5", password: "007", firstInterface: iface({ name: "eth3", ipv4: true, passwordType: "plaintext", password: "0042" }, null) },
      null,
    );
    assert.equal(openfabricDomainProblem({ ...CONFIGURED, domains: [{ ...FAB, name: "7" }] }, null, draft, CAPS), null);
    assert.deepEqual(openfabricDomainProblem({ ...CONFIGURED, domains: [{ ...FAB, name: "007" }] }, null, draft, CAPS), { problem: "nameExists", params: {} });
    const ops = openfabricDomainOps(CONFIGURED, null, draft);
    assert.deepEqual(ops.filter((o) => /^set_domain$|password/.test(o.op)), [
      { op: "set_domain", value: "007" },
      { op: "set_domain_password_md5", value: "007,007" },
      { op: "set_domain_interface_password_plaintext", value: "007,eth3,0042" },
    ]);
  });

  it("refuses a value outside the range or not a plain whole number", () => {
    for (const bad of ["1", "101", "+5", "-5", "1e3", "5.5", "0101", "001", "000000000101", "12345678901", "012345678901"]) {
      assert.deepEqual(multiplier(bad), { problem: "helloMultiplierRange", params: { min: 2, max: 100 } }, bad);
    }
    assert.deepEqual(metric("16777216"), { problem: "metricRange", params: { min: 0, max: 16777215 } });
    assert.deepEqual(metric("016777216"), { problem: "metricRange", params: { min: 0, max: 16777215 } });
    for (const bad of ["15", "015", "-1", "1e1", "1.5"]) {
      assert.deepEqual(tier(bad), { problem: "fabricTierRange", params: { min: 0, max: 14 } }, bad);
    }
  });
});
