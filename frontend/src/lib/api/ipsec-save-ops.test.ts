import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deleteProblem,
  emptyTunnelRow,
  espGroupOps,
  espGroupProblem,
  IPSEC_PSK,
  IPSEC_RANGES,
  IPSEC_RSA,
  IPSEC_X509,
  ikeGroupOps,
  ikeGroupProblem,
  MASKED_SECRET,
  nextFreeNumber,
  ppkOps,
  ppkProblem,
  profileOps,
  profileProblem,
  pskOps,
  pskProblem,
  raConnectionDraft,
  raConnectionOps,
  raConnectionProblem,
  radiusServerOps,
  radiusServerProblem,
  raPoolOps,
  raPoolProblem,
  s2sPeerDraft,
  s2sPeerOps,
  s2sPeerProblem,
  SETTINGS_ITEM,
  settingsCurrent,
  settingsDraft,
  settingsOps,
  settingsProblem,
  type AuthKeyDraft,
  type ESPGroupDraft,
  type IKEGroupDraft,
  type ProfileDraft,
  type RAConnectionContext,
  type RAPoolDraft,
  type RadiusServerDraft,
  type S2SPeerDraft,
} from "./ipsec-save-ops";
import {
  ipsecService,
  type BatchOperation,
  type IKEGroup,
  type IPSecConfigResponse,
  type RAConnection,
  type SiteToSitePeer,
} from "./ipsec";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";

const names = (list: BatchOperation[]) => list.map((op) => op.op);

// ============================================================================
// Fixtures
// ============================================================================

function emptyConfig(): IPSecConfigResponse {
  return {
    ike_groups: [],
    esp_groups: [],
    site_to_site_peers: [],
    remote_access: { connections: [], pools: [], dhcp: {}, radius: { servers: [] } },
    profiles: [],
    authentication: { psk: [], ppk: [] },
    options: {},
    log: {},
    interfaces: [],
    disable_uniqreqids: false,
    totals: {
      ike_groups: 0,
      esp_groups: 0,
      site_to_site_peers: 0,
      remote_access_connections: 0,
      remote_access_pools: 0,
      profiles: 0,
    },
  };
}

function ikeDraft(patch: Partial<IKEGroupDraft> = {}): IKEGroupDraft {
  return {
    name: "IKE",
    key_exchange: "",
    lifetime: "",
    mode: "",
    close_action: "",
    dpd_action: "",
    dpd_interval: "",
    dpd_timeout: "",
    disable_mobike: false,
    ikev2_reauth: false,
    proposals: [],
    ...patch,
  };
}

function espDraft(patch: Partial<ESPGroupDraft> = {}): ESPGroupDraft {
  return {
    name: "ESP",
    lifetime: "",
    mode: "",
    pfs: "",
    compression: false,
    disable_rekey: false,
    life_bytes: "",
    life_packets: "",
    proposals: [],
    ...patch,
  };
}

const row = (number: string, patch: Partial<{ encryption: string; hash: string; dh_group: string; prf: string; esn: string }> = {}) => ({
  number,
  encryption: "",
  hash: "",
  dh_group: "",
  prf: "",
  esn: "",
  ...patch,
});

function storedPeer(): SiteToSitePeer {
  return {
    name: "peer1",
    ike_group: "IKE",
    default_esp_group: "ESP",
    local_address: "192.0.2.1",
    remote_address: ["203.0.113.1"],
    authentication: { mode: IPSEC_PSK, x509: { ca_certificate: [] }, rsa: {} },
    tunnels: [{ number: "0", local_prefix: ["10.0.0.0/24"], remote_prefix: ["10.1.0.0/24"] }],
  };
}

function peerDraft(patch: Partial<S2SPeerDraft> = {}): S2SPeerDraft {
  return { ...s2sPeerDraft(storedPeer()), ...patch };
}

function storedConnection(): RAConnection {
  return {
    name: "ra",
    ike_group: "IKE",
    esp_group: "ESP",
    local_address: "192.0.2.1",
    auth_server_mode: IPSEC_PSK,
    auth_psk: MASKED_SECRET,
    pools: ["pool1"],
    local_users: [{ username: "alice", password: MASKED_SECRET }],
  };
}

const raContext = (patch: Partial<RAConnectionContext> = {}): RAConnectionContext => ({
  connections: ["ra"],
  dhcpServer: null,
  radiusServers: 0,
  ...patch,
});

function poolDraft(patch: Partial<RAPoolDraft> = {}): RAPoolDraft {
  return { name: "pool1", prefix: "", name_servers: [], exclude: [], range_start: "", range_stop: "", ...patch };
}

function keyDraft(patch: Partial<AuthKeyDraft> = {}): AuthKeyDraft {
  return { name: "k1", secret: "", secret_type: "", ids: [], dhcp_interfaces: [], ...patch };
}

// ============================================================================
// IKE and ESP groups
// ============================================================================

describe("IKE groups", () => {
  it("creates a group with its leaves and proposals", () => {
    const ops = ikeGroupOps(null, ikeDraft({
      key_exchange: "ikev2",
      lifetime: "28800",
      dpd_action: "restart",
      disable_mobike: true,
      proposals: [row("1", { encryption: "aes256", hash: "sha256", dh_group: "14" })],
    }));
    assert.deepEqual(ops, [
      { op: "create_ike_group" },
      { op: "set_ike_group_key_exchange", value: "ikev2" },
      { op: "set_ike_group_lifetime", value: "28800" },
      { op: "set_ike_group_dpd_action", value: "restart" },
      { op: "set_ike_group_disable_mobike" },
      { op: "create_ike_group_proposal", value: "1" },
      { op: "set_ike_group_proposal_encryption", value: "1|aes256" },
      { op: "set_ike_group_proposal_hash", value: "1|sha256" },
      { op: "set_ike_group_proposal_dh_group", value: "1|14" },
    ]);
  });

  it("sends nothing for an untouched edit and diffs each cleared field", () => {
    const stored: IKEGroup = {
      name: "IKE",
      lifetime: "3600",
      ikev2_reauth: true,
      proposals: [{ number: "1", encryption: "aes128", prf: "prfsha256" }, { number: "2", hash: "sha1" }],
    };
    const untouched = ikeDraft({
      lifetime: "3600",
      ikev2_reauth: true,
      proposals: [row("1", { encryption: "aes128", prf: "prfsha256" }), row("2", { hash: "sha1" })],
    });
    assert.deepEqual(ikeGroupOps(stored, untouched), []);
    const edited = ikeDraft({ proposals: [row("1", { encryption: "aes256" })] });
    assert.deepEqual(ikeGroupOps(stored, edited), [
      { op: "create_ike_group" },
      { op: "delete_ike_group_lifetime" },
      { op: "delete_ike_group_ikev2_reauth" },
      { op: "delete_ike_group_proposal", value: "2" },
      { op: "set_ike_group_proposal_encryption", value: "1|aes256" },
      { op: "delete_ike_group_proposal_prf", value: "1" },
    ]);
  });

  it("checks the name, the ranges and the proposal numbers", () => {
    assert.equal(ikeGroupProblem(null, ikeDraft({ name: " " }), [])?.problem, "nameRequired");
    assert.deepEqual(ikeGroupProblem(null, ikeDraft(), ["IKE"]), { problem: "nameExists", params: { name: "IKE" } });
    assert.equal(ikeGroupProblem({ name: "IKE", proposals: [] }, ikeDraft(), ["IKE"]), null);
    assert.deepEqual(ikeGroupProblem(null, ikeDraft({ lifetime: "90000" }), []),
      { problem: "lifetimeRange", params: { ...IPSEC_RANGES.ikeLifetime } });
    assert.equal(ikeGroupProblem(null, ikeDraft({ dpd_interval: "1" }), [])?.problem, "dpdIntervalRange");
    assert.equal(ikeGroupProblem(null, ikeDraft({ dpd_timeout: "x" }), [])?.problem, "dpdTimeoutRange");
    assert.equal(ikeGroupProblem(null, ikeDraft({ proposals: [row("", { hash: "sha1" })] }), [])?.problem,
      "proposalNumberRequired");
    assert.equal(ikeGroupProblem(null, ikeDraft({ proposals: [row("0")] }), [])?.problem, "proposalRange");
    assert.deepEqual(ikeGroupProblem(null, ikeDraft({ proposals: [row("1"), row(" 1")] }), []),
      { problem: "proposalDuplicate", params: { number: "1" } });
    // 1.4 commits an AEAD proposal whose hash maps to no PRF (1.5 refuses it): the device decides.
    assert.equal(
      ikeGroupProblem(null, ikeDraft({ proposals: [row("3", { encryption: "aes128gcm128", hash: "aes128gmac" })] }), []),
      null,
    );
  });
});

describe("ESP groups", () => {
  it("creates, diffs and checks the life ranges wider than u32", () => {
    assert.deepEqual(names(espGroupOps(null, espDraft({ pfs: "dh-group14", compression: true,
      proposals: [row("1", { encryption: "aes256", esn: "required" })] }))), [
      "create_esp_group", "set_esp_group_pfs", "set_esp_group_compression", "create_esp_group_proposal",
      "set_esp_group_proposal_encryption", "set_esp_group_proposal_esn",
    ]);
    const stored = { name: "ESP", life_bytes: "100000", proposals: [{ number: "1", hash: "sha1", esn: "required" }] };
    assert.deepEqual(espGroupOps(stored, espDraft({ life_bytes: "100000", proposals: [row("1", { hash: "sha1" })] })), [
      { op: "create_esp_group" },
      { op: "delete_esp_group_proposal_esn", value: "1" },
    ]);
    assert.equal(espGroupProblem(null, espDraft({ life_bytes: "26843545600000" }), []), null);
    assert.equal(espGroupProblem(null, espDraft({ life_bytes: "26843545600001" }), [])?.problem, "lifeBytesRange");
    assert.equal(espGroupProblem(null, espDraft({ life_packets: "999" }), [])?.problem, "lifePacketsRange");
    assert.equal(espGroupProblem(null, espDraft({ lifetime: "29" }), [])?.problem, "lifetimeRange");
  });
});

// ============================================================================
// Site-to-site peers
// ============================================================================

describe("site-to-site peers", () => {
  it("creates a peer and its tunnel in one batch", () => {
    const draft = { ...s2sPeerDraft(null), name: "p", ike_group: "IKE", local_address: "any",
      remote_addresses: ["vpn.example.com"], tunnels: [{ ...emptyTunnelRow("0"), esp_group: "ESP",
        local_prefixes: ["10.0.0.0/24"], disabled: true }] };
    assert.equal(s2sPeerProblem(null, draft, []), null);
    assert.deepEqual(s2sPeerOps(null, draft), [
      { op: "create_s2s_peer" },
      { op: "set_s2s_peer_ike_group", value: "IKE" },
      { op: "set_s2s_peer_local_address", value: "any" },
      { op: "set_s2s_peer_remote_address", value: "vpn.example.com" },
      { op: "set_s2s_peer_auth_mode", value: IPSEC_PSK },
      { op: "create_s2s_peer_tunnel", value: "0" },
      { op: "set_s2s_peer_tunnel_esp_group", value: "0|ESP" },
      { op: "set_s2s_peer_tunnel_local_prefix", value: "0|10.0.0.0/24" },
      { op: "set_s2s_peer_tunnel_disable", value: "0" },
    ]);
  });

  it("sends nothing for an untouched edit, and creates a tunnel only when it changes", () => {
    assert.deepEqual(s2sPeerOps(storedPeer(), peerDraft()), []);
    const draft = peerDraft({ tunnels: [{ ...peerDraft().tunnels[0], remote_prefixes: ["10.2.0.0/24"], priority: "5" }] });
    assert.deepEqual(s2sPeerOps(storedPeer(), draft), [
      { op: "create_s2s_peer" },
      { op: "create_s2s_peer_tunnel", value: "0" },
      { op: "delete_s2s_peer_tunnel_remote_prefix", value: "0|10.1.0.0/24" },
      { op: "set_s2s_peer_tunnel_remote_prefix", value: "0|10.2.0.0/24" },
      { op: "set_s2s_peer_tunnel_priority", value: "0|5" },
    ]);
  });

  it("drops the other modes' stored leaves and keeps the passphrase by the mask rule", () => {
    const stored = storedPeer();
    stored.authentication = {
      mode: IPSEC_X509,
      use_x509_id: true,
      x509: { ca_certificate: ["CA1"], certificate: "cert", passphrase: MASKED_SECRET },
      rsa: { local_key: "lk" },
    };
    assert.deepEqual(s2sPeerOps(stored, s2sPeerDraft(stored)).map((op) => op.op), ["create_s2s_peer",
      "delete_s2s_peer_auth_rsa_local_key"]);
    assert.deepEqual(s2sPeerOps(stored, { ...s2sPeerDraft(stored), auth_mode: IPSEC_PSK }), [
      { op: "create_s2s_peer" },
      { op: "set_s2s_peer_auth_mode", value: IPSEC_PSK },
      { op: "delete_s2s_peer_auth_x509_ca_cert", value: "CA1" },
      { op: "delete_s2s_peer_auth_x509_cert" },
      { op: "delete_s2s_peer_auth_x509_passphrase" },
      { op: "delete_s2s_peer_auth_use_x509_id" },
      { op: "delete_s2s_peer_auth_rsa_local_key" },
    ]);
    const cleared = s2sPeerOps(stored, { ...s2sPeerDraft(stored), x509_passphrase: "", rsa_local_key: "" });
    assert.ok(names(cleared).includes("delete_s2s_peer_auth_x509_passphrase"));
    const typed = s2sPeerOps(stored, { ...s2sPeerDraft(stored), x509_passphrase: "new" });
    assert.deepEqual(typed.find((op) => op.op === "set_s2s_peer_auth_x509_passphrase"),
      { op: "set_s2s_peer_auth_x509_passphrase", value: "new" });
    const rsa = s2sPeerOps(storedPeer(), peerDraft({ auth_mode: IPSEC_RSA, rsa_local_key: "a", rsa_remote_key: "b",
      rsa_passphrase: "pw" }));
    assert.deepEqual(names(rsa), ["create_s2s_peer", "set_s2s_peer_auth_mode", "set_s2s_peer_auth_rsa_local_key",
      "set_s2s_peer_auth_rsa_remote_key", "set_s2s_peer_auth_rsa_passphrase"]);
  });

  it("drops the VTI leaves with the bind and deletes removed tunnels", () => {
    const stored = storedPeer();
    stored.vti = { bind: "vti0", esp_group: "ESP", traffic_selector: { local_prefix: ["0.0.0.0/0"], remote_prefix: [] } };
    assert.deepEqual(s2sPeerOps(stored, { ...s2sPeerDraft(stored), vti_bind: "" }), [
      { op: "create_s2s_peer" },
      { op: "delete_s2s_peer_vti_bind" },
      { op: "delete_s2s_peer_vti_esp_group" },
      { op: "delete_s2s_peer_vti_ts_local_prefix", value: "0.0.0.0/0" },
    ]);
    assert.deepEqual(s2sPeerOps(stored, { ...s2sPeerDraft(stored), tunnels: [] }), [
      { op: "create_s2s_peer" },
      { op: "delete_s2s_peer_tunnel", value: "0" },
    ]);
  });

  it("checks what the lab verify needs and the formats of added values only", () => {
    const stored = storedPeer();
    assert.equal(s2sPeerProblem(null, peerDraft(), ["peer1"])?.problem, "nameExists");
    assert.equal(s2sPeerProblem(null, peerDraft({ name: "a.b" }), [])?.problem, "nameInvalid");
    assert.equal(s2sPeerProblem(stored, peerDraft({ ike_group: "" }), [])?.problem, "ikeGroupRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ remote_addresses: [] }), [])?.problem, "remoteAddressRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ remote_addresses: ["bad addr"] }), [])?.problem,
      "remoteAddressInvalid");
    assert.equal(s2sPeerProblem(stored, peerDraft({ local_address: "" }), [])?.problem, "localAddressRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ local_address: "", dhcp_interface: "eth0" }), []), null);
    assert.equal(s2sPeerProblem(stored, peerDraft({ dhcp_interface: "eth0", vti_bind: "vti0" }), [])?.problem,
      "vtiSingleLocal");
    assert.equal(s2sPeerProblem(stored, peerDraft({ auth_mode: "" }), [])?.problem, "authModeRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ auth_mode: IPSEC_X509 }), [])?.problem, "caRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ auth_mode: IPSEC_X509, ca_certificates: ["CA"] }), [])?.problem,
      "certificateRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ auth_mode: IPSEC_X509, ca_certificates: ["CA"], certificate: "c",
      x509_passphrase: MASKED_SECRET }), [])?.problem, "passphraseIsMask");
    assert.equal(s2sPeerProblem(stored, peerDraft({ auth_mode: IPSEC_RSA, rsa_local_key: "a" }), [])?.problem,
      "remoteKeyRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ tunnels: [] }), [])?.problem, "tunnelOrVtiRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ tunnels: [], vti_bind: "vti0" }), []), null);
    assert.equal(s2sPeerProblem(stored, peerDraft({ default_esp_group: "" }), [])?.problem, "tunnelEspGroupRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ tunnels: [{ ...emptyTunnelRow(""), protocol: "tcp" }] }), [])
      ?.problem, "tunnelNumberRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ tunnels: [emptyTunnelRow("1"), emptyTunnelRow("1")] }), [])
      ?.problem, "tunnelDuplicate");
    assert.deepEqual(s2sPeerProblem(stored, peerDraft({ tunnels: [{ ...emptyTunnelRow("1"), local_port: "0" }] }), []),
      { problem: "tunnelLocalPortRange", params: { ...IPSEC_RANGES.port, number: "1" } });
    assert.equal(s2sPeerProblem(stored, peerDraft({ tunnels: [{ ...emptyTunnelRow("1"), priority: "101" }] }), [])
      ?.problem, "tunnelPriorityRange");
    assert.deepEqual(s2sPeerProblem(stored, peerDraft({ tunnels: [{ ...emptyTunnelRow("1"),
      local_prefixes: ["10.0.0.1/24"] }] }), []), { problem: "prefixInvalid", params: { value: "10.0.0.1/24" } });
    assert.equal(s2sPeerProblem(stored, peerDraft({ replay_window: "2041" }), [])?.problem, "replayWindowRange");
    assert.equal(s2sPeerProblem(stored, peerDraft({ virtual_addresses: ["x"] }), [])?.problem,
      "virtualAddressInvalid");
    // A stored value a check would refuse does not block an unrelated edit.
    const odd = { ...storedPeer(), local_address: "not-an-ip", description: "d".repeat(300) };
    assert.equal(s2sPeerProblem(odd, { ...s2sPeerDraft(odd), disabled: true }, []), null);
  });

  it("numbers a new row after every row on screen and every stored row", () => {
    assert.equal(nextFreeNumber([], [], 0), "0");
    assert.equal(nextFreeNumber(["1"], ["4"], 0), "5");
    assert.equal(nextFreeNumber([], ["2"], 1), "3");
  });
});

// ============================================================================
// Remote-access connections
// ============================================================================

describe("remote-access connections", () => {
  it("creates a connection with its users and server mode", () => {
    const draft = { ...raConnectionDraft(null), name: "ra2", ike_group: "IKE", esp_group: "ESP", local_address: "any",
      psk: "secret", users: [{ username: "bob", password: "pw", disabled: true }] };
    assert.equal(raConnectionProblem(null, draft, raContext()), null);
    assert.deepEqual(raConnectionOps(null, draft), [
      { op: "create_ra_connection" },
      { op: "set_ra_connection_esp_group", value: "ESP" },
      { op: "set_ra_connection_ike_group", value: "IKE" },
      { op: "set_ra_connection_local_address", value: "any" },
      { op: "set_ra_connection_auth_server_mode", value: IPSEC_PSK },
      { op: "set_ra_connection_auth_psk", value: "secret" },
      { op: "create_ra_connection_auth_local_user", value: "bob" },
      { op: "set_ra_connection_auth_local_user_password", value: "bob|pw" },
      { op: "set_ra_connection_auth_local_user_disable", value: "bob" },
    ]);
  });

  it("sends nothing untouched; blank PSK and password keep; leaving PSK mode drops the secret", () => {
    const stored = storedConnection();
    assert.deepEqual(raConnectionOps(stored, raConnectionDraft(stored)), []);
    const x509 = { ...raConnectionDraft(stored), server_mode: IPSEC_X509, ca_certificates: ["CA"], certificate: "c",
      always_send_cert: true, users: [] };
    assert.deepEqual(raConnectionOps(stored, x509), [
      { op: "set_ra_connection_auth_server_mode", value: IPSEC_X509 },
      { op: "delete_ra_connection_auth_psk" },
      { op: "set_ra_connection_auth_x509_ca_cert", value: "CA" },
      { op: "set_ra_connection_auth_x509_cert", value: "c" },
      { op: "set_ra_connection_auth_always_send_cert" },
      { op: "delete_ra_connection_auth_local_user", value: "alice" },
    ]);
    // An unset server mode is x509 (lab default): clearing a stored mode deletes it.
    const unset = { ...raConnectionDraft(stored), server_mode: "", ca_certificates: ["CA"], certificate: "c" };
    assert.deepEqual(names(raConnectionOps(stored, unset)).slice(0, 2), ["delete_ra_connection_auth_server_mode",
      "delete_ra_connection_auth_psk"]);
  });

  it("drops x509 leaves when leaving x509 and keeps the passphrase by the mask rule", () => {
    const stored: RAConnection = { ...storedConnection(), auth_server_mode: IPSEC_X509, auth_psk: null,
      auth_x509_ca_cert: ["CA"], auth_x509_cert: "c", auth_x509_passphrase: MASKED_SECRET, auth_always_send_cert: true };
    assert.deepEqual(raConnectionOps(stored, raConnectionDraft(stored)), []);
    assert.deepEqual(raConnectionOps(stored, { ...raConnectionDraft(stored), x509_passphrase: "" }),
      [{ op: "delete_ra_connection_auth_x509_passphrase" }]);
    assert.deepEqual(raConnectionOps(stored, { ...raConnectionDraft(stored), server_mode: IPSEC_PSK, psk: "s" }), [
      { op: "set_ra_connection_auth_server_mode", value: IPSEC_PSK },
      { op: "set_ra_connection_auth_psk", value: "s" },
      { op: "delete_ra_connection_auth_x509_ca_cert", value: "CA" },
      { op: "delete_ra_connection_auth_x509_cert" },
      { op: "delete_ra_connection_auth_x509_passphrase" },
      { op: "delete_ra_connection_auth_always_send_cert" },
    ]);
  });

  it("checks what the lab verify needs, the pools and the user rows", () => {
    const stored = storedConnection();
    const draft = (patch: Partial<ReturnType<typeof raConnectionDraft>>) => ({ ...raConnectionDraft(stored), ...patch });
    assert.equal(raConnectionProblem(null, { ...raConnectionDraft(null), name: "1ra" }, raContext())?.problem,
      "nameInvalid");
    assert.equal(raConnectionProblem(stored, draft({ esp_group: "" }), raContext())?.problem, "espGroupRequired");
    assert.equal(raConnectionProblem(stored, draft({ local_address: "" }), raContext())?.problem,
      "localAddressRequired");
    assert.equal(raConnectionProblem(null, { ...raConnectionDraft(null), name: "ra2", ike_group: "I", esp_group: "E",
      local_address: "any" }, raContext())?.problem, "pskRequired");
    assert.equal(raConnectionProblem(stored, draft({ psk: MASKED_SECRET }), raContext())?.problem, "secretIsMask");
    assert.equal(raConnectionProblem(stored, draft({ server_mode: "" }), raContext())?.problem, "caRequired");
    assert.equal(raConnectionProblem(stored, draft({ pools: ["dhcp", "radius"] }), raContext())?.problem,
      "poolDhcpAndRadius");
    assert.equal(raConnectionProblem(stored, draft({ pools: ["dhcp", "p"] }), raContext())?.problem, "poolDhcpAlone");
    assert.equal(raConnectionProblem(stored, draft({ pools: ["dhcp"] }), raContext())?.problem, "dhcpPoolNeedsServer");
    assert.equal(raConnectionProblem(stored, draft({ pools: ["dhcp"] }), raContext({ dhcpServer: "192.0.2.9" })), null);
    assert.equal(raConnectionProblem(stored, draft({ pools: ["radius"] }), raContext({ radiusServers: 1 }))?.problem,
      "radiusPoolNeedsEapRadius");
    assert.equal(raConnectionProblem(stored, draft({ client_mode: "eap-radius" }), raContext())?.problem,
      "eapRadiusNeedsServer");
    assert.equal(raConnectionProblem(stored, draft({ users: [{ username: "", password: "x", disabled: false }] }),
      raContext())?.problem, "userNameRequired");
    assert.equal(raConnectionProblem(stored, draft({ users: [{ username: "", password: "", disabled: false }] }),
      raContext()), null);
    assert.equal(raConnectionProblem(stored, draft({ users: [{ username: "a|b", password: "", disabled: false }] }),
      raContext())?.problem, "userNameInvalid");
    assert.equal(raConnectionProblem(stored, draft({ users: [
      { username: "x", password: "", disabled: false }, { username: " x", password: "", disabled: false }] }),
    raContext())?.problem, "userDuplicate");
    assert.equal(raConnectionProblem(stored, draft({ timeout: "86401" }), raContext())?.problem, "timeoutRange");
    assert.equal(raConnectionProblem(stored, draft({ local_prefixes: ["bad"] }), raContext())?.problem,
      "prefixInvalid");
  });
});

// ============================================================================
// Pools, profiles, RADIUS servers, PSKs, PPKs
// ============================================================================

describe("remote-access pools", () => {
  it("diffs the leaves and lists", () => {
    assert.deepEqual(raPoolOps(null, poolDraft({ prefix: "10.0.0.0/24", name_servers: ["10.0.0.1"] })), [
      { op: "create_ra_pool" },
      { op: "set_ra_pool_prefix", value: "10.0.0.0/24" },
      { op: "set_ra_pool_name_server", value: "10.0.0.1" },
    ]);
    const stored = { name: "pool1", range_start: "10.0.0.1", range_stop: "10.0.0.9", exclude: ["10.0.0.4/32"] };
    assert.deepEqual(raPoolOps(stored, poolDraft({ range_start: "10.0.0.1", range_stop: "10.0.0.9",
      exclude: ["10.0.0.4/32"] })), []);
    assert.deepEqual(raPoolOps(stored, poolDraft({ prefix: "10.0.0.0/24" })), [
      { op: "create_ra_pool" },
      { op: "set_ra_pool_prefix", value: "10.0.0.0/24" },
      { op: "delete_ra_pool_exclude", value: "10.0.0.4/32" },
      { op: "delete_ra_pool_range_start" },
      { op: "delete_ra_pool_range_stop" },
    ]);
  });

  it("needs a prefix (no range node) or one of a prefix and a range, and checks families and order", () => {
    assert.equal(raPoolProblem(null, poolDraft(), [], false)?.problem, "prefixRequired");
    assert.equal(raPoolProblem(null, poolDraft(), [], true)?.problem, "prefixOrRangeRequired");
    assert.equal(raPoolProblem(null, poolDraft({ prefix: "10.0.0.0/24", range_start: "10.0.0.1" }), [], true)?.problem,
      "prefixAndRange");
    assert.equal(raPoolProblem(null, poolDraft({ range_start: "10.0.0.1" }), [], true)?.problem, "rangeIncomplete");
    assert.equal(raPoolProblem(null, poolDraft({ range_start: "10.0.0.9", range_stop: "10.0.0.1" }), [], true)?.problem,
      "rangeOrder");
    assert.equal(raPoolProblem(null, poolDraft({ range_start: "10.0.0.1", range_stop: "2001:db8::1" }), [], true)
      ?.problem, "rangeFamily");
    assert.equal(raPoolProblem(null, poolDraft({ range_start: "2001:db8::1", range_stop: "2001:db8::a" }), [], true),
      null);
    assert.equal(raPoolProblem(null, poolDraft({ prefix: "10.0.0.0/24",
      name_servers: ["10.0.0.1", "10.0.0.2", "10.0.0.3"] }), [], true)?.problem, "tooManyNameServers");
    assert.equal(raPoolProblem(null, poolDraft({ prefix: "10.0.0.0/24", name_servers: ["2001:db8::1"] }), [], true)
      ?.problem, "nameServerFamily");
    assert.equal(raPoolProblem(null, poolDraft({ prefix: "10.0.0.0/24", exclude: ["2001:db8::/64"] }), [], true)
      ?.problem, "excludeFamily");
    assert.equal(raPoolProblem(null, poolDraft({ prefix: "10.0.0.0/24" }), ["pool1"], true)?.problem, "nameExists");
  });
});

describe("profiles", () => {
  const draft = (patch: Partial<ProfileDraft> = {}): ProfileDraft => ({ name: "dmvpn", disabled: false,
    ike_group: "IKE", esp_group: "ESP", auth_mode: IPSEC_PSK, psk: "", bind_tunnels: [], ...patch });

  it("keeps the PSK by the mask rule and drops it with its mode", () => {
    const stored = { name: "dmvpn", ike_group: "IKE", esp_group: "ESP", auth_mode: IPSEC_PSK, auth_psk: MASKED_SECRET,
      bind_tunnels: ["tun0"] };
    assert.deepEqual(profileOps(stored, draft({ psk: MASKED_SECRET, bind_tunnels: ["tun0"] })), []);
    assert.deepEqual(profileOps(stored, draft({ psk: "", bind_tunnels: ["tun1"] })), [
      { op: "create_profile" },
      { op: "delete_profile_auth_psk" },
      { op: "delete_profile_bind_tunnel", value: "tun0" },
      { op: "set_profile_bind_tunnel", value: "tun1" },
    ]);
    assert.deepEqual(names(profileOps(stored, draft({ auth_mode: "", bind_tunnels: ["tun0"] }))),
      ["create_profile", "delete_profile_auth_mode", "delete_profile_auth_psk"]);
    assert.deepEqual(names(profileOps(null, draft({ psk: "s", disabled: true }))), ["create_profile",
      "set_profile_disable", "set_profile_ike_group", "set_profile_esp_group", "set_profile_auth_mode",
      "set_profile_auth_psk"]);
  });

  it("checks the name and what the lab verify needs", () => {
    assert.equal(profileProblem(null, draft({ name: "1x" }), [])?.problem, "nameInvalid");
    assert.equal(profileProblem(null, draft({ esp_group: "" }), [])?.problem, "espGroupRequired");
    assert.equal(profileProblem(null, draft({ auth_mode: "" }), [])?.problem, "authModeRequired");
    assert.equal(profileProblem(null, draft({ psk: MASKED_SECRET }), [])?.problem, "secretIsMask");
  });
});

describe("RADIUS servers", () => {
  const draft = (patch: Partial<RadiusServerDraft> = {}): RadiusServerDraft => ({ address: "192.0.2.5", key: "",
    port: "", disabled: false, disable_accounting: false, ...patch });

  it("creates with the key and keeps a stored key when blank", () => {
    assert.deepEqual(radiusServerOps(null, draft({ key: "k", port: "1812" })), [
      { op: "create_ra_radius_server" },
      { op: "set_ra_radius_server_key", value: "k" },
      { op: "set_ra_radius_server_port", value: "1812" },
    ]);
    const stored = { address: "192.0.2.5", key: MASKED_SECRET, port: "1812" };
    assert.deepEqual(radiusServerOps(stored, draft({ port: "1812" })), []);
    assert.deepEqual(radiusServerOps(stored, draft({ disable_accounting: true })), [
      { op: "create_ra_radius_server" },
      { op: "delete_ra_radius_server_port" },
      { op: "set_ra_radius_server_disable_accounting" },
    ]);
  });

  it("refuses a duplicate, a bad address, a missing or masked key and a bad port", () => {
    assert.equal(radiusServerProblem(null, draft({ key: "k" }), ["192.0.2.5"])?.problem, "addressExists");
    assert.equal(radiusServerProblem(null, draft({ address: "host", key: "k" }), [])?.problem, "addressInvalid");
    assert.equal(radiusServerProblem(null, draft(), [])?.problem, "keyRequired");
    assert.equal(radiusServerProblem(null, draft({ key: MASKED_SECRET }), [])?.problem, "keyIsMask");
    assert.equal(radiusServerProblem(null, draft({ key: "ü" }), [])?.problem, "keyInvalid");
    assert.equal(radiusServerProblem(null, draft({ key: "k", port: "70000" }), [])?.problem, "portRange");
    assert.equal(radiusServerProblem({ address: "192.0.2.5", key: MASKED_SECRET }, draft(), ["192.0.2.5"]), null);
  });
});

describe("PSKs and PPKs", () => {
  it("needs an id and a secret; blank keeps a stored secret", () => {
    assert.equal(pskProblem(null, keyDraft({ secret: "s" }), [])?.problem, "idRequired");
    assert.equal(pskProblem(null, keyDraft({ ids: ["@a"] }), [])?.problem, "secretRequired");
    assert.equal(pskProblem(null, keyDraft({ ids: ["@a"], secret: MASKED_SECRET }), [])?.problem, "secretIsMask");
    const stored = { name: "k1", identities: ["@a"], secret: MASKED_SECRET, dhcp_interface: ["eth0"] };
    assert.equal(pskProblem(stored, keyDraft({ ids: ["@a"] }), ["k1"]), null);
    assert.deepEqual(pskOps(stored, keyDraft({ ids: ["@a"], dhcp_interfaces: ["eth0"] })), []);
    assert.deepEqual(pskOps(stored, keyDraft({ ids: ["@b"], secret: "new", secret_type: "hex" })), [
      { op: "create_auth_psk" },
      { op: "delete_auth_psk_id", value: "@a" },
      { op: "set_auth_psk_id", value: "@b" },
      { op: "set_auth_psk_secret", value: "new" },
      { op: "set_auth_psk_secret_type", value: "hex" },
      { op: "delete_auth_psk_dhcp_interface", value: "eth0" },
    ]);
  });

  it("refuses a PPK id another PPK holds", () => {
    const others = [{ name: "other", identities: ["@x"], secret: MASKED_SECRET }];
    assert.deepEqual(ppkProblem(null, keyDraft({ ids: ["@x"], secret: "s" }), others),
      { problem: "ppkIdTaken", params: { id: "@x", name: "other" } });
    assert.equal(ppkProblem(null, keyDraft({ ids: ["@y"], secret: "s" }), others), null);
    assert.deepEqual(names(ppkOps({ name: "k1", identities: ["@y"], secret: MASKED_SECRET, secret_type: "hex" },
      keyDraft({ ids: ["@y"] }))), ["create_auth_ppk", "delete_auth_ppk_secret_type"]);
  });
});

// ============================================================================
// Settings
// ============================================================================

describe("global settings", () => {
  it("names a global leaf's value in the op's item and sends retransmission only where supported", () => {
    const config = emptyConfig();
    config.interfaces = ["eth0"];
    config.log = { level: "1", subsystems: ["ike"] };
    config.remote_access.radius = { timeout: "5", servers: [] };
    const current = settingsCurrent(config);
    assert.deepEqual(settingsOps(current, settingsDraft(current), true), []);
    const draft = { ...settingsDraft(current), interfaces: ["eth1"], log_level: "", log_subsystems: ["ike", "knl"],
      flexvpn: true, dhcp_server: "192.0.2.1", radius_timeout: "", retransmission_attempts: "3" };
    assert.deepEqual(settingsOps(current, draft, true), [
      { op: "set_options_flexvpn" },
      { op: "delete_interface", item_name: "eth0" },
      { op: "set_interface", item_name: "eth1" },
      { op: "delete_log_level" },
      { op: "set_log_subsystem", item_name: "knl" },
      { op: "set_ra_dhcp_server", item_name: "192.0.2.1" },
      { op: "delete_ra_radius_timeout" },
      { op: "set_options_retransmission_attempts", item_name: "3" },
    ]);
    assert.ok(!names(settingsOps(current, draft, false)).includes("set_options_retransmission_attempts"));
  });

  it("checks the DHCP server, the RADIUS timeout and the retransmission ranges", () => {
    const current = settingsCurrent(emptyConfig());
    const draft = settingsDraft(current);
    assert.equal(settingsProblem(current, { ...draft, dhcp_server: "x" }, false)?.problem, "dhcpServerInvalid");
    assert.equal(settingsProblem(current, { ...draft, radius_timeout: "241" }, false)?.problem, "radiusTimeoutRange");
    assert.equal(settingsProblem(current, { ...draft, retransmission_base: "6" }, false), null);
    assert.equal(settingsProblem(current, { ...draft, retransmission_base: "6" }, true)?.problem,
      "retransmissionBaseRange");
    assert.equal(settingsProblem(current, { ...draft, retransmission_base: "1.8" }, true), null);
    assert.equal(settingsProblem(current, { ...draft, retransmission_timeout: "0" }, true)?.problem,
      "retransmissionTimeoutRange");
  });
});

// ============================================================================
// Page deletes
// ============================================================================

describe("page deletes the lab verify refuses", () => {
  it("keeps a group, pool or last RADIUS server another object names", () => {
    const config = emptyConfig();
    config.site_to_site_peers = [storedPeer()];
    config.remote_access.connections = [{ ...storedConnection(), ike_group: "IKE2", auth_client_mode: "eap-radius" }];
    config.remote_access.radius.servers = [{ address: "192.0.2.5" }];
    config.profiles = [{ name: "dmvpn", esp_group: "ESP3" }];
    assert.deepEqual(deleteProblem(config, { kind: "ikeGroup", name: "IKE" }),
      { problem: "groupInUse", params: { name: "IKE", user: "peer1" } });
    assert.equal(deleteProblem(config, { kind: "ikeGroup", name: "IKE2" })?.params.user, "ra");
    assert.equal(deleteProblem(config, { kind: "ikeGroup", name: "IKE9" }), null);
    assert.equal(deleteProblem(config, { kind: "espGroup", name: "ESP3" })?.params.user, "dmvpn");
    assert.equal(deleteProblem(config, { kind: "pool", name: "pool1" })?.problem, "poolInUse");
    assert.equal(deleteProblem(config, { kind: "radiusServer", address: "192.0.2.5" })?.problem, "radiusInUse");
    config.remote_access.radius.servers.push({ address: "192.0.2.6" });
    assert.equal(deleteProblem(config, { kind: "radiusServer", address: "192.0.2.5" }), null);
  });
});

// ============================================================================
// Service
// ============================================================================

describe("IPsec service", () => {
  it("posts one batch, makes no request for an empty one and never refreshes the cache itself", async () => {
    const original = apiClient.post;
    const calls: { url: string; body: unknown }[] = [];
    apiClient.post = (async (url: string, body: unknown) => {
      calls.push({ url, body });
      return { success: true };
    }) as typeof apiClient.post;
    try {
      await ipsecService.batchConfigure("x", []);
      const stored = storedPeer();
      await ipsecService.saveS2SPeer(stored, s2sPeerDraft(stored));
      assert.equal(calls.length, 0);
      await ipsecService.deleteRARadiusServer("192.0.2.5");
      await ipsecService.updateSettings(settingsCurrent(emptyConfig()),
        { ...settingsDraft(settingsCurrent(emptyConfig())), log_level: "2" }, false);
      assert.deepEqual(calls, [
        { url: "/vyos/vpn/ipsec/batch", body: { item_name: "192.0.2.5", operations: [{ op: "delete_ra_radius_server" }] } },
        { url: "/vyos/vpn/ipsec/batch", body: { item_name: SETTINGS_ITEM, operations: [{ op: "set_log_level", item_name: "2" }] } },
      ]);
    } finally {
      apiClient.post = original;
    }
  });

  it("throws a refused commit that caughtMessage reads, also from the resets", async () => {
    const original = apiClient.post;
    apiClient.post = (async () => ({ success: false, error: "x" })) as typeof apiClient.post;
    try {
      for (const call of [
        () => ipsecService.deleteS2SPeer("peer1"),
        () => ipsecService.resetPeer("peer1"),
        () => ipsecService.resetAllPeers(),
        () => ipsecService.resetRemoteAccess(),
      ]) {
        let caught: unknown = null;
        try {
          await call();
        } catch (err) {
          caught = err;
        }
        assert.ok(caught, "the call throws");
        assert.equal(caughtMessage(caught, "fallback"), "x");
      }
    } finally {
      apiClient.post = original;
    }
  });
});
