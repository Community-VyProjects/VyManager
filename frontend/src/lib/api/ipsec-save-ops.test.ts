import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deleteProblem,
  emptyTunnelRow,
  espGroupOps,
  espGroupProblem,
  IPSEC_PSK,
  IPSEC_RSA,
  IPSEC_X509,
  ikeGroupOps,
  ikeGroupProblem,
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
  type S2SPeerContext,
  type S2SPeerDraft,
} from "./ipsec-save-ops";
import {
  ipsecService,
  type BatchOperation,
  type IKEGroup,
  type IPSecConfigResponse,
  type RAConnection,
  type SiteToSitePeer,
  type IPSecRanges,
} from "./ipsec";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { MASKED_SECRET } from "../save-ops";

/** As the backend serves them on 1.5. */
const RANGES: IPSecRanges = {
  ike_lifetime: { min: 0, max: 86400 },
  esp_lifetime: { min: 30, max: 86400 },
  dpd_interval: { min: 2, max: 86400 },
  dpd_timeout: { min: 2, max: 86400 },
  life_bytes: { min: 1024, max: 26843545600000 },
  life_packets: { min: 1000, max: 26843545600000 },
  proposal: { min: 1, max: 65535 },
  tunnel: { min: 0, max: 4294967295 },
  replay_window: { min: 0, max: 2040 },
  ra_timeout: { min: 0, max: 86400 },
  port: { min: 1, max: 65535 },
  tunnel_priority: { min: 1, max: 100 },
  radius_timeout: { min: 1, max: 240 },
  retransmission_attempts: { min: 1, max: 65535 },
  retransmission_base: { min: 1, max: 5 },
  retransmission_timeout: { min: 1, max: 1000 },
};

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
  ikeKeyExchange: { IKE: "ikev2", I: "ikev2", V1: "ikev1", UNSET: "" },
  ...patch,
});

const s2sContext = (patch: Partial<S2SPeerContext> = {}): S2SPeerContext => ({
  peers: [],
  ikeKeyExchange: { IKE: "ikev2", V1: "ikev1", UNSET: "" },
  espMode: { ESP: "tunnel", TR: "transport" },
  ...patch,
});

const noUsers = { peers: [], connections: [] };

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

  it("drops a new proposal row added and never filled, and keeps an emptied stored one", () => {
    const stored: IKEGroup = { name: "IKE", proposals: [{ number: "1", encryption: "aes128" }] };
    // A new row is numbered when added: unfilled, it is not sent and not checked.
    assert.deepEqual(ikeGroupOps(stored, ikeDraft({ proposals: [row("1", { encryption: "aes128" }), row("2")] })), []);
    assert.equal(ikeGroupProblem(stored, ikeDraft({ proposals: [row("1", { encryption: "aes128" }), row("70000")] }),
      RANGES,
      [], noUsers), null);
    assert.deepEqual(names(ikeGroupOps(null, ikeDraft({ proposals: [row("1")] }))), ["create_ike_group"]);
    // A stored row emptied on screen stays and loses its fields.
    assert.deepEqual(ikeGroupOps(stored, ikeDraft({ proposals: [row("1")] })), [
      { op: "create_ike_group" },
      { op: "delete_ike_group_proposal_encryption", value: "1" },
    ]);
  });

  it("keeps ikev2 on a group a connection, or a peer with a PPK id or childless, uses", () => {
    const stored: IKEGroup = { name: "IKE", key_exchange: "ikev2", proposals: [] };
    const peer = { ...storedPeer(), authentication: { ...storedPeer().authentication, ppk_id: "pp" } };
    const childless = { ...storedPeer(), childless: "allow" };
    const users = (peers: SiteToSitePeer[], connections: RAConnection[]) => ({ peers, connections });
    assert.deepEqual(ikeGroupProblem(stored, ikeDraft({ key_exchange: "ikev1" }), RANGES, [], users([], [storedConnection()])),
      { problem: "ikev2InUse", params: { name: "IKE", user: "ra" } });
    assert.equal(ikeGroupProblem(stored, ikeDraft({ key_exchange: "" }), RANGES, [], users([peer], []))?.problem, "ikev2InUse");
    assert.equal(ikeGroupProblem(stored, ikeDraft({ key_exchange: "" }), RANGES, [], users([childless], []))?.problem,
      "ikev2InUse");
    // A plain peer does not need ikev2; a group left at ikev2 or never on it is not checked.
    assert.equal(ikeGroupProblem(stored, ikeDraft({ key_exchange: "ikev1" }), RANGES, [], users([storedPeer()], [])), null);
    assert.equal(ikeGroupProblem(stored, ikeDraft({ key_exchange: "ikev2", lifetime: "60" }), RANGES, [],
      users([], [storedConnection()])), null);
    assert.equal(ikeGroupProblem({ ...stored, key_exchange: "ikev1" }, ikeDraft({ key_exchange: "" }), RANGES, [],
      users([], [storedConnection()])), null);
  });

  it("keeps ikev2 on a group a peer with only PPK required uses", () => {
    const stored: IKEGroup = { name: "IKE", key_exchange: "ikev2", proposals: [] };
    const peer = { ...storedPeer(), authentication: { ...storedPeer().authentication, ppk_required: true } };
    assert.deepEqual(ikeGroupProblem(stored, ikeDraft({ key_exchange: "ikev1" }), RANGES, [],
      { peers: [peer], connections: [] }), { problem: "ikev2InUse", params: { name: "IKE", user: "peer1" } });
  });

  it("sends no mode while the control is hidden (ikev2, none stored)", () => {
    // Add: ikev1 -> aggressive -> back to ikev2 leaves "aggressive" in the draft; it is not written.
    assert.deepEqual(names(ikeGroupOps(null, ikeDraft({ key_exchange: "ikev2", mode: "aggressive" }))),
      ["create_ike_group", "set_ike_group_key_exchange"]);
    assert.deepEqual(names(ikeGroupOps(null, ikeDraft({ key_exchange: "ikev1", mode: "aggressive" }))),
      ["create_ike_group", "set_ike_group_key_exchange", "set_ike_group_mode"]);
    // No key exchange: the control shows, so the mode is sent.
    assert.deepEqual(names(ikeGroupOps(null, ikeDraft({ mode: "main" }))), ["create_ike_group", "set_ike_group_mode"]);
    // A stored mode stays editable at ikev2: kept, changed or cleared as the draft says.
    const stored: IKEGroup = { name: "IKE", key_exchange: "ikev2", mode: "main", proposals: [] };
    assert.deepEqual(ikeGroupOps(stored, ikeDraft({ key_exchange: "ikev2", mode: "main" })), []);
    assert.deepEqual(ikeGroupOps(stored, ikeDraft({ key_exchange: "ikev2", mode: "" })),
      [{ op: "create_ike_group" }, { op: "delete_ike_group_mode" }]);
  });

  it("checks the name, the ranges and the proposal numbers", () => {
    assert.equal(ikeGroupProblem(null, ikeDraft({ name: " " }), RANGES, [], noUsers)?.problem, "nameRequired");
    assert.deepEqual(ikeGroupProblem(null, ikeDraft(), RANGES, ["IKE"], noUsers), { problem: "nameExists", params: { name: "IKE" } });
    assert.equal(ikeGroupProblem({ name: "IKE", proposals: [] }, ikeDraft(), RANGES, ["IKE"], noUsers), null);
    assert.deepEqual(ikeGroupProblem(null, ikeDraft({ lifetime: "90000" }), RANGES, [], noUsers),
      { problem: "lifetimeRange", params: { ...RANGES.ike_lifetime } });
    assert.equal(ikeGroupProblem(null, ikeDraft({ dpd_interval: "1" }), RANGES, [], noUsers)?.problem, "dpdIntervalRange");
    assert.equal(ikeGroupProblem(null, ikeDraft({ dpd_timeout: "x" }), RANGES, [], noUsers)?.problem, "dpdTimeoutRange");
    assert.deepEqual(ikeGroupProblem(null, ikeDraft({ proposals: [row("65536", { hash: "sha1" })] }), RANGES, [], noUsers),
      { problem: "proposalRange", params: { ...RANGES.proposal, number: "65536" } });
    // 1.4 commits an AEAD proposal whose hash maps to no PRF (1.5 refuses it): the device decides.
    assert.equal(
      ikeGroupProblem(null, ikeDraft({ proposals: [row("3", { encryption: "aes128gcm128", hash: "aes128gmac" })] }), RANGES, [], noUsers),
      null,
    );
  });
});

describe("ESP groups", () => {
  it("refuses transport mode on a group a tunnel with prefixes or an unfixed protocol uses", () => {
    const stored = { name: "ESP", mode: "tunnel", proposals: [] };
    // storedPeer's tunnel 0 uses the default group ESP and has prefixes.
    assert.deepEqual(espGroupProblem(stored, espDraft({ mode: "transport" }), RANGES, [], [storedPeer()]),
      { problem: "transportInUse", params: { name: "ESP", user: "peer1", number: "0" } });
    const gre = { ...storedPeer(), local_address: "any", tunnels: [{ number: "1", protocol: "gre" }] };
    assert.equal(espGroupProblem(stored, espDraft({ mode: "transport" }), RANGES, [], [gre])?.problem, "transportInUse");
    const fixed = { ...gre, local_address: "192.0.2.1" };
    assert.equal(espGroupProblem(stored, espDraft({ mode: "transport" }), RANGES, [], [fixed]), null);
    const other = { ...storedPeer(), default_esp_group: "ESP2" };
    assert.equal(espGroupProblem(stored, espDraft({ mode: "transport" }), RANGES, [], [other]), null);
  });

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
    assert.equal(espGroupProblem(null, espDraft({ life_bytes: "26843545600000" }), RANGES, [], []), null);
    assert.equal(espGroupProblem(null, espDraft({ life_bytes: "26843545600001" }), RANGES, [], [])?.problem, "lifeBytesRange");
    assert.equal(espGroupProblem(null, espDraft({ life_packets: "999" }), RANGES, [], [])?.problem, "lifePacketsRange");
    // The bounds are wider than u32: the shared check reads the fourteen digits of the max, and no more, whatever the padding.
    const bytes = { problem: "lifeBytesRange", params: { ...RANGES.life_bytes } };
    const packets = { problem: "lifePacketsRange", params: { ...RANGES.life_packets } };
    assert.equal(espGroupProblem(null, espDraft({ life_bytes: "10000000000000", life_packets: " 26843545600000 " }), RANGES, [], []), null);
    assert.equal(espGroupProblem(null, espDraft({ life_bytes: "00000000001024", life_packets: "1000" }), RANGES, [], []), null);
    assert.deepEqual(espGroupProblem(null, espDraft({ life_bytes: "99999999999999" }), RANGES, [], []), bytes);
    assert.equal(espGroupProblem(null, espDraft({ life_bytes: "000000000001024" }), RANGES, [], []), null);
    assert.deepEqual(espGroupProblem(null, espDraft({ life_bytes: "000000000001023" }), RANGES, [], []), bytes);
    assert.deepEqual(espGroupProblem(null, espDraft({ life_bytes: "100000000000000" }), RANGES, [], []), bytes);
    assert.deepEqual(espGroupProblem(null, espDraft({ life_bytes: "1023" }), RANGES, [], []), bytes);
    assert.equal(espGroupProblem(null, espDraft({ life_packets: "000000000001000" }), RANGES, [], []), null);
    assert.deepEqual(espGroupProblem(null, espDraft({ life_packets: "000000000000999" }), RANGES, [], []), packets);
    for (const bad of ["1e13", "2048.5", "-2048", "2048k"]) {
      assert.deepEqual(espGroupProblem(null, espDraft({ life_bytes: bad }), RANGES, [], []), bytes, bad);
      assert.deepEqual(espGroupProblem(null, espDraft({ life_packets: bad }), RANGES, [], []), packets, bad);
    }
    assert.equal(espGroupProblem(null, espDraft({ life_bytes: "  ", life_packets: "" }), RANGES, [], []), null);
    assert.equal(espGroupProblem(null, espDraft({ lifetime: "29" }), RANGES, [], [])?.problem, "lifetimeRange");
  });
});

// ============================================================================
// Site-to-site peers
// ============================================================================

describe("ESP transport mode and the peer name", () => {
  it("refuses transport mode on a group a protocol tunnel of peer any or 0.0.0.0 uses", () => {
    const stored = { name: "ESP", mode: "tunnel", proposals: [] };
    for (const name of ["any", "0.0.0.0"]) {
      const peer = { ...storedPeer(), name, tunnels: [{ number: "1", protocol: "gre" }] };
      assert.deepEqual(espGroupProblem(stored, espDraft({ mode: "transport" }), RANGES, [], [peer]),
        { problem: "transportInUse", params: { name: "ESP", user: name, number: "1" } }, name);
    }
    const named = { ...storedPeer(), tunnels: [{ number: "1", protocol: "gre" }] };
    assert.equal(espGroupProblem(stored, espDraft({ mode: "transport" }), RANGES, [], [named]), null);
  });
});

describe("site-to-site peers", () => {
  it("creates a peer and its tunnel in one batch", () => {
    const draft = { ...s2sPeerDraft(null), name: "p", ike_group: "IKE", local_address: "any",
      remote_addresses: ["vpn.example.com"], tunnels: [{ ...emptyTunnelRow("0"), esp_group: "ESP",
        local_prefixes: ["10.0.0.0/24"], disabled: true }] };
    assert.equal(s2sPeerProblem(null, draft, RANGES, s2sContext()), null);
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
    assert.equal(s2sPeerProblem(null, peerDraft(), RANGES, s2sContext({ peers: ["peer1"] }))?.problem, "nameExists");
    assert.equal(s2sPeerProblem(null, peerDraft({ name: "a.b" }), RANGES, s2sContext())?.problem, "nameInvalid");
    assert.equal(s2sPeerProblem(stored, peerDraft({ ike_group: "" }), RANGES, s2sContext())?.problem, "ikeGroupRequired");
    // The lab commits a peer without a remote address.
    assert.equal(s2sPeerProblem(stored, peerDraft({ remote_addresses: [] }), RANGES, s2sContext()), null);
    assert.equal(s2sPeerProblem(stored, peerDraft({ remote_addresses: ["bad addr"] }), RANGES, s2sContext())?.problem,
      "remoteAddressInvalid");
    assert.equal(s2sPeerProblem(stored, peerDraft({ local_address: "" }), RANGES, s2sContext())?.problem, "localAddressRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ local_address: "", dhcp_interface: "eth0" }), RANGES, s2sContext()), null);
    assert.equal(s2sPeerProblem(stored, peerDraft({ dhcp_interface: "eth0", vti_bind: "vti0" }), RANGES, s2sContext())?.problem,
      "vtiSingleLocal");
    assert.equal(s2sPeerProblem(stored, peerDraft({ auth_mode: "" }), RANGES, s2sContext())?.problem, "authModeRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ auth_mode: IPSEC_X509 }), RANGES, s2sContext())?.problem, "caRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ auth_mode: IPSEC_X509, ca_certificates: ["CA"] }), RANGES, s2sContext())?.problem,
      "certificateRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ auth_mode: IPSEC_X509, ca_certificates: ["CA"], certificate: "c",
      x509_passphrase: MASKED_SECRET }), RANGES, s2sContext())?.problem, "secretIsMask");
    for (const [mode, field] of [[IPSEC_X509, "x509"], [IPSEC_RSA, "rsa"]] as const) {
      const authentication = { ...stored.authentication!, [field]: { ...stored.authentication![field], passphrase: MASKED_SECRET } };
      const typed = peerDraft({ auth_mode: mode, ca_certificates: ["CA"], certificate: "c", rsa_local_key: "a", rsa_remote_key: "b",
        [`${field}_passphrase`]: `${MASKED_SECRET}x` });
      assert.equal(s2sPeerProblem({ ...stored, authentication }, typed, RANGES, s2sContext())?.problem, "secretContainsMask", mode);
      assert.equal(s2sPeerProblem(stored, { ...typed, [`${field}_passphrase`]: MASKED_SECRET }, RANGES, s2sContext())?.problem, "secretIsMask", mode);
    }
    assert.equal(s2sPeerProblem(stored, peerDraft({ auth_mode: IPSEC_RSA, rsa_local_key: "a" }), RANGES, s2sContext())?.problem,
      "remoteKeyRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ tunnels: [] }), RANGES, s2sContext())?.problem, "tunnelOrVtiRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ tunnels: [], vti_bind: "vti0" }), RANGES, s2sContext()), null);
    assert.equal(s2sPeerProblem(stored, peerDraft({ default_esp_group: "" }), RANGES, s2sContext())?.problem, "tunnelEspGroupRequired");
    assert.deepEqual(s2sPeerProblem(stored, peerDraft({ tunnels: [{ ...emptyTunnelRow("1"), local_port: "0" }] }), RANGES, s2sContext()),
      { problem: "tunnelLocalPortRange", params: { ...RANGES.port, number: "1" } });
    assert.equal(s2sPeerProblem(stored, peerDraft({ tunnels: [{ ...emptyTunnelRow("1"), priority: "101" }] }), RANGES, s2sContext())
      ?.problem, "tunnelPriorityRange");
    assert.deepEqual(s2sPeerProblem(stored, peerDraft({ tunnels: [{ ...emptyTunnelRow("1"),
      local_prefixes: ["10.0.0.1/24"] }] }), RANGES, s2sContext()), { problem: "prefixInvalid", params: { value: "10.0.0.1/24" } });
    assert.equal(s2sPeerProblem(stored, peerDraft({ replay_window: "2041" }), RANGES, s2sContext())?.problem, "replayWindowRange");
    assert.equal(s2sPeerProblem(stored, peerDraft({ virtual_addresses: ["x"] }), RANGES, s2sContext())?.problem,
      "virtualAddressInvalid");
    // A stored value a check would refuse does not block an unrelated edit.
    const odd = { ...storedPeer(), local_address: "not-an-ip", description: "d".repeat(300) };
    assert.equal(s2sPeerProblem(odd, { ...s2sPeerDraft(odd), disabled: true }, RANGES, s2sContext()), null);
  });

  it("checks a changed peer or connection description as the lab does: UTF-8 bytes, one line, no quote", () => {
    const connection = storedConnection();
    const peer = (description: string) => s2sPeerProblem(storedPeer(), peerDraft({ description }), RANGES, s2sContext());
    const ra = (description: string) =>
      raConnectionProblem(connection, { ...raConnectionDraft(connection), description }, RANGES, raContext());
    for (const check of [peer, ra]) {
      assert.equal(check("测".repeat(85)), null);
      assert.deepEqual(check("测".repeat(86)), { problem: "descriptionTooLong", params: { max: 255 } });
      assert.deepEqual(check("it's"), { problem: "descriptionQuote", params: { character: "'" } });
      assert.deepEqual(check("a\nb"), { problem: "descriptionMultiline", params: {} });
    }
  });

  it("needs an ikev2 group for a PPK id or childless", () => {
    const stored = storedPeer();
    assert.deepEqual(s2sPeerProblem(stored, peerDraft({ ppk_id: "pp", ike_group: "V1" }), RANGES, s2sContext()),
      { problem: "ikev2Required", params: { name: "V1" } });
    assert.equal(s2sPeerProblem(stored, peerDraft({ childless: "allow", ike_group: "UNSET" }), RANGES, s2sContext())?.problem,
      "ikev2Required");
    assert.equal(s2sPeerProblem(stored, peerDraft({ ppk_id: "pp", childless: "allow" }), RANGES, s2sContext()), null);
    // Without either, an ikev1 group is fine (the ikev2-reauth rule is the device's: 1.4 commits it).
    assert.equal(s2sPeerProblem(stored, peerDraft({ ike_group: "V1", ikev2_reauth: "yes" }), RANGES, s2sContext()), null);
  });

  it("needs an ikev2 group for a PPK required flag alone (any PPK node)", () => {
    const stored = storedPeer();
    assert.deepEqual(s2sPeerProblem(stored, peerDraft({ ppk_required: true, ike_group: "V1" }), RANGES, s2sContext()),
      { problem: "ikev2Required", params: { name: "V1" } });
    assert.equal(s2sPeerProblem(stored, peerDraft({ ppk_required: true }), RANGES, s2sContext()), null);
  });

  it("refuses a protocol on a transport-mode tunnel when the peer name is any or 0.0.0.0", () => {
    const gre = { ...emptyTunnelRow("0"), esp_group: "TR", protocol: "gre" };
    for (const name of ["any", "0.0.0.0"]) {
      const stored = { ...storedPeer(), name };
      assert.deepEqual(s2sPeerProblem(stored, { ...peerDraft({ tunnels: [gre] }), name }, RANGES, s2sContext()),
        { problem: "tunnelTransportProtocol", params: { number: "0", name: "TR" } }, name);
    }
    // Same tunnel under a named peer with a fixed local address is fine.
    assert.equal(s2sPeerProblem(storedPeer(), peerDraft({ tunnels: [gre] }), RANGES, s2sContext()), null);
  });

  it("refuses prefixes, and a protocol without a fixed peer and local address, on a transport-mode tunnel", () => {
    const stored = storedPeer();
    // Tunnel 0 has prefixes; its effective group is the peer default.
    assert.deepEqual(s2sPeerProblem(stored, peerDraft({ default_esp_group: "TR" }), RANGES, s2sContext()),
      { problem: "tunnelTransportPrefix", params: { number: "0", name: "TR" } });
    const gre = { ...emptyTunnelRow("0"), esp_group: "TR", protocol: "gre" };
    assert.equal(s2sPeerProblem(stored, peerDraft({ local_address: "any", tunnels: [gre] }), RANGES, s2sContext())?.problem,
      "tunnelTransportProtocol");
    assert.equal(s2sPeerProblem(stored, peerDraft({ local_address: "", dhcp_interface: "eth0", tunnels: [gre] }),
      RANGES,
      s2sContext())?.problem, "tunnelTransportProtocol");
    assert.equal(s2sPeerProblem(stored, peerDraft({ tunnels: [gre] }), RANGES, s2sContext()), null);
  });

  it("drops a new tunnel row added and never filled, and keeps an emptied stored one", () => {
    const stored = storedPeer();
    const added = peerDraft({ tunnels: [...peerDraft().tunnels, emptyTunnelRow("1")] });
    assert.deepEqual(s2sPeerOps(stored, added), []);
    assert.equal(s2sPeerProblem(stored, { ...added, default_esp_group: "" }, RANGES, s2sContext())?.problem,
      "tunnelEspGroupRequired");
    assert.equal(s2sPeerProblem(stored, peerDraft({ tunnels: [emptyTunnelRow("1")], vti_bind: "vti0" }), RANGES, s2sContext()),
      null);
    // A peer whose only row is new and empty has no tunnel.
    assert.equal(s2sPeerProblem(null, { ...peerDraft({ name: "p2", tunnels: [emptyTunnelRow("0")] }) }, RANGES, s2sContext())
      ?.problem, "tunnelOrVtiRequired");
    assert.deepEqual(s2sPeerOps(stored, peerDraft({ tunnels: [emptyTunnelRow("0")] })), [
      { op: "create_s2s_peer" },
      { op: "create_s2s_peer_tunnel", value: "0" },
      { op: "delete_s2s_peer_tunnel_local_prefix", value: "0|10.0.0.0/24" },
      { op: "delete_s2s_peer_tunnel_remote_prefix", value: "0|10.1.0.0/24" },
    ]);
  });

  it("numbers a new row after every row on screen and every stored row", () => {
    assert.equal(nextFreeNumber([], [], { min: 0, max: 9 }), "0");
    assert.equal(nextFreeNumber(["1"], ["4"], { min: 0, max: 9 }), "5");
    assert.equal(nextFreeNumber([], ["2"], { min: 1, max: 9 }), "3");
    // Past the end of the range: the first free number, and none when all are taken.
    assert.equal(nextFreeNumber(["1"], ["9"], { min: 1, max: 9 }), "2");
    assert.equal(nextFreeNumber(["1"], ["2"], { min: 1, max: 2 }), "");
    // A blank row number is no number.
    assert.equal(nextFreeNumber([""], [], { min: 0, max: 9 }), "0");
  });
});

// ============================================================================
// Remote-access connections
// ============================================================================

describe("remote-access connections", () => {
  it("creates a connection with its users and server mode", () => {
    const draft = { ...raConnectionDraft(null), name: "ra2", ike_group: "IKE", esp_group: "ESP", local_address: "any",
      psk: "secret", users: [{ username: "bob", password: "pw", disabled: true, loadedName: null }] };
    assert.equal(raConnectionProblem(null, draft, RANGES, raContext()), null);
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

  it("needs an IKE group with key exchange set to ikev2", () => {
    const stored = storedConnection();
    assert.deepEqual(raConnectionProblem(stored, { ...raConnectionDraft(stored), ike_group: "V1" }, RANGES, raContext()),
      { problem: "ikev2Required", params: { name: "V1" } });
    assert.equal(raConnectionProblem(stored, { ...raConnectionDraft(stored), ike_group: "UNSET" }, RANGES, raContext())?.problem,
      "ikev2Required");
    assert.equal(raConnectionProblem(stored, raConnectionDraft(stored), RANGES, raContext()), null);
  });

  it("keeps the x509 leaves while an x509 or eap-tls client mode reads them", () => {
    const stored: RAConnection = { ...storedConnection(), auth_server_mode: IPSEC_X509, auth_psk: null,
      auth_client_mode: "eap-tls", auth_x509_ca_cert: ["CA"], auth_x509_cert: "c", auth_x509_passphrase: MASKED_SECRET };
    // Leaving server-mode x509 for PSK keeps the CA and certificate the eap-tls client reads.
    assert.deepEqual(raConnectionOps(stored, { ...raConnectionDraft(stored), server_mode: IPSEC_PSK, psk: "s" }), [
      { op: "set_ra_connection_auth_server_mode", value: IPSEC_PSK },
      { op: "set_ra_connection_auth_psk", value: "s" },
    ]);
    // With neither reading them, they go.
    assert.deepEqual(names(raConnectionOps(stored, { ...raConnectionDraft(stored), server_mode: IPSEC_PSK, psk: "s",
      client_mode: "eap-mschapv2" })), ["set_ra_connection_auth_server_mode", "set_ra_connection_auth_client_mode",
      "set_ra_connection_auth_psk", "delete_ra_connection_auth_x509_ca_cert", "delete_ra_connection_auth_x509_cert",
      "delete_ra_connection_auth_x509_passphrase"]);
    // A PSK server with an x509 client sets the CA and certificate, and needs both once either is set.
    const psk = storedConnection();
    const x509Client = { ...raConnectionDraft(psk), client_mode: "x509", ca_certificates: ["CA"], certificate: "c" };
    assert.equal(raConnectionProblem(psk, x509Client, RANGES, raContext()), null);
    assert.deepEqual(names(raConnectionOps(psk, x509Client)), ["set_ra_connection_auth_client_mode",
      "set_ra_connection_auth_x509_ca_cert", "set_ra_connection_auth_x509_cert"]);
    assert.equal(raConnectionProblem(psk, { ...x509Client, certificate: "" }, RANGES, raContext())?.problem,
      "certificateRequired");
    assert.equal(raConnectionProblem(psk, { ...x509Client, client_mode: "eap-tls", ca_certificates: [] }, RANGES, raContext())
      ?.problem, "caRequired");
    // Neither set: the client mode alone is not refused (the lab verify needs them only for server x509).
    assert.equal(raConnectionProblem(psk, { ...x509Client, ca_certificates: [], certificate: "" }, RANGES, raContext()), null);
    // Not read: whatever the draft holds is dropped and not checked.
    assert.equal(raConnectionProblem(psk, { ...x509Client, client_mode: "", certificate: "" }, RANGES, raContext()), null);
  });

  it("counts a typed or kept passphrase as an x509 leaf an x509 client needs the CA and certificate for", () => {
    // Typed passphrase alone with a PSK server and an x509 client.
    const psk = storedConnection();
    const typed = { ...raConnectionDraft(psk), client_mode: "eap-tls", x509_passphrase: "pw" };
    assert.equal(raConnectionProblem(psk, typed, RANGES, raContext())?.problem, "caRequired");
    assert.equal(raConnectionProblem(psk, { ...typed, ca_certificates: ["CA"] }, RANGES, raContext())?.problem,
      "certificateRequired");
    assert.equal(raConnectionProblem(psk, { ...typed, ca_certificates: ["CA"], certificate: "c" }, RANGES, raContext()), null);
    // Stored passphrase (loaded as the mask) after clearing the CA and the certificate.
    const stored: RAConnection = { ...psk, auth_client_mode: "x509", auth_x509_ca_cert: ["CA"], auth_x509_cert: "c",
      auth_x509_passphrase: MASKED_SECRET };
    const cleared = { ...raConnectionDraft(stored), ca_certificates: [], certificate: "" };
    assert.equal(cleared.x509_passphrase, MASKED_SECRET);
    assert.equal(raConnectionProblem(stored, cleared, RANGES, raContext())?.problem, "caRequired");
    // Clearing the passphrase too drops every x509 leaf.
    const none = { ...cleared, x509_passphrase: "" };
    assert.equal(raConnectionProblem(stored, none, RANGES, raContext()), null);
    assert.deepEqual(names(raConnectionOps(stored, none)), ["delete_ra_connection_auth_x509_ca_cert",
      "delete_ra_connection_auth_x509_cert", "delete_ra_connection_auth_x509_passphrase"]);
  });

  it("keeps a blank password only for the user the row was loaded for", () => {
    const base = storedConnection();
    const stored = { ...base, local_users: [...base.local_users, { username: "bob", password: MASKED_SECRET }] } as RAConnection;
    const [alice, bob] = raConnectionDraft(stored).users;
    const check = (users: typeof alice[]) => raConnectionProblem(stored, { ...raConnectionDraft(stored), users }, RANGES, raContext());
    assert.equal(check([alice, bob]), null);
    // alice renamed to the removed bob would keep bob's password.
    assert.deepEqual(check([{ ...alice, username: "bob" }]), { problem: "userPasswordRequired", params: { name: "bob" } });
    assert.equal(check([{ ...alice, username: "bob", password: "new" }]), null);
    assert.equal(check([bob, { username: "alice", password: "", disabled: false, loadedName: null }])?.problem, "userPasswordRequired");
  });

  it("needs a password for a new or renamed user; blank keeps a stored one", () => {
    const stored = storedConnection();
    const users = (rows: ReturnType<typeof raConnectionDraft>["users"]) =>
      ({ ...raConnectionDraft(stored), users: rows });
    assert.equal(raConnectionProblem(stored, users([{ username: "alice", password: "", disabled: false, loadedName: "alice" }]), RANGES, raContext()),
      null);
    assert.deepEqual(raConnectionProblem(stored, users([{ username: "bob", password: "", disabled: false, loadedName: null }]),
      RANGES,
      raContext()), { problem: "userPasswordRequired", params: { name: "bob" } });
    // A rename deletes alice and creates alice2: it needs a password too.
    assert.equal(raConnectionProblem(stored, users([{ username: "alice2", password: " ", disabled: true, loadedName: "alice" }]),
      RANGES,
      raContext())?.problem, "userPasswordRequired");
    assert.equal(raConnectionProblem(stored, users([{ username: "alice2", password: "pw", disabled: false, loadedName: "alice" }]),
      RANGES,
      raContext()), null);
  });

  it("checks what the lab verify needs, the pools and the user rows", () => {
    const stored = storedConnection();
    const draft = (patch: Partial<ReturnType<typeof raConnectionDraft>>) => ({ ...raConnectionDraft(stored), ...patch });
    assert.equal(raConnectionProblem(null, { ...raConnectionDraft(null), name: "1ra" }, RANGES, raContext())?.problem,
      "nameInvalid");
    assert.equal(raConnectionProblem(stored, draft({ esp_group: "" }), RANGES, raContext())?.problem, "espGroupRequired");
    assert.equal(raConnectionProblem(stored, draft({ local_address: "" }), RANGES, raContext())?.problem,
      "localAddressRequired");
    assert.equal(raConnectionProblem(null, { ...raConnectionDraft(null), name: "ra2", ike_group: "I", esp_group: "E",
      local_address: "any" }, RANGES, raContext())?.problem, "pskRequired");
    // The params choose the label of the refused field.
    assert.deepEqual(raConnectionProblem(stored, draft({ psk: MASKED_SECRET }), RANGES, raContext()),
      { problem: "secretIsMask", params: { secret: "psk" } });
    const x509 = { server_mode: IPSEC_X509, ca_certificates: ["CA"], certificate: "c" };
    assert.deepEqual(raConnectionProblem(stored, draft({ ...x509, x509_passphrase: MASKED_SECRET }), RANGES, raContext()),
      { problem: "secretIsMask", params: { secret: "passphrase" } });
    assert.deepEqual(raConnectionProblem({ ...stored, auth_x509_passphrase: MASKED_SECRET },
      draft({ ...x509, x509_passphrase: `${MASKED_SECRET}x` }), RANGES, raContext()),
    { problem: "secretContainsMask", params: { secret: "passphrase" } });
    assert.deepEqual(raConnectionProblem(stored, draft({ users: [{ username: "alice", password: MASKED_SECRET, disabled: false, loadedName: "alice" }] }),
      RANGES,
      raContext()), { problem: "secretIsMask", params: { user: "alice" } });
    assert.equal(raConnectionProblem(stored, draft({ server_mode: "" }), RANGES, raContext())?.problem, "caRequired");
    assert.equal(raConnectionProblem(stored, draft({ pools: ["dhcp", "radius"] }), RANGES, raContext())?.problem,
      "poolDhcpAndRadius");
    assert.equal(raConnectionProblem(stored, draft({ pools: ["dhcp", "p"] }), RANGES, raContext())?.problem, "poolDhcpAlone");
    assert.equal(raConnectionProblem(stored, draft({ pools: ["dhcp"] }), RANGES, raContext())?.problem, "dhcpPoolNeedsServer");
    assert.equal(raConnectionProblem(stored, draft({ pools: ["dhcp"] }), RANGES, raContext({ dhcpServer: "192.0.2.9" })), null);
    assert.equal(raConnectionProblem(stored, draft({ pools: ["radius"] }), RANGES, raContext({ radiusServers: 1 }))?.problem,
      "radiusPoolNeedsEapRadius");
    assert.equal(raConnectionProblem(stored, draft({ client_mode: "eap-radius" }), RANGES, raContext())?.problem,
      "eapRadiusNeedsServer");
    assert.equal(raConnectionProblem(stored, draft({ users: [{ username: "", password: "x", disabled: false, loadedName: null }] }),
      RANGES,
      raContext())?.problem, "userNameRequired");
    assert.equal(raConnectionProblem(stored, draft({ users: [{ username: "", password: "", disabled: false, loadedName: null }] }),
      RANGES,
      raContext()), null);
    assert.equal(raConnectionProblem(stored, draft({ users: [{ username: "a|b", password: "", disabled: false, loadedName: null }] }),
      RANGES,
      raContext())?.problem, "userNameInvalid");
    assert.equal(raConnectionProblem(stored, draft({ users: [
      { username: "x", password: "", disabled: false, loadedName: null }, { username: " x", password: "", disabled: false, loadedName: null }] }),
    RANGES,
    raContext())?.problem, "userDuplicate");
    assert.equal(raConnectionProblem(stored, draft({ timeout: "86401" }), RANGES, raContext())?.problem, "timeoutRange");
    assert.equal(raConnectionProblem(stored, draft({ local_prefixes: ["bad"] }), RANGES, raContext())?.problem,
      "prefixInvalid");
  });
});

// ============================================================================
// Pools, profiles, RADIUS servers, PSKs, PPKs
// ============================================================================

describe("remote-access pools", () => {
  it("diffs the leaves and lists", () => {
    assert.deepEqual(raPoolOps(null, poolDraft({ prefix: "10.0.0.0/24", name_servers: ["10.0.0.1"] }), true), [
      { op: "create_ra_pool" },
      { op: "set_ra_pool_prefix", value: "10.0.0.0/24" },
      { op: "set_ra_pool_name_server", value: "10.0.0.1" },
    ]);
    const stored = { name: "pool1", range_start: "10.0.0.1", range_stop: "10.0.0.9", exclude: ["10.0.0.4/32"] };
    assert.deepEqual(raPoolOps(stored, poolDraft({ range_start: "10.0.0.1", range_stop: "10.0.0.9",
      exclude: ["10.0.0.4/32"] }), true), []);
    // Without the range node the check does not read the range, and the emit does not send it.
    assert.deepEqual(names(raPoolOps(null, poolDraft({ prefix: "10.0.0.0/24", range_start: "10.0.0.1" }), false)),
      ["create_ra_pool", "set_ra_pool_prefix"]);
    assert.deepEqual(raPoolOps(stored, poolDraft({ prefix: "10.0.0.0/24" }), true), [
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

  it("keeps a stored PSK when blank, sets a typed one and drops it with its mode", () => {
    const stored = { name: "dmvpn", ike_group: "IKE", esp_group: "ESP", auth_mode: IPSEC_PSK, auth_psk: MASKED_SECRET,
      bind_tunnels: ["tun0"] };
    assert.deepEqual(profileOps(stored, draft({ bind_tunnels: ["tun0"] })), []);
    assert.deepEqual(names(profileOps(stored, draft({ psk: "new", bind_tunnels: ["tun0"] }))),
      ["create_profile", "set_profile_auth_psk"]);
    assert.deepEqual(profileOps(stored, draft({ psk: "", bind_tunnels: ["tun1"] })), [
      { op: "create_profile" },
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
    // The lab commits PSK mode with no secret (an empty one): the screen requires it.
    assert.equal(profileProblem(null, draft(), [])?.problem, "pskRequired");
    assert.equal(profileProblem(null, draft({ psk: "s" }), []), null);
    assert.equal(profileProblem({ name: "dmvpn", auth_mode: IPSEC_PSK, auth_psk: MASKED_SECRET }, draft(), ["dmvpn"]),
      null);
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
    assert.equal(radiusServerProblem(null, draft({ key: "k" }), RANGES, ["192.0.2.5"])?.problem, "addressExists");
    assert.equal(radiusServerProblem(null, draft({ address: "host", key: "k" }), RANGES, [])?.problem, "addressInvalid");
    assert.equal(radiusServerProblem(null, draft(), RANGES, [])?.problem, "keyRequired");
    assert.equal(radiusServerProblem(null, draft({ key: MASKED_SECRET }), RANGES, [])?.problem, "secretIsMask");
    assert.equal(radiusServerProblem(null, draft({ key: "ü" }), RANGES, [])?.problem, "keyInvalid");
    assert.equal(radiusServerProblem(null, draft({ key: "k", port: "70000" }), RANGES, [])?.problem, "portRange");
    assert.equal(radiusServerProblem({ address: "192.0.2.5", key: MASKED_SECRET }, draft(), RANGES, ["192.0.2.5"]), null);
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
    assert.equal(ppkProblem(null, keyDraft({ ids: ["@y"], secret: MASKED_SECRET }), others)?.problem, "secretIsMask");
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

  it("keeps the DHCP server a connection's dhcp pool needs", () => {
    const config = emptyConfig();
    config.remote_access.dhcp = { server: "192.0.2.1" };
    const current = settingsCurrent(config);
    const cleared = { ...settingsDraft(current), dhcp_server: "" };
    const dhcp = { ...storedConnection(), pools: ["dhcp"] };
    assert.deepEqual(settingsProblem(current, cleared, RANGES, false, [dhcp]),
      { problem: "dhcpServerInUse", params: { user: "ra" } });
    assert.equal(settingsProblem(current, cleared, RANGES, false, [storedConnection()]), null);
    assert.equal(settingsProblem(current, { ...cleared, dhcp_server: "192.0.2.2" }, RANGES, false, [dhcp]), null);
  });

  it("checks the DHCP server, the RADIUS timeout and the retransmission ranges", () => {
    const current = settingsCurrent(emptyConfig());
    const draft = settingsDraft(current);
    assert.equal(settingsProblem(current, { ...draft, dhcp_server: "x" }, RANGES, false, [])?.problem, "dhcpServerInvalid");
    assert.equal(settingsProblem(current, { ...draft, radius_timeout: "241" }, RANGES, false, [])?.problem, "radiusTimeoutRange");
    assert.equal(settingsProblem(current, { ...draft, retransmission_base: "6" }, RANGES, false, []), null);
    assert.equal(settingsProblem(current, { ...draft, retransmission_base: "6" }, RANGES, true, [])?.problem,
      "retransmissionBaseRange");
    assert.equal(settingsProblem(current, { ...draft, retransmission_base: "1.8" }, RANGES, true, []), null);
    assert.equal(settingsProblem(current, { ...draft, retransmission_timeout: "0" }, RANGES, true, [])?.problem,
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

describe("the served bounds", () => {
  it("decide every numeric check", () => {
    const only = { min: 7, max: 8 };
    assert.equal(ikeGroupProblem(null, ikeDraft({ dpd_interval: "9" }), RANGES, [], noUsers), null);
    assert.deepEqual(ikeGroupProblem(null, ikeDraft({ dpd_interval: "9" }), { ...RANGES, dpd_interval: only }, [], noUsers),
      { problem: "dpdIntervalRange", params: only });
    assert.deepEqual(ikeGroupProblem(null, ikeDraft({ proposals: [row("9", { hash: "sha1" })] }), { ...RANGES, proposal: only }, [], noUsers),
      { problem: "proposalRange", params: { ...only, number: "9" } });
    const current = settingsCurrent(emptyConfig());
    const draft = { ...settingsDraft(current), retransmission_base: "1.8" };
    const half = { min: 0.5, max: 1.5 };
    assert.equal(settingsProblem(current, draft, RANGES, true, []), null);
    assert.deepEqual(settingsProblem(current, draft, { ...RANGES, retransmission_base: half }, true, []),
      { problem: "retransmissionBaseRange", params: half });
  });
});
