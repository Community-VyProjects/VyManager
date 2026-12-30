import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ddnsProblem, dhcpServerService, type DHCPBatchRequest, type DHCPDdnsConfig, type DHCPServerRanges, type DdnsForm } from "@/lib/api/dhcp-server";
import { caughtMessage } from "@/lib/api-error";
import { ddnsValueProblem } from "./dhcp-ddns";
import { messageCatalog } from "@/lib/test-messages";

/** As the backend serves them on 1.4. */
const RANGES_1_4: DHCPServerRanges = {
  lease: { min: 0, max: 4294967295 },
  client_prefix_length: { min: 0, max: 32 },
};
/** 1.5 adds the bounds of its own leaves. */
const RANGES = {
  ...RANGES_1_4,
  subnet_id: { min: 1, max: 4294967294 },
  ddns_ttl_percent: { min: 1, max: 100 },
  ddns_dns_server_id: { min: 1, max: 999999 },
  ddns_dns_server_port: { min: 1, max: 65535 },
} satisfies DHCPServerRanges;

const base = (): DHCPDdnsConfig => ({
  present: true,
  tsig_keys: [{ name: "K1", algorithm: "sha256", secret: "***" }],
  forward_domains: [],
  reverse_domains: [],
});

/** What the modal submits untouched: secrets load blank. */
const form = (): DdnsForm => ({ ...base(), tsig_keys: base().tsig_keys.map((key) => ({ ...key, secret: "", loaded_name: key.name })) });

const problemKey = (original: DHCPDdnsConfig, updated: DdnsForm, ranges: DHCPServerRanges = RANGES) => ddnsProblem(original, updated, ranges)?.problem ?? null;

describe("ddnsProblem", () => {
  it("keeps a configured key with a blank secret", () => {
    const next = { ...form(), tsig_keys: [{ name: "K1", algorithm: "sha256", secret: "", loaded_name: "K1" }] };
    assert.equal(problemKey(base(), next), null);
  });

  it("needs a secret and an algorithm on a new key", () => {
    const noSecret = { ...form(), tsig_keys: [...form().tsig_keys, { name: "K2", algorithm: "sha1", secret: "", loaded_name: null }] };
    const noAlgo = { ...form(), tsig_keys: [...form().tsig_keys, { name: "K2", algorithm: "", secret: "c2Vj", loaded_name: null }] };
    assert.equal(problemKey(base(), noSecret), "tsigKeyIncomplete");
    assert.equal(problemKey(base(), noAlgo), "tsigKeyIncomplete");
    const blank = { ...form(), tsig_keys: [...form().tsig_keys, { name: "K2", algorithm: "sha1", secret: "  ", loaded_name: null }] };
    assert.equal(problemKey(base(), blank), "tsigKeyIncomplete");
  });

  it("keeps a blank secret only for the key the row was loaded from", () => {
    const stored = { ...base(), tsig_keys: [...base().tsig_keys, { name: "K2", algorithm: "sha1", secret: "***" }] };
    const row = (loaded_name: string | null) =>
      ({ ...form(), tsig_keys: [{ name: "K2", algorithm: "sha256", secret: "", loaded_name }] });
    assert.equal(problemKey(stored, row("K2")), null);
    // K1 renamed to the removed K2 would keep the secret of K2.
    assert.equal(problemKey(stored, row("K1")), "tsigKeyIncomplete");
    assert.equal(problemKey(stored, row(null)), "tsigKeyIncomplete");
  });

  it("refuses the mask typed as a secret, naming its key", () => {
    for (const secret of ["***", " *** "]) {
      const fresh = { ...form(), tsig_keys: [...form().tsig_keys, { name: "K2", algorithm: "sha1", secret, loaded_name: null }] };
      assert.deepEqual(ddnsProblem(base(), fresh, RANGES), { problem: "secretIsMask", params: { name: "K2" } });
      const stored = { ...form(), tsig_keys: [{ name: "K1", algorithm: "sha256", secret, loaded_name: "K1" }] };
      assert.deepEqual(ddnsProblem(base(), stored, RANGES), { problem: "secretIsMask", params: { name: "K1" } });
      const nameless = { ...form(), tsig_keys: [{ name: "", algorithm: "", secret, loaded_name: null }] };
      assert.equal(problemKey(base(), nameless), "missingName");
    }
  });

  it("rejects a domain whose key is removed", () => {
    const next = {
      ...form(),
      tsig_keys: [],
      forward_domains: [{ name: "example.com", key_name: "K1", dns_servers: [] }],
    };
    assert.equal(problemKey(base(), next), "unknownKey");
  });

  it("rejects duplicate key names, domain names and DNS server ids", () => {
    const keys = { ...form(), tsig_keys: [...form().tsig_keys, { name: "K1 ", algorithm: "sha1", secret: "c2Vj", loaded_name: "K1" }] };
    const domains = {
      ...form(),
      forward_domains: [
        { name: "example.com", dns_servers: [] },
        { name: "example.com ", dns_servers: [] },
      ],
    };
    const servers = {
      ...form(),
      forward_domains: [
        {
          name: "example.com",
          dns_servers: [
            { id: "2", address: "192.0.2.1" },
            { id: "2", address: "192.0.2.2" },
          ],
        },
      ],
    };
    assert.equal(problemKey(base(), keys), "duplicateName");
    assert.equal(problemKey(base(), domains), "duplicateName");
    assert.equal(problemKey(base(), servers), "duplicateName");
  });

  it("rejects a cleared name instead of dropping the entry", () => {
    const key = { ...form(), tsig_keys: [{ name: " ", algorithm: "sha256", secret: "", loaded_name: null }] };
    const domain = { ...form(), forward_domains: [{ name: "", key_name: "K1", dns_servers: [] }] };
    const server = {
      ...form(),
      forward_domains: [{ name: "example.com", dns_servers: [{ id: "", address: "192.0.2.1" }] }],
    };
    assert.equal(problemKey(base(), key), "missingName");
    assert.equal(problemKey(base(), domain), "missingName");
    assert.equal(problemKey(base(), server), "missingName");
  });

  it("needs an address on each DNS server", () => {
    const next = {
      ...form(),
      reverse_domains: [{ name: "2.0.192.in-addr.arpa", dns_servers: [{ id: "1", port: "53" }] }],
    };
    assert.equal(problemKey(base(), next), "dnsServerAddress");
  });
});

describe("ddns numeric fields", () => {
  const withServer = (server: { id: string; port?: string }): DdnsForm => ({
    ...form(),
    forward_domains: [{ name: "example.com", dns_servers: [{ address: "192.0.2.1", ...server }] }],
  });

  it("refuses text that is not a whole number in the lab range, and names the bounds", () => {
    for (const bad of ["12abc", "64e", "1e3", "2.5", "-1", "0"]) {
      assert.deepEqual(ddnsProblem(base(), { ...form(), ttl_percent: bad }, RANGES), { problem: "ttlPercentRange", params: { min: 1, max: 100 } }, bad);
      assert.deepEqual(ddnsProblem(base(), withServer({ id: bad }), RANGES), {
        problem: "dnsServerIdRange", params: { min: 1, max: 999999, name: "example.com" },
      }, bad);
      assert.deepEqual(ddnsProblem(base(), withServer({ id: "1", port: bad }), RANGES), {
        problem: "dnsServerPortRange", params: { min: 1, max: 65535, name: "example.com" },
      }, bad);
    }
    // Only a domain with several servers names the one that is wrong.
    const second = (server: { id: string; port?: string }): DdnsForm => ({
      ...form(),
      forward_domains: [{ name: "example.com", dns_servers: [{ id: "1", address: "192.0.2.1" }, { address: "192.0.2.2", ...server }] }],
    });
    assert.deepEqual(ddnsProblem(base(), second({ id: "2", port: "64e" }), RANGES), {
      problem: "dnsServerPortRange", params: { min: 1, max: 65535, name: "example.com", server: "2" },
    });
    assert.deepEqual(ddnsProblem(base(), second({ id: "64e" }), RANGES), {
      problem: "dnsServerIdRange", params: { min: 1, max: 999999, name: "example.com", server: "64e" },
    });
    assert.equal(problemKey(base(), { ...form(), ttl_percent: "101" }), "ttlPercentRange");
    assert.equal(problemKey(base(), withServer({ id: "1000000" })), "dnsServerIdRange");
    assert.equal(problemKey(base(), withServer({ id: "1", port: "65536" })), "dnsServerPortRange");
    for (const ttl_percent of ["", "1", "100"]) assert.equal(problemKey(base(), { ...form(), ttl_percent }), null);
    assert.equal(problemKey(base(), withServer({ id: "999999", port: "65535" })), null);
  });

  it("follows the served bounds", () => {
    const served = { ...RANGES, ddns_ttl_percent: { min: 1, max: 50 }, ddns_dns_server_id: { min: 5, max: 9 } };
    assert.equal(problemKey(base(), { ...form(), ttl_percent: "51" }), null);
    assert.equal(problemKey(base(), { ...form(), ttl_percent: "51" }, served), "ttlPercentRange");
    assert.equal(problemKey(base(), withServer({ id: "4" }), served), "dnsServerIdRange");
  });

  it("shows the server and the TTL range in the dialog, not in the label", () => {
    const modal = readFileSync("src/components/service/dhcp-server/DHCPDdnsModal.tsx", "utf8");
    assert.match(modal, /params\.server === undefined \? error : tc\("rowError", \{ name: `\$\{t\("ddns\.dnsServerId"\)\} \$\{params\.server\}`, error \}\)/);
    const ttl = /<NumberField\b(?:(?!\/>)[\s\S])*?id="ddns-ttl-percent"(?:(?!\/>)[\s\S])*\/>/.exec(modal)?.[0] ?? "";
    assert.match(ttl, /range=\{capabilities\.ranges\.ddns_ttl_percent\}/);
    assert.doesNotMatch(ttl, /placeholder/);
    for (const locale of ["en", "zh-CN"]) {
      const { catalog } = messageCatalog(locale, "dhcpServer") as { catalog: { labels: Record<string, string> } };
      assert.doesNotMatch(catalog.labels["ttl-percent"], /\d/, locale);
    }
  });

  it("sends the number without padding, keeps a stored padded one and deletes only a cleared one", async () => {
    const sent: DHCPBatchRequest[] = [];
    const service = Object.create(dhcpServerService) as typeof dhcpServerService;
    service.batchConfigure = async (request: DHCPBatchRequest) => {
      sent.push(request);
      return { success: true };
    };
    const save = (original: DHCPDdnsConfig, next: DdnsForm) =>
      service.saveDdns(original, next, false, true, RANGES, ({ problem }) => problem);
    const stored = { ...base(), ttl_percent: "010", forward_domains: withServer({ id: "1", port: "053" }).forward_domains };
    await save(stored, { ...withServer({ id: "1", port: "53" }), ttl_percent: "10" });
    assert.deepEqual(sent, []);
    await save(stored, { ...withServer({ id: "1", port: "054" }), ttl_percent: "" });
    assert.deepEqual(sent[0].operations, [
      { op: "delete_ddns_scalar", value: "ttl-percent" },
      { op: "set_ddns_domain_dns_server_port", value: "forward-domain|example.com|1|54" },
    ]);
    await assert.rejects(save(stored, { ...form(), ttl_percent: "64e" }));
    assert.equal(sent.length, 1);
  });
});

describe("ddns DNS server ids", () => {
  const servers = (...ids: string[]) => ({
    forward_domains: [{ name: "example.com", dns_servers: ids.map((id) => ({ id, address: "192.0.2.1", port: "" })) }],
  });

  it("reads `01` as server `1`: a duplicate beside it, sent as its number when new, named as stored when loaded", async () => {
    assert.equal(problemKey(base(), { ...form(), ...servers("1", "01") }), "duplicateName");
    const sent: DHCPBatchRequest[] = [];
    const service = Object.create(dhcpServerService) as typeof dhcpServerService;
    service.batchConfigure = async (request: DHCPBatchRequest) => {
      sent.push(request);
      return { success: true };
    };
    const save = (original: DHCPDdnsConfig, next: DdnsForm) => service.saveDdns(original, next, false, true, RANGES, ({ problem }) => problem);
    const stored = { ...base(), ...servers("01") };
    await save(stored, { ...form(), ...servers("1") });
    assert.deepEqual(sent, []);
    await save(stored, { ...form(), ...servers("002") });
    assert.deepEqual(sent[0].operations, [
      { op: "delete_ddns_domain_dns_server", value: "forward-domain|example.com|01" },
      { op: "set_ddns_domain_dns_server_address", value: "forward-domain|example.com|2|192.0.2.1" },
    ]);
  });
});

describe("saveDdns", () => {
  it("sends no Kea leaf on 1.4, which serves no bounds for them", async () => {
    const sent: DHCPBatchRequest[] = [];
    const service = Object.create(dhcpServerService) as typeof dhcpServerService;
    service.batchConfigure = async (request: DHCPBatchRequest) => {
      sent.push(request);
      return { success: true };
    };
    const next: DdnsForm = {
      ...form(),
      ttl_percent: "64e",
      forward_domains: [{ name: "example.com", key_name: "", dns_servers: [{ id: "64e", address: "192.0.2.1", port: "64e" }] }],
    };
    await service.saveDdns({ ...base(), present: false }, next, true, false, RANGES_1_4, ({ problem }) => problem);
    assert.deepEqual(sent.map((request) => request.operations), [[{ op: "set_dynamic_dns_update" }]]);
  });

  it("asks for a value when dynamic DNS is turned on with none, on 1.5", async () => {
    const service = Object.create(dhcpServerService) as typeof dhcpServerService;
    let sent = 0;
    service.batchConfigure = async () => ({ success: Boolean(++sent) });
    const off = { ...base(), present: false, tsig_keys: [] };
    const blank: DdnsForm = { ...off, present: true, tsig_keys: [] };
    const save = (original: DHCPDdnsConfig, next: DdnsForm) => service.saveDdns(original, next, false, true, RANGES, ({ problem }) => problem);
    await assert.rejects(save(off, blank), { message: "nothingSet" });
    await save({ ...off, present: true }, blank);
    await save(off, { ...blank, present: false });
    assert.equal(sent, 0);
    await save(off, { ...blank, send_updates: "enable" });
    assert.equal(sent, 1);
  });

  it("emits the trimmed names it validated", async () => {
    let sent: DHCPBatchRequest | undefined;
    const service = Object.create(dhcpServerService) as typeof dhcpServerService;
    service.batchConfigure = async (request: DHCPBatchRequest) => {
      sent = request;
      return { success: true };
    };
    const next: DdnsForm = {
      ...form(),
      tsig_keys: [
        { name: "K1 ", algorithm: "sha256", secret: "   ", loaded_name: "K1" },
        { name: "K2", algorithm: "sha1", secret: " c2Vj ", loaded_name: null },
      ],
      forward_domains: [
        { name: " example.com", key_name: "K1", dns_servers: [{ id: "1 ", address: " 192.0.2.1", port: "" }] },
      ],
    };
    await service.saveDdns(base(), next, false, true, RANGES, ({ problem }) => `shown ${problem}`);
    assert.deepEqual(sent?.operations, [
      { op: "set_ddns_tsig_key", value: "K2" },
      { op: "set_ddns_tsig_key_algorithm", value: "K2|sha1" },
      { op: "set_ddns_tsig_key_secret", value: "K2|c2Vj" },
      { op: "set_ddns_domain", value: "forward-domain|example.com" },
      { op: "set_ddns_domain_key_name", value: "forward-domain|example.com|K1" },
      { op: "set_ddns_domain_dns_server_address", value: "forward-domain|example.com|1|192.0.2.1" },
    ]);
  });

  it("deletes a removed DNS server row", async () => {
    let sent: DHCPBatchRequest | undefined;
    const service = Object.create(dhcpServerService) as typeof dhcpServerService;
    service.batchConfigure = async (request: DHCPBatchRequest) => {
      sent = request;
      return { success: true };
    };
    const original: DHCPDdnsConfig = {
      ...base(),
      forward_domains: [
        {
          name: "example.com",
          key_name: "K1",
          dns_servers: [
            { id: "1", address: "192.0.2.1", port: "" },
            { id: "2", address: "192.0.2.2", port: "53" },
          ],
        },
      ],
    };
    const next: DdnsForm = {
      ...original,
      tsig_keys: form().tsig_keys,
      forward_domains: [
        { name: "example.com", key_name: "K1", dns_servers: [{ id: "1", address: "192.0.2.1", port: "" }] },
      ],
    };
    await service.saveDdns(original, next, false, true, RANGES, ({ problem }) => `shown ${problem}`);
    assert.deepEqual(sent?.operations, [
      { op: "delete_ddns_domain_dns_server", value: "forward-domain|example.com|2" },
    ]);
  });

  it("throws the caller's text for a save check problem and sends nothing", async () => {
    let sent = false;
    const service = Object.create(dhcpServerService) as typeof dhcpServerService;
    service.batchConfigure = async () => {
      sent = true;
      return { success: true };
    };
    const next: DdnsForm = { ...form(), tsig_keys: [{ name: "K2", algorithm: "", secret: "c2Vj", loaded_name: null }] };
    await assert.rejects(
      service.saveDdns(base(), next, false, true, RANGES, ({ problem }) => `shown ${problem}`),
      (err: unknown) => caughtMessage(err, "fallback") === "shown tsigKeyIncomplete",
    );
    assert.equal(sent, false);
  });
});

describe("ddnsValueProblem", () => {
  const key = (name: string, secret: string) => ({ ...form(), tsig_keys: [{ name, algorithm: "sha256", secret, loaded_name: null }] });
  const domain = (name: string, address = "192.0.2.1") => [{ name, key_name: "", dns_servers: [{ id: "1", address, port: "" }] }];

  it("takes what the lab leaves take", () => {
    assert.equal(ddnsValueProblem(form()), null);
    assert.equal(ddnsValueProblem(key("my_key-1", " c2VjcmV0MQ== ")), null);
    assert.equal(ddnsValueProblem({ ...form(), forward_domains: domain("lan.example"), reverse_domains: domain("2.0.192.in-addr.arpa", "2001:db8::1") }), null);
    assert.equal(ddnsValueProblem({ ...form(), generated_prefix: "host", hostname_char_set: "[^A-Za-z0-9.-]" }), null);
    assert.equal(ddnsValueProblem({ ...key("my key", "x"), present: false }), null);
  });

  it("names the field of a refused value, and never shows a secret", () => {
    const refused = (label: string, value: string) => ({ problem: "catalog.valueInvalid", params: { value }, label });
    assert.deepEqual(ddnsValueProblem(key("my key", "")), refused("ddns.tsigKeyName", "my key"));
    for (const secret of ["not base64!", "c2Vj=", "abcde"]) {
      assert.deepEqual(ddnsValueProblem(key("K2", secret)), { problem: "ddns.errors.secretInvalid", params: { name: "K2" } });
    }
    assert.equal(ddnsValueProblem(key("K2", "***")), null);
    assert.equal(ddnsValueProblem(key(" ", "not base64!")), null);
    assert.equal(problemKey(base(), key(" ", "not base64!")), "missingName");
    assert.deepEqual(ddnsValueProblem({ ...form(), forward_domains: domain("bad name") }), refused("ddns.forwardDomains", "bad name"));
    assert.deepEqual(ddnsValueProblem({ ...form(), reverse_domains: domain("bad name") }), refused("ddns.reverseDomains", "bad name"));
    assert.deepEqual(ddnsValueProblem({ ...form(), forward_domains: domain("a.b", "ns1.lan") }), refused("ddns.dnsServerAddress", "ns1.lan"));
    assert.deepEqual(ddnsValueProblem({ ...form(), qualifying_suffix: "a b" }), { problem: "catalog.valueInvalid", params: { value: "a b" }, token: "qualifying-suffix" });
    assert.deepEqual(ddnsValueProblem({ ...form(), hostname_char_set: "'" }), { problem: "catalog.valueInvalid", params: { value: "'" }, token: "hostname-char-set" });
  });

  it("runs before the save", () => {
    const modal = readFileSync("src/components/service/dhcp-server/DHCPDdnsModal.tsx", "utf8");
    const check = modal.indexOf("ddnsValueProblem(form)");
    assert.ok(check > 0 && check < modal.indexOf(".saveDdns("));
  });
});
