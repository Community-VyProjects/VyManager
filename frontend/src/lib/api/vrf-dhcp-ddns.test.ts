import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { DdnsForm, DHCPDdnsConfig, DHCPServerRanges } from "./dhcp-server";
import { vrfService, type VrfBatchOperation } from "./vrf";

const RANGES: DHCPServerRanges = {
  lease: { min: 0, max: 4294967295 },
  client_prefix_length: { min: 0, max: 32 },
  ddns_ttl_percent: { min: 1, max: 100 },
  ddns_dns_server_id: { min: 1, max: 999999 },
  ddns_dns_server_port: { min: 1, max: 65535 },
};

const OFF: DHCPDdnsConfig = { present: false, tsig_keys: [], forward_domains: [], reverse_domains: [] };
const STORED: DHCPDdnsConfig = {
  present: true,
  send_updates: "enable",
  ttl_percent: "50",
  tsig_keys: [{ name: "K1", algorithm: "sha256", secret: "***" }, { name: "K2", algorithm: "sha1", secret: "***" }],
  forward_domains: [
    { name: "example.com", key_name: "K1", dns_servers: [{ id: "1", address: "192.0.2.53", port: "53" }, { id: "2", address: "192.0.2.54" }] },
  ],
  reverse_domains: [{ name: "2.0.192.in-addr.arpa", dns_servers: [] }],
};

const form = (config: DHCPDdnsConfig): DdnsForm => ({
  ...config,
  tsig_keys: config.tsig_keys.map((key) => ({ ...key, secret: "", loaded_name: key.name })),
});

/** The batches one save sends, and whether each ran inside the screen's busy tracker. */
async function save(original: DHCPDdnsConfig, updated: DdnsForm): Promise<{ sent: VrfBatchOperation[][]; tracked: number }> {
  const sent: VrfBatchOperation[][] = [];
  let tracked = 0;
  const service = Object.create(vrfService) as typeof vrfService;
  service.batchConfigure = async (operations) => {
    sent.push(operations);
    return { success: true };
  };
  await service
    .dhcpDdns("blue", (commit) => {
      tracked += 1;
      return commit();
    })
    .saveDdns(original, updated, false, true, RANGES, ({ problem }) => problem);
  return { sent, tracked };
}

describe("the dynamic DNS save of a VRF", () => {
  it("creates keys and domains below the VRF in one tracked batch", async () => {
    const { sent, tracked } = await save(OFF, {
      ...OFF,
      present: true,
      hostname_char_set: "[,|]",
      tsig_keys: [{ name: "K1", algorithm: "sha256", secret: "c2VjcmV0", loaded_name: null }],
      forward_domains: [{ name: "example.com", key_name: "K1", dns_servers: [{ id: "1", address: "192.0.2.53", port: "53" }] }],
    });
    assert.equal(tracked, 1);
    assert.deepEqual(sent, [[
      { op: "set_vrf_dhcp_ddns_scalar", value: "blue,hostname-char-set,[,|]" },
      { op: "set_vrf_dhcp_ddns_tsig_key", value: "blue,K1" },
      { op: "set_vrf_dhcp_ddns_tsig_key_algorithm", value: "blue,K1,sha256" },
      { op: "set_vrf_dhcp_ddns_tsig_key_secret", value: "blue,K1,c2VjcmV0" },
      { op: "set_vrf_dhcp_ddns_domain", value: "blue,forward-domain,example.com" },
      { op: "set_vrf_dhcp_ddns_domain_key_name", value: "blue,forward-domain,example.com,K1" },
      { op: "set_vrf_dhcp_ddns_domain_dns_server_address", value: "blue,forward-domain,example.com,1,192.0.2.53" },
      { op: "set_vrf_dhcp_ddns_domain_dns_server_port", value: "blue,forward-domain,example.com,1,53" },
    ]]);
  });

  it("deletes what was removed and leaves an unshown secret alone", async () => {
    const { sent } = await save(STORED, {
      ...form(STORED),
      send_updates: "",
      ttl_percent: "",
      tsig_keys: [{ name: "K1", algorithm: "sha512", secret: "", loaded_name: "K1" }],
      forward_domains: [{ name: "example.com", key_name: "", dns_servers: [{ id: "1", address: "192.0.2.53", port: "" }] }],
      reverse_domains: [],
    });
    assert.deepEqual(sent, [[
      { op: "delete_vrf_dhcp_ddns_send_updates", value: "blue" },
      { op: "delete_vrf_dhcp_ddns_scalar", value: "blue,ttl-percent" },
      { op: "delete_vrf_dhcp_ddns_tsig_key", value: "blue,K2" },
      { op: "set_vrf_dhcp_ddns_tsig_key_algorithm", value: "blue,K1,sha512" },
      { op: "delete_vrf_dhcp_ddns_domain_key_name", value: "blue,forward-domain,example.com" },
      { op: "delete_vrf_dhcp_ddns_domain_dns_server", value: "blue,forward-domain,example.com,2" },
      { op: "delete_vrf_dhcp_ddns_domain_dns_server_port", value: "blue,forward-domain,example.com,1" },
      { op: "delete_vrf_dhcp_ddns_domain", value: "blue,reverse-domain,2.0.192.in-addr.arpa" },
    ]]);
  });

  it("turns dynamic DNS off with one delete, and sends no op for an unchanged form", async () => {
    assert.deepEqual((await save(STORED, { ...form(STORED), present: false })).sent, [
      [{ op: "delete_vrf_dhcp_dynamic_dns_update", value: "blue" }],
    ]);
    assert.deepEqual((await save(STORED, form(STORED))).sent.flat(), []);
  });

  it("rejects with the text of a save check problem and sends nothing", async () => {
    await assert.rejects(save(STORED, { ...form(STORED), tsig_keys: [] }), { message: "unknownKey" });
  });

  it("is what the DHCP tab hands the global dialog", () => {
    const tab = readFileSync(new URL("../../components/vrf/VrfDhcpTab.tsx", import.meta.url), "utf8");
    assert.match(tab, /vrfService\.dhcpDdns\(vrf\.name, run\)/);
    assert.match(tab, /<DHCPDdnsModal[\s\S]*?ddns=\{dhcp\.ddns\}[\s\S]*?service=\{ddnsService\}/);
    const modal = readFileSync(new URL("../../components/service/dhcp-server/DHCPDdnsModal.tsx", import.meta.url), "utf8");
    assert.match(modal, /await service\.saveDdns\(ddns, form,/);
    // The save is a diff against what the form was filled from, not against a config reloaded meanwhile.
    assert.match(modal, /const \[ddns\] = useState\(current\);/);
  });
});
