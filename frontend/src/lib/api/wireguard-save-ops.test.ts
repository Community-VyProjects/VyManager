import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  NO_INTERFACE_DRAFTS,
  clientConfigProblem,
  clientConfigText,
  clientEndpointPort,
  clientPeerForm,
  createProblem,
  importForms,
  importPeerNames,
  importProblem,
  interfaceCreateBatch,
  interfaceDeleteBatch,
  interfaceForm,
  interfaceProblem,
  interfaceUpdateBatch,
  interfaceWithDrafts,
  isWireGuardKey,
  nextClientAddress,
  parseWireGuardConfig,
  peerCreateBatch,
  peerDeleteBatch,
  peerDeleteProblem,
  peerForm,
  peerProblem,
  peerUpdateBatch,
  peerWithDraft,
  quickSetupClientProblem,
  quickSetupForms,
  quickSetupResult,
  quickSetupServerProblem,
  type InterfaceForm,
  type PeerForm,
  type QuickSetupInput,
  type WireGuardProblemKey,
} from "./wireguard-save-ops";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";
import {
  wireguardService,
  type PeerBatchGroup,
  type WireGuardBatchOperation,
  type WireGuardCapabilities,
  type WireGuardInterface,
  type WireGuardPeer,
} from "./wireguard";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { firstFreeName } from "../free-name";
import { MASKED_SECRET } from "../save-ops";

// Capabilities as the backend returns them on each lab.
function caps(v15: boolean): WireGuardCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  const range = (min: number, max: number) => ({ min, max });
  return {
    version: v15 ? "1.5" : "1.4",
    features: {
      peer_host_name: f(v15),
      max_dns_retry: f(v15),
      peer_required_on_create: f(!v15),
      address_ipv6_network: f(v15),
    },
    values: {
      source_validation: ["strict", "loose", "disable"],
      accept_dad: ["0", "1", "2"],
      adjust_mss_keywords: ["clamp-mss-to-pmtu"],
    },
    ranges: {
      port: range(1, 65535),
      mtu: range(68, 16000),
      fwmark: range(0, 4294967295),
      adjust_mss: range(536, 65534),
      arp_cache_timeout: range(1, 86400),
      base_reachable_time: range(1, 86400),
      dup_addr_detect_transmits: range(0, 2147483647),
      peer_port: range(1, 65535),
      persistent_keepalive: range(1, 65535),
      ...(v15 ? { max_dns_retry: range(1, 15) } : {}),
    },
    limits: { description_max: 255, peer_name_max: 100, key_bytes: 32 },
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);

const K1 = "MhOQQw6DYRPAgoQ3m1vCq27EsyXi1/m0W/rfa9jAYEU=";
const K2 = `${"A".repeat(43)}=`;
const K3 = `${"B".repeat(43)}=`;
const K4 = `${"C".repeat(43)}=`;

function peer(over: Partial<WireGuardPeer> = {}): WireGuardPeer {
  return {
    name: "phone",
    public_key: K2,
    preshared_key: null,
    allowed_ips: ["10.0.0.2/32"],
    address: null,
    port: null,
    persistent_keepalive: null,
    description: null,
    disabled: false,
    host_name: null,
    ...over,
  };
}

function iface(over: Partial<WireGuardInterface> = {}): WireGuardInterface {
  return {
    name: "wg0",
    description: null,
    addresses: ["10.0.0.1/24"],
    port: "51820",
    private_key: MASKED_SECRET,
    mtu: null,
    fwmark: null,
    per_client_thread: false,
    mss_clamping: null,
    max_dns_retry: null,
    disabled: false,
    vrf: null,
    redirect: null,
    mirror: { ingress: null, egress: null },
    mirror_configured: false,
    ip: {
      arp_cache_timeout: null,
      disable_arp_filter: false,
      disable_forwarding: false,
      enable_arp_accept: false,
      enable_arp_announce: false,
      enable_arp_ignore: false,
      enable_directed_broadcast: false,
      enable_proxy_arp: false,
      proxy_arp_pvlan: false,
      source_validation: null,
    },
    ipv6: {
      accept_dad: null,
      address: { autoconf: false, eui64: [], no_default_link_local: false },
      adjust_mss: null,
      base_reachable_time: null,
      disable_forwarding: false,
      dup_addr_detect_transmits: null,
      source_validation: null,
    },
    peers: [peer()],
    peer_count: 1,
    ...over,
  };
}

function editInterface(loaded: WireGuardInterface | null, change: (f: InterfaceForm) => void) {
  const f = interfaceForm(loaded);
  change(f);
  return f;
}

function editPeer(loaded: WireGuardPeer | null, change: (f: PeerForm) => void) {
  const f = peerForm(loaded);
  change(f);
  return f;
}

const key = (p: { key: WireGuardProblemKey } | null) => p?.key ?? null;

describe("forms", () => {
  it("names a new interface after the first free wgN", () => {
    assert.equal(firstFreeName("wg", []), "wg0");
    assert.equal(firstFreeName("wg", ["wg0", "wg2"]), "wg1");
    assert.equal(interfaceForm(null, ["wg0"]).name, "wg1");
  });

  it("starts a new interface with no listen port", () => {
    assert.equal(interfaceForm(null).port, "");
  });

  it("reads adjust-mss as the one string the shared field edits", () => {
    assert.equal(interfaceForm(null).mss, "");
    assert.equal(interfaceForm(iface({ mss_clamping: "clamp-mss-to-pmtu" })).mss, "clamp-mss-to-pmtu");
    assert.equal(interfaceForm(iface({ mss_clamping: "1400" })).mss, "1400");
    assert.equal(interfaceForm(iface({ ipv6: { ...iface().ipv6, adjust_mss: "1360" } })).ipv6.mss, "1360");
  });
});

describe("interfaceCreateBatch", () => {
  it("emits every filled leaf, trimmed, with the peers in the same batch", () => {
    const form = editInterface(null, (f) => {
      f.name = " wg3 ";
      f.description = "  office ";
      f.addresses = [" 10.0.0.1/24 ", " fd00::1/64", " 10.0.0.1/24", " "];
      f.port = " 51821 ";
      f.privateKey = ` ${K1} `;
      f.mtu = "1420";
      f.fwmark = "7";
      f.perClientThread = true;
      f.mss = " clamp-mss-to-pmtu ";
      f.maxDnsRetry = " 5 ";
    });
    const p = editPeer(null, (f) => {
      f.name = " laptop ";
      f.publicKey = ` ${K2}`;
      f.allowedIps = ["10.0.0.2/32", " fd00::2/128"];
      f.presharedKey = K3;
      f.hostName = " vpn.example.com ";
      f.port = "51820";
      f.persistentKeepalive = "25";
      f.description = " road ";
      f.disabled = true;
    });
    assert.deepEqual(interfaceCreateBatch(form, CAPS15, [p]), {
      interface: "wg3",
      operations: [
        { op: "create_interface" },
        { op: "set_interface_description", value: "office" },
        { op: "set_interface_address", value: "10.0.0.1/24" },
        { op: "set_interface_address", value: "fd00::1/64" },
        { op: "set_interface_port", value: "51821" },
        { op: "set_interface_private_key", value: K1 },
        { op: "set_interface_mtu", value: "1420" },
        { op: "set_interface_fwmark", value: "7" },
        { op: "set_interface_mss_clamping", value: "clamp-mss-to-pmtu" },
        { op: "set_interface_max_dns_retry", value: "5" },
        { op: "set_interface_per_client_thread" },
      ],
      peers: [
        {
          peer: "laptop",
          operations: [
            { op: "create_peer" },
            { op: "set_peer_public_key", value: K2 },
            { op: "set_peer_allowed_ips", value: "10.0.0.2/32" },
            { op: "set_peer_allowed_ips", value: "fd00::2/128" },
            { op: "set_peer_preshared_key", value: K3 },
            { op: "set_peer_host_name", value: "vpn.example.com" },
            { op: "set_peer_port", value: "51820" },
            { op: "set_peer_persistent_keepalive", value: "25" },
            { op: "set_peer_description", value: "road" },
            { op: "set_peer_disable" },
          ],
        },
      ],
    });
  });

  it("never sends the 1.5-only leaves to 1.4", () => {
    const form = editInterface(null, (f) => {
      f.privateKey = K1;
      f.maxDnsRetry = "5";
    });
    const p = editPeer(null, (f) => {
      f.name = "a";
      f.publicKey = K2;
      f.allowedIps = ["10.0.0.2/32"];
      f.hostName = "vpn.example.com";
    });
    const batch = interfaceCreateBatch(form, CAPS14, [p]);
    assert.deepEqual(batch.operations.map((o) => o.op), ["create_interface", "set_interface_private_key"]);
    assert.deepEqual(batch.peers[0].operations.map((o) => o.op), ["create_peer", "set_peer_public_key", "set_peer_allowed_ips"]);
  });
});

describe("interfaceUpdateBatch", () => {
  const full = () =>
    iface({
      description: "office",
      addresses: ["10.0.0.1/24", "fd00::1/64"],
      mtu: "1420",
      fwmark: "7",
      per_client_thread: true,
      mss_clamping: "clamp-mss-to-pmtu",
      max_dns_retry: "5",
      disabled: true,
    });

  it("emits nothing for an untouched form on either version", () => {
    assert.deepEqual(interfaceUpdateBatch(full(), interfaceForm(full()), CAPS15).operations, []);
    assert.deepEqual(interfaceUpdateBatch(full(), interfaceForm(full()), CAPS14).operations, []);
  });

  it("keeps the private key for the mask or a blank field and never deletes it", () => {
    for (const typed of [MASKED_SECRET, "", "   ", ` ${MASKED_SECRET} `]) {
      const form = editInterface(full(), (f) => {
        f.privateKey = typed;
      });
      assert.deepEqual(interfaceUpdateBatch(full(), form, CAPS15).operations, []);
    }
    const form = editInterface(full(), (f) => {
      f.privateKey = ` ${K3} `;
    });
    assert.deepEqual(interfaceUpdateBatch(full(), form, CAPS15).operations, [
      { op: "set_interface_private_key", value: K3 },
    ]);
  });

  it("diffs addresses by value and sets a changed leaf without deleting it", () => {
    const form = editInterface(full(), (f) => {
      f.addresses = ["fd00::1/64", " 10.0.1.1/24"];
      f.mtu = " 1400 ";
      f.mss = " 1360 ";
      f.maxDnsRetry = "3";
    });
    assert.deepEqual(interfaceUpdateBatch(full(), form, CAPS15).operations, [
      { op: "delete_interface_address", value: "10.0.0.1/24" },
      { op: "set_interface_address", value: "10.0.1.1/24" },
      { op: "set_interface_mtu", value: "1400" },
      { op: "set_interface_mss_clamping", value: "1360" },
      { op: "set_interface_max_dns_retry", value: "3" },
    ]);
  });

  it("deletes every cleared leaf", () => {
    const form = editInterface(full(), (f) => {
      f.description = "  ";
      f.addresses = [];
      f.port = "";
      f.mtu = "";
      f.fwmark = "";
      f.mss = " ";
      f.maxDnsRetry = "";
      f.perClientThread = false;
      f.disabled = false;
    });
    assert.deepEqual(interfaceUpdateBatch(full(), form, CAPS15), {
      interface: "wg0",
      operations: [
        { op: "delete_interface_description" },
        { op: "delete_interface_address", value: "10.0.0.1/24" },
        { op: "delete_interface_address", value: "fd00::1/64" },
        { op: "delete_interface_port" },
        { op: "delete_interface_mtu" },
        { op: "delete_interface_fwmark" },
        { op: "delete_interface_mss_clamping" },
        { op: "delete_interface_max_dns_retry" },
        { op: "delete_interface_per_client_thread" },
        { op: "delete_interface_disable" },
      ],
      peers: [],
    });
  });

  it("turns the flags on", () => {
    const loaded = iface();
    const form = editInterface(loaded, (f) => {
      f.perClientThread = true;
      f.disabled = true;
    });
    assert.deepEqual(interfaceUpdateBatch(loaded, form, CAPS14).operations, [
      { op: "set_interface_per_client_thread" },
      { op: "set_interface_disable" },
    ]);
  });

  it("deletes the interface with a name-only op", () => {
    assert.deepEqual(interfaceDeleteBatch("wg0"), { interface: "wg0", operations: [{ op: "delete_interface" }], peers: [] });
  });
});

describe("vrf, mirror, redirect, ip and ipv6 options", () => {
  const options = () =>
    iface({
      vrf: "RED",
      mirror: { ingress: "eth1", egress: "eth2" },
      mirror_configured: true,
      ip: {
        arp_cache_timeout: "30",
        disable_arp_filter: true,
        disable_forwarding: true,
        enable_arp_accept: true,
        enable_arp_announce: true,
        enable_arp_ignore: true,
        enable_directed_broadcast: true,
        enable_proxy_arp: true,
        proxy_arp_pvlan: true,
        source_validation: "loose",
      },
      ipv6: {
        accept_dad: "2",
        address: { autoconf: true, eui64: ["2001:db8:1::/64", "2001:db8:2::/64"], no_default_link_local: true },
        adjust_mss: "1400",
        base_reachable_time: "30",
        disable_forwarding: true,
        dup_addr_detect_transmits: "0",
        source_validation: "strict",
      },
    });

  it("creates every option leaf, trimmed", () => {
    const form = editInterface(null, (f) => {
      f.privateKey = K1;
      f.vrf = " RED ";
      f.mirrorIngress = "eth1";
      f.mirrorEgress = " eth2 ";
      f.ip = {
        arpCacheTimeout: " 30 ",
        disableArpFilter: true,
        disableForwarding: true,
        enableArpAccept: true,
        enableArpAnnounce: true,
        enableArpIgnore: true,
        enableDirectedBroadcast: true,
        enableProxyArp: true,
        proxyArpPvlan: true,
        sourceValidation: "loose",
      };
      f.ipv6 = {
        acceptDad: "2",
        autoconf: true,
        eui64: [" 2001:db8:1::/64 ", "", "2001:db8:1::/64"],
        noDefaultLinkLocal: true,
        mss: "clamp-mss-to-pmtu",
        baseReachableTime: "30",
        disableForwarding: true,
        dadTransmits: " 0 ",
        sourceValidation: "strict",
      };
    });
    assert.deepEqual(interfaceCreateBatch(form, CAPS14).operations, [
      { op: "create_interface" },
      { op: "set_interface_private_key", value: K1 },
      { op: "set_interface_vrf", value: "RED" },
      { op: "set_interface_mirror_ingress", value: "eth1" },
      { op: "set_interface_mirror_egress", value: "eth2" },
      { op: "set_interface_ip_arp_cache_timeout", value: "30" },
      { op: "set_interface_ip_disable_arp_filter" },
      { op: "set_interface_ip_disable_forwarding" },
      { op: "set_interface_ip_enable_arp_accept" },
      { op: "set_interface_ip_enable_arp_announce" },
      { op: "set_interface_ip_enable_arp_ignore" },
      { op: "set_interface_ip_enable_directed_broadcast" },
      { op: "set_interface_ip_enable_proxy_arp" },
      { op: "set_interface_ip_proxy_arp_pvlan" },
      { op: "set_interface_ip_source_validation", value: "loose" },
      { op: "set_interface_ipv6_accept_dad", value: "2" },
      { op: "set_interface_ipv6_address_autoconf" },
      { op: "set_interface_ipv6_address_eui64", value: "2001:db8:1::/64" },
      { op: "set_interface_ipv6_address_no_default_link_local" },
      { op: "set_interface_ipv6_adjust_mss", value: "clamp-mss-to-pmtu" },
      { op: "set_interface_ipv6_base_reachable_time", value: "30" },
      { op: "set_interface_ipv6_disable_forwarding" },
      { op: "set_interface_ipv6_dup_addr_detect_transmits", value: "0" },
      { op: "set_interface_ipv6_source_validation", value: "strict" },
    ]);
  });

  it("reads every option back and emits nothing for an untouched form", () => {
    assert.deepEqual(interfaceUpdateBatch(options(), interfaceForm(options()), CAPS15).operations, []);
    assert.equal(interfaceForm(options()).ipv6.mss, "1400");
  });

  it("deletes every cleared option leaf and diffs eui64 by value", () => {
    const form = editInterface(options(), (f) => {
      f.vrf = "";
      f.mirrorIngress = "";
      f.ip = { ...interfaceForm(null).ip };
      f.ipv6 = { ...interfaceForm(null).ipv6, eui64: ["2001:db8:2::/64", "2001:db8:3::/64"] };
    });
    assert.deepEqual(interfaceUpdateBatch(options(), form, CAPS15).operations, [
      { op: "delete_interface_vrf" },
      { op: "delete_interface_mirror_ingress" },
      { op: "delete_interface_ip_arp_cache_timeout" },
      { op: "delete_interface_ip_disable_arp_filter" },
      { op: "delete_interface_ip_disable_forwarding" },
      { op: "delete_interface_ip_enable_arp_accept" },
      { op: "delete_interface_ip_enable_arp_announce" },
      { op: "delete_interface_ip_enable_arp_ignore" },
      { op: "delete_interface_ip_enable_directed_broadcast" },
      { op: "delete_interface_ip_enable_proxy_arp" },
      { op: "delete_interface_ip_proxy_arp_pvlan" },
      { op: "delete_interface_ip_source_validation" },
      { op: "delete_interface_ipv6_accept_dad" },
      { op: "delete_interface_ipv6_address_autoconf" },
      { op: "delete_interface_ipv6_address_eui64", value: "2001:db8:1::/64" },
      { op: "set_interface_ipv6_address_eui64", value: "2001:db8:3::/64" },
      { op: "delete_interface_ipv6_address_no_default_link_local" },
      { op: "delete_interface_ipv6_adjust_mss" },
      { op: "delete_interface_ipv6_base_reachable_time" },
      { op: "delete_interface_ipv6_disable_forwarding" },
      { op: "delete_interface_ipv6_dup_addr_detect_transmits" },
      { op: "delete_interface_ipv6_source_validation" },
    ]);
  });

  it("removes an emptied or bare mirror as one node, so redirect can be set in the same batch", () => {
    const cleared = editInterface(options(), (f) => {
      f.mirrorIngress = "";
      f.mirrorEgress = " ";
      f.redirect = "eth3";
    });
    assert.deepEqual(interfaceUpdateBatch(options(), cleared, CAPS15).operations, [
      { op: "delete_interface_mirror" },
      { op: "set_interface_redirect", value: "eth3" },
    ]);
    const bare = iface({ mirror_configured: true });
    const redirected = editInterface(bare, (f) => (f.redirect = "eth3"));
    assert.deepEqual(interfaceUpdateBatch(bare, redirected, CAPS15).operations, [
      { op: "delete_interface_mirror" },
      { op: "set_interface_redirect", value: "eth3" },
    ]);
    // A bare mirror with nothing else changing is left alone.
    assert.deepEqual(interfaceUpdateBatch(bare, interfaceForm(bare), CAPS15).operations, []);
    // Switching from redirect to a mirror clears redirect in the same batch.
    const redirecting = iface({ redirect: "eth3" });
    const mirrored = editInterface(redirecting, (f) => {
      f.redirect = "";
      f.mirrorEgress = "eth2";
    });
    assert.deepEqual(interfaceUpdateBatch(redirecting, mirrored, CAPS15).operations, [
      { op: "set_interface_mirror_egress", value: "eth2" },
      { op: "delete_interface_redirect" },
    ]);
    // One mirror leaf cleared while the other stays is a leaf delete.
    const oneLeft = editInterface(options(), (f) => (f.mirrorEgress = ""));
    assert.deepEqual(interfaceUpdateBatch(options(), oneLeft, CAPS15).operations, [
      { op: "delete_interface_mirror_egress" },
    ]);
  });

  it("checks mirror with redirect, the option ranges and added eui64 prefixes", () => {
    const others: WireGuardInterface[] = [];
    const check = (change: (f: InterfaceForm) => void, loaded = iface()) =>
      interfaceProblem(loaded, editInterface(loaded, change), CAPS15, others);
    assert.deepEqual(check((f) => {
      f.mirrorEgress = "eth1";
      f.redirect = "eth2";
    }), { key: "mirrorWithRedirect", values: {} });
    assert.deepEqual(check((f) => (f.mirrorIngress = " wg0 ")), { key: "mirrorSelf", values: { name: "wg0" } });
    const created = editInterface(null, (f) => {
      f.name = "wg5";
      f.privateKey = K1;
      f.mirrorEgress = "wg5";
    });
    assert.deepEqual(interfaceProblem(null, created, CAPS15, others), { key: "mirrorSelf", values: { name: "wg5" } });
    assert.deepEqual(check((f) => (f.ip.arpCacheTimeout = "0")), { key: "arpCacheTimeoutRange", values: { min: 1, max: 86400 } });
    assert.deepEqual(check((f) => (f.ipv6.baseReachableTime = "86401")),
      { key: "baseReachableTimeRange", values: { min: 1, max: 86400 } });
    assert.deepEqual(check((f) => (f.ipv6.dadTransmits = "-1")),
      { key: "dadTransmitsRange", values: { min: 0, max: 2147483647 } });
    const ipv6Mss = { key: "ipv6AdjustMssInvalid", values: { min: 536, max: 65534 }, lists: { keywords: ["clamp-mss-to-pmtu"] } };
    assert.deepEqual(check((f) => (f.ipv6.mss = "100")), ipv6Mss);
    assert.deepEqual(check((f) => (f.ipv6.mss = "65535")), ipv6Mss);
    assert.deepEqual(check((f) => (f.ipv6.mss = "clamp")), ipv6Mss);
    assert.deepEqual(check((f) => (f.ipv6.mss = CUSTOM_UNTYPED)), ipv6Mss);
    assert.equal(check((f) => (f.ipv6.mss = " 65534 ")), null);
    assert.deepEqual(check((f) => (f.ipv6.eui64 = [" 2001:db8::1/64 "])),
      { key: "eui64Invalid", values: { value: "2001:db8::1/64" } });
    assert.deepEqual(check((f) => (f.ipv6.eui64 = ["2001:db8::/48"])), { key: "eui64Invalid", values: { value: "2001:db8::/48" } });
    // A stored prefix with interface bits (1.4 commits it) does not block a save.
    const v6 = iface().ipv6;
    const stored = iface({ ipv6: { ...v6, address: { ...v6.address, eui64: ["2001:db8::1/64"] } } });
    assert.equal(check((f) => (f.description = "x"), stored), null);
  });
});

describe("drafts", () => {
  it("merges the text left in an add box into the saved list", () => {
    const form = interfaceForm(iface());
    const merged = interfaceWithDrafts(form, { addresses: " 10.0.9.1/24 ", eui64: "2001:db8::/64" });
    assert.deepEqual(merged.addresses, ["10.0.0.1/24", "10.0.9.1/24"]);
    assert.deepEqual(merged.ipv6.eui64, ["2001:db8::/64"]);
    assert.deepEqual(interfaceWithDrafts(form, NO_INTERFACE_DRAFTS), form);
    assert.deepEqual(peerWithDraft(peerForm(peer()), " 10.0.0.9/32").allowedIps, ["10.0.0.2/32", "10.0.0.9/32"]);
    assert.deepEqual(peerWithDraft(peerForm(peer()), "  ").allowedIps, ["10.0.0.2/32"]);
  });

  it("splits a comma-separated client or server address into list values", () => {
    const batch = peerCreateBatch("wg0", clientPeerForm("c", K2, "10.0.0.5/32, fd00::5/128"), CAPS15);
    assert.deepEqual(
      batch.peers[0].operations.filter((o) => o.op === "set_peer_allowed_ips").map((o) => o.value),
      ["10.0.0.5/32", "fd00::5/128"],
    );
  });
});

describe("peer batches", () => {
  it("emits nothing for an untouched peer, masked preshared key included", () => {
    const loaded = peer({ preshared_key: MASKED_SECRET, address: "203.0.113.1", port: "51820" });
    assert.deepEqual(peerUpdateBatch("wg0", loaded, peerForm(loaded), CAPS15).peers, [{ peer: "phone", operations: [] }]);
  });

  it("diffs allowed-ips by value in one batch and never deletes them all", () => {
    const loaded = peer({ allowed_ips: ["10.0.0.2/32", "10.0.0.3/32"] });
    const form = editPeer(loaded, (f) => {
      f.allowedIps = [" 10.0.0.3/32 ", " 10.0.0.4/32 "];
    });
    assert.deepEqual(peerUpdateBatch("wg0", loaded, form, CAPS14).peers[0].operations, [
      { op: "delete_peer_allowed_ips", value: "10.0.0.2/32" },
      { op: "set_peer_allowed_ips", value: "10.0.0.4/32" },
    ]);
  });

  it("replaces the public key with a set", () => {
    const loaded = peer();
    const form = editPeer(loaded, (f) => {
      f.publicKey = ` ${K3} `;
    });
    assert.deepEqual(peerUpdateBatch("wg0", loaded, form, CAPS14).peers[0].operations, [
      { op: "set_peer_public_key", value: K3 },
    ]);
  });

  it("keeps the masked preshared key, deletes a cleared one, sets a new one", () => {
    const loaded = peer({ preshared_key: MASKED_SECRET });
    const ops = (typed: string) =>
      peerUpdateBatch("wg0", loaded, editPeer(loaded, (f) => (f.presharedKey = typed)), CAPS15).peers[0].operations;
    assert.deepEqual(ops(` ${MASKED_SECRET} `), []);
    assert.deepEqual(ops("  "), [{ op: "delete_peer_preshared_key" }]);
    assert.deepEqual(ops(K4), [{ op: "set_peer_preshared_key", value: K4 }]);
    const unset = peer();
    assert.deepEqual(peerUpdateBatch("wg0", unset, editPeer(unset, (f) => (f.presharedKey = "")), CAPS15).peers[0].operations, []);
  });

  it("deletes the address when the endpoint switches to a host name (1.5)", () => {
    const loaded = peer({ address: "203.0.113.1", port: "51820" });
    const form = editPeer(loaded, (f) => {
      f.address = "";
      f.hostName = "vpn.example.com";
    });
    assert.deepEqual(peerUpdateBatch("wg0", loaded, form, CAPS15).peers[0].operations, [
      { op: "delete_peer_address" },
      { op: "set_peer_host_name", value: "vpn.example.com" },
    ]);
  });

  it("deletes every cleared optional leaf and the disable flag", () => {
    const loaded = peer({
      address: "203.0.113.1",
      port: "51820",
      persistent_keepalive: "25",
      description: "road",
      disabled: true,
    });
    const form = editPeer(loaded, (f) => {
      f.address = "";
      f.port = "";
      f.persistentKeepalive = "";
      f.description = "";
      f.disabled = false;
    });
    assert.deepEqual(peerUpdateBatch("wg0", loaded, form, CAPS14).peers[0].operations, [
      { op: "delete_peer_address" },
      { op: "delete_peer_port" },
      { op: "delete_peer_persistent_keepalive" },
      { op: "delete_peer_description" },
      { op: "delete_peer_disable" },
    ]);
    const named = peer({ host_name: "vpn.example.com", port: "51820" });
    const cleared = editPeer(named, (f) => {
      f.hostName = "";
      f.port = "";
    });
    assert.deepEqual(peerUpdateBatch("wg0", named, cleared, CAPS15).peers[0].operations, [
      { op: "delete_peer_host_name" },
      { op: "delete_peer_port" },
    ]);
  });

  it("adds and deletes a peer in a peer group", () => {
    const form = editPeer(null, (f) => {
      f.name = "tab";
      f.publicKey = K3;
      f.allowedIps = ["10.0.0.9/32"];
    });
    assert.deepEqual(peerCreateBatch("wg1", form, CAPS14), {
      interface: "wg1",
      operations: [],
      peers: [{ peer: "tab", operations: [
        { op: "create_peer" },
        { op: "set_peer_public_key", value: K3 },
        { op: "set_peer_allowed_ips", value: "10.0.0.9/32" },
      ] }],
    });
    assert.deepEqual(peerDeleteBatch("wg1", "tab"), {
      interface: "wg1",
      operations: [],
      peers: [{ peer: "tab", operations: [{ op: "delete_peer" }] }],
    });
  });
});

describe("interfaceProblem", () => {
  const others = [iface(), iface({ name: "wg1", port: "51821" })];

  it("checks the name, the private key and the peer rule on create", () => {
    const base = (change: (f: InterfaceForm) => void, c = CAPS15) => {
      const f = editInterface(null, (g) => {
        g.name = "wg5";
        g.privateKey = K1;
      });
      change(f);
      return key(interfaceProblem(null, f, c, others));
    };
    assert.equal(base(() => undefined), null);
    assert.equal(base((f) => (f.name = " ")), "interfaceNameRequired");
    assert.equal(base((f) => (f.name = "wg-a")), "interfaceNameFormat");
    assert.equal(base((f) => (f.name = " wg1 ")), "interfaceExists");
    assert.equal(base((f) => (f.privateKey = "")), "privateKeyRequired");
    assert.equal(base((f) => (f.privateKey = "abc=")), "privateKeyInvalid");
    assert.equal(base((f) => (f.privateKey = ` ${MASKED_SECRET} `)), "secretIsMask");
    // An edit keeps the stored key with the mask; without a stored key the mask is refused.
    assert.equal(interfaceProblem(iface(), interfaceForm(iface()), CAPS15, others), null);
    const keyless = iface({ private_key: null });
    assert.equal(key(interfaceProblem(keyless, { ...interfaceForm(keyless), privateKey: MASKED_SECRET }, CAPS15, others)), "secretIsMask");
    assert.equal(key(interfaceProblem(iface(), { ...interfaceForm(iface()), privateKey: `${MASKED_SECRET}x` }, CAPS15, others)), "secretContainsMask");
    assert.equal(base(() => undefined, CAPS14), "peerRequired");
    assert.equal(key(interfaceProblem(null, editInterface(null, (g) => {
      g.name = "wg5";
      g.privateKey = K1;
    }), CAPS14, others, 1)), null);
  });

  it("rejects a listen port another interface uses, with its name", () => {
    const f = editInterface(null, (g) => {
      g.name = "wg5";
      g.privateKey = K1;
      g.port = " 51821 ";
    });
    assert.deepEqual(interfaceProblem(null, f, CAPS15, others), { key: "portInUse", values: { port: "51821", name: "wg1" } });
    // Its own stored port is not "another interface".
    assert.equal(interfaceProblem(others[0], interfaceForm(others[0]), CAPS15, others), null);
  });

  it("takes every range from capabilities", () => {
    const check = (change: (f: InterfaceForm) => void, c = CAPS15) =>
      interfaceProblem(iface(), editInterface(iface(), change), c, others);
    assert.deepEqual(check((f) => (f.port = "70000")), { key: "portRange", values: { min: 1, max: 65535 } });
    assert.deepEqual(check((f) => (f.mtu = "1e3")), { key: "mtuRange", values: { min: 68, max: 16000 } });
    assert.deepEqual(check((f) => (f.fwmark = "4294967296")), { key: "fwmarkRange", values: { min: 0, max: 4294967295 } });
    assert.deepEqual(check((f) => (f.maxDnsRetry = "16")), { key: "maxDnsRetryRange", values: { min: 1, max: 15 } });
    assert.equal(check((f) => (f.maxDnsRetry = "16"), CAPS14), null);
    // 65535 fails at apply on both labs.
    const ipMss = { key: "ipAdjustMssInvalid", values: { min: 536, max: 65534 }, lists: { keywords: ["clamp-mss-to-pmtu"] } };
    assert.deepEqual(check((f) => (f.mss = "500")), ipMss);
    assert.deepEqual(check((f) => (f.mss = "65535")), ipMss);
    assert.deepEqual(check((f) => (f.mss = "1e3")), ipMss);
    assert.deepEqual(check((f) => (f.mss = CUSTOM_UNTYPED)), ipMss);
    assert.equal(check((f) => (f.mss = "536")), null);
    assert.equal(check((f) => (f.mss = " clamp-mss-to-pmtu ")), null);
    // A stored value the shared field would refuse does not block an unrelated edit.
    const stored = iface({ mss_clamping: "65535" });
    assert.equal(interfaceProblem(stored, editInterface(stored, (f) => (f.description = "x")), CAPS15, others), null);
    assert.deepEqual(check((f) => (f.description = "x".repeat(256))), { key: "descriptionTooLong", values: { max: 255 } });
    // The served limit counts UTF-8 bytes: 85 CJK characters are 255 bytes, 86 are 258.
    assert.equal(check((f) => (f.description = "\u4e2d".repeat(85))), null);
    assert.deepEqual(check((f) => (f.description = "\u4e2d".repeat(86))), { key: "descriptionTooLong", values: { max: 255 } });
    assert.deepEqual(check((f) => (f.description = "it's")), { key: "descriptionQuote", values: { character: "'" } });
    assert.deepEqual(check((f) => (f.description = "a\nb")), { key: "descriptionMultiline", values: {} });
    const served = { ...CAPS15, limits: { ...CAPS15.limits, description_max: 10 } };
    assert.deepEqual(check((f) => (f.description = "x".repeat(11)), served), { key: "descriptionTooLong", values: { max: 10 } });
  });

  it("follows a changed adjust-mss range and keyword list", () => {
    const served: WireGuardCapabilities = {
      ...CAPS15,
      ranges: { ...CAPS15.ranges, adjust_mss: { min: 600, max: 700 } },
      values: { ...CAPS15.values, adjust_mss_keywords: ["other"] },
    };
    const check = (change: (f: InterfaceForm) => void) => interfaceProblem(iface(), editInterface(iface(), change), served, others);
    const refused = { values: { min: 600, max: 700 }, lists: { keywords: ["other"] } };
    assert.deepEqual(check((f) => (f.mss = "1400")), { key: "ipAdjustMssInvalid", ...refused });
    assert.deepEqual(check((f) => (f.ipv6.mss = "clamp-mss-to-pmtu")), { key: "ipv6AdjustMssInvalid", ...refused });
    assert.equal(check((f) => (f.mss = "other")), null);
    assert.equal(check((f) => (f.ipv6.mss = "650")), null);
  });

  it("refuses every save while the capabilities are not loaded", () => {
    const missing = { key: "capabilitiesMissing" };
    const stored = iface();
    assert.deepEqual(interfaceProblem(stored, interfaceForm(stored), null, others), missing);
    assert.deepEqual(peerProblem(null, peerForm(null), null, []), missing);
    assert.deepEqual(createProblem(interfaceForm(null), [], null, []), missing);
    const client = { name: "c", privateKey: K1, publicKey: K2, address: "10.0.0.9/32", endpoint: "vpn.example.com", endpointPort: "99999" };
    assert.deepEqual(clientConfigProblem(iface({ port: null }), client, null, null), missing);
    assert.deepEqual(quickSetupClientProblem({
      interfaceName: "wg5", serverAddress: "10.10.0.1/24", listenPort: "51820", publicEndpoint: "vpn.example.com",
      createClient: true, clientName: "c", clientAddress: "10.10.0.2/32",
    }, null), missing);
    assert.deepEqual(quickSetupServerProblem({
      interfaceName: "wg5", serverAddress: "10.10.0.1/24", listenPort: "99999", publicEndpoint: "",
      createClient: false, clientName: "", clientAddress: "",
    }, null, []), missing);
  });

  it("allows an MTU under the IPv6 floor only with IPv6 off (both labs)", () => {
    const lowered = editInterface(iface(), (f) => (f.mtu = "1200"));
    assert.deepEqual(interfaceProblem(iface(), lowered, CAPS15, others), { key: "mtuBelowIpv6Min", values: { min: 1280 } });
    const off = editInterface(iface(), (f) => {
      f.mtu = "1200";
      f.ipv6.noDefaultLinkLocal = true;
    });
    assert.equal(interfaceProblem(iface(), off, CAPS15, others), null);
    const v6 = iface().ipv6;
    const stored = iface({ mtu: "1200", ipv6: { ...v6, address: { ...v6.address, no_default_link_local: true } } });
    assert.equal(interfaceProblem(stored, interfaceForm(stored), CAPS15, others), null);
    // The rule is read on every save, not only when one of its leaves changes.
    const blocked = iface({ mtu: "1200" });
    assert.equal(key(interfaceProblem(blocked, editInterface(blocked, (f) => (f.description = "x")), CAPS15, others)), "mtuBelowIpv6Min");
    for (const change of [
      (f: InterfaceForm) => (f.addresses = ["10.0.0.1/24", " fd00::1/64"]),
      (f: InterfaceForm) => (f.ipv6.autoconf = true),
      (f: InterfaceForm) => (f.ipv6.eui64 = ["2001:db8::/64"]),
    ]) {
      const edited = editInterface(stored, change);
      assert.deepEqual(interfaceProblem(stored, edited, CAPS15, others), { key: "mtuIpv6Address", values: { min: 1280 } });
    }
  });
});

describe("interface address check", () => {
  const created = (addresses: string[], c: WireGuardCapabilities) =>
    interfaceProblem(null, editInterface(null, (f) => {
      f.name = "wg5";
      f.privateKey = K1;
      f.addresses = addresses;
    }), c, [], 1);

  // The shared interface-address check runs on added addresses on both versions. 1.4's `ip-host`
  // also takes 224.0.0.1/24, ff02::1/64 and ::1/128; the client check is stricter there, as VTI's.
  it("applies the shared interface-address check to added addresses on both versions", () => {
    for (const c of [CAPS14, CAPS15]) {
      for (const bad of ["10.0.0.0/24", "10.0.0.255/24", "10.0.0.1", "010.0.0.1/24", "10.0.0.1/033", "224.0.0.1/24", "ff02::1/64", "fe80::1%eth0/64"]) {
        assert.deepEqual(created([" 10.0.0.1/24 ", ` ${bad} `], c), { key: "addressInvalid", values: { value: bad } }, bad);
      }
      for (const good of ["10.0.0.1/24", "10.0.0.0/31", "10.0.0.1/32", "fd00::1/64", "2001:db8::/127"]) {
        assert.equal(created([good], c), null, good);
      }
    }
  });

  it("refuses an IPv6 network address below /127 only where the device says so (1.4 ip-host)", () => {
    assert.deepEqual(created(["2001:db8::/64"], CAPS14), { key: "addressInvalid", values: { value: "2001:db8::/64" } });
    assert.equal(created(["2001:db8::/64"], CAPS15), null);
    const flipped = { ...CAPS15, features: { ...CAPS15.features, address_ipv6_network: { supported: false, description: "" } } };
    assert.equal(key(created(["2001:db8::/64"], flipped)), "addressInvalid");
  });

  it("checks only the addresses the save adds, so a stored one never blocks an edit", () => {
    const stored = iface({ addresses: ["2001:db8::/64", "10.0.0.1/24"] });
    const check = (change: (f: InterfaceForm) => void) =>
      interfaceProblem(stored, editInterface(stored, change), CAPS14, []);
    assert.equal(check((f) => (f.description = "x")), null);
    assert.equal(check((f) => (f.addresses = [" 2001:db8::/64 "])), null);
    assert.deepEqual(check((f) => f.addresses.push("2001:db8:1::/64")), {
      key: "addressInvalid",
      values: { value: "2001:db8:1::/64" },
    });
  });

  it("checks the quick setup server address in its own step", () => {
    const setup: QuickSetupInput = {
      interfaceName: "wg1", serverAddress: "10.10.0.1/24", listenPort: "51821", publicEndpoint: "x",
      createClient: true, clientName: "dev", clientAddress: "10.10.0.2/32",
    };
    assert.deepEqual(quickSetupServerProblem({ ...setup, serverAddress: "10.10.0.1/24, 10.10.0.0/24" }, CAPS15, []), {
      key: "addressInvalid",
      values: { value: "10.10.0.0/24" },
    });
    assert.equal(key(quickSetupServerProblem({ ...setup, serverAddress: "fd10::/64" }, CAPS14, [])), "addressInvalid");
    assert.equal(quickSetupServerProblem({ ...setup, serverAddress: "fd10::/64" }, CAPS15, []), null);
    assert.deepEqual(quickSetupClientProblem({ ...setup, clientAddress: "10.10.0.2/32, 10.10.0.2/24" }, CAPS15), {
      key: "clientAddressInvalid",
      values: { value: "10.10.0.2/24" },
    });
    assert.equal(quickSetupClientProblem({ ...setup, clientAddress: " 10.10.0.2/32 " }, CAPS15), null);
  });
});

describe("peer allowed-ips and endpoint address checks", () => {
  const fresh = (change: (f: PeerForm) => void) =>
    peerProblem(null, editPeer(null, (g) => {
      g.name = "laptop";
      g.publicKey = K4;
      g.allowedIps = ["10.0.0.5/32"];
      change(g);
    }), CAPS15, []);

  it("takes allowed IPs only as ip-prefix: no host bits, a length, no leading zero", () => {
    for (const bad of ["10.0.0.1/24", "2001:db8::1/64", "10.0.0.1", "010.0.0.0/8", "10.0.0.0/033", "fe80::/10%eth0"]) {
      assert.deepEqual(fresh((f) => (f.allowedIps = ["0.0.0.0/0", ` ${bad} `])), {
        key: "allowedIpInvalid",
        values: { name: "laptop", value: bad },
      }, bad);
    }
    for (const good of ["10.0.0.1/32", "0.0.0.0/0", "::/0", "2001:db8::/64", "10.0.0.0/24"]) {
      assert.equal(fresh((f) => (f.allowedIps = [good])), null, good);
    }
  });

  // `fe80::1%` (empty zone) is taken by the lab `ipv6-link-local`; the client check refuses it.
  it("takes an endpoint address as ip-address or ipv6-link-local", () => {
    for (const bad of ["300.1.1.1", "010.0.0.1", "vpn.example.com", "10.0.0.1/32", "fe80::1%"]) {
      assert.deepEqual(fresh((f) => {
        f.address = ` ${bad} `;
        f.port = "51820";
      }), {
        key: "endpointAddressInvalid",
        values: { name: "laptop", value: bad },
      }, bad);
    }
    for (const good of ["203.0.113.1", "2001:db8::1", "fe80::1%eth0", "fe80::1"]) {
      assert.equal(fresh((f) => {
        f.address = good;
        f.port = "51820";
      }), null, good);
    }
  });

  it("checks only values the save adds, so a stored one never blocks an edit", () => {
    const stored = peer({ allowed_ips: ["10.0.0.1/24"], address: "010.0.0.1", port: "51820" });
    const check = (change: (f: PeerForm) => void) => peerProblem(stored, editPeer(stored, change), CAPS15, [stored]);
    assert.equal(check((f) => (f.description = "x")), null);
    assert.deepEqual(check((f) => f.allowedIps.push("10.0.1.1/24")), {
      key: "allowedIpInvalid",
      values: { name: "phone", value: "10.0.1.1/24" },
    });
    assert.deepEqual(check((f) => (f.address = "300.1.1.1")), {
      key: "endpointAddressInvalid",
      values: { name: "phone", value: "300.1.1.1" },
    });
  });

  it("checks a generated client's address with its own client-address message", () => {
    const input = { name: "c", privateKey: K1, publicKey: K4, address: "10.0.0.9/24", endpoint: "x", endpointPort: "" };
    assert.deepEqual(clientConfigProblem(iface(), input, CAPS15, K3), {
      key: "clientAddressInvalid",
      values: { value: "10.0.0.9/24" },
    });
    assert.equal(clientConfigProblem(iface(), { ...input, address: "10.0.0.9/32" }, CAPS15, K3), null);
  });

  it("takes an added 1.5 host name only as fqdn", () => {
    const named = (hostName: string, c = CAPS15) =>
      peerProblem(null, editPeer(null, (g) => {
        g.name = "laptop";
        g.publicKey = K4;
        g.allowedIps = ["10.0.0.5/32"];
        g.hostName = hostName;
        g.port = "51820";
      }), c, []);
    for (const bad of ["-vpn.example.com", ".vpn", "vpn_example.com", "vpn example.com", "vpn.example.com:51820"]) {
      assert.deepEqual(named(` ${bad} `), { key: "hostNameInvalid", values: { name: "laptop", value: bad } }, bad);
    }
    for (const good of ["vpn.example.com", "VPN-1.example", "1vpn", "a"]) {
      assert.equal(named(good), null, good);
    }
    // 1.4 has no host-name: the unsupported check speaks first.
    assert.equal(key(named("-vpn", CAPS14)), "hostNameUnsupported");
  });

  it("never blocks an edit on a stored host name the fqdn check would refuse", () => {
    const stored = peer({ host_name: "vpn_old.example", port: "51820" });
    const check = (change: (f: PeerForm) => void) => peerProblem(stored, editPeer(stored, change), CAPS15, [stored]);
    assert.equal(check((f) => (f.description = "x")), null);
    assert.deepEqual(check((f) => (f.hostName = "vpn_new.example")), {
      key: "hostNameInvalid",
      values: { name: "phone", value: "vpn_new.example" },
    });
  });
});

describe("peerProblem", () => {
  const peers = [peer(), peer({ name: "tab", public_key: K3 })];
  const fresh = (change: (f: PeerForm) => void, c = CAPS15) => {
    const f = editPeer(null, (g) => {
      g.name = "laptop";
      g.publicKey = K4;
      g.allowedIps = ["10.0.0.5/32"];
    });
    change(f);
    return peerProblem(null, f, c, peers);
  };

  it("checks the lab name, key and allowed-ips rules", () => {
    assert.equal(fresh(() => undefined), null);
    assert.equal(key(fresh((f) => (f.name = "  "))), "peerNameRequired");
    assert.equal(key(fresh((f) => (f.name = "my laptop"))), "peerNameSpaces");
    assert.equal(fresh((f) => (f.name = "a\tb")), null);
    assert.deepEqual(fresh((f) => (f.name = "x".repeat(101))), { key: "peerNameTooLong", values: { name: "x".repeat(101), max: 100 } });
    assert.deepEqual(fresh((f) => (f.name = " tab ")), { key: "peerExists", values: { name: "tab" } });
    assert.equal(key(fresh((f) => (f.publicKey = ""))), "publicKeyRequired");
    assert.equal(key(fresh((f) => (f.publicKey = "AAAA"))), "publicKeyInvalid");
    assert.deepEqual(fresh((f) => (f.publicKey = ` ${K3} `)), { key: "publicKeyDuplicate", values: { name: "laptop", other: "tab" } });
    assert.equal(key(fresh((f) => (f.allowedIps = [" ", " "]))), "allowedIpsRequired");
    assert.equal(key(fresh((f) => (f.presharedKey = MASKED_SECRET))), "secretIsMask");
    assert.equal(key(fresh((f) => (f.presharedKey = "short"))), "presharedKeyInvalid");
  });

  it("checks a peer description with the shared check and names the peer", () => {
    assert.equal(fresh((f) => (f.description = "\u4e2d".repeat(85))), null);
    assert.deepEqual(fresh((f) => (f.description = "\u4e2d".repeat(86))), {
      key: "descriptionTooLong",
      values: { max: 255, name: "laptop" },
    });
    assert.deepEqual(fresh((f) => (f.description = "it's")), {
      key: "descriptionQuote",
      values: { character: "'", name: "laptop" },
    });
    assert.deepEqual(fresh((f) => (f.description = "a\nb")), { key: "descriptionMultiline", values: { name: "laptop" } });
  });

  it("checks the endpoint pairing and ranges", () => {
    assert.equal(key(fresh((f) => (f.port = "70000"))), "peerPortRange");
    assert.equal(key(fresh((f) => (f.persistentKeepalive = "0"))), "keepaliveRange");
    assert.equal(key(fresh((f) => (f.port = "51820"))), "endpointIncomplete");
    assert.equal(key(fresh((f) => (f.address = "203.0.113.1"))), "endpointIncomplete");
    assert.equal(fresh((f) => {
      f.address = "203.0.113.1";
      f.port = "51820";
    }), null);
    assert.equal(fresh((f) => {
      f.hostName = "vpn.example.com";
      f.port = "51820";
    }), null);
    assert.equal(key(fresh((f) => {
      f.address = "203.0.113.1";
      f.hostName = "vpn.example.com";
      f.port = "51820";
    })), "endpointAddressAndHostName");
    // 1.4 has no host-name: a host name (from an import) is refused by name.
    assert.equal(key(fresh((f) => {
      f.hostName = "vpn.example.com";
      f.port = "51820";
    }, CAPS14)), "hostNameUnsupported");
  });

  it("refuses an enabled peer with the interface's own public key (both labs)", () => {
    for (const c of [CAPS14, CAPS15]) {
      const f = editPeer(null, (g) => {
        g.name = "self";
        g.publicKey = ` ${K1} `;
        g.allowedIps = ["10.0.0.5/32"];
      });
      assert.deepEqual(peerProblem(null, f, c, peers, K1), { key: "publicKeyIsInterface", values: { name: "self" } });
      assert.equal(peerProblem(null, { ...f, disabled: true }, c, peers, K1), null);
      assert.equal(peerProblem(null, f, c, peers, null), null);
      assert.equal(peerProblem(null, f, c, peers, K2), null);
    }
    const loaded = peer({ public_key: K1 });
    assert.equal(key(peerProblem(loaded, peerForm(loaded), CAPS15, [loaded], K1)), "publicKeyIsInterface");
    const sp = quickSetupForms({
      interfaceName: "wg1", serverAddress: "10.10.0.1/24", listenPort: "51821", publicEndpoint: "x",
      createClient: true, clientName: "dev", clientAddress: "10.10.0.2/32",
    }, K3, K1);
    assert.equal(key(createProblem(sp.iface, sp.peers, CAPS15, [], K1)), "publicKeyIsInterface");
  });

  it("lets an edited peer keep its own key and mask", () => {
    const loaded = peer({ preshared_key: MASKED_SECRET });
    assert.equal(peerProblem(loaded, peerForm(loaded), CAPS15, [loaded, peers[1]]), null);
    assert.equal(key(peerProblem(loaded, { ...peerForm(loaded), presharedKey: `${MASKED_SECRET}x` }, CAPS15, [loaded, peers[1]])), "secretContainsMask");
    const emptied = editPeer(loaded, (f) => (f.allowedIps = []));
    assert.deepEqual(peerProblem(loaded, emptied, CAPS15, [loaded]), { key: "allowedIpsRequired", values: { name: "phone" } });
  });

  it("blocks deleting the last peer only where the device needs one", () => {
    assert.deepEqual(peerDeleteProblem(iface(), CAPS14), { key: "lastPeer", values: { name: "wg0" } });
    assert.equal(peerDeleteProblem(iface(), CAPS15), null);
    assert.equal(peerDeleteProblem(iface({ peers: [peer(), peer({ name: "b" })] }), CAPS14), null);
  });
});

describe("isWireGuardKey", () => {
  it("accepts exactly Base64 of 32 bytes", () => {
    assert.equal(isWireGuardKey(K1, 32), true);
    assert.equal(isWireGuardKey(K1.slice(0, -1), 32), false);
    assert.equal(isWireGuardKey(`${K1}=`, 32), false);
    assert.equal(isWireGuardKey(K1.replace("/", "_"), 32), false);
    assert.equal(isWireGuardKey("AAAA", 3), true);
  });
});

describe("import", () => {
  const conf = `[Interface]
PrivateKey = ${K1}
Address = 10.0.0.2/32, fd00::2/128
ListenPort = 51820
FwMark = 51820
DNS = 1.1.1.1

[Peer]
PublicKey = ${K2}
PresharedKey = ${K3}
AllowedIPs = 0.0.0.0/0
Endpoint = vpn.example.com:51820
PersistentKeepalive = 25`;

  it("parses FwMark and emits it with the rest of the file", () => {
    const parsed = parseWireGuardConfig(conf);
    assert.equal(parsed.interface.fwmark, "51820");
    const { iface: form, peers } = importForms(parsed, "wg2", ["vpn"]);
    assert.equal(createProblem(form, peers, CAPS15, [iface({ port: "51821" })]), null);
    const batch = interfaceCreateBatch(form, CAPS15, peers);
    assert.deepEqual(batch.operations, [
      { op: "create_interface" },
      { op: "set_interface_address", value: "10.0.0.2/32" },
      { op: "set_interface_address", value: "fd00::2/128" },
      { op: "set_interface_port", value: "51820" },
      { op: "set_interface_private_key", value: K1 },
      { op: "set_interface_fwmark", value: "51820" },
    ]);
    assert.deepEqual(batch.peers[0].operations.map((o) => o.op), [
      "create_peer",
      "set_peer_public_key",
      "set_peer_allowed_ips",
      "set_peer_preshared_key",
      "set_peer_host_name",
      "set_peer_port",
      "set_peer_persistent_keepalive",
    ]);
  });

  it("rejects a host-name endpoint on 1.4, a used port, and duplicate peers in the file", () => {
    const parsed = parseWireGuardConfig(conf);
    const imported = importForms(parsed, "wg2", ["vpn"]);
    assert.deepEqual(createProblem(imported.iface, imported.peers, CAPS14, []), {
      key: "hostNameUnsupported",
      values: { name: "vpn" },
    });
    assert.equal(key(createProblem(imported.iface, imported.peers, CAPS15, [iface({ port: "51820" })])), "portInUse");
    const twice = parseWireGuardConfig(`${conf}\n\n[Peer]\nPublicKey = ${K2}\nAllowedIPs = 10.9.0.0/24`);
    const forms = importForms(twice, "wg2", ["a", "b"]);
    assert.deepEqual(createProblem(forms.iface, forms.peers, CAPS15, []), {
      key: "publicKeyDuplicate",
      values: { name: "b", other: "a" },
    });
  });

  it("checks the paste step with the preview step's suggested names", () => {
    const parsed = parseWireGuardConfig(conf);
    const names = [firstFreeName("wg", ["wg0"]), importPeerNames(parsed)] as const;
    assert.deepEqual(names, ["wg1", ["vpn-example-com"]]);
    assert.equal(importProblem(parsed, names[0], names[1], CAPS15, [iface({ port: "1" })]), null);
    // The same checks as the save: MTU, keepalive, keys, the missing private key.
    const bad = (text: string, c = CAPS15) =>
      key(importProblem(parseWireGuardConfig(text), "wg1", importPeerNames(parseWireGuardConfig(text)), c, []));
    assert.equal(bad(conf.replace("DNS = 1.1.1.1", "MTU = 20")), "mtuRange");
    assert.equal(bad(conf.replace("PersistentKeepalive = 25", "PersistentKeepalive = 0")), "keepaliveRange");
    assert.equal(bad(conf.replace(`PrivateKey = ${K1}\n`, "")), "privateKeyRequired");
    assert.equal(bad(conf.replace(`PublicKey = ${K2}`, "PublicKey = abc")), "publicKeyInvalid");
    assert.equal(bad(conf.replace("Endpoint = vpn.example.com:51820", "Endpoint = 203.0.113.1")), "endpointIncomplete");
    assert.equal(bad(conf.replace(/\n\[Peer\][\s\S]*$/, ""), CAPS14), "peerRequired");
  });

  it("gives repeated suggested peer names a suffix", () => {
    const twice = parseWireGuardConfig(`${conf}\n\n[Peer]\nPublicKey = ${K4}\nAllowedIPs = 10.9.0.0/24\nEndpoint = vpn.example.com:51821`);
    assert.deepEqual(importPeerNames(twice), ["vpn-example-com", "vpn-example-com-2"]);
  });

  it("files an endpoint host that looks like an address under address, other text under host-name", () => {
    const endpoint = (value: string) => {
      const [p] = parseWireGuardConfig(conf.replace("vpn.example.com:51820", value)).peers;
      return { address: p.endpoint_address, hostName: p.endpoint_hostname, port: p.endpoint_port };
    };
    assert.deepEqual(endpoint("203.0.113.1:51820"), { address: "203.0.113.1", hostName: undefined, port: "51820" });
    // Only digits and dots is an address the lab refuses, not a host name: it goes to address,
    // where the endpoint address check names it.
    assert.deepEqual(endpoint("300.1.1.1:51820"), { address: "300.1.1.1", hostName: undefined, port: "51820" });
    assert.deepEqual(endpoint("010.0.0.1:51820"), { address: "010.0.0.1", hostName: undefined, port: "51820" });
    assert.deepEqual(endpoint("vpn.example.com:51820"), { address: undefined, hostName: "vpn.example.com", port: "51820" });
    assert.deepEqual(endpoint("[2001:db8::1]:51820"), { address: "2001:db8::1", hostName: undefined, port: "51820" });
    assert.deepEqual(endpoint("[fe80::1%eth0]:51820"), { address: "fe80::1%eth0", hostName: undefined, port: "51820" });
    // `wg` takes the brackets off any host, not only an IPv6 address.
    assert.deepEqual(endpoint("[vpn.example.com]:51820"), { address: undefined, hostName: "vpn.example.com", port: "51820" });
    assert.deepEqual(endpoint("[203.0.113.1]:51820"), { address: "203.0.113.1", hostName: undefined, port: "51820" });
    // An IPv6 or link-local address stays whole when the text before its last colon is no address.
    assert.deepEqual(endpoint("2001:db8::1"), { address: "2001:db8::1", hostName: undefined, port: undefined });
    assert.deepEqual(endpoint("fe80::1%eth0"), { address: "fe80::1%eth0", hostName: undefined, port: undefined });
    assert.deepEqual(endpoint("::1"), { address: "::1", hostName: undefined, port: undefined });
    // When the text before the last colon is itself an address, the rest is the port, as `wg` reads it.
    assert.deepEqual(endpoint("2001:db8::1:443"), { address: "2001:db8::1", hostName: undefined, port: "443" });
    assert.deepEqual(endpoint("2001:db8::1:51820"), { address: "2001:db8::1", hostName: undefined, port: "51820" });
    assert.deepEqual(endpoint("::1:7"), { address: "::1", hostName: undefined, port: "7" });
    assert.deepEqual(endpoint("fe80::1%eth0:443"), { address: "fe80::1%eth0", hostName: undefined, port: "443" });
    // Text with colons that is no address either way is split, and the save check refuses the host.
    assert.deepEqual(endpoint("a:b:c"), { address: "a:b", hostName: undefined, port: "c" });
    // An unbracketed link-local with a port splits at the last colon, as `wg` does.
    assert.deepEqual(endpoint("fe80::1%eth0:51820"), { address: "fe80::1%eth0", hostName: undefined, port: "51820" });
    for (const c of [CAPS14, CAPS15]) {
      const parsed = parseWireGuardConfig(conf.replace("vpn.example.com:51820", "fe80::1%eth0:51820"));
      assert.deepEqual(importForms(parsed, "wg1", importPeerNames(parsed)).peers.map((p) => peerProblem(null, p, c, [])), [null]);
    }
  });

  it("refuses an import whose endpoint address the lab refuses, on both versions", () => {
    for (const c of [CAPS14, CAPS15]) {
      for (const bad of ["300.1.1.1", "010.0.0.1"]) {
        const parsed = parseWireGuardConfig(conf.replace("vpn.example.com:51820", `${bad}:51820`));
        assert.deepEqual(importForms(parsed, "wg1", importPeerNames(parsed)).peers.map((p) => peerProblem(null, p, c, [])), [
          { key: "endpointAddressInvalid", values: { name: importPeerNames(parsed)[0], value: bad } },
        ], `${bad} ${c.version}`);
        assert.equal(key(importProblem(parsed, "wg1", importPeerNames(parsed), c, [])), "endpointAddressInvalid");
      }
    }
  });

  it("keeps a bare endpoint host so the save check can flag the missing port", () => {
    const parsed = parseWireGuardConfig(conf.replace("vpn.example.com:51820", "[2001:db8::1]"));
    assert.equal(parsed.peers[0].endpoint_address, "2001:db8::1");
    assert.equal(parsed.peers[0].endpoint_port, undefined);
  });

  it("ends a line at its first #, as wg(8) does", () => {
    const commented = conf
      .split("\n")
      .map((line) => (line ? `${line} # note` : line))
      .join("\n");
    // No space before the #, and comment text that reads like config: a list, a key, a section, a second #.
    const tricky = conf
      .replace("ListenPort = 51820", "ListenPort = 51820#default")
      .replace("fd00::2/128", "fd00::2/128 # was 10.0.0.3/32, fd00::3/128")
      .replace("DNS = 1.1.1.1", "DNS = 1.1.1.1\n#MTU = 20\n  # FwMark = 7\n#PostUp = true")
      .replace("[Peer]", `# [Peer]\n\t# PublicKey = ${K4}\n[Peer]#laptop = home`)
      .replace(`PublicKey = ${K2}`, `PublicKey = ${K2} # old # ${K4}`)
      .replace("PersistentKeepalive = 25", "PersistentKeepalive = 25 # Endpoint = 203.0.113.9:1");
    for (const text of [commented, tricky]) {
      const parsed = parseWireGuardConfig(text);
      assert.deepEqual(parsed, parseWireGuardConfig(conf));
      assert.equal(importProblem(parsed, "wg1", importPeerNames(parsed), CAPS15, []), null);
    }
    // A hook line is one whatever follows its #; only a commented-out one is not.
    assert.deepEqual(parseWireGuardConfig(conf).interface.scripts, []);
    assert.deepEqual(parseWireGuardConfig(conf.replace("DNS = 1.1.1.1", "PostUp = ip rule add # table 7")).interface.scripts, ["PostUp"]);
    // Each hook key is named once, by its wg-quick name; a [Peer] has no hooks.
    const hooks = parseWireGuardConfig(`${conf.replace("DNS = 1.1.1.1", "predown = a\nPREUP = b\nPreDown =\nPostDown = c\nPostUp = d")}\nPostUp = e`);
    assert.deepEqual([hooks.interface.scripts, hooks.unknown_entries], [["PreDown", "PreUp", "PostDown", "PostUp"], ["[Peer] PostUp"]]);
  });

  it("reads section headers as wg(8) compares them, in any order", () => {
    const peerBlock = conf.slice(conf.indexOf("[Peer]"));
    const interfaceBlock = conf.slice(0, conf.indexOf("[Peer]"));
    // A [Peer] above [Interface] is kept.
    assert.deepEqual(parseWireGuardConfig(`${peerBlock}\n${interfaceBlock}`), parseWireGuardConfig(conf));
    for (const [from, to] of [["[Peer]", "[ Peer ]"], ["[Peer]", "[PEER]\t"], ["[Interface]", " [ inter face ]"]]) {
      assert.deepEqual(parseWireGuardConfig(conf.replace(from, to)), parseWireGuardConfig(conf), to);
    }
    // Anything else in brackets is another section: named once, its keys not read.
    for (const header of ["[Peer]x", "[Peers]", "[Interface", "[Interface]x"]) {
      const parsed = parseWireGuardConfig(`${conf}\n${header}\nPublicKey = ${K4}\nFoo = 1\n${header}\nListenPort = 1`);
      assert.deepEqual(parsed, { ...parseWireGuardConfig(conf), unknown_entries: [header] }, header);
    }
  });

  it("lists what it does not read", () => {
    const parsed = parseWireGuardConfig(
      `Orphan = 1\n${conf.replace("DNS = 1.1.1.1", "Table = off\nSaveConfig = true\ntable = 7\nnot a setting")}\nPreshardKey = ${K3}\n[Peer]\nPublicKey = ${K4}\nPreshardKey = ${K3}\nListenPort = 7\nnot a setting`,
    );
    assert.deepEqual(parsed.unknown_entries, [
      "Orphan", "Table", "SaveConfig", "table", "not a setting", "[Peer] PreshardKey", "[Peer] ListenPort", "[Peer] not a setting",
    ]);
    assert.deepEqual(parsed.empty_keys, []);
    assert.deepEqual(parseWireGuardConfig(conf).unknown_entries, []);
    // A line without a key is named by its text; this import lists a wg-quick key without `=` and does not read it.
    const odd = parseWireGuardConfig(`= 1\n${conf.replace("DNS = 1.1.1.1", "MTU = 1400\nMTU\nAddress\nDNS\nPostUp\n= 2\nM T U = 9")}\n=3\nAddress = 10.0.0.9/32`);
    assert.deepEqual(odd.unknown_entries, ["= 1", "MTU", "Address", "DNS", "PostUp", "= 2", "M T U", "[Peer] =3", "[Peer] Address"]);
    assert.deepEqual([odd.interface.mtu, odd.interface.has_dns, odd.interface.scripts], ["1400", false, []]);
  });

  it("reads a wg key whatever whitespace is inside it, as wg(8) does", () => {
    const spaced = conf
      .replace("PrivateKey", "Private Key")
      .replace("ListenPort", "listen\tport")
      .replace("FwMark", "Fw Mark")
      .replace("PublicKey", "P ublicKe y")
      .replace("PresharedKey", "Preshared Key")
      .replace("AllowedIPs", "Allowed IPs")
      .replace("Endpoint", "End point")
      .replace("PersistentKeepalive", "Persistent Keepalive");
    assert.deepEqual(parseWireGuardConfig(spaced), parseWireGuardConfig(conf));
    assert.deepEqual(parseWireGuardConfig(conf.replace("ListenPort = 51820", "Listen Port =")).empty_keys, ["[Interface] Listen Port"]);
    // A key of one section is not a key of the other.
    const crossed = parseWireGuardConfig(conf.replace("DNS = 1.1.1.1", `PublicKey = ${K4}`));
    assert.deepEqual([crossed.unknown_entries, crossed.peers.length], [["PublicKey"], 1]);
  });

  it("drops no line without a trace", () => {
    const base = parseWireGuardConfig(conf);
    const peerStart = conf.indexOf("[Peer]");
    const lines = ["= 5", "MTU", "Address", "DNS", "word", "Preshared Key", "Listen Port", "Endpoint", "PublicKey =", "FwMark=", "Table = off", "[x]", "x = 1", "constructor = 1", "__proto__ = 1", "toString", "hasOwnProperty ="];
    for (const line of lines) {
      for (const text of [`${line}\n${conf}`, `${conf.slice(0, peerStart)}${line}\n${conf.slice(peerStart)}`, `${conf}\n${line}`]) {
        const parsed = parseWireGuardConfig(text);
        assert.equal(parsed.unknown_entries.length + parsed.empty_keys.length, 1, text);
        assert.deepEqual({ ...parsed, unknown_entries: [], empty_keys: [] }, base, text);
      }
    }
  });

  it("removes the whitespace of a wg value, as wg(8) does", () => {
    const spaced = conf
      .replace(`PrivateKey = ${K1}`, `PrivateKey = ${K1.slice(0, 9)} ${K1.slice(9)}`)
      .replace("ListenPort = 51820", "ListenPort = 51 820")
      .replace("FwMark = 51820", "FwMark = 5\t1820")
      .replace(`PublicKey = ${K2}`, `PublicKey = ${K2.slice(0, 5)}  ${K2.slice(5)}`)
      .replace(`PresharedKey = ${K3}`, `PresharedKey = ${K3.slice(0, 5)} ${K3.slice(5)}`)
      .replace("AllowedIPs = 0.0.0.0/0", "AllowedIPs = 0.0.0.0 / 0")
      .replace("vpn.example.com:51820", "vpn.example.com : 51820")
      .replace("PersistentKeepalive = 25", "PersistentKeepalive = 2 5");
    assert.deepEqual(parseWireGuardConfig(spaced), parseWireGuardConfig(conf));
    // An address before a spaced colon is still an address, not a host name.
    for (const [value, address] of [["1.2.3.4 :51820", "1.2.3.4"], ["300.1.1.1 : 51820", "300.1.1.1"], ["[ 2001:db8::1 ] :51820", "2001:db8::1"]]) {
      const [p] = parseWireGuardConfig(conf.replace("vpn.example.com:51820", value)).peers;
      assert.deepEqual([p.endpoint_address, p.endpoint_hostname, p.endpoint_port], [address, undefined, "51820"], value);
    }
  });

  it("refuses an Endpoint it cannot split, also after one it could", () => {
    for (const value of ["[2001:db8::1:51820", "[2001:db8::1", ":", "[]", "[ ]", "[]:", "[]:51820", "[ ]:51820", ":51820", "["]) {
      for (const text of [conf.replace("vpn.example.com:51820", value), `${conf}\nEndpoint = ${value}`]) {
        const parsed = parseWireGuardConfig(text);
        assert.equal(parsed.peers[0].raw_endpoint, value.replace(" ", ""));
        for (const c of [CAPS14, CAPS15]) {
          assert.match(String(key(importProblem(parsed, "wg1", importPeerNames(parsed), c, []))), /^endpoint/, `${value} ${c.version}`);
        }
      }
    }
  });

  it("refuses a wg key without a value, and takes an empty wg-quick key as unset", () => {
    const problemOf = (text: string) => {
      const parsed = parseWireGuardConfig(text);
      return importProblem(parsed, "wg1", importPeerNames(parsed), CAPS15, []);
    };
    const lines = {
      Interface: [`PrivateKey = ${K1}`, "ListenPort = 51820", "FwMark = 51820"],
      Peer: [`PublicKey = ${K2}`, `PresharedKey = ${K3}`, "AllowedIPs = 0.0.0.0/0", "Endpoint = vpn.example.com:51820", "PersistentKeepalive = 25"],
    };
    for (const [section, known] of Object.entries(lines)) {
      for (const line of known) {
        const name = line.split(" ")[0];
        for (const empty of [`${name} =`, `${name}= # ask the admin`, name]) {
          assert.ok(conf.includes(line), line);
          // The earlier value does not stand in for the empty line.
          const text = conf.replace(line, `${line}\n${empty}`);
          assert.deepEqual(parseWireGuardConfig(text).empty_keys, [`[${section}] ${name}`]);
          assert.deepEqual(problemOf(text), { key: "importValueMissing", values: { key: `[${section}] ${name}` } }, empty);
        }
      }
    }
    const unset = parseWireGuardConfig(conf.replace("DNS = 1.1.1.1", "MTU = # default\nAddress =\nDNS ="));
    assert.deepEqual(unset, { ...parseWireGuardConfig(conf), interface: { ...parseWireGuardConfig(conf).interface, mtu: "", has_dns: false } });
    // An empty Address or DNS adds nothing to the earlier lines; an empty MTU replaces the earlier one.
    const later = parseWireGuardConfig(conf.replace("DNS = 1.1.1.1", "DNS = 1.1.1.1\nDNS =\nAddress =\nMTU = 1400\nMTU ="));
    assert.deepEqual(later, { ...parseWireGuardConfig(conf), interface: { ...parseWireGuardConfig(conf).interface, mtu: "" } });
    // An AllowedIPs list with an empty entry is refused whole.
    for (const list of [",", ", ,", "10.9.0.0/24,", ",10.9.0.0/24", "10.9.0.0/24,,10.8.0.0/24"]) {
      const text = `${conf}\nAllowedIPs = ${list}`;
      assert.deepEqual(parseWireGuardConfig(text), { ...parseWireGuardConfig(conf), empty_keys: ["[Peer] AllowedIPs"] }, list);
      assert.equal(key(problemOf(text)), "importValueMissing", list);
    }
    assert.equal(importProblem(unset, "wg1", importPeerNames(unset), CAPS15, []), null);
  });

  it("lets a repeated key replace the earlier value, and a repeated list key add to it", () => {
    const parsed = parseWireGuardConfig(
      conf
        .replace("ListenPort = 51820", "ListenPort = 1\nListenPort = 51820")
        .replace("Endpoint = vpn.example.com:51820", "Endpoint = 203.0.113.1:5\nEndpoint = [2001:db8::1]\nEndpoint = vpn.example.com:51820")
        .replace("Address = 10.0.0.2/32, fd00::2/128", "Address = 10.0.0.2/32\nAddress = fd00::2/128")
        .replace("AllowedIPs = 0.0.0.0/0", "AllowedIPs = 0.0.0.0/0\nAllowedIPs = ::/0 , 10.9.0.0/24"),
    );
    const expected = parseWireGuardConfig(conf);
    expected.peers[0].allowed_ips = ["0.0.0.0/0", "::/0", "10.9.0.0/24"];
    assert.deepEqual(parsed, expected);
    const flipped = parseWireGuardConfig(conf.replace("Endpoint = vpn.example.com:51820", "Endpoint = vpn.example.com:51820\nEndpoint = 203.0.113.1:5"));
    assert.deepEqual(
      [flipped.peers[0].endpoint_address, flipped.peers[0].endpoint_hostname, flipped.peers[0].endpoint_port, flipped.peers[0].raw_endpoint],
      ["203.0.113.1", undefined, "5", "203.0.113.1:5"],
    );
    assert.equal(importProblem(flipped, "wg1", importPeerNames(flipped), CAPS15, []), null);
    const [bare] = parseWireGuardConfig(conf.replace("Endpoint = vpn.example.com:51820", "Endpoint = 203.0.113.1:5\nEndpoint = [2001:db8::1]")).peers;
    assert.deepEqual([bare.endpoint_address, bare.endpoint_port], ["2001:db8::1", undefined]);
  });

  it("splits Address at commas and whitespace, as wg-quick does", () => {
    for (const value of ["10.0.0.2/32 fd00::2/128", "10.0.0.2/32,fd00::2/128", "10.0.0.2/32 ,\tfd00::2/128 ,"]) {
      assert.deepEqual(parseWireGuardConfig(conf.replace("10.0.0.2/32, fd00::2/128", value)), parseWireGuardConfig(conf), value);
    }
  });
});

describe("client config and quick setup", () => {
  const input = {
    name: "phone2",
    privateKey: K1,
    publicKey: K4,
    address: "10.0.0.9/32",
    endpoint: "vpn.example.com",
    endpointPort: "",
  };
  const SERVER = K3;

  it("needs an endpoint port when the interface has none, and a new peer name", () => {
    assert.equal(clientConfigProblem(iface(), input, CAPS15, SERVER), null);
    assert.equal(key(clientConfigProblem(iface({ port: null }), input, CAPS15, SERVER)), "serverPortRequired");
    assert.equal(key(clientConfigProblem(iface({ port: null }), { ...input, endpointPort: "0" }, CAPS15, SERVER)), "serverPortRange");
    assert.equal(clientConfigProblem(iface({ port: null }), { ...input, endpointPort: "443" }, CAPS15, SERVER), null);
    assert.deepEqual(clientConfigProblem(iface(), { ...input, name: "phone" }, CAPS15, SERVER), {
      key: "peerExists",
      values: { name: "phone" },
    });
    assert.equal(key(clientConfigProblem(iface(), { ...input, endpoint: " " }, CAPS15, SERVER)), "endpointRequired");
  });

  it("needs the generated client keys", () => {
    assert.equal(key(clientConfigProblem(iface(), { ...input, privateKey: " " }, CAPS15, SERVER)), "clientPrivateKeyRequired");
  });

  it("rejects a client whose public key is the interface's own", () => {
    assert.deepEqual(clientConfigProblem(iface(), { ...input, publicKey: SERVER }, CAPS15, SERVER), {
      key: "publicKeyIsInterface",
      values: { name: "phone2" },
    });
  });

  it("writes one client .conf, with DNS only when given", () => {
    const parts = {
      privateKey: ` ${K1} `,
      address: " 10.0.0.9/32 ",
      serverPublicKey: SERVER,
      endpoint: " vpn.example.com ",
      port: "51820",
    };
    assert.equal(
      clientConfigText({ ...parts, dns: " 1.1.1.1 " }),
      [
        "[Interface]",
        `PrivateKey = ${K1}`,
        "Address = 10.0.0.9/32",
        "DNS = 1.1.1.1",
        "",
        "[Peer]",
        `PublicKey = ${SERVER}`,
        "Endpoint = vpn.example.com:51820",
        "AllowedIPs = 0.0.0.0/0, ::/0",
        "PersistentKeepalive = 25",
      ].join("\n"),
    );
    assert.equal(clientConfigText({ ...parts, dns: "  " }).includes("DNS"), false);
  });

  it("brackets a bare IPv6 endpoint, leaves hosts, IPv4 and brackets alone", () => {
    const endpoint = (host: string) =>
      clientConfigText({ privateKey: K1, address: "10.0.0.9/32", serverPublicKey: SERVER, endpoint: host, port: "51820" })
        .split("\n")
        .find((line) => line.startsWith("Endpoint = "));
    assert.equal(endpoint(" 2001:db8::1 "), "Endpoint = [2001:db8::1]:51820");
    assert.equal(endpoint("[2001:db8::1]"), "Endpoint = [2001:db8::1]:51820");
    assert.equal(endpoint("203.0.113.1"), "Endpoint = 203.0.113.1:51820");
    assert.equal(endpoint("vpn.example.com"), "Endpoint = vpn.example.com:51820");
  });

  it("suggests the next client address no peer or interface address uses", () => {
    const wg = iface({
      addresses: ["10.0.0.1/24"],
      peers: [peer({ allowed_ips: ["10.0.0.2/32"] }), peer({ name: "b", allowed_ips: ["10.0.0.4/32", "192.168.1.0/24"] })],
    });
    assert.equal(nextClientAddress(wg), "10.0.0.3/32");
    assert.equal(nextClientAddress({ ...wg, peers: [...wg.peers, peer({ name: "c", allowed_ips: ["10.0.0.3/32"] })] }), "10.0.0.5/32");
    assert.equal(nextClientAddress(iface({ addresses: ["fd00::1/64"] })), "");
    assert.equal(nextClientAddress(null), "");
  });

  it("suggests only a free host inside the first IPv4 interface prefix", () => {
    // The first IPv4 address, not addresses[0].
    assert.equal(nextClientAddress(iface({ addresses: ["fd00::1/64", "10.1.0.9/24"], peers: [] })), "10.1.0.1/32");
    // Not the network or broadcast address; none when the prefix is full.
    const full = (peers: WireGuardPeer[]) => nextClientAddress(iface({ addresses: ["10.2.0.1/30"], peers }));
    assert.equal(full([]), "10.2.0.2/32");
    assert.equal(full([peer({ allowed_ips: ["10.2.0.2/32"] })]), "");
    assert.equal(nextClientAddress(iface({ addresses: ["10.3.0.0/31"], peers: [] })), "");
    assert.equal(nextClientAddress(iface({ addresses: ["10.3.0.1/32"], peers: [] })), "");
    // Only a peer /32 uses a host; a wider allowed IP does not.
    assert.equal(nextClientAddress(iface({ addresses: ["10.4.0.1/24"], peers: [peer({ allowed_ips: ["10.4.0.0/24"] })] })), "10.4.0.2/32");
    // A host past the interface's own address in a wider prefix, and past an octet boundary.
    const used = Array.from({ length: 254 }, (_, i) => `10.5.0.${i + 1}/32`);
    assert.equal(nextClientAddress(iface({ addresses: ["10.5.0.1/23"], peers: [peer({ allowed_ips: used })] })), "10.5.0.255/32");
  });

  it("adds the client as a peer with a keepalive", () => {
    assert.deepEqual(peerCreateBatch("wg0", clientPeerForm(" phone2 ", K4, " 10.0.0.9/32 "), CAPS15).peers[0].operations, [
      { op: "create_peer" },
      { op: "set_peer_public_key", value: K4 },
      { op: "set_peer_allowed_ips", value: "10.0.0.9/32" },
      { op: "set_peer_persistent_keepalive", value: "25" },
    ]);
  });

  it("checks the wizard steps and builds one batch", () => {
    const setup: QuickSetupInput = {
      interfaceName: "wg1",
      serverAddress: "10.10.0.1/24",
      listenPort: "51821",
      publicEndpoint: "vpn.example.com",
      createClient: true,
      clientName: "my-device",
      clientAddress: "10.10.0.2/32",
    };
    assert.equal(quickSetupServerProblem(setup, CAPS14, [iface()]), null);
    assert.equal(key(quickSetupServerProblem({ ...setup, listenPort: "51820" }, CAPS14, [iface()])), "portInUse");
    assert.equal(quickSetupServerProblem({ ...setup, createClient: false }, CAPS15, []), null);
    assert.equal(key(quickSetupClientProblem({ ...setup, clientName: "my device" }, CAPS15)), "peerNameSpaces");
    const { iface: form, peers } = quickSetupForms(setup, K1, K2);
    assert.equal(createProblem(form, peers, CAPS14, [iface()]), null);
    const batch = interfaceCreateBatch(form, CAPS14, peers);
    assert.equal(batch.interface, "wg1");
    assert.deepEqual(batch.peers.map((g) => g.peer), ["my-device"]);
    const dual = quickSetupForms({ ...setup, serverAddress: "10.10.0.1/24, fd10::1/64" }, K1, K2);
    assert.deepEqual(
      interfaceCreateBatch(dual.iface, CAPS14, dual.peers).operations
        .filter((o) => o.op === "set_interface_address").map((o) => o.value),
      ["10.10.0.1/24", "fd10::1/64"],
    );
  });
});

describe("service", () => {
  function stub() {
    const sent: [string, WireGuardBatchOperation[], PeerBatchGroup[]][] = [];
    const service = Object.create(wireguardService) as typeof wireguardService;
    service.batchConfigure = async (name: string, operations: WireGuardBatchOperation[], peers: PeerBatchGroup[] = []) => {
      sent.push([name, operations, peers]);
      return { success: true };
    };
    return { service, sent };
  }

  it("sends the exact normalized diff for every action", async () => {
    const { service, sent } = stub();
    const loaded = iface({ description: "office" });
    await service.updateInterface(loaded, interfaceForm(loaded), CAPS15);
    await service.updateInterface(
      loaded,
      editInterface(loaded, (f) => {
        f.description = "  ";
        f.privateKey = ` ${MASKED_SECRET} `;
        f.addresses = [" 10.0.0.1/24 ", " 10.0.0.9/24 "];
      }),
      CAPS15,
    );
    await service.createInterface(
      editInterface(null, (f) => {
        f.name = " wg4 ";
        f.privateKey = K1;
      }),
      CAPS14,
      [editPeer(null, (f) => {
        f.name = "a";
        f.publicKey = K2;
        f.allowedIps = ["10.0.0.2/32"];
      })],
    );
    await service.deleteInterface("wg0");
    const p = peer({ preshared_key: MASKED_SECRET });
    await service.updatePeer("wg0", p, editPeer(p, (f) => (f.presharedKey = "")), CAPS15);
    await service.createPeer("wg0", editPeer(null, (f) => {
      f.name = " b ";
      f.publicKey = K3;
      f.allowedIps = ["10.0.0.3/32"];
    }), CAPS15);
    await service.deletePeer("wg0", "phone");
    assert.deepEqual(sent, [
      ["wg0", [], []],
      [
        "wg0",
        [
          { op: "delete_interface_description" },
          { op: "set_interface_address", value: "10.0.0.9/24" },
        ],
        [],
      ],
      [
        "wg4",
        [{ op: "create_interface" }, { op: "set_interface_private_key", value: K1 }],
        [{ peer: "a", operations: [
          { op: "create_peer" },
          { op: "set_peer_public_key", value: K2 },
          { op: "set_peer_allowed_ips", value: "10.0.0.2/32" },
        ] }],
      ],
      ["wg0", [{ op: "delete_interface" }], []],
      ["wg0", [], [{ peer: "phone", operations: [{ op: "delete_peer_preshared_key" }] }]],
      ["wg0", [], [{ peer: "b", operations: [
        { op: "create_peer" },
        { op: "set_peer_public_key", value: K3 },
        { op: "set_peer_allowed_ips", value: "10.0.0.3/32" },
      ] }]],
      ["wg0", [], [{ peer: "phone", operations: [{ op: "delete_peer" }] }]],
    ]);
  });
});

describe("batchConfigure", () => {
  async function withPost(
    reply: (endpoint: string) => Promise<unknown>,
    run: (posts: unknown[]) => Promise<void>,
  ) {
    const posts: unknown[] = [];
    const originalPost = apiClient.post;
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return reply(endpoint);
    }) as typeof apiClient.post;
    try {
      await run(posts);
    } finally {
      apiClient.post = originalPost;
    }
  }

  it("makes no POST when no group has ops", async () => {
    await withPost(async () => ({ success: true }), async (posts) => {
      assert.deepEqual(await wireguardService.batchConfigure("wg0", [], [{ peer: "a", operations: [] }]), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts one batch without empty peer groups, then refreshes", async () => {
    await withPost(async () => ({ success: true }), async (posts) => {
      await wireguardService.batchConfigure("wg0", [], [
        { peer: "a", operations: [{ op: "delete_peer" }] },
        { peer: "b", operations: [] },
      ]);
      assert.deepEqual(posts, [
        ["/vyos/vpn/wireguard/batch", { interface: "wg0", operations: [], peers: [{ peer: "a", operations: [{ op: "delete_peer" }] }] }],
        ["/vyos/config/refresh", undefined],
      ]);
    });
  });

  it("keeps the commit result when the refresh fails", async () => {
    await withPost(
      async (endpoint) => {
        if (endpoint === "/vyos/config/refresh") throw { message: "refresh down" };
        return { success: true, data: { message: "ok" } };
      },
      async () => {
        assert.deepEqual(await wireguardService.batchConfigure("wg0", [{ op: "delete_interface" }]), {
          success: true,
          data: { message: "ok" },
        });
      },
    );
  });

  it("throws the device error on a rejected commit", async () => {
    await withPost(async () => ({ success: false, error: "Commit failed" }), async (posts) => {
      await assert.rejects(wireguardService.batchConfigure("wg0", [{ op: "delete_interface" }]), (err) => {
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        assert.equal(caughtMessage(err, "fallback"), "Commit failed");
        return true;
      });
      assert.equal(posts.length, 1);
    });
  });

  it("surfaces a rejected commit through caughtMessage from every service action", async () => {
    await withPost(async (endpoint) => {
      assert.equal(endpoint, "/vyos/vpn/wireguard/batch");
      return { success: false, error: "Peer \"a\" is missing its public key" };
    }, async (posts) => {
      const loaded = iface();
      const newPeer = editPeer(null, (f) => {
        f.name = "b";
        f.publicKey = K3;
        f.allowedIps = ["10.0.0.3/32"];
      });
      for (const call of [
        () => wireguardService.createInterface(editInterface(null, (f) => (f.privateKey = K1)), CAPS15),
        () => wireguardService.updateInterface(loaded, editInterface(loaded, (f) => (f.mtu = "1400")), CAPS15),
        () => wireguardService.deleteInterface("wg0"),
        () => wireguardService.createPeer("wg0", newPeer, CAPS15),
        () => wireguardService.updatePeer("wg0", peer(), editPeer(peer(), (f) => (f.description = "x")), CAPS15),
        () => wireguardService.deletePeer("wg0", "phone"),
      ]) {
        let caught: unknown = null;
        try {
          await call();
        } catch (err) {
          caught = err;
        }
        assert.ok(caught, "the call throws");
        assert.equal(caughtMessage(caught, "fallback"), "Peer \"a\" is missing its public key");
      }
      // No refresh after a refused commit.
      assert.equal(posts.length, 6);
    });
    // A save check's own Error still shows through the same catch.
    assert.equal(caughtMessage(new Error("checked"), "fallback"), "checked");
  });

  it("gives the translated fallback when the device rejects with no text", async () => {
    await withPost(async () => ({ success: false }), async () => {
      await assert.rejects(wireguardService.batchConfigure("wg0", [{ op: "delete_interface" }]), (err) => {
        assert.equal(caughtMessage(err, "fallback"), "fallback");
        return true;
      });
    });
  });
});

describe("dialogs", () => {
  const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
  const read = (file: string) => readFileSync(join(FRONTEND, "src/components/vpn", file), "utf8");

  it("name the peer in front of the common text of its description problem", () => {
    const hook = read("wireguard-problem.ts");
    assert.match(
      hook,
      /if \(isDescriptionProblem\(problem\.key\)\) \{\s*const line = tc\(problem\.key, problem\.values\);\s*const name = problem\.values\?\.name;\s*return name === undefined \? line : tc\("rowError", \{ name, error: line \}\);/,
    );
  });

  it("scroll their body inside the 90vh frame and show the backend's text, not client English", () => {
    for (const file of [
      "InterfaceModal.tsx",
      "PeerModal.tsx",
      "GenerateClientConfigModal.tsx",
      "QuickSetupWizard.tsx",
      "ImportConfigModal.tsx",
    ]) {
      const src = read(file);
      assert.doesNotMatch(src, /ScrollArea|answeredMessage/, file);
      assert.match(src, /<DialogContent className="[^"]*\bmax-h-\[90vh\] flex flex-col\b[^"]*">/, file);
      assert.match(src, /<div className="flex-1 min-h-0 overflow-y-auto pr-4">/, file);
      assert.match(src, /caughtMessage\(err, /, file);
    }
  });

  it("edit ip and ipv6 adjust-mss through the shared field, with no local mode Select", () => {
    const src = read("InterfaceModal.tsx");
    const fields = src.match(/<AdjustMssField[\s\S]*?\/>/g) ?? [];
    assert.equal(fields.length, 2);
    assert.match(fields[0], /id="wg-mss"\s+value=\{form\.mss\}\s+onChange=\{\(mss\) => update\(\{ mss \}\)\}/);
    assert.match(fields[1], /id="wg-ipv6Mss"\s+value=\{form\.ipv6\.mss\}\s+onChange=\{\(mss\) => updateIpv6\(\{ mss \}\)\}/);
    for (const field of fields) {
      assert.match(field, /range=\{wireguardRange\(capabilities, "adjust_mss"\)\}/);
      assert.match(field, /keywords=\{capabilities\?\.values\.adjust_mss_keywords\}/);
    }
    assert.doesNotMatch(src, /mssMode|mssCustom|MSS_NONE|MSS_CUSTOM|mssField/);
    const saveOps = readFileSync(join(FRONTEND, "src/lib/api/wireguard-save-ops.ts"), "utf8");
    assert.doesNotMatch(saveOps, /mssMode|mssValue|MSS_NONE|MSS_CUSTOM|"adjust_mss"/);
    assert.match(saveOps, /adjustMssProblem\(n\.mss, "ipAdjustMssInvalid", caps\.ranges\.adjust_mss,/);
    assert.match(saveOps, /adjustMssProblem\(v6\.mss, "ipv6AdjustMssInvalid", caps\.ranges\.adjust_mss,/);
  });
});

describe("numeric leaves are sent as plain decimals", () => {
  const padded = (f: InterfaceForm) => {
    f.port = "051821";
    f.mtu = "01420";
    f.fwmark = "007";
    f.mss = "01380";
    f.maxDnsRetry = "05";
    f.ip.arpCacheTimeout = "030";
    f.ipv6.mss = "01360";
    f.ipv6.baseReachableTime = "030";
    f.ipv6.dadTransmits = "02";
  };
  const plain = [
    { op: "set_interface_port", value: "51821" },
    { op: "set_interface_mtu", value: "1420" },
    { op: "set_interface_fwmark", value: "7" },
    { op: "set_interface_mss_clamping", value: "1380" },
    { op: "set_interface_max_dns_retry", value: "5" },
    { op: "set_interface_ip_arp_cache_timeout", value: "30" },
    { op: "set_interface_ipv6_adjust_mss", value: "1360" },
    { op: "set_interface_ipv6_base_reachable_time", value: "30" },
    { op: "set_interface_ipv6_dup_addr_detect_transmits", value: "2" },
  ];

  it("a typed interface number loses its leading zeros, on edit and on create", () => {
    const form = editInterface(iface(), padded);
    assert.equal(interfaceProblem(iface(), form, CAPS15, [iface()]), null);
    assert.deepEqual(interfaceUpdateBatch(iface(), form, CAPS15).operations, plain);
    const created = interfaceCreateBatch(editInterface(null, (f) => { padded(f); f.privateKey = K1; }), CAPS15).operations;
    for (const op of plain) assert.ok(created.some((o) => o.op === op.op && o.value === op.value), op.op);
  });

  it("a stored padded number against the same number typed plain is no change, either way round", () => {
    const stored = iface({
      port: "051821", mtu: "01420", fwmark: "007", mss_clamping: "01380", max_dns_retry: "05",
      ip: { ...iface().ip, arp_cache_timeout: "030" },
      ipv6: { ...iface().ipv6, adjust_mss: "01360", base_reachable_time: "030", dup_addr_detect_transmits: "02" },
    });
    const typedPlain = editInterface(stored, (f) => {
      f.port = "51821";
      f.mtu = "1420";
      f.fwmark = "7";
      f.mss = "1380";
      f.maxDnsRetry = "5";
      f.ip.arpCacheTimeout = "30";
      f.ipv6.mss = "1360";
      f.ipv6.baseReachableTime = "30";
      f.ipv6.dadTransmits = "2";
    });
    assert.deepEqual(interfaceUpdateBatch(stored, typedPlain, CAPS15).operations, []);
    assert.deepEqual(interfaceUpdateBatch(stored, interfaceForm(stored), CAPS15).operations, []);
    const plainStored = iface({ port: "51821", mtu: "1420" });
    assert.deepEqual(interfaceUpdateBatch(plainStored, editInterface(plainStored, (f) => { f.port = "051821"; f.mtu = "01420"; }), CAPS15).operations, []);
  });

  it("the adjust-mss keyword and a text leaf of digits stay as typed", () => {
    const form = editInterface(iface(), (f) => { f.mss = "clamp-mss-to-pmtu"; f.description = "007"; });
    assert.deepEqual(interfaceUpdateBatch(iface(), form, CAPS15).operations, [
      { op: "set_interface_description", value: "007" },
      { op: "set_interface_mss_clamping", value: "clamp-mss-to-pmtu" },
    ]);
  });

  it("a peer port and keepalive lose their leading zeros; stored padded ones are the same numbers", () => {
    const form = editPeer(peer(), (f) => { f.address = "192.0.2.1"; f.port = "051820"; f.persistentKeepalive = "025"; });
    assert.equal(peerProblem(peer(), form, CAPS15, [peer()]), null);
    assert.deepEqual(peerUpdateBatch("wg0", peer(), form, CAPS15).peers[0].operations, [
      { op: "set_peer_address", value: "192.0.2.1" },
      { op: "set_peer_port", value: "51820" },
      { op: "set_peer_persistent_keepalive", value: "25" },
    ]);
    const stored = peer({ address: "192.0.2.1", port: "051820", persistent_keepalive: "025" });
    const typedPlain = editPeer(stored, (f) => { f.port = "51820"; f.persistentKeepalive = "25"; });
    assert.deepEqual(peerUpdateBatch("wg0", stored, typedPlain, CAPS15).peers[0].operations, []);
  });

  it("a listen port another interface holds padded is in use", () => {
    const form = editInterface(null, (f) => { f.name = "wg1"; f.privateKey = K1; f.port = "51820"; });
    assert.equal(key(interfaceProblem(null, form, CAPS15, [iface({ port: "051820" })])), "portInUse");
    const typedPadded = editInterface(null, (f) => { f.name = "wg1"; f.privateKey = K1; f.port = "051820"; });
    assert.equal(key(interfaceProblem(null, typedPadded, CAPS15, [iface()])), "portInUse");
  });

  it("numbers read from a pasted .conf are sent plain", () => {
    const parsed = parseWireGuardConfig(`[Interface]
PrivateKey = ${K1}
Address = 10.0.0.2/32
ListenPort = 051821
FwMark = 007
MTU = 01420

[Peer]
PublicKey = ${K2}
AllowedIPs = 0.0.0.0/0
Endpoint = 192.0.2.1:051820
PersistentKeepalive = 025`);
    const { iface: form, peers } = importForms(parsed, "wg2", ["vpn"]);
    assert.equal(importProblem(parsed, "wg2", ["vpn"], CAPS15, [iface()]), null);
    const batch = interfaceCreateBatch(form, CAPS15, peers);
    const value = (ops: { op: string; value?: string | null }[], op: string) => ops.find((o) => o.op === op)?.value;
    assert.equal(value(batch.operations, "set_interface_port"), "51821");
    assert.equal(value(batch.operations, "set_interface_fwmark"), "7");
    assert.equal(value(batch.operations, "set_interface_mtu"), "1420");
    assert.equal(value(batch.peers[0].operations, "set_peer_port"), "51820");
    assert.equal(value(batch.peers[0].operations, "set_peer_persistent_keepalive"), "25");
    // The pasted port is checked as the number it is: the one wg0 already listens on.
    const taken = parseWireGuardConfig(`[Interface]\nPrivateKey = ${K1}\nListenPort = 051820\n\n[Peer]\nPublicKey = ${K2}\nAllowedIPs = 0.0.0.0/0`);
    assert.equal(key(importProblem(taken, "wg2", ["vpn"], CAPS15, [iface()])), "portInUse");
  });

  it("the quick setup listen port is sent plain and checked as its number", () => {
    const input: QuickSetupInput = {
      interfaceName: "wg1", serverAddress: "10.10.0.1/24", listenPort: "051821", publicEndpoint: "", createClient: false,
      clientName: "", clientAddress: "",
    };
    assert.equal(quickSetupServerProblem(input, CAPS15, [iface()]), null);
    assert.equal(key(quickSetupServerProblem({ ...input, listenPort: "051820" }, CAPS15, [iface()])), "portInUse");
    const { iface: form, peers } = quickSetupForms(input, K1, null);
    const batch = interfaceCreateBatch(form, CAPS15, peers);
    assert.deepEqual(batch.operations.find((o) => o.op === "set_interface_port"), { op: "set_interface_port", value: "51821" });
  });

  it("the quick setup summary and its client config name the listen port the save sent", () => {
    const input: QuickSetupInput = {
      interfaceName: " wg1 ", serverAddress: " 10.10.0.1/24 ", listenPort: " 051821 ", publicEndpoint: "vpn.example.com",
      createClient: true, clientName: " phone ", clientAddress: "10.10.0.2/32",
    };
    const result = quickSetupResult(input, K3, K1);
    assert.equal(result.port, "51821");
    assert.equal(result.clientConfig, clientConfigText({
      privateKey: K1, address: "10.10.0.2/32", serverPublicKey: K3, endpoint: "vpn.example.com", port: "51821",
    }));
    assert.match(result.clientConfig ?? "", /^Endpoint = vpn\.example\.com:51821$/m);
    assert.deepEqual(
      [result.interfaceName, result.interfaceAddress, result.serverPublicKey, result.clientName],
      ["wg1", "10.10.0.1/24", K3, "phone"],
    );
    // No client: the summary has no config and no client name.
    assert.deepEqual(quickSetupResult({ ...input, createClient: false }, K3, null), {
      interfaceName: "wg1", interfaceAddress: "10.10.0.1/24", port: "51821", serverPublicKey: K3,
    });
    const wizard = readFileSync(fileURLToPath(new URL("../../components/vpn/QuickSetupWizard.tsx", import.meta.url)), "utf8");
    assert.match(wizard, /setResult\(quickSetupResult\(input, /);
    assert.doesNotMatch(wizard, /clientConfigText|input\.listenPort\.trim\(\)/);
  });

  it("the client config names the listen port as a plain number", () => {
    const input = { name: "phone2", privateKey: K1, publicKey: K4, address: "10.0.0.9/32", endpoint: "vpn.example.com", endpointPort: "0443" };
    assert.equal(clientEndpointPort(iface({ port: "051820" }), input), "51820");
    assert.equal(clientEndpointPort(iface({ port: null }), input), "443");
    assert.equal(clientConfigProblem(iface({ port: null }), input, CAPS15, K3), null);
  });
});
