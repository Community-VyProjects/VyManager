import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeCommunityDraft,
  normalizeGeneralDraft,
  normalizeListenAddressDraft,
  normalizeScriptExtensionDraft,
  normalizeTrapTargetDraft,
  normalizeV3GroupDraft,
  normalizeV3TrapTargetDraft,
  normalizeV3UserDraft,
  normalizeV3ViewDraft,
  snmpCommunityDraft,
  snmpCommunityProblem,
  snmpCommunitySaveOps,
  snmpCommunityTypedCheck,
  snmpDeleteCommunityOps,
  snmpDeleteListenAddressOps,
  snmpDeleteOps,
  snmpDeleteScriptExtensionOps,
  snmpDeleteTrapTargetOps,
  snmpDeleteV3GroupOps,
  snmpDeleteV3Ops,
  snmpDeleteV3TrapTargetOps,
  snmpDeleteV3UserOps,
  snmpDeleteV3ViewOps,
  snmpGeneralDraft,
  snmpGeneralProblem,
  snmpGeneralSaveOps,
  snmpListenAddressDraft,
  snmpListenAddressProblem,
  snmpListenAddressSaveOps,
  snmpScriptExtensionDraft,
  snmpScriptExtensionProblem,
  snmpScriptExtensionSaveOps,
  snmpTrapTargetDraft,
  snmpTrapTargetProblem,
  snmpTrapTargetSaveOps,
  snmpV3GroupDraft,
  snmpV3GroupProblem,
  snmpV3GroupSaveOps,
  snmpV3TrapTargetDraft,
  snmpV3TrapTargetProblem,
  snmpV3TrapTargetSaveOps,
  snmpV3UserDraft,
  snmpV3UserProblem,
  snmpV3UserSaveOps,
  snmpV3ViewDraft,
  snmpV3ViewProblem,
  snmpV3ViewSaveOps,
  type CredentialDraft,
  type SNMPCommunityDraft,
  type SNMPGeneralDraft,
  type SNMPListenAddressDraft,
  type SNMPScriptExtensionDraft,
  type SNMPTrapTargetDraft,
  type SNMPv3GroupDraft,
  type SNMPv3TrapTargetDraft,
  type SNMPv3UserDraft,
  type SNMPv3ViewDraft,
} from "./snmp-save-ops";
import {
  snmpService,
  type BatchOperation,
  type SNMPCapabilities,
  type SNMPCommunity,
  type SNMPConfig,
  type SNMPListenAddress,
  type SNMPScriptExtension,
  type SNMPTrapTarget,
  type SNMPv3Group,
  type SNMPv3TrapTarget,
  type SNMPv3User,
  type SNMPv3View,
} from "./snmp";
import { apiClient } from "./client";
import { MASKED_SECRET } from "../save-ops";

const PORTS = { min: 1, max: 65535 };
const F = { supported: true, description: "" };

const CAPS: SNMPCapabilities = {
  version: "1.4",
  ranges: { listen_port: PORTS, trap_port: PORTS, v3_trap_port: PORTS, mib_interface_max: { min: 1, max: 4294967295 } },
  features: {
    snmp: { ...F, text_max_length: 255 },
    protocol: { ...F, values: ["udp", "tcp"], default: "udp" },
    oid_enable: { ...F, multi_value: true, values: ["ip-forward", "ip-route-table"] },
    smux_peer: { ...F, multi_value: true },
    listen_address: { ...F, default_port: "161" },
    community: { ...F, authorization_values: ["ro", "rw"], default_authorization: "ro", name_max_length: 100 },
    mib: { ...F, interface_prefixes: ["eth", "bond"] },
    script_extensions: F,
    trap_target: { ...F, default_port: "162" },
    v3: {
      ...F,
      auth_types: ["md5", "sha"],
      default_auth_type: "md5",
      privacy_types: ["des", "aes"],
      default_privacy_type: "des",
      mode_values: ["ro", "rw"],
      default_mode: "ro",
      seclevel_values: ["noauth", "auth", "priv"],
      default_seclevel: "auth",
      trap_type_values: ["inform", "trap"],
      default_trap_type: "inform",
      trap_protocol_values: ["udp", "tcp"],
      default_trap_protocol: "udp",
      default_trap_port: "162",
      password_min_length: 8,
    },
  },
};

/** Every op the backend builder takes (`grep -oP "def \K(set|delete)_\w+"` on SNMPBatchBuilder). */
const ALL_OPS = [
  "delete_snmp", "set_contact", "delete_contact", "set_description", "delete_description", "set_location",
  "delete_location", "set_protocol", "delete_protocol", "set_trap_source", "delete_trap_source", "set_vrf",
  "delete_vrf", "set_smux_peer", "delete_smux_peer", "delete_all_smux_peers", "set_oid_enable",
  "delete_oid_enable", "delete_all_oid_enable", "set_listen_address", "delete_listen_address",
  "set_listen_address_port", "delete_listen_address_port", "set_community", "delete_community",
  "set_community_authorization", "delete_community_authorization", "set_community_client",
  "delete_community_client", "delete_all_community_clients", "set_community_network", "delete_community_network",
  "delete_all_community_networks", "delete_mib", "set_mib_interface", "delete_mib_interface",
  "delete_all_mib_interfaces", "set_mib_interface_max", "delete_mib_interface_max", "delete_script_extensions",
  "set_script_extension", "delete_script_extension", "set_script_extension_script",
  "delete_script_extension_script", "set_trap_target", "delete_trap_target", "set_trap_target_community",
  "delete_trap_target_community", "set_trap_target_port", "delete_trap_target_port", "delete_v3",
  "set_v3_engineid", "delete_v3_engineid", "set_v3_group", "delete_v3_group", "set_v3_group_mode",
  "delete_v3_group_mode", "set_v3_group_seclevel", "delete_v3_group_seclevel", "set_v3_group_view",
  "delete_v3_group_view", "set_v3_user", "delete_v3_user", "set_v3_user_group", "delete_v3_user_group",
  "set_v3_user_mode", "delete_v3_user_mode", "set_v3_user_auth_type", "delete_v3_user_auth_type",
  "set_v3_user_auth_plaintext_password", "delete_v3_user_auth_plaintext_password",
  "set_v3_user_auth_encrypted_password", "delete_v3_user_auth_encrypted_password", "set_v3_user_privacy_type",
  "delete_v3_user_privacy_type", "set_v3_user_privacy_plaintext_password",
  "delete_v3_user_privacy_plaintext_password", "set_v3_user_privacy_encrypted_password",
  "delete_v3_user_privacy_encrypted_password", "set_v3_view", "delete_v3_view", "set_v3_view_oid",
  "delete_v3_view_oid", "set_v3_view_oid_mask", "delete_v3_view_oid_mask", "set_v3_view_oid_exclude",
  "delete_v3_view_oid_exclude", "delete_all_v3_view_oid_excludes", "set_v3_trap_target",
  "delete_v3_trap_target", "set_v3_trap_target_port", "delete_v3_trap_target_port",
  "set_v3_trap_target_protocol", "delete_v3_trap_target_protocol", "set_v3_trap_target_type",
  "delete_v3_trap_target_type", "set_v3_trap_target_user", "delete_v3_trap_target_user",
  "set_v3_trap_target_auth_type", "delete_v3_trap_target_auth_type", "set_v3_trap_target_auth_plaintext_password",
  "delete_v3_trap_target_auth_plaintext_password", "set_v3_trap_target_auth_encrypted_password",
  "delete_v3_trap_target_auth_encrypted_password", "set_v3_trap_target_privacy_type",
  "delete_v3_trap_target_privacy_type", "set_v3_trap_target_privacy_plaintext_password",
  "delete_v3_trap_target_privacy_plaintext_password", "set_v3_trap_target_privacy_encrypted_password",
  "delete_v3_trap_target_privacy_encrypted_password",
];

/**
 * Never emitted by a save the check lets through (lab: an extension needs a
 * script, a v1/v2c trap target a community, a group a view, a user a group and
 * an auth and a privacy key; a stored encrypted user key is only replaced, and
 * a stored plaintext one only deleted under a typed encrypted key).
 */
const UNREACHABLE = [
  "delete_script_extension_script",
  "delete_trap_target_community",
  "delete_v3_group_view",
  "delete_v3_user_group",
  "delete_v3_user_auth_encrypted_password",
  "delete_v3_user_privacy_encrypted_password",
];

/** Ops from saves the check allows (or deletes, which have no check). */
const emitted = new Set<string>();
/** Ops from saves the check blocks. */
const blockedEmitted = new Set<string>();
function seen(ops: BatchOperation[]): BatchOperation[] {
  for (const op of ops) emitted.add(op.op);
  return ops;
}
function blocked(ops: BatchOperation[]): BatchOperation[] {
  for (const op of ops) blockedEmitted.add(op.op);
  return ops;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const LISTEN: SNMPListenAddress = { address: "192.0.2.1", port: "1161" };
const COMMUNITY: SNMPCommunity = {
  name: "public",
  authorization: "rw",
  clients: ["192.0.2.10", "2001:db8::10"],
  networks: ["192.0.2.0/24", "2001:db8::/64"],
};
const TRAP: SNMPTrapTarget = { address: "192.0.2.50", community: MASKED_SECRET, port: "1162" };
const EXTENSIONS: SNMPScriptExtension[] = [
  { name: "a", script: "a.sh" },
  { name: "b", script: "b.sh" },
];
const GROUP: SNMPv3Group = { name: "readers", mode: "ro", seclevel: "priv", view: "all" };
const USER: SNMPv3User = {
  name: "mon",
  group: "readers",
  mode: "ro",
  auth: { type: "sha", plaintext_password: null, encrypted_password: MASKED_SECRET },
  privacy: { type: "aes", plaintext_password: null, encrypted_password: MASKED_SECRET },
};
/** A user staged but not yet committed: VyOS shows the typed plaintext leaves. */
const STAGED_USER: SNMPv3User = {
  ...USER,
  auth: { type: "sha", plaintext_password: MASKED_SECRET, encrypted_password: null },
  privacy: { type: "aes", plaintext_password: MASKED_SECRET, encrypted_password: null },
};
const VIEW: SNMPv3View = {
  name: "all",
  oids: [
    { oid: "1.3.6.1", mask: "ff", exclude: ["1.3.6.1.2", "1.3.6.1.3"] },
    { oid: "1.3.6.2", mask: null, exclude: [] },
  ],
};
const V3TRAP: SNMPv3TrapTarget = {
  address: "192.0.2.9",
  user: "mon",
  type: "trap",
  protocol: "tcp",
  port: "1162",
  auth: { type: "sha", plaintext_password: MASKED_SECRET, encrypted_password: null },
  privacy: { type: "aes", plaintext_password: null, encrypted_password: MASKED_SECRET },
};
/** Plaintext keys only: snmpd derives them with the current auth type. */
const V3TRAP_PLAIN: SNMPv3TrapTarget = {
  ...V3TRAP,
  privacy: { type: "aes", plaintext_password: MASKED_SECRET, encrypted_password: null },
};

const CONFIG: SNMPConfig = {
  configured: true,
  contact: "ops",
  description: "agent",
  location: "dc1",
  protocol: "tcp",
  trap_source: "192.0.2.1",
  vrf: "mgmt",
  smux_peers: ["1.3.6.1.4.1.1"],
  oid_enable: ["ip-forward"],
  listen_addresses: [LISTEN],
  communities: [COMMUNITY],
  mib_interfaces: ["eth"],
  mib_interface_max: "64",
  script_extensions: EXTENSIONS,
  trap_targets: [TRAP],
  v3: {
    configured: true,
    engineid: "000000000000000000000002",
    groups: [GROUP],
    users: [USER],
    views: [VIEW],
    trap_targets: [V3TRAP],
  },
};

const NO_USERS: SNMPConfig = { ...CONFIG, v3: { ...CONFIG.v3, users: [] } };

const EMPTY: SNMPConfig = {
  configured: false,
  contact: null,
  description: null,
  location: null,
  protocol: null,
  trap_source: null,
  vrf: null,
  smux_peers: [],
  oid_enable: [],
  listen_addresses: [],
  communities: [],
  mib_interfaces: [],
  mib_interface_max: null,
  script_extensions: [],
  trap_targets: [],
  v3: { configured: false, engineid: null, groups: [], users: [], views: [], trap_targets: [] },
};

// ---------------------------------------------------------------------------
// Save helpers: the ops of a save the check allows, or of one it blocks
// ---------------------------------------------------------------------------

function generalDraft(original: SNMPConfig, patch: Partial<SNMPGeneralDraft>): SNMPGeneralDraft {
  return { ...snmpGeneralDraft(original), ...patch };
}
function saveGeneral(original: SNMPConfig, patch: Partial<SNMPGeneralDraft>): BatchOperation[] {
  const draft = generalDraft(original, patch);
  const ops = snmpGeneralSaveOps(original, normalizeGeneralDraft(draft));
  if (ops.length > 0) assert.equal(snmpGeneralProblem(original, draft, CAPS), null);
  return seen(ops);
}
function generalProblem(original: SNMPConfig, patch: Partial<SNMPGeneralDraft>) {
  return snmpGeneralProblem(original, generalDraft(original, patch), CAPS);
}

function listenDraft(original: SNMPListenAddress | null, patch: Partial<SNMPListenAddressDraft>) {
  return { ...snmpListenAddressDraft(original), ...patch };
}
function listenProblem(original: SNMPListenAddress | null, patch: Partial<SNMPListenAddressDraft>) {
  return snmpListenAddressProblem(original, listenDraft(original, patch), [LISTEN.address, "2001:db8::1"], CAPS);
}
function saveListen(original: SNMPListenAddress | null, patch: Partial<SNMPListenAddressDraft>) {
  const ops = snmpListenAddressSaveOps(original, normalizeListenAddressDraft(listenDraft(original, patch)));
  if (ops.length > 0) assert.equal(listenProblem(original, patch), null);
  return seen(ops);
}

function communityDraft(original: SNMPCommunity | null, patch: Partial<SNMPCommunityDraft>) {
  return { ...snmpCommunityDraft(original), ...patch };
}
function communityProblem(original: SNMPCommunity | null, patch: Partial<SNMPCommunityDraft>) {
  return snmpCommunityProblem(original, communityDraft(original, patch), [COMMUNITY.name], CAPS);
}
function saveCommunity(original: SNMPCommunity | null, patch: Partial<SNMPCommunityDraft>) {
  const ops = snmpCommunitySaveOps(original, normalizeCommunityDraft(communityDraft(original, patch)));
  if (ops.length > 0) assert.equal(communityProblem(original, patch), null);
  return seen(ops);
}

function trapDraft(original: SNMPTrapTarget | null, patch: Partial<SNMPTrapTargetDraft>) {
  return { ...snmpTrapTargetDraft(original), ...patch };
}
function trapProblem(original: SNMPTrapTarget | null, patch: Partial<SNMPTrapTargetDraft>) {
  return snmpTrapTargetProblem(original, trapDraft(original, patch), [TRAP.address], CAPS);
}
function saveTrap(original: SNMPTrapTarget | null, patch: Partial<SNMPTrapTargetDraft>) {
  const ops = snmpTrapTargetSaveOps(original, normalizeTrapTargetDraft(trapDraft(original, patch)));
  if (ops.length > 0) assert.equal(trapProblem(original, patch), null);
  return seen(ops);
}

function extensionDraft(original: SNMPScriptExtension | null, patch: Partial<SNMPScriptExtensionDraft>) {
  return { ...snmpScriptExtensionDraft(original), ...patch };
}
function extensionProblem(original: SNMPScriptExtension | null, patch: Partial<SNMPScriptExtensionDraft>) {
  return snmpScriptExtensionProblem(original, extensionDraft(original, patch), ["a", "b"]);
}
function saveExtension(original: SNMPScriptExtension | null, patch: Partial<SNMPScriptExtensionDraft>) {
  const ops = snmpScriptExtensionSaveOps(original, normalizeScriptExtensionDraft(extensionDraft(original, patch)));
  if (ops.length > 0) assert.equal(extensionProblem(original, patch), null);
  return seen(ops);
}

function groupDraft(original: SNMPv3Group | null, patch: Partial<SNMPv3GroupDraft>) {
  return { ...snmpV3GroupDraft(original), ...patch };
}
function groupProblem(original: SNMPv3Group | null, patch: Partial<SNMPv3GroupDraft>) {
  return snmpV3GroupProblem(original, groupDraft(original, patch), [GROUP.name]);
}
function saveGroup(original: SNMPv3Group | null, patch: Partial<SNMPv3GroupDraft>) {
  const ops = snmpV3GroupSaveOps(original, normalizeV3GroupDraft(groupDraft(original, patch)));
  if (ops.length > 0) assert.equal(groupProblem(original, patch), null);
  return seen(ops);
}

function viewDraft(original: SNMPv3View | null, patch: Partial<SNMPv3ViewDraft>) {
  return { ...snmpV3ViewDraft(original), ...patch };
}
function viewProblem(original: SNMPv3View | null, patch: Partial<SNMPv3ViewDraft>) {
  return snmpV3ViewProblem(original, viewDraft(original, patch), [VIEW.name]);
}
function saveView(original: SNMPv3View | null, patch: Partial<SNMPv3ViewDraft>) {
  const ops = snmpV3ViewSaveOps(original, normalizeV3ViewDraft(viewDraft(original, patch)));
  if (ops.length > 0) assert.equal(viewProblem(original, patch), null);
  return seen(ops);
}

const ENGINE = CONFIG.v3.engineid;

function userDraft(original: SNMPv3User | null, patch: Partial<SNMPv3UserDraft>) {
  return { ...snmpV3UserDraft(original), ...patch };
}
function userProblem(original: SNMPv3User | null, patch: Partial<SNMPv3UserDraft>, engineid: string | null = ENGINE) {
  return snmpV3UserProblem(original, userDraft(original, patch), [USER.name], engineid, CAPS);
}
function saveUser(original: SNMPv3User | null, patch: Partial<SNMPv3UserDraft>) {
  const ops = snmpV3UserSaveOps(original, normalizeV3UserDraft(userDraft(original, patch)));
  if (ops.length > 0) assert.equal(userProblem(original, patch), null);
  return seen(ops);
}

function v3TrapDraft(original: SNMPv3TrapTarget | null, patch: Partial<SNMPv3TrapTargetDraft>) {
  return { ...snmpV3TrapTargetDraft(original), ...patch };
}
function v3TrapProblem(original: SNMPv3TrapTarget | null, patch: Partial<SNMPv3TrapTargetDraft>) {
  return snmpV3TrapTargetProblem(original, v3TrapDraft(original, patch), [V3TRAP.address], CAPS);
}
function saveV3Trap(original: SNMPv3TrapTarget | null, patch: Partial<SNMPv3TrapTargetDraft>) {
  const ops = snmpV3TrapTargetSaveOps(original, normalizeV3TrapTargetDraft(v3TrapDraft(original, patch)));
  if (ops.length > 0) assert.equal(v3TrapProblem(original, patch), null);
  return seen(ops);
}

function cred(type: string, mode: "plaintext" | "encrypted", value: string): CredentialDraft {
  return { type, secret: { mode, value } };
}

// ---------------------------------------------------------------------------
// General settings
// ---------------------------------------------------------------------------

describe("general save", () => {
  it("emits nothing for an untouched save", () => {
    assert.deepEqual(saveGeneral(CONFIG, {}), []);
    assert.equal(generalProblem(CONFIG, {}), null);
  });

  it("sets every leaf from an empty service, trimmed and de-duplicated", () => {
    assert.deepEqual(
      saveGeneral(EMPTY, {
        contact: " ops ",
        description: " agent ",
        location: "dc1",
        protocol: "tcp",
        trapSource: " 2001:db8::1 ",
        vrf: "mgmt",
        engineid: " 0102 ",
        smuxPeers: [" 1.3.6.1.4.1.1 ", "1.3.6.1.4.1.1", " "],
        oidEnable: ["ip-forward"],
        mibInterfaces: ["eth", "bond"],
        mibInterfaceMax: " 0064 ",
      }),
      [
        { op: "set_contact", value: "ops" },
        { op: "set_description", value: "agent" },
        { op: "set_location", value: "dc1" },
        { op: "set_protocol", value: "tcp" },
        { op: "set_trap_source", value: "2001:db8::1" },
        { op: "set_vrf", value: "mgmt" },
        { op: "set_v3_engineid", value: "0102" },
        { op: "set_smux_peer", value: "1.3.6.1.4.1.1" },
        { op: "set_oid_enable", value: "ip-forward" },
        { op: "set_mib_interface", value: "eth" },
        { op: "set_mib_interface", value: "bond" },
        { op: "set_mib_interface_max", value: "64" },
      ],
    );
  });

  it("deletes every cleared leaf, emptied lists in bulk, and mib as one section", () => {
    assert.deepEqual(
      saveGeneral(NO_USERS, {
        contact: " ",
        description: "",
        location: "",
        protocol: "",
        trapSource: "",
        vrf: "",
        engineid: "",
        smuxPeers: [],
        oidEnable: [],
        mibInterfaces: [],
        mibInterfaceMax: "",
      }),
      [
        { op: "delete_contact" },
        { op: "delete_description" },
        { op: "delete_location" },
        { op: "delete_protocol" },
        { op: "delete_trap_source" },
        { op: "delete_vrf" },
        { op: "delete_v3_engineid" },
        { op: "delete_all_smux_peers" },
        { op: "delete_all_oid_enable" },
        { op: "delete_mib" },
      ],
    );
  });

  it("diffs the lists per value and keeps mib while one of its leaves stays", () => {
    const config = { ...CONFIG, mib_interfaces: ["eth", "bond"], smux_peers: ["1.1", "1.2"] };
    assert.deepEqual(
      saveGeneral(config, {
        smuxPeers: ["1.2", "1.3"],
        oidEnable: ["ip-route-table"],
        mibInterfaces: ["bond"],
        mibInterfaceMax: "",
      }),
      [
        { op: "delete_smux_peer", value: "1.1" },
        { op: "set_smux_peer", value: "1.3" },
        { op: "delete_oid_enable", value: "ip-forward" },
        { op: "set_oid_enable", value: "ip-route-table" },
        { op: "delete_mib_interface", value: "eth" },
        { op: "delete_mib_interface_max" },
      ],
    );
    assert.deepEqual(saveGeneral(config, { mibInterfaces: [] }), [{ op: "delete_all_mib_interfaces" }]);
  });

  it("replaces a changed leaf with one set", () => {
    assert.deepEqual(saveGeneral(CONFIG, { contact: "noc", mibInterfaceMax: "128" }), [
      { op: "set_contact", value: "noc" },
      { op: "set_mib_interface_max", value: "128" },
    ]);
  });

  it("re-keys every user in the same batch when the engine id changes", () => {
    assert.deepEqual(generalProblem(CONFIG, { engineid: "0a0b" }), { problem: "rekeyAuthRequired", params: { name: "mon", min: 8 } });
    const rekeys = [
      { name: "mon", auth: { mode: "plaintext" as const, value: "new pass" }, privacy: { mode: "encrypted" as const, value: "" } },
    ];
    assert.deepEqual(generalProblem(CONFIG, { engineid: "0a0b", rekeys }), { problem: "rekeyPrivacyRequired", params: { name: "mon", min: 8 } });
    const short = [{ ...rekeys[0], auth: { mode: "plaintext" as const, value: "short" } }];
    assert.equal(generalProblem(CONFIG, { engineid: "0a0b", rekeys: short })?.problem, "rekeyAuthTooShort");
    const cjk = (value: string) => [
      { name: "mon", auth: { mode: "plaintext" as const, value }, privacy: { mode: "plaintext" as const, value } },
    ];
    assert.equal(generalProblem(CONFIG, { engineid: "0a0b", rekeys: cjk("密码字") }), null);
    assert.equal(generalProblem(CONFIG, { engineid: "0a0b", rekeys: cjk("密码") })?.problem, "rekeyAuthTooShort");
    const masked = [{ ...rekeys[0], privacy: { mode: "encrypted" as const, value: MASKED_SECRET } }];
    assert.deepEqual(generalProblem(CONFIG, { engineid: "0a0b", rekeys: masked }),
      { problem: "secretIsMask", params: { name: rekeys[0].name }, field: "credential.privacyTitle" });
    const maskedAuth = [{ ...rekeys[0], auth: { mode: "plaintext" as const, value: MASKED_SECRET } }];
    assert.deepEqual(generalProblem(CONFIG, { engineid: "0a0b", rekeys: maskedAuth }),
      { problem: "secretIsMask", params: { name: rekeys[0].name }, field: "credential.authTitle" });
    const upper = [{ ...rekeys[0], privacy: { mode: "encrypted" as const, value: "ABCD" } }];
    assert.equal(generalProblem(CONFIG, { engineid: "0a0b", rekeys: upper })?.problem, "rekeyPrivacyKeyInvalid");
    const full = [{ ...rekeys[0], privacy: { mode: "encrypted" as const, value: "abcd01" } }];
    assert.deepEqual(saveGeneral(CONFIG, { engineid: "0a0b", rekeys: full }), [
      { op: "set_v3_engineid", value: "0a0b" },
      { op: "set_v3_user_auth_plaintext_password", value: "mon,new pass" },
      { op: "set_v3_user_privacy_encrypted_password", value: "mon,abcd01" },
    ]);
    // Typed keys with the engine id unchanged send nothing.
    assert.deepEqual(saveGeneral(CONFIG, { rekeys: full }), []);
  });

  it("deletes a staged user's plaintext leaf under a typed encrypted re-key", () => {
    const staged: SNMPConfig = { ...CONFIG, v3: { ...CONFIG.v3, users: [STAGED_USER] } };
    const encrypted = [
      { name: "mon", auth: { mode: "encrypted" as const, value: "0a0b" }, privacy: { mode: "encrypted" as const, value: "beef" } },
    ];
    assert.deepEqual(saveGeneral(staged, { engineid: "0a0b", rekeys: encrypted }), [
      { op: "set_v3_engineid", value: "0a0b" },
      { op: "delete_v3_user_auth_plaintext_password", value: "mon" },
      { op: "set_v3_user_auth_encrypted_password", value: "mon,0a0b" },
      { op: "delete_v3_user_privacy_plaintext_password", value: "mon" },
      { op: "set_v3_user_privacy_encrypted_password", value: "mon,beef" },
    ]);
    const plaintext = [
      { name: "mon", auth: { mode: "plaintext" as const, value: "authpass" }, privacy: { mode: "plaintext" as const, value: "privpass" } },
    ];
    assert.deepEqual(saveGeneral(staged, { engineid: "0a0b", rekeys: plaintext }), [
      { op: "set_v3_engineid", value: "0a0b" },
      { op: "set_v3_user_auth_plaintext_password", value: "mon,authpass" },
      { op: "set_v3_user_privacy_plaintext_password", value: "mon,privpass" },
    ]);
  });

  it("checks lengths, addresses, the engine id and the interface-max range", () => {
    const long = "x".repeat(256);
    assert.deepEqual(generalProblem(CONFIG, { contact: long }), { problem: "contactTooLong", params: { max: 255 } });
    assert.deepEqual(generalProblem(CONFIG, { location: long }), { problem: "locationTooLong", params: { max: 255 } });
    assert.deepEqual(generalProblem(CONFIG, { description: long }), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(generalProblem(CONFIG, { contact: "x".repeat(255) }), null);
    // The lab counts UTF-8 bytes: 85 CJK characters (255 bytes) pass, 86 are refused.
    const cjk85 = "联".repeat(85);
    const cjk86 = "联".repeat(86);
    for (const [field, key] of [
      ["contact", "contactTooLong"],
      ["location", "locationTooLong"],
      ["description", "descriptionTooLong"],
    ] as const) {
      assert.equal(generalProblem(CONFIG, { [field]: cjk85 }), null, field);
      assert.deepEqual(generalProblem(CONFIG, { [field]: cjk86 }), { problem: key, params: { max: 255 } }, field);
    }
    assert.deepEqual(generalProblem(CONFIG, { description: "it's" }), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(generalProblem(CONFIG, { description: "a\nb" }), { problem: "descriptionMultiline", params: {} });
    assert.equal(generalProblem(CONFIG, { trapSource: "192.0.2.01" })?.problem, "trapSourceInvalid");
    assert.equal(generalProblem(CONFIG, { trapSource: "192.0.2.0/24" })?.problem, "trapSourceInvalid");
    assert.equal(generalProblem(NO_USERS, { engineid: "abc" })?.problem, "engineIdInvalid");
    assert.equal(generalProblem(NO_USERS, { engineid: "ABCD" })?.problem, "engineIdInvalid");
    assert.equal(generalProblem(NO_USERS, { engineid: "ab".repeat(19) })?.problem, "engineIdInvalid");
    assert.equal(generalProblem(NO_USERS, { engineid: "ab".repeat(18) }), null);
    assert.deepEqual(generalProblem(CONFIG, { mibInterfaceMax: "0" }), { problem: "mibInterfaceMaxRange", params: { min: 1, max: 4294967295 } });
    assert.equal(generalProblem(CONFIG, { mibInterfaceMax: "4294967296" })?.problem, "mibInterfaceMaxRange");
    assert.equal(generalProblem(CONFIG, { mibInterfaceMax: "1.5" })?.problem, "mibInterfaceMaxRange");
  });

  it("blocks clearing the engine id while users exist", () => {
    assert.equal(generalProblem(CONFIG, { engineid: "" })?.problem, "engineIdInUse");
    blocked(snmpGeneralSaveOps(CONFIG, normalizeGeneralDraft(generalDraft(CONFIG, { engineid: "" }))));
  });
});

// ---------------------------------------------------------------------------
// Listen addresses
// ---------------------------------------------------------------------------

describe("listen address", () => {
  it("creates with a port, edits the port, clears it", () => {
    assert.deepEqual(saveListen(null, { address: " 192.0.2.2 ", port: "1161" }), [
      { op: "set_listen_address", value: "192.0.2.2" },
      { op: "set_listen_address_port", value: "192.0.2.2,1161" },
    ]);
    assert.deepEqual(saveListen(null, { address: "192.0.2.2" }), [{ op: "set_listen_address", value: "192.0.2.2" }]);
    assert.deepEqual(saveListen(LISTEN, {}), []);
    assert.deepEqual(saveListen(LISTEN, { port: "2161" }), [
      { op: "set_listen_address_port", value: "192.0.2.1,2161" },
    ]);
    assert.deepEqual(saveListen(LISTEN, { port: " " }), [{ op: "delete_listen_address_port", value: "192.0.2.1" }]);
  });

  it("checks the address, a taken one (IPv6 case-insensitive) and the port range", () => {
    assert.equal(listenProblem(null, {}), null);
    assert.equal(listenProblem(null, { port: "1" })?.problem, "addressRequired");
    assert.equal(listenProblem(null, { address: "192.0.2.256" })?.problem, "addressInvalid");
    assert.equal(listenProblem(null, { address: "fe80::1%eth0" })?.problem, "addressInvalid");
    assert.deepEqual(listenProblem(null, { address: " 192.0.2.1 " }), { problem: "addressExists", params: { address: "192.0.2.1" } });
    assert.equal(listenProblem(null, { address: "2001:DB8::1" })?.problem, "addressExists");
    assert.deepEqual(listenProblem(LISTEN, { port: "65536" }), { problem: "portRange", params: PORTS });
    assert.equal(listenProblem(LISTEN, { port: "0" })?.problem, "portRange");
  });
});

// ---------------------------------------------------------------------------
// Communities
// ---------------------------------------------------------------------------

describe("community", () => {
  it("creates with every leaf", () => {
    assert.deepEqual(
      saveCommunity(null, {
        name: " priv!@ ",
        authorization: "ro",
        clients: ["192.0.2.20", " 192.0.2.20 "],
        networks: ["2001:db8:1::/48"],
      }),
      [
        { op: "set_community", value: "priv!@" },
        { op: "set_community_authorization", value: "priv!@,ro" },
        { op: "set_community_client", value: "priv!@,192.0.2.20" },
        { op: "set_community_network", value: "priv!@,2001:db8:1::/48" },
      ],
    );
  });

  it("diffs clients and networks per value, case-insensitive for IPv6, and deletes emptied lists in bulk", () => {
    assert.deepEqual(saveCommunity(COMMUNITY, { clients: ["192.0.2.10", "2001:DB8::10"] }), []);
    assert.deepEqual(
      saveCommunity(COMMUNITY, { authorization: "", clients: ["2001:db8::10", "192.0.2.11"], networks: ["192.0.2.0/24"] }),
      [
        { op: "delete_community_authorization", value: "public" },
        { op: "delete_community_client", value: "public,192.0.2.10" },
        { op: "set_community_client", value: "public,192.0.2.11" },
        { op: "delete_community_network", value: "public,2001:db8::/64" },
      ],
    );
    assert.deepEqual(saveCommunity(COMMUNITY, { clients: [], networks: [] }), [
      { op: "delete_all_community_clients", value: "public" },
      { op: "delete_all_community_networks", value: "public" },
    ]);
  });

  it("checks the name, a taken one, clients and networks (no host bits)", () => {
    assert.equal(communityProblem(null, {}), null);
    assert.equal(communityProblem(null, { authorization: "rw" })?.problem, "nameRequired");
    assert.equal(communityProblem(null, { name: "pub lic" })?.problem, "nameInvalid");
    assert.equal(communityProblem(null, { name: "a,b" })?.problem, "nameInvalid");
    assert.deepEqual(communityProblem(null, { name: "a".repeat(101) }), { problem: "nameTooLong", params: { max: 100 } });
    assert.equal(communityProblem(null, { name: "a".repeat(100) }), null);
    assert.deepEqual(communityProblem(null, { name: " public " }), { problem: "nameExists", params: { name: "public" } });
    assert.deepEqual(communityProblem(COMMUNITY, { clients: ["192.0.2.0/24"] }), { problem: "clientInvalid", params: { value: "192.0.2.0/24" } });
    assert.deepEqual(communityProblem(COMMUNITY, { networks: ["192.0.2.1/24"] }), { problem: "networkInvalid", params: { value: "192.0.2.1/24" } });
    assert.equal(communityProblem(COMMUNITY, { networks: ["2001:db8::1/64"] })?.problem, "networkInvalid");
    assert.equal(communityProblem(COMMUNITY, { networks: ["0.0.0.0/0", "::/0"] }), null);
  });

  it("saves a client or network typed into the add box, and checks it on Save only", () => {
    const check = (clients: string, networks = "", patch: Partial<SNMPCommunityDraft> = {}) =>
      snmpCommunityTypedCheck(COMMUNITY, communityDraft(COMMUNITY, patch), { clients, networks }, [COMMUNITY.name], CAPS);
    // A valid typed client is saved.
    const good = check(" 192.0.2.11 ");
    assert.deepEqual(good.submitted.clients, ["192.0.2.10", "2001:db8::10", "192.0.2.11"]);
    assert.equal(good.onSave, null);
    assert.deepEqual(snmpCommunitySaveOps(COMMUNITY, normalizeCommunityDraft(good.submitted)), [
      { op: "set_community_client", value: "public,192.0.2.11" },
    ]);
    // Unfinished text is refused on Save but not shown while it is typed.
    const typing = check("192.0.2.");
    assert.deepEqual(typing.onSave, { problem: "clientInvalid", params: { value: "192.0.2." } });
    assert.equal(typing.shown, null);
    const network = check("", "10.0.0.1/8");
    assert.deepEqual(network.onSave, { problem: "networkInvalid", params: { value: "10.0.0.1/8" } });
    assert.equal(network.shown, null);
    // Another spelling of a listed client adds nothing, so nothing is left unchecked.
    const spelled = check("2001:DB8:0::10");
    assert.deepEqual(spelled.submitted.clients, COMMUNITY.clients);
    assert.equal(spelled.onSave, null);
    // A bad listed value is still shown while unrelated text is typed.
    const listedBad = check("192.0.2.", "", { clients: ["192.0.2.0/24"] });
    assert.deepEqual(listedBad.shown, { problem: "clientInvalid", params: { value: "192.0.2.0/24" } });
  });
});

// ---------------------------------------------------------------------------
// v1/v2c trap targets
// ---------------------------------------------------------------------------

describe("trap target", () => {
  it("creates with the community (kept verbatim) and a port", () => {
    assert.deepEqual(saveTrap(null, { address: "192.0.2.51", community: " sec,ret ", port: "162" }), [
      { op: "set_trap_target", value: "192.0.2.51" },
      { op: "set_trap_target_community", value: "192.0.2.51, sec,ret " },
      { op: "set_trap_target_port", value: "192.0.2.51,162" },
    ]);
  });

  it("keeps a stored community when blank, replaces it when typed, never sends the mask", () => {
    assert.equal(snmpTrapTargetDraft(TRAP).community, "");
    assert.deepEqual(saveTrap(TRAP, {}), []);
    assert.deepEqual(saveTrap(TRAP, { community: "new" }), [
      { op: "set_trap_target_community", value: "192.0.2.50,new" },
    ]);
    assert.deepEqual(saveTrap(TRAP, { port: "" }), [{ op: "delete_trap_target_port", value: "192.0.2.50" }]);
    assert.deepEqual(trapProblem(TRAP, { community: MASKED_SECRET }), { problem: "secretIsMask", params: {}, field: "content.community" });
    // The field loads blank, so text that holds the mask was typed on purpose.
    assert.equal(trapProblem(TRAP, { community: "a***b" }), null);
    assert.deepEqual(
      snmpTrapTargetSaveOps(TRAP, normalizeTrapTargetDraft(trapDraft(TRAP, { community: MASKED_SECRET }))),
      [],
    );
  });

  it("requires a community on Add and checks the address and port", () => {
    assert.equal(trapProblem(null, {}), null);
    assert.equal(trapProblem(null, { address: "192.0.2.51" })?.problem, "communityRequired");
    assert.equal(trapProblem({ ...TRAP, community: null }, { port: "1" })?.problem, "communityRequired");
    assert.equal(trapProblem(null, { address: "host", community: "c" })?.problem, "addressInvalid");
    assert.equal(trapProblem(null, { address: "192.0.2.50", community: "c" })?.problem, "addressExists");
    assert.equal(trapProblem(TRAP, { port: "70000" })?.problem, "portRange");
  });
});

// ---------------------------------------------------------------------------
// Script extensions
// ---------------------------------------------------------------------------

describe("script extension", () => {
  it("creates with its script and replaces the script", () => {
    assert.deepEqual(saveExtension(null, { name: " c.1_x ", script: " run_v2.sh " }), [
      { op: "set_script_extension", value: "c.1_x" },
      { op: "set_script_extension_script", value: "c.1_x,run_v2.sh" },
    ]);
    assert.deepEqual(saveExtension(EXTENSIONS[0], { script: "other.sh" }), [
      { op: "set_script_extension_script", value: "a,other.sh" },
    ]);
  });

  it("requires a script (clearing it is blocked)", () => {
    assert.equal(extensionProblem(EXTENSIONS[0], { script: "" })?.problem, "scriptRequired");
    assert.deepEqual(
      blocked(snmpScriptExtensionSaveOps(EXTENSIONS[0], normalizeScriptExtensionDraft(extensionDraft(EXTENSIONS[0], { script: "" })))),
      [{ op: "delete_script_extension_script", value: "a" }],
    );
  });

  it("checks the name and script syntax and a taken name", () => {
    assert.equal(extensionProblem(null, {}), null);
    assert.equal(extensionProblem(null, { name: "My-Ext", script: "a.sh" })?.problem, "nameInvalid");
    assert.equal(extensionProblem(null, { name: "a", script: "a.sh" })?.problem, "nameExists");
    assert.equal(extensionProblem(null, { name: "c" })?.problem, "scriptRequired");
    assert.equal(extensionProblem(null, { name: "c", script: "A.sh" })?.problem, "scriptInvalid");
    // A bare file name in /config/user-data: no path, no leading dot.
    for (const script of ["/config/user-data/a.sh", "dir/a.sh", "../a.sh", ".hidden", "a b.sh"]) {
      assert.equal(extensionProblem(null, { name: "c", script })?.problem, "scriptInvalid", script);
    }
    for (const script of ["a.sh", "_a", "-a", "0.sh", "a..b"]) {
      assert.equal(extensionProblem(null, { name: "c", script }), null, script);
    }
  });

  it("deletes one extension, or the section with the last one", () => {
    assert.deepEqual(seen(snmpDeleteScriptExtensionOps("a", EXTENSIONS)), [
      { op: "delete_script_extension", value: "a" },
    ]);
    assert.deepEqual(seen(snmpDeleteScriptExtensionOps("a", [EXTENSIONS[0]])), [{ op: "delete_script_extensions" }]);
  });
});

// ---------------------------------------------------------------------------
// v3 groups
// ---------------------------------------------------------------------------

describe("v3 group", () => {
  it("creates with every leaf and deletes cleared optional ones", () => {
    assert.deepEqual(saveGroup(null, { name: " ops team ", mode: "rw", seclevel: "auth", view: "all" }), [
      { op: "set_v3_group", value: "ops team" },
      { op: "set_v3_group_mode", value: "ops team,rw" },
      { op: "set_v3_group_seclevel", value: "ops team,auth" },
      { op: "set_v3_group_view", value: "ops team,all" },
    ]);
    assert.deepEqual(saveGroup(GROUP, { mode: "", seclevel: "", view: "other" }), [
      { op: "delete_v3_group_mode", value: "readers" },
      { op: "delete_v3_group_seclevel", value: "readers" },
      { op: "set_v3_group_view", value: "readers,other" },
    ]);
  });

  it("requires a view and checks the name", () => {
    assert.equal(groupProblem(GROUP, { view: "" })?.problem, "viewRequired");
    blocked(snmpV3GroupSaveOps(GROUP, normalizeV3GroupDraft(groupDraft(GROUP, { view: "" }))));
    assert.equal(groupProblem(null, {}), null);
    assert.equal(groupProblem(null, { name: "a,b", view: "all" })?.problem, "nameInvalid");
    assert.equal(groupProblem(null, { name: "readers", view: "all" })?.problem, "nameExists");
    assert.equal(groupProblem(null, { name: "x" })?.problem, "viewRequired");
  });
});

// ---------------------------------------------------------------------------
// v3 views
// ---------------------------------------------------------------------------

describe("v3 view", () => {
  it("saves an exclude typed into a row's add box but not added", () => {
    const rows = [{ oid: "1.3.6.1", mask: "ff", exclude: ["1.3.6.1.2", "1.3.6.1.3"], excludeDraft: " 1.3.6.1.4 " }];
    assert.deepEqual(normalizeV3ViewDraft({ name: "all", oids: rows }).oids[0].exclude, ["1.3.6.1.2", "1.3.6.1.3", "1.3.6.1.4"]);
    assert.deepEqual(saveView(VIEW, { oids: [...viewDraft(VIEW, {}).oids.slice(0, 1).map((row) => ({ ...row, excludeDraft: "1.3.6.1.4" })), ...viewDraft(VIEW, {}).oids.slice(1)] }), [
      { op: "set_v3_view_oid_exclude", value: "all,1.3.6.1,1.3.6.1.4" },
    ]);
    // A row with only typed text is not a blank row.
    assert.equal(viewProblem(null, { name: "v", oids: [{ oid: "", mask: "", exclude: [], excludeDraft: "1.3" }] })?.problem, "oidBlank");
  });

  it("creates with an OID, its mask and excludes", () => {
    assert.deepEqual(
      saveView(null, { name: "v", oids: [{ oid: " 1.3.6.1 ", mask: " ff.a0 ", exclude: ["1.3.6.1.2"] }] }),
      [
        { op: "set_v3_view", value: "v" },
        { op: "set_v3_view_oid", value: "v,1.3.6.1" },
        { op: "set_v3_view_oid_mask", value: "v,1.3.6.1,ff.a0" },
        { op: "set_v3_view_oid_exclude", value: "v,1.3.6.1,1.3.6.1.2" },
      ],
    );
  });

  it("diffs OIDs by value: removed, new, mask and excludes", () => {
    assert.deepEqual(saveView(VIEW, {}), []);
    assert.deepEqual(
      saveView(VIEW, {
        oids: [
          { oid: "1.3.6.1", mask: "", exclude: ["1.3.6.1.2", "1.3.6.1.4"] },
          { oid: "1.3.6.3", mask: "", exclude: [] },
        ],
      }),
      [
        { op: "delete_v3_view_oid", value: "all,1.3.6.2" },
        { op: "delete_v3_view_oid_mask", value: "all,1.3.6.1" },
        { op: "delete_v3_view_oid_exclude", value: "all,1.3.6.1,1.3.6.1.3" },
        { op: "set_v3_view_oid_exclude", value: "all,1.3.6.1,1.3.6.1.4" },
        { op: "set_v3_view_oid", value: "all,1.3.6.3" },
      ],
    );
    assert.deepEqual(
      saveView(VIEW, { oids: [{ oid: "1.3.6.1", mask: "ff:00", exclude: [] }, { oid: "1.3.6.2", mask: "", exclude: [] }] }),
      [
        { op: "set_v3_view_oid_mask", value: "all,1.3.6.1,ff:00" },
        { op: "delete_all_v3_view_oid_excludes", value: "all,1.3.6.1" },
      ],
    );
  });

  it("drops a blank row and rejects a row with data but no OID", () => {
    assert.deepEqual(saveView(VIEW, { oids: [...snmpV3ViewDraft(VIEW).oids, { oid: " ", mask: "", exclude: [] }] }), []);
    assert.deepEqual(viewProblem(VIEW, { oids: [...snmpV3ViewDraft(VIEW).oids, { oid: "", mask: "ff", exclude: [] }] }), { problem: "oidBlank", params: { row: 3 } });
  });

  it("needs one OID, checks OID and mask syntax, duplicates and the name", () => {
    assert.equal(viewProblem(VIEW, { oids: [] })?.problem, "oidRequired");
    assert.equal(viewProblem(null, {}), null);
    assert.equal(viewProblem(null, { name: "x" })?.problem, "oidRequired");
    const row = { mask: "", exclude: [] };
    assert.deepEqual(viewProblem(null, { name: "x", oids: [{ oid: "1.3.x", ...row }] }), { problem: "oidInvalid", params: { oid: "1.3.x" } });
    assert.equal(
      viewProblem(null, { name: "x", oids: [{ oid: "1.3", ...row }, { oid: " 1.3 ", ...row }] })?.problem,
      "oidDuplicate",
    );
    assert.deepEqual(viewProblem(null, { name: "x", oids: [{ oid: "1.3", mask: "FF", exclude: [] }] }), { problem: "maskInvalid", params: { oid: "1.3", mask: "FF" } });
    assert.equal(viewProblem(null, { name: "T-u", oids: [{ oid: "1.3", ...row }] })?.problem, "nameInvalid");
    assert.equal(viewProblem(null, { name: "all", oids: [{ oid: "1.3", ...row }] })?.problem, "nameExists");
  });
});

// ---------------------------------------------------------------------------
// v3 users
// ---------------------------------------------------------------------------

describe("v3 user", () => {
  it("creates with a group, mode, both types and both keys (kept verbatim)", () => {
    assert.deepEqual(
      saveUser(null, {
        name: " u2 ",
        group: "readers",
        mode: "rw",
        auth: cred("sha", "plaintext", " pass,word "),
        privacy: cred("aes", "encrypted", "abcdef0123"),
      }),
      [
        { op: "set_v3_user", value: "u2" },
        { op: "set_v3_user_group", value: "u2,readers" },
        { op: "set_v3_user_mode", value: "u2,rw" },
        { op: "set_v3_user_auth_type", value: "u2,sha" },
        { op: "set_v3_user_auth_plaintext_password", value: "u2, pass,word " },
        { op: "set_v3_user_privacy_type", value: "u2,aes" },
        { op: "set_v3_user_privacy_encrypted_password", value: "u2,abcdef0123" },
      ],
    );
  });

  it("keeps stored keys when blank and sets a typed key in either mode", () => {
    assert.deepEqual(snmpV3UserDraft(USER).auth, { type: "sha", secret: { mode: "encrypted", value: "" } });
    assert.deepEqual(saveUser(USER, {}), []);
    assert.deepEqual(saveUser(USER, { auth: cred("sha", "encrypted", "0011aa") }), [
      { op: "set_v3_user_auth_encrypted_password", value: "mon,0011aa" },
    ]);
    assert.deepEqual(saveUser(USER, { privacy: cred("aes", "plaintext", "privpass") }), [
      { op: "set_v3_user_privacy_plaintext_password", value: "mon,privpass" },
    ]);
  });

  it("deletes a staged user's plaintext leaf under a typed encrypted key, in the same batch", () => {
    assert.deepEqual(snmpV3UserDraft(STAGED_USER).auth, { type: "sha", secret: { mode: "plaintext", value: "" } });
    assert.deepEqual(saveUser(STAGED_USER, {}), []);
    assert.deepEqual(saveUser(STAGED_USER, { auth: cred("sha", "encrypted", "0011aa") }), [
      { op: "delete_v3_user_auth_plaintext_password", value: "mon" },
      { op: "set_v3_user_auth_encrypted_password", value: "mon,0011aa" },
    ]);
    assert.deepEqual(saveUser(STAGED_USER, { privacy: cred("aes", "encrypted", "beef") }), [
      { op: "delete_v3_user_privacy_plaintext_password", value: "mon" },
      { op: "set_v3_user_privacy_encrypted_password", value: "mon,beef" },
    ]);
    // Plaintext over plaintext replaces the leaf.
    assert.deepEqual(saveUser(STAGED_USER, { auth: cred("sha", "plaintext", "authpass2") }), [
      { op: "set_v3_user_auth_plaintext_password", value: "mon,authpass2" },
    ]);
  });

  it("deletes a cleared mode and privacy type; an auth type change needs both keys", () => {
    assert.deepEqual(saveUser(USER, { mode: "", group: "other", privacy: cred("", "encrypted", "") }), [
      { op: "set_v3_user_group", value: "mon,other" },
      { op: "delete_v3_user_mode", value: "mon" },
      { op: "delete_v3_user_privacy_type", value: "mon" },
    ]);
    assert.equal(userProblem(USER, { auth: cred("", "encrypted", "") })?.problem, "authTypeNeedsKeys");
    assert.equal(userProblem(USER, { auth: cred("md5", "plaintext", "newpass1") })?.problem, "authTypeNeedsKeys");
    assert.deepEqual(
      saveUser(USER, { auth: cred("", "plaintext", "newpass1"), privacy: cred("aes", "plaintext", "newpriv1") }),
      [
        { op: "delete_v3_user_auth_type", value: "mon" },
        { op: "set_v3_user_auth_plaintext_password", value: "mon,newpass1" },
        { op: "set_v3_user_privacy_plaintext_password", value: "mon,newpriv1" },
      ],
    );
    // An unset type and its default are the same key derivation.
    const md5User = { ...USER, auth: { ...USER.auth!, type: null } };
    assert.equal(userProblem(md5User, { auth: cred("md5", "encrypted", "") }), null);
  });

  it("requires the engine id, a group and both keys", () => {
    assert.equal(userProblem(null, {}), null);
    const full = { name: "u2", group: "readers", auth: cred("", "plaintext", "authpass"), privacy: cred("", "plaintext", "privpass") };
    assert.equal(userProblem(null, full), null);
    assert.equal(userProblem(null, full, null)?.problem, "engineIdRequired");
    assert.equal(userProblem(null, { ...full, group: "" })?.problem, "groupRequired");
    assert.equal(userProblem(USER, { group: "" })?.problem, "groupRequired");
    blocked(snmpV3UserSaveOps(USER, normalizeV3UserDraft(userDraft(USER, { group: "" }))));
    assert.deepEqual(userProblem(null, { ...full, auth: cred("", "plaintext", "") }), { problem: "authRequired", params: { min: 8 } });
    assert.equal(userProblem(null, { ...full, privacy: cred("", "encrypted", "") })?.problem, "privacyRequired");
    assert.equal(userProblem(null, { ...full, auth: cred("", "plaintext", "short") })?.problem, "authTooShort");
    assert.equal(userProblem(null, { ...full, auth: cred("", "encrypted", "0A") })?.problem, "authKeyInvalid");
    assert.deepEqual(userProblem(USER, { privacy: cred("aes", "plaintext", MASKED_SECRET) }),
      { problem: "secretIsMask", params: {}, field: "credential.privacyTitle" });
    assert.deepEqual(userProblem(USER, { auth: cred("sha", "plaintext", MASKED_SECRET) }),
      { problem: "secretIsMask", params: {}, field: "credential.authTitle" });
    assert.equal(userProblem(USER, { privacy: cred("aes", "encrypted", "xyz") })?.problem, "privacyKeyInvalid");
    assert.equal(userProblem(USER, { privacy: cred("aes", "plaintext", "1234567") })?.problem, "privacyTooShort");
    // The lab `.{8,}` counts UTF-8 bytes: 3 CJK characters (9 bytes) pass, 2 (6 bytes) are refused.
    assert.equal(userProblem(USER, { auth: cred("sha", "plaintext", "密码字") }), null);
    assert.equal(userProblem(USER, { privacy: cred("aes", "plaintext", "密码字") }), null);
    assert.equal(userProblem(USER, { auth: cred("sha", "plaintext", "密码") })?.problem, "authTooShort");
    assert.equal(userProblem(USER, { privacy: cred("aes", "plaintext", "密码") })?.problem, "privacyTooShort");
  });

  it("checks the name like the lab (no -, no comma) and a taken one", () => {
    const full = { group: "readers", auth: cred("", "plaintext", "authpass"), privacy: cred("", "plaintext", "privpass") };
    assert.equal(userProblem(null, { ...full, name: "T-u" })?.problem, "nameInvalid");
    assert.equal(userProblem(null, { ...full, name: "a,b" })?.problem, "nameInvalid");
    assert.equal(userProblem(null, { ...full, name: "a|b" })?.problem, "nameInvalid");
    assert.deepEqual(userProblem(null, { ...full, name: " mon " }), { problem: "nameExists", params: { name: "mon" } });
  });
});

// ---------------------------------------------------------------------------
// v3 trap targets
// ---------------------------------------------------------------------------

describe("v3 trap target", () => {
  it("counts a trap target's plaintext passwords in UTF-8 bytes", () => {
    assert.equal(v3TrapProblem(V3TRAP, { auth: cred("sha", "plaintext", "密码字") }), null);
    assert.equal(v3TrapProblem(V3TRAP, { privacy: cred("aes", "plaintext", "密码字") }), null);
    assert.equal(v3TrapProblem(V3TRAP, { auth: cred("sha", "plaintext", "密码") })?.problem, "authTooShort");
    assert.equal(v3TrapProblem(V3TRAP, { privacy: cred("aes", "plaintext", "密码") })?.problem, "privacyTooShort");
  });

  it("creates with every leaf", () => {
    assert.deepEqual(
      saveV3Trap(null, {
        address: "2001:db8::9",
        user: "mon",
        type: "inform",
        protocol: "udp",
        port: "162",
        auth: cred("md5", "plaintext", "authpass"),
        privacy: cred("des", "encrypted", "00ff"),
      }),
      [
        { op: "set_v3_trap_target", value: "2001:db8::9" },
        { op: "set_v3_trap_target_user", value: "2001:db8::9,mon" },
        { op: "set_v3_trap_target_type", value: "2001:db8::9,inform" },
        { op: "set_v3_trap_target_protocol", value: "2001:db8::9,udp" },
        { op: "set_v3_trap_target_port", value: "2001:db8::9,162" },
        { op: "set_v3_trap_target_auth_type", value: "2001:db8::9,md5" },
        { op: "set_v3_trap_target_auth_plaintext_password", value: "2001:db8::9,authpass" },
        { op: "set_v3_trap_target_privacy_type", value: "2001:db8::9,des" },
        { op: "set_v3_trap_target_privacy_encrypted_password", value: "2001:db8::9,00ff" },
      ],
    );
  });

  it("deletes every cleared optional leaf", () => {
    assert.deepEqual(saveV3Trap(V3TRAP, {}), []);
    // Plaintext keys only: clearing the auth type keeps them (snmpd derives them with the new type).
    assert.deepEqual(
      saveV3Trap(V3TRAP_PLAIN, {
        user: "",
        type: "",
        protocol: "",
        port: "",
        auth: cred("", "plaintext", ""),
        privacy: cred("", "plaintext", ""),
      }),
      [
        { op: "delete_v3_trap_target_user", value: "192.0.2.9" },
        { op: "delete_v3_trap_target_type", value: "192.0.2.9" },
        { op: "delete_v3_trap_target_protocol", value: "192.0.2.9" },
        { op: "delete_v3_trap_target_port", value: "192.0.2.9" },
        { op: "delete_v3_trap_target_auth_type", value: "192.0.2.9" },
        { op: "delete_v3_trap_target_privacy_type", value: "192.0.2.9" },
      ],
    );
  });

  it("replaces a key in its mode and switches modes in one batch (delete old leaf, set new)", () => {
    assert.deepEqual(saveV3Trap(V3TRAP, { auth: cred("sha", "plaintext", "newpass1") }), [
      { op: "set_v3_trap_target_auth_plaintext_password", value: "192.0.2.9,newpass1" },
    ]);
    assert.deepEqual(
      saveV3Trap(V3TRAP, { auth: cred("sha", "encrypted", "0a0b"), privacy: cred("aes", "plaintext", "privpass") }),
      [
        { op: "delete_v3_trap_target_auth_plaintext_password", value: "192.0.2.9" },
        { op: "set_v3_trap_target_auth_encrypted_password", value: "192.0.2.9,0a0b" },
        { op: "delete_v3_trap_target_privacy_encrypted_password", value: "192.0.2.9" },
        { op: "set_v3_trap_target_privacy_plaintext_password", value: "192.0.2.9,privpass" },
      ],
    );
    assert.deepEqual(v3TrapProblem(V3TRAP, { auth: cred("sha", "encrypted", "") }), { problem: "authRequired", params: { min: 8 } });
    assert.equal(v3TrapProblem(V3TRAP, { privacy: cred("aes", "plaintext", "") })?.problem, "privacyRequired");
    const flipped: SNMPv3TrapTarget = {
      ...V3TRAP,
      auth: { type: null, plaintext_password: null, encrypted_password: MASKED_SECRET },
      privacy: { type: null, plaintext_password: MASKED_SECRET, encrypted_password: null },
    };
    assert.deepEqual(
      saveV3Trap(flipped, { auth: cred("", "plaintext", "authpass"), privacy: cred("", "encrypted", "beef") }),
      [
        { op: "delete_v3_trap_target_auth_encrypted_password", value: "192.0.2.9" },
        { op: "set_v3_trap_target_auth_plaintext_password", value: "192.0.2.9,authpass" },
        { op: "delete_v3_trap_target_privacy_plaintext_password", value: "192.0.2.9" },
        { op: "set_v3_trap_target_privacy_encrypted_password", value: "192.0.2.9,beef" },
      ],
    );
  });

  it("needs a stored encrypted key typed again when the auth type changes", () => {
    // V3TRAP: auth sha with a plaintext key, privacy aes with an encrypted key.
    assert.deepEqual(v3TrapProblem(V3TRAP, { auth: cred("md5", "plaintext", "") }), { problem: "privacyRekeyRequired", params: { address: "192.0.2.9" } });
    // Cleared back to the md5 default is a change too.
    assert.equal(v3TrapProblem(V3TRAP, { auth: cred("", "plaintext", "") })?.problem, "privacyRekeyRequired");
    const encrypted: SNMPv3TrapTarget = {
      ...V3TRAP,
      auth: { type: null, plaintext_password: null, encrypted_password: MASKED_SECRET },
      privacy: { type: "aes", plaintext_password: null, encrypted_password: MASKED_SECRET },
    };
    assert.deepEqual(v3TrapProblem(encrypted, { auth: cred("sha", "encrypted", "") }), { problem: "authRekeyRequired", params: { address: "192.0.2.9" } });
    assert.equal(
      v3TrapProblem(encrypted, { auth: cred("sha", "encrypted", "0a0b"), privacy: cred("aes", "encrypted", "") })?.problem,
      "privacyRekeyRequired",
    );
    // Unset and md5 are the same type: nothing to re-key.
    assert.equal(v3TrapProblem(encrypted, { auth: cred("md5", "encrypted", "") }), null);
    // Plaintext keys only: no problem.
    assert.equal(v3TrapProblem(V3TRAP_PLAIN, { auth: cred("md5", "plaintext", "") }), null);
    // New keys typed: allowed, in one batch.
    assert.deepEqual(
      saveV3Trap(encrypted, { auth: cred("sha", "encrypted", "0a0b"), privacy: cred("aes", "plaintext", "privpass") }),
      [
        { op: "set_v3_trap_target_auth_type", value: "192.0.2.9,sha" },
        { op: "set_v3_trap_target_auth_encrypted_password", value: "192.0.2.9,0a0b" },
        { op: "delete_v3_trap_target_privacy_encrypted_password", value: "192.0.2.9" },
        { op: "set_v3_trap_target_privacy_plaintext_password", value: "192.0.2.9,privpass" },
      ],
    );
    assert.deepEqual(saveV3Trap(V3TRAP, { auth: cred("md5", "plaintext", ""), privacy: cred("aes", "encrypted", "beef") }), [
      { op: "set_v3_trap_target_auth_type", value: "192.0.2.9,md5" },
      { op: "set_v3_trap_target_privacy_encrypted_password", value: "192.0.2.9,beef" },
    ]);
  });

  it("checks the address, port and keys", () => {
    assert.equal(v3TrapProblem(null, {}), null);
    const keys = { auth: cred("", "plaintext", "authpass"), privacy: cred("", "plaintext", "privpass") };
    assert.equal(v3TrapProblem(null, { address: "192.0.2.10", ...keys }), null);
    assert.equal(v3TrapProblem(null, { address: "192.0.2.10" })?.problem, "authRequired");
    assert.equal(v3TrapProblem(null, { address: "192.0.2.9", ...keys })?.problem, "addressExists");
    assert.equal(v3TrapProblem(null, { address: "x", ...keys })?.problem, "addressInvalid");
    assert.equal(v3TrapProblem(V3TRAP, { port: "0" })?.problem, "portRange");
    for (const [side, field] of [["auth", "credential.authTitle"], ["privacy", "credential.privacyTitle"]] as const) {
      assert.deepEqual(v3TrapProblem(V3TRAP, { [side]: cred(side === "auth" ? "sha" : "aes", "plaintext", MASKED_SECRET) }),
        { problem: "secretIsMask", params: {}, field }, side);
    }
    assert.equal(v3TrapProblem(V3TRAP, { privacy: cred("aes", "encrypted", "GG") })?.problem, "privacyKeyInvalid");
  });
});

// ---------------------------------------------------------------------------
// Whole-number leaves (#2208): ports and the interface max
// ---------------------------------------------------------------------------

describe("whole-number leaves", () => {
  const PADDED_LISTEN: SNMPListenAddress = { ...LISTEN, port: "0161" };
  const PADDED_TRAP: SNMPTrapTarget = { ...TRAP, port: "0162" };
  const PADDED_V3TRAP: SNMPv3TrapTarget = { ...V3TRAP, port: "0162" };
  const PADDED_CONFIG: SNMPConfig = { ...CONFIG, mib_interface_max: "064" };

  it("a stored padded value saved untouched sends nothing", () => {
    assert.deepEqual(saveListen(PADDED_LISTEN, {}), []);
    assert.deepEqual(saveTrap(PADDED_TRAP, {}), []);
    assert.deepEqual(saveV3Trap(PADDED_V3TRAP, {}), []);
    assert.deepEqual(saveGeneral(PADDED_CONFIG, {}), []);
    assert.equal(listenProblem(PADDED_LISTEN, {}), null);
    assert.equal(trapProblem(PADDED_TRAP, {}), null);
    assert.equal(v3TrapProblem(PADDED_V3TRAP, {}), null);
    assert.equal(generalProblem(PADDED_CONFIG, {}), null);
  });

  it("the same number typed plain over a stored padded one, or padded over a stored plain one, is no change", () => {
    assert.deepEqual(saveListen(PADDED_LISTEN, { port: "161" }), []);
    assert.deepEqual(saveTrap(PADDED_TRAP, { port: " 162 " }), []);
    assert.deepEqual(saveV3Trap(PADDED_V3TRAP, { port: "162" }), []);
    assert.deepEqual(saveGeneral(PADDED_CONFIG, { mibInterfaceMax: "64" }), []);
    assert.deepEqual(saveListen(LISTEN, { port: "01161" }), []);
    assert.deepEqual(saveTrap(TRAP, { port: "00000001162" }), []);
    assert.deepEqual(saveV3Trap(V3TRAP, { port: " 01162" }), []);
    assert.deepEqual(saveGeneral(CONFIG, { mibInterfaceMax: "0064" }), []);
  });

  it("a stored padded value is still replaced by another number and deleted when cleared", () => {
    assert.deepEqual(saveListen(PADDED_LISTEN, { port: "0162" }), [
      { op: "set_listen_address_port", value: "192.0.2.1,162" },
    ]);
    assert.deepEqual(saveListen(PADDED_LISTEN, { port: "" }), [{ op: "delete_listen_address_port", value: "192.0.2.1" }]);
    assert.deepEqual(saveTrap(PADDED_TRAP, { port: "" }), [{ op: "delete_trap_target_port", value: "192.0.2.50" }]);
    assert.deepEqual(saveV3Trap(PADDED_V3TRAP, { port: "" }), [{ op: "delete_v3_trap_target_port", value: "192.0.2.9" }]);
    assert.deepEqual(saveGeneral({ ...PADDED_CONFIG, mib_interfaces: [] }, { mibInterfaceMax: "" }), [{ op: "delete_mib" }]);
  });

  it("a new padded value is sent without its zeros", () => {
    assert.deepEqual(saveListen(null, { address: "192.0.2.2", port: "0161" }), [
      { op: "set_listen_address", value: "192.0.2.2" },
      { op: "set_listen_address_port", value: "192.0.2.2,161" },
    ]);
    assert.deepEqual(saveTrap(null, { address: "192.0.2.51", community: "c", port: "0162" }), [
      { op: "set_trap_target", value: "192.0.2.51" },
      { op: "set_trap_target_community", value: "192.0.2.51,c" },
      { op: "set_trap_target_port", value: "192.0.2.51,162" },
    ]);
    assert.deepEqual(saveV3Trap(V3TRAP, { port: "0163" }), [{ op: "set_v3_trap_target_port", value: "192.0.2.9,163" }]);
    assert.deepEqual(saveGeneral(CONFIG, { mibInterfaceMax: "0128" }), [{ op: "set_mib_interface_max", value: "128" }]);
  });

  it("the check and the emit read one text: an 11-character padded value in range passes and is sent plain", () => {
    // `saveX` asserts the check passes whenever ops are emitted.
    assert.deepEqual(saveListen(LISTEN, { port: "00000000005" }), [{ op: "set_listen_address_port", value: "192.0.2.1,5" }]);
    assert.deepEqual(saveTrap(TRAP, { port: "00000000005" }), [{ op: "set_trap_target_port", value: "192.0.2.50,5" }]);
    assert.deepEqual(saveV3Trap(V3TRAP, { port: "00000000005" }), [{ op: "set_v3_trap_target_port", value: "192.0.2.9,5" }]);
    assert.deepEqual(saveGeneral(CONFIG, { mibInterfaceMax: "00000000005" }), [{ op: "set_mib_interface_max", value: "5" }]);
    assert.equal(listenProblem(LISTEN, { port: "065535" }), null);
    assert.equal(generalProblem(CONFIG, { mibInterfaceMax: "04294967295" }), null);
  });

  it("a padded value outside the range, and text that is no number, are refused", () => {
    assert.deepEqual(listenProblem(LISTEN, { port: "065536" }), { problem: "portRange", params: PORTS });
    assert.deepEqual(trapProblem(TRAP, { port: "00000065536" }), { problem: "portRange", params: PORTS });
    assert.deepEqual(v3TrapProblem(V3TRAP, { port: "000" }), { problem: "portRange", params: PORTS });
    assert.equal(generalProblem(CONFIG, { mibInterfaceMax: "04294967296" })?.problem, "mibInterfaceMaxRange");
    assert.equal(generalProblem(CONFIG, { mibInterfaceMax: "000" })?.problem, "mibInterfaceMaxRange");
    for (const port of ["+5", "1e2", "1.5", "-1"]) {
      assert.equal(listenProblem(LISTEN, { port })?.problem, "portRange", port);
      assert.equal(trapProblem(TRAP, { port })?.problem, "portRange", port);
      assert.equal(v3TrapProblem(V3TRAP, { port })?.problem, "portRange", port);
      assert.equal(generalProblem(CONFIG, { mibInterfaceMax: port })?.problem, "mibInterfaceMaxRange", port);
    }
  });

  it("text leaves of digits with a leading zero are sent as typed", () => {
    assert.deepEqual(saveGeneral(CONFIG, { contact: "007" }), [{ op: "set_contact", value: "007" }]);
    assert.deepEqual(saveTrap(TRAP, { community: "007" }), [{ op: "set_trap_target_community", value: "192.0.2.50,007" }]);
    assert.deepEqual(saveGeneral({ ...NO_USERS, v3: { ...NO_USERS.v3, engineid: "0102" } }, { engineid: "000102" }), [
      { op: "set_v3_engineid", value: "000102" },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Deletes
// ---------------------------------------------------------------------------

describe("deletes", () => {
  it("deletes each object, SNMPv3 and the whole service", () => {
    assert.deepEqual(seen(snmpDeleteListenAddressOps("192.0.2.1")), [{ op: "delete_listen_address", value: "192.0.2.1" }]);
    assert.deepEqual(seen(snmpDeleteCommunityOps("public")), [{ op: "delete_community", value: "public" }]);
    assert.deepEqual(seen(snmpDeleteTrapTargetOps("192.0.2.50")), [{ op: "delete_trap_target", value: "192.0.2.50" }]);
    assert.deepEqual(seen(snmpDeleteV3UserOps("mon")), [{ op: "delete_v3_user", value: "mon" }]);
    assert.deepEqual(seen(snmpDeleteV3GroupOps("readers")), [{ op: "delete_v3_group", value: "readers" }]);
    assert.deepEqual(seen(snmpDeleteV3ViewOps("all")), [{ op: "delete_v3_view", value: "all" }]);
    assert.deepEqual(seen(snmpDeleteV3TrapTargetOps("192.0.2.9")), [
      { op: "delete_v3_trap_target", value: "192.0.2.9" },
    ]);
    assert.deepEqual(seen(snmpDeleteV3Ops()), [{ op: "delete_v3" }]);
    assert.deepEqual(seen(snmpDeleteOps()), [{ op: "delete_snmp" }]);
  });
});

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("posts the save-ops and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await snmpService.saveTrapTarget(TRAP, normalizeTrapTargetDraft(trapDraft(TRAP, { community: " c " })));
      await snmpService.deleteScriptExtension("a", [EXTENSIONS[0]]);
      await snmpService.deleteService();
      assert.deepEqual(stub.calls, [
        ["/vyos/snmp/batch", { operations: [{ op: "set_trap_target_community", value: "192.0.2.50, c " }] }],
        ["/vyos/snmp/batch", { operations: [{ op: "delete_script_extensions" }] }],
        ["/vyos/snmp/batch", { operations: [{ op: "delete_snmp" }] }],
      ]);
      assert.deepEqual(await snmpService.saveGeneral(CONFIG, normalizeGeneralDraft(snmpGeneralDraft(CONFIG))), {
        success: true,
      });
      assert.deepEqual(await snmpService.saveV3User(USER, normalizeV3UserDraft(snmpV3UserDraft(USER))), {
        success: true,
      });
      assert.equal(stub.calls.length, 3);
    } finally {
      stub.restore();
    }
  });

  it("throws an ApiError with the device text on a rejected commit", async () => {
    const stub = stubPost({ success: false, error: "You must create view x first" });
    try {
      await assert.rejects(snmpService.deleteV3(), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "You must create view x first", status: 200, details: { detail: "You must create view x first" } });
        return true;
      });
    } finally {
      stub.restore();
    }
    const empty = stubPost({ success: false, error: null });
    try {
      await assert.rejects(snmpService.deleteV3(), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      empty.restore();
    }
  });
});

// Runs last: top-level suites run in file order.
describe("op coverage", () => {
  it("emits every reachable builder op from some save or delete above, and nothing unknown", () => {
    const unknown = [...emitted, ...blockedEmitted].filter((op) => !ALL_OPS.includes(op));
    const missing = ALL_OPS.filter((op) => !emitted.has(op) && !UNREACHABLE.includes(op));
    assert.deepEqual({ missing, unknown }, { missing: [], unknown: [] });
  });

  it("never emits the unreachable ops from a save the check allows", () => {
    const neverEmitted = ALL_OPS.filter((op) => !emitted.has(op));
    assert.deepEqual(neverEmitted.sort(), [...UNREACHABLE].sort());
  });
});

describe("validator errors", () => {
  it("name the refused value", () => {
    assert.deepEqual(generalProblem(CONFIG, { trapSource: "192.0.2.0/24" }), { problem: "trapSourceInvalid", params: { value: "192.0.2.0/24" } });
    assert.deepEqual(generalProblem(NO_USERS, { engineid: "ABCD" }), { problem: "engineIdInvalid", params: { value: "ABCD" } });
    assert.deepEqual(listenProblem(null, { address: "192.0.2.300" }), { problem: "addressInvalid", params: { value: "192.0.2.300" } });
    assert.deepEqual(communityProblem(null, { name: "pub lic" }), { problem: "nameInvalid", params: { value: "pub lic" } });
    assert.deepEqual(trapProblem(null, { address: "trap.example", community: "public" }), { problem: "addressInvalid", params: { value: "trap.example" } });
    assert.deepEqual(extensionProblem(null, { name: "Ext", script: "run.sh" }), { problem: "nameInvalid", params: { value: "Ext" } });
    assert.deepEqual(extensionProblem(null, { name: "ext", script: "Run.sh" }), { problem: "scriptInvalid", params: { value: "Run.sh" } });
    assert.deepEqual(groupProblem(null, { name: "a,b", view: "all" }), { problem: "nameInvalid", params: { value: "a,b" } });
    const user = { group: "readers", auth: cred("", "plaintext", "authpass"), privacy: cred("", "plaintext", "privpass") };
    assert.deepEqual(userProblem(null, { ...user, name: "a-b" }), { problem: "nameInvalid", params: { value: "a-b" } });
    assert.deepEqual(v3TrapProblem(null, { ...user, address: "192.0.2.1/32" }), { problem: "addressInvalid", params: { value: "192.0.2.1/32" } });
    assert.deepEqual(viewProblem(null, { name: "a|b", oids: [{ oid: "1.3", mask: "", exclude: [] }] }), { problem: "nameInvalid", params: { value: "a|b" } });
    assert.deepEqual(viewProblem(null, { name: "v", oids: [{ oid: "1.3", mask: "FF", exclude: [] }] }), { problem: "maskInvalid", params: { oid: "1.3", mask: "FF" } });
  });
});
