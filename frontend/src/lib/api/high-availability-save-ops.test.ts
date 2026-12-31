import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  haGlobalsDraft,
  haGlobalsProblem,
  haGlobalsSaveOps,
  virtualServerDraft,
  virtualServerProblem,
  virtualServerSaveOps,
  vrrpGroupDraft,
  vrrpGroupProblem as groupProblem,
  vrrpGroupSaveOps,
  vrrpSyncGroupDraft,
  vrrpSyncGroupProblem,
  vrrpSyncGroupSaveOps,
} from "./high-availability-save-ops";
import {
  haService,
  type BatchOperation,
  type HAConfig,
  type HARanges,
  type VirtualServer,
  type VrrpGroup,
  type VrrpSyncGroup,
} from "./high-availability";

/** As the backend serves them on 1.4. */
const RANGES: HARanges = {
  vrid: { min: 1, max: 255 },
  priority: { min: 1, max: 255 },
  advertise_interval: { min: 1, max: 255 },
  preempt_delay: { min: 0, max: 1000 },
  startup_delay: { min: 1, max: 600 },
  garp_interval: { min: 0, max: 1000 },
  garp_master_delay: { min: 1, max: 1000 },
  garp_master_refresh: { min: 1, max: 255 },
  garp_master_refresh_repeat: { min: 1, max: 255 },
  garp_master_repeat: { min: 1, max: 255 },
  health_check_failure_count: { min: 1, max: 4294967295 },
  health_check_interval: { min: 1, max: 4294967295 },
  port: { min: 0, max: 65535 },
  delay_loop: { min: 1, max: 3600 },
  fwmark: { min: 1, max: 2147483647 },
  connection_timeout: { min: 1, max: 86400 },
  persistence_timeout: { min: 1, max: 86400 },
};
/** 1.5 adds the script timeout and takes a persistence timeout of 0. */
const RANGES_1_5: HARanges = {
  ...RANGES,
  health_check_timeout: { min: 1, max: 4294967295 },
  persistence_timeout: { min: 0, max: 86400 },
};

/** `vrrpGroupProblem` with the ranges a case names; `ipv6Networks` is false on 1.4. */
function vrrpGroupProblem(
  original: Parameters<typeof groupProblem>[0], draft: Parameters<typeof groupProblem>[1], names: string[],
  syncGroups: VrrpSyncGroup[], ranges: HARanges, ipv6Networks = false,
) {
  const flag = (supported: boolean) => ({ supported, description: "" });
  const features = {
    address_ipv6_network: flag(ipv6Networks), vrrp_snmp_trap: flag(false),
    health_check_timeout: flag(false), sync_group_health_check_timeout: flag(false),
  };
  return groupProblem(original, draft, names, syncGroups, { ranges, features });
}

const EMPTY_HC = { failure_count: null, interval: null, ping: null, script: null, timeout: null };
const EMPTY_TS = { backup: null, fault: null, master: null, stop: null };
const EMPTY_GARP = {
  interval: null, master_delay: null, master_refresh: null, master_refresh_repeat: null, master_repeat: null,
};

const GROUP: VrrpGroup = {
  name: "G1",
  vrid: "10",
  interface: "eth1",
  addresses: [{ address: "192.0.2.1/24", interface: "eth1" }, { address: "192.0.2.2/24", interface: null }],
  excluded_addresses: [{ address: "192.0.2.9/24", interface: null }],
  priority: "200",
  advertise_interval: null,
  authentication: { type: "plaintext-password", password: "***" },
  preempt_delay: null,
  no_preempt: false,
  peer_addresses: ["192.0.2.20"],
  hello_source_address: null,
  rfc3768_compatibility: false,
  disabled: false,
  description: "lab",
  garp: { ...EMPTY_GARP, interval: "1" },
  health_check: { ...EMPTY_HC, script: "/config/scripts/hc.sh", interval: "10" },
  track: { interfaces: ["eth2"], exclude_vrrp_interface: false },
  transition_script: { ...EMPTY_TS, master: "/m" },
};

const V14 = { healthCheckTimeout: false };
const V15 = { healthCheckTimeout: true };

describe("vrrpGroupSaveOps", () => {
  it("creates every leaf the draft holds", () => {
    const draft = {
      ...vrrpGroupDraft(null),
      name: " G2 ",
      vrid: "011",
      interface: "eth1",
      description: "lab",
      priority: "150",
      advertise_interval: "2",
      addresses: [{ address: " 192.0.2.1/24 ", interface: "eth1" }, { address: "", interface: "" }],
      excluded_addresses: [{ address: "192.0.2.9/24", interface: "eth2" }],
      auth_type: "ah",
      auth_password: "pw",
      preempt_delay: "5",
      no_preempt: true,
      peer_addresses: [" 192.0.2.20", "192.0.2.20"],
      hello_source_address: "192.0.2.3",
      rfc3768_compatibility: true,
      track_interfaces: ["eth2"],
      track_exclude_vrrp_interface: true,
      health_check: { failure_count: "3", interval: "10", ping: "192.0.2.30", script: "", timeout: "5" },
      garp: { interval: "1", master_delay: "2", master_refresh: "3", master_refresh_repeat: "4", master_repeat: "5" },
      transition_script: { backup: "/b", fault: "/f", master: "/m", stop: "/s" },
    };
    assert.deepEqual(vrrpGroupSaveOps(null, draft, V15), [
      { op: "create_vrrp_group" },
      { op: "set_vrrp_group_vrid", value: "11" },
      { op: "set_vrrp_group_interface", value: "eth1" },
      { op: "set_vrrp_group_description", value: "lab" },
      { op: "set_vrrp_group_priority", value: "150" },
      { op: "set_vrrp_group_advertise_interval", value: "2" },
      { op: "set_vrrp_group_address", value: "192.0.2.1/24" },
      { op: "set_vrrp_group_address_interface", value: "192.0.2.1/24|eth1" },
      { op: "set_vrrp_group_excluded_address", value: "192.0.2.9/24" },
      { op: "set_vrrp_group_excluded_address_interface", value: "192.0.2.9/24|eth2" },
      { op: "set_vrrp_group_auth_type", value: "ah" },
      { op: "set_vrrp_group_auth_password", value: "pw" },
      { op: "set_vrrp_group_preempt_delay", value: "5" },
      { op: "set_vrrp_group_no_preempt" },
      { op: "set_vrrp_group_peer_address", value: "192.0.2.20" },
      { op: "set_vrrp_group_hello_source_address", value: "192.0.2.3" },
      { op: "set_vrrp_group_rfc3768_compatibility" },
      { op: "set_vrrp_group_track_interface", value: "eth2" },
      { op: "set_vrrp_group_track_exclude_vrrp_interface" },
      { op: "set_vrrp_group_health_check_failure_count", value: "3" },
      { op: "set_vrrp_group_health_check_interval", value: "10" },
      { op: "set_vrrp_group_health_check_ping", value: "192.0.2.30" },
      { op: "set_vrrp_group_health_check_timeout", value: "5" },
      { op: "set_vrrp_group_garp_interval", value: "1" },
      { op: "set_vrrp_group_garp_master_delay", value: "2" },
      { op: "set_vrrp_group_garp_master_refresh", value: "3" },
      { op: "set_vrrp_group_garp_master_refresh_repeat", value: "4" },
      { op: "set_vrrp_group_garp_master_repeat", value: "5" },
      { op: "set_vrrp_group_transition_script_backup", value: "/b" },
      { op: "set_vrrp_group_transition_script_fault", value: "/f" },
      { op: "set_vrrp_group_transition_script_master", value: "/m" },
      { op: "set_vrrp_group_transition_script_stop", value: "/s" },
    ]);
  });

  it("never emits the 1.5-only timeout on 1.4", () => {
    const draft = { ...vrrpGroupDraft(GROUP), health_check: { ...vrrpGroupDraft(GROUP).health_check, timeout: "5" } };
    assert.deepEqual(vrrpGroupSaveOps(GROUP, draft, V14), []);
  });

  it("keeps a stored timeout it does not offer when the other health-check leaves are cleared", () => {
    const stored = { ...GROUP, health_check: { ...GROUP.health_check, timeout: "5" } };
    const loaded = vrrpGroupDraft(stored);
    const draft = { ...loaded, health_check: { ...loaded.health_check, script: "", interval: "" } };
    assert.deepEqual(vrrpGroupSaveOps(stored, draft, V14), [
      { op: "delete_vrrp_group_health_check_interval" },
      { op: "delete_vrrp_group_health_check_script" },
    ]);
  });

  it("emits nothing for an untouched edit, and keeps the stored password", () => {
    assert.deepEqual(vrrpGroupSaveOps(GROUP, vrrpGroupDraft(GROUP), V15), []);
    assert.equal(vrrpGroupDraft(GROUP).auth_password, "");
  });

  it("sets a typed password as typed and treats an empty field, or only spaces, as keep", () => {
    // Both labs refuse a password of only spaces at commit.
    for (const auth_password of ["", "   "]) {
      assert.deepEqual(vrrpGroupSaveOps(GROUP, { ...vrrpGroupDraft(GROUP), auth_password }, V15), []);
    }
    const typed = { ...vrrpGroupDraft(GROUP), auth_type: "ah", auth_password: " new " };
    assert.deepEqual(vrrpGroupSaveOps(GROUP, typed, V15), [
      { op: "set_vrrp_group_auth_type", value: "ah" },
      { op: "set_vrrp_group_auth_password", value: " new " },
    ]);
  });

  it("deletes authentication when the type is cleared", () => {
    const draft = { ...vrrpGroupDraft(GROUP), auth_type: "" };
    assert.deepEqual(vrrpGroupSaveOps(GROUP, draft, V15), [{ op: "delete_vrrp_group_auth" }]);
  });

  it("diffs addresses by value and their interfaces", () => {
    const draft = {
      ...vrrpGroupDraft(GROUP),
      addresses: [
        { address: "192.0.2.1/24", interface: "" },
        { address: "192.0.2.2/24", interface: "eth3" },
        { address: "192.0.2.5/24", interface: "" },
      ],
      excluded_addresses: [],
    };
    assert.deepEqual(vrrpGroupSaveOps(GROUP, draft, V15), [
      { op: "delete_vrrp_group_address_interface", value: "192.0.2.1/24" },
      { op: "set_vrrp_group_address_interface", value: "192.0.2.2/24|eth3" },
      { op: "set_vrrp_group_address", value: "192.0.2.5/24" },
      { op: "delete_vrrp_group_excluded_address", value: "192.0.2.9/24" },
    ]);
  });

  it("deletes each cleared leaf, and a section it empties", () => {
    const loaded = vrrpGroupDraft(GROUP);
    const draft = {
      ...loaded,
      description: " ",
      priority: "",
      peer_addresses: [],
      track_interfaces: [],
      health_check: { ...loaded.health_check, script: "" },
      garp: { ...loaded.garp, interval: "" },
      transition_script: { ...loaded.transition_script, master: "" },
    };
    assert.deepEqual(vrrpGroupSaveOps(GROUP, draft, V15), [
      { op: "delete_vrrp_group_description" },
      { op: "delete_vrrp_group_priority" },
      { op: "delete_vrrp_group_peer_address", value: "192.0.2.20" },
      { op: "delete_vrrp_group_track" },
      { op: "delete_vrrp_group_health_check_script" },
      { op: "delete_vrrp_group_garp" },
      { op: "delete_vrrp_group_transition_script" },
    ]);
  });

  it("reports the lab's required leaves", () => {
    const blank = vrrpGroupDraft(null);
    assert.equal(vrrpGroupProblem(null, blank, [], [], RANGES)?.problem, "nameRequired");
    assert.equal(vrrpGroupProblem(null, { ...blank, name: "G1" }, ["G1"], [], RANGES)?.problem, "nameExists");
    const named = { ...blank, name: "G2", vrid: "1", interface: "eth1" };
    assert.equal(vrrpGroupProblem(null, named, [], [], RANGES)?.problem, "addressRequired");
    const addressed = { ...named, addresses: [{ address: "192.0.2.1/24", interface: "" }] };
    assert.equal(vrrpGroupProblem(null, { ...addressed, auth_type: "ah" }, [], [], RANGES)?.problem, "passwordRequired");
    assert.deepEqual(
      vrrpGroupProblem(null, { ...addressed, auth_type: "ah", auth_password: "123456789" }, [], [], RANGES),
      { problem: "passwordInvalid", params: { max: 8 } },
    );
    assert.equal(vrrpGroupProblem(null, { ...addressed, auth_type: "ah", auth_password: "  " }, [], [], RANGES)?.problem, "passwordRequired");
    assert.equal(vrrpGroupProblem(null, { ...addressed, auth_type: "ah", auth_password: "***" }, [], [], RANGES)?.problem, "secretIsMask");
    // Without a type the password field is hidden and nothing in it is sent.
    for (const auth_password of ["***", "123456789"]) {
      assert.equal(vrrpGroupProblem(null, { ...addressed, auth_type: "", auth_password }, [], [], RANGES), null, auth_password);
    }
    const masked = { ...vrrpGroupDraft(GROUP), auth_type: "ah", auth_password: "***" };
    assert.equal(vrrpGroupProblem(GROUP, masked, [], [], RANGES)?.problem, "secretIsMask");
    assert.equal(vrrpGroupProblem(GROUP, { ...vrrpGroupDraft(GROUP), auth_type: "ah" }, [], [], RANGES), null);
    assert.deepEqual(
      vrrpGroupProblem(null, {
        ...addressed,
        addresses: [{ address: "192.0.2.1/24", interface: "" }, { address: " 192.0.2.1/24", interface: "" }],
      }, [], [], RANGES),
      { problem: "duplicateAddress", params: { address: "192.0.2.1/24" } },
    );
    assert.equal(
      vrrpGroupProblem(null, { ...addressed, health_check: { ...addressed.health_check, ping: "x", script: "/s" } }, [], [], RANGES)?.problem,
      "healthCheckPingAndScript",
    );
  });

  it("counts the password in bytes and refuses a quote and a control character", () => {
    const typed = (auth_password: string) => vrrpGroupProblem(GROUP, { ...vrrpGroupDraft(GROUP), auth_password }, [], [], RANGES);
    for (const ok of ["", "a", "12345678", "a b", "é".repeat(4), "中中"]) assert.equal(typed(ok), null, ok);
    for (const bad of ["123456789", "é".repeat(5), "中中中", "a'b", 'a"b', "a\tb", "a\nb", "a\ud800"]) {
      assert.deepEqual(typed(bad), { problem: "passwordInvalid", params: { max: 8 } }, JSON.stringify(bad));
    }
  });

  it("refuses an address the lab does not take, naming it", () => {
    const at = (list: "addresses" | "excluded_addresses", address: string, ipv6Networks = false) => {
      const rows = [...(list === "addresses" ? [] : [{ address: "192.0.2.1/24", interface: "" }]), { address, interface: "" }];
      const draft = { ...vrrpGroupDraft(GROUP), peer_addresses: [], [list]: list === "addresses" ? rows : rows.slice(1) };
      return vrrpGroupProblem(GROUP, draft, [], [], RANGES, ipv6Networks);
    };
    for (const list of ["addresses", "excluded_addresses"] as const) {
      for (const ok of ["192.0.2.1", " 192.0.2.1/24 ", "192.0.2.0/31", "2001:db8::1", "2001:db8::1/64"]) assert.equal(at(list, ok), null, ok);
      for (const bad of ["192.0.2", "192.0.2.0/24", "192.0.2.1/33", "host", "fe80::1%eth0", "2001:db8::/64"]) {
        assert.deepEqual(at(list, bad), { problem: "addressInvalid", params: { address: bad } }, `${list} ${bad}`);
      }
      assert.equal(at(list, "2001:db8::/64", true), null);
    }
    const group = (over: Partial<ReturnType<typeof vrrpGroupDraft>>) =>
      vrrpGroupProblem(GROUP, { ...vrrpGroupDraft(GROUP), ...over }, [], [], RANGES);
    assert.deepEqual(group({ peer_addresses: ["192.0.2.20", "192.0.2.21/24"] }), { problem: "peerAddressInvalid", params: { address: "192.0.2.21/24" } });
    assert.deepEqual(group({ hello_source_address: " eth1 " }), { problem: "helloSourceAddressInvalid", params: { address: "eth1" } });
    assert.equal(group({ hello_source_address: " 192.0.2.3 " }), null);
    const health_check = { ...vrrpGroupDraft(GROUP).health_check, script: "", ping: "gateway" };
    assert.deepEqual(group({ health_check }), { problem: "pingTargetInvalid", params: { address: "gateway" } });
    assert.equal(group({ health_check: { ...health_check, ping: " 2001:db8::9 " } }), null);
  });

  it("asks for the address of a row that has only an interface, and drops an empty row", () => {
    const group = (over: Partial<ReturnType<typeof vrrpGroupDraft>>) => ({ ...vrrpGroupDraft(GROUP), ...over });
    const problem = (over: Parameters<typeof group>[0]) => vrrpGroupProblem(GROUP, group(over), [], [], RANGES);
    const missing = { problem: "addressMissing", params: { iface: "eth3" } };
    assert.deepEqual(problem({ addresses: [...vrrpGroupDraft(GROUP).addresses, { address: " ", interface: "eth3" }] }), missing);
    assert.deepEqual(problem({ excluded_addresses: [{ address: "", interface: "eth3" }] }), missing);
    const padded = { excluded_addresses: [{ address: " 192.0.2.9/24 ", interface: " eth3 " }, { address: "  ", interface: "" }] };
    assert.equal(problem(padded), null);
    assert.deepEqual(vrrpGroupSaveOps(GROUP, group(padded), V15), [
      { op: "set_vrrp_group_excluded_address_interface", value: "192.0.2.9/24|eth3" },
    ]);
  });

  it("takes one address family for the virtual, peer and hello source addresses, not for the excluded ones", () => {
    const row = (address: string) => ({ address, interface: "" });
    const group = (over: Partial<ReturnType<typeof vrrpGroupDraft>>) =>
      vrrpGroupProblem(GROUP, { ...vrrpGroupDraft(GROUP), ...over }, [], [], RANGES);
    const other = (address: string, family: string) => ({ problem: "addressFamily", params: { address, family } });
    assert.deepEqual(group({ addresses: [row("192.0.2.1/24"), row("2001:db8::1/64")] }), other("2001:db8::1/64", "IPv4"));
    assert.deepEqual(group({ peer_addresses: ["2001:db8::2"] }), other("2001:db8::2", "IPv4"));
    assert.deepEqual(group({ hello_source_address: "2001:db8::2" }), other("2001:db8::2", "IPv4"));
    assert.deepEqual(group({ addresses: [row("2001:db8::1/64")] }), other("192.0.2.20", "IPv6"));
    assert.equal(group({ excluded_addresses: [row("2001:db8::1/64")] }), null);
  });

  it("reads two spellings of one address as one", () => {
    const stored: VrrpGroup = {
      ...GROUP,
      addresses: [{ address: "2001:db8::1/64", interface: "eth1" }],
      excluded_addresses: [{ address: "2001:db8::9/64", interface: null }],
      peer_addresses: ["2001:db8::2"],
    };
    const respelled = {
      ...vrrpGroupDraft(stored),
      addresses: [{ address: "2001:DB8:0::1/64", interface: "eth2" }],
      excluded_addresses: [{ address: "2001:DB8::9/64", interface: "" }],
      peer_addresses: ["2001:db8:0::2"],
    };
    assert.deepEqual(vrrpGroupSaveOps(stored, respelled, V15), [
      { op: "set_vrrp_group_address_interface", value: "2001:db8::1/64|eth2" },
    ]);
    const twice = [{ address: "2001:db8::1/64", interface: "" }, { address: "2001:DB8::1/64", interface: "" }];
    assert.deepEqual(vrrpGroupProblem(stored, { ...vrrpGroupDraft(stored), addresses: twice }, [], [], RANGES), {
      problem: "duplicateAddress", params: { address: "2001:DB8::1/64" },
    });
    // Of two stored spellings, the one taken off is deleted.
    const both: VrrpGroup = { ...stored, addresses: twice };
    for (const [kept, gone] of [[0, 1], [1, 0]]) {
      assert.deepEqual(vrrpGroupSaveOps(both, { ...vrrpGroupDraft(both), addresses: [twice[kept]] }, V15), [
        { op: "delete_vrrp_group_address", value: twice[gone].address },
      ]);
    }
  });

  it("takes a description of one line without quotes, up to 255 UTF-8 bytes", () => {
    const base = { ...vrrpGroupDraft(null), name: "G2", vrid: "1", interface: "eth1", addresses: [{ address: "192.0.2.1/24", interface: "" }] };
    const described = (description: string) => vrrpGroupProblem(null, { ...base, description }, [], [], RANGES);
    assert.equal(described("中".repeat(85)), null);
    assert.deepEqual(described("中".repeat(86)), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.deepEqual(described("it's"), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(described("a\nb"), { problem: "descriptionMultiline", params: {} });
  });

  it("rejects a health-check on a sync-group member", () => {
    const sync: VrrpSyncGroup[] = [{
      name: "S1", members: ["G1"], health_check: { ...EMPTY_HC }, transition_script: { ...EMPTY_TS },
    }];
    assert.deepEqual(vrrpGroupProblem(GROUP, vrrpGroupDraft(GROUP), [], sync, RANGES), { problem: "syncMemberHealthCheck", params: { name: "S1" } });
    const loaded = vrrpGroupDraft(GROUP);
    const cleared = { ...loaded, health_check: { ...loaded.health_check, script: "", interval: "" } };
    assert.equal(vrrpGroupProblem(GROUP, cleared, [], sync, RANGES), null);
  });

  it("checks the lab ranges", () => {
    const draft = { ...vrrpGroupDraft(GROUP), vrid: "256" };
    assert.deepEqual(vrrpGroupProblem(GROUP, draft, [], [], RANGES), { problem: "outOfRange", params: { min: 1, max: 255 }, field: "vrid" });
    const garp = { ...vrrpGroupDraft(GROUP), garp: { ...vrrpGroupDraft(GROUP).garp, interval: "0.5" } };
    assert.equal(vrrpGroupProblem(GROUP, garp, [], [], RANGES), null);
    // Both labs commit more than 3 decimals.
    const fine = { ...vrrpGroupDraft(GROUP), garp: { ...vrrpGroupDraft(GROUP).garp, interval: "0.1234" } };
    assert.equal(vrrpGroupProblem(GROUP, fine, [], [], RANGES), null);
    const bad = { ...vrrpGroupDraft(GROUP), garp: { ...vrrpGroupDraft(GROUP).garp, interval: "1001" } };
    assert.deepEqual(vrrpGroupProblem(GROUP, bad, [], [], RANGES), { problem: "outOfRange", params: { min: 0, max: 1000 }, field: "garp_interval" });
  });
});

const SYNC: VrrpSyncGroup = {
  name: "S1",
  members: ["G1"],
  health_check: { ...EMPTY_HC, ping: "192.0.2.30" },
  transition_script: { ...EMPTY_TS, backup: "/b" },
};

describe("vrrpSyncGroupSaveOps", () => {
  it("creates, then diffs members and sections", () => {
    const draft = { ...vrrpSyncGroupDraft(null), name: "S2", members: ["G1", "G2"] };
    assert.deepEqual(vrrpSyncGroupSaveOps(null, draft, V15), [
      { op: "create_vrrp_sync_group" },
      { op: "set_vrrp_sync_group_member", value: "G1" },
      { op: "set_vrrp_sync_group_member", value: "G2" },
    ]);
    const edit = {
      ...vrrpSyncGroupDraft(SYNC),
      members: ["G2"],
      health_check: { ...vrrpSyncGroupDraft(SYNC).health_check, ping: "" },
      transition_script: { backup: "/b", fault: "/f", master: "", stop: "" },
    };
    assert.deepEqual(vrrpSyncGroupSaveOps(SYNC, edit, V15), [
      { op: "delete_vrrp_sync_group_member", value: "G1" },
      { op: "set_vrrp_sync_group_member", value: "G2" },
      { op: "delete_vrrp_sync_group_health_check" },
      { op: "set_vrrp_sync_group_transition_script_fault", value: "/f" },
    ]);
  });

  it("rejects a member that keeps its own health-check", () => {
    const draft = vrrpSyncGroupDraft(SYNC);
    assert.deepEqual(vrrpSyncGroupProblem(SYNC, draft, [], ["G1"], RANGES), { problem: "memberHasHealthCheck", params: { name: "G1" } });
    assert.equal(vrrpSyncGroupProblem(SYNC, draft, [], [], RANGES), null);
    assert.equal(vrrpSyncGroupProblem(null, { ...draft, members: [] }, [], [], RANGES)?.problem, "membersRequired");
  });

  it("checks the ping target", () => {
    const pinged = (ping: string, script = "") => {
      const draft = vrrpSyncGroupDraft(SYNC);
      return vrrpSyncGroupProblem(SYNC, { ...draft, health_check: { ...draft.health_check, ping, script } }, [], [], RANGES);
    };
    assert.equal(pinged(" 2001:db8::1 "), null);
    assert.deepEqual(pinged("192.0.2.1/24"), { problem: "pingTargetInvalid", params: { address: "192.0.2.1/24" } });
    assert.equal(pinged("192.0.2.1", "/s")?.problem, "healthCheckPingAndScript");
  });
});

const VS: VirtualServer = {
  name: "V1",
  address: "192.0.2.50",
  algorithm: "round-robin",
  delay_loop: null,
  forward_method: "nat",
  fwmark: null,
  persistence_timeout: null,
  port: "80",
  protocol: "tcp",
  real_servers: [
    { address: "192.0.2.60", port: "8080", connection_timeout: "5", health_check_script: "/hc" },
  ],
};

describe("virtualServerSaveOps", () => {
  it("switches port to fwmark and edits real servers in place", () => {
    const loaded = virtualServerDraft(VS);
    const draft = {
      ...loaded,
      address: "",
      port: "",
      fwmark: "5",
      algorithm: "",
      real_servers: [
        { address: "192.0.2.60", port: "8081", connection_timeout: "", health_check_script: "" },
        { address: "192.0.2.61", port: "8080", connection_timeout: "3", health_check_script: "" },
      ],
    };
    assert.deepEqual(virtualServerSaveOps(VS, draft), [
      { op: "delete_virtual_server_address" },
      { op: "delete_virtual_server_port" },
      { op: "set_virtual_server_fwmark", value: "5" },
      { op: "delete_virtual_server_algorithm" },
      { op: "set_virtual_server_real_server_port", value: "192.0.2.60|8081" },
      { op: "delete_virtual_server_real_server_connection_timeout", value: "192.0.2.60" },
      { op: "delete_virtual_server_real_server_health_check", value: "192.0.2.60" },
      { op: "set_virtual_server_real_server", value: "192.0.2.61" },
      { op: "set_virtual_server_real_server_port", value: "192.0.2.61|8080" },
      { op: "set_virtual_server_real_server_connection_timeout", value: "192.0.2.61|3" },
    ]);
  });

  it("deletes a removed real server and emits nothing for an untouched edit", () => {
    assert.deepEqual(virtualServerSaveOps(VS, virtualServerDraft(VS)), []);
    const draft = {
      ...virtualServerDraft(VS),
      real_servers: [{ address: "192.0.2.70", port: "80", connection_timeout: "", health_check_script: "" }],
    };
    assert.deepEqual(virtualServerSaveOps(VS, draft), [
      { op: "delete_virtual_server_real_server", value: "192.0.2.60" },
      { op: "set_virtual_server_real_server", value: "192.0.2.70" },
      { op: "set_virtual_server_real_server_port", value: "192.0.2.70|80" },
    ]);
  });

  it("refuses an address that is none, but leaves a stored real server alone", () => {
    const loaded = virtualServerDraft(VS);
    const [real] = loaded.real_servers;
    assert.deepEqual(virtualServerProblem(VS, { ...loaded, address: "192.0.2.50/24" }, [], RANGES), {
      problem: "addressInvalid", params: { address: "192.0.2.50/24" },
    });
    assert.deepEqual(virtualServerProblem(VS, { ...loaded, real_servers: [real, { ...real, address: " web1 " }] }, [], RANGES), {
      problem: "realServerAddressInvalid", params: { address: "web1" },
    });
    assert.equal(virtualServerProblem(null, { ...loaded, name: "V2", real_servers: [{ ...real, address: "web1" }] }, [], RANGES)?.problem, "realServerAddressInvalid");
    // The lab commits a name there, so a stored one does not hold up another edit.
    const named: VirtualServer = { ...VS, real_servers: [{ ...VS.real_servers[0], address: "web1" }] };
    const edit = { ...virtualServerDraft(named), delay_loop: "9" };
    assert.equal(virtualServerProblem(named, edit, [], RANGES), null);
    assert.deepEqual(virtualServerSaveOps(named, edit), [{ op: "set_virtual_server_delay_loop", value: "9" }]);
  });

  it("keeps two stored names apart that differ in case only", () => {
    const [real] = VS.real_servers;
    const named: VirtualServer = { ...VS, real_servers: [{ ...real, address: "web1" }, { ...real, address: "WEB1" }] };
    const loaded = virtualServerDraft(named);
    const edit = { ...loaded, delay_loop: "9" };
    assert.equal(virtualServerProblem(named, edit, [], RANGES), null);
    assert.deepEqual(virtualServerSaveOps(named, edit), [{ op: "set_virtual_server_delay_loop", value: "9" }]);
    // `WEB1` beside a stored `web1` is a new server, and no address.
    const one: VirtualServer = { ...named, real_servers: [named.real_servers[0]] };
    assert.deepEqual(virtualServerProblem(one, loaded, [], RANGES), { problem: "realServerAddressInvalid", params: { address: "WEB1" } });
    assert.deepEqual(virtualServerSaveOps(named, { ...loaded, real_servers: [loaded.real_servers[1]] }), [
      { op: "delete_virtual_server_real_server", value: "web1" },
    ]);
  });

  it("reads two spellings of a real server as one", () => {
    const stored: VirtualServer = { ...VS, real_servers: [{ ...VS.real_servers[0], address: "2001:db8::60" }] };
    const loaded = virtualServerDraft(stored);
    const respelled = { ...loaded.real_servers[0], address: "2001:DB8:0::60", port: "81" };
    assert.deepEqual(virtualServerSaveOps(stored, { ...loaded, real_servers: [respelled] }), [
      { op: "set_virtual_server_real_server_port", value: "2001:db8::60|81" },
    ]);
    assert.deepEqual(virtualServerProblem(stored, { ...loaded, real_servers: [loaded.real_servers[0], respelled] }, [], RANGES), {
      problem: "duplicateRealServer", params: { address: "2001:DB8:0::60" },
    });
  });

  it("reports what the lab requires", () => {
    const loaded = virtualServerDraft(VS);
    assert.equal(virtualServerProblem(VS, loaded, [], RANGES_1_5), null);
    assert.equal(virtualServerProblem(VS, { ...loaded, address: "", fwmark: "" }, [], RANGES_1_5)?.problem, "addressOrFwmarkRequired");
    assert.equal(virtualServerProblem(VS, { ...loaded, port: "" }, [], RANGES_1_5)?.problem, "portOrFwmarkRequired");
    assert.equal(virtualServerProblem(VS, { ...loaded, fwmark: "5" }, [], RANGES_1_5)?.problem, "portAndFwmark");
    assert.equal(virtualServerProblem(VS, { ...loaded, real_servers: [] }, [], RANGES_1_5)?.problem, "realServerRequired");
    assert.deepEqual(
      virtualServerProblem(VS, { ...loaded, real_servers: [{ ...loaded.real_servers[0], port: " " }] }, [], RANGES_1_5),
      { problem: "realServerPortRequired", params: { address: "192.0.2.60" } },
    );
    assert.deepEqual(
      virtualServerProblem(VS, { ...loaded, real_servers: [loaded.real_servers[0], { ...loaded.real_servers[0] }] }, [], RANGES_1_5),
      { problem: "duplicateRealServer", params: { address: "192.0.2.60" } },
    );
    assert.equal(virtualServerProblem(VS, { ...loaded, persistence_timeout: "0" }, [], RANGES_1_5), null);
    assert.deepEqual(
      virtualServerProblem(VS, { ...loaded, persistence_timeout: "0" }, [], RANGES),
      { problem: "outOfRange", params: { min: 1, max: 86400 }, field: "persistence_timeout" },
    );
    assert.deepEqual(
      virtualServerProblem(VS, { ...loaded, real_servers: [{ ...loaded.real_servers[0], port: "70000" }] }, [], RANGES_1_5),
      { problem: "outOfRange", params: { min: 0, max: 65535, address: "192.0.2.60" }, field: "port" },
    );
  });
});

const CONFIG: HAConfig = {
  disabled: false,
  vrrp: {
    global_parameters: { startup_delay: "5", version: "3", garp: { ...EMPTY_GARP, interval: "1" } },
    snmp: true,
    snmp_trap: true,
    groups: [],
    sync_groups: [],
  },
  virtual_servers: [],
};

describe("haGlobalsSaveOps", () => {
  it("emits nothing for an untouched edit", () => {
    assert.deepEqual(haGlobalsSaveOps(CONFIG, haGlobalsDraft(CONFIG), { snmpTrap: true }), []);
  });

  it("removes global-parameters when every leaf is cleared, and snmp with its trap", () => {
    const draft = {
      ...haGlobalsDraft(CONFIG),
      startup_delay: "",
      version: "",
      garp: { ...haGlobalsDraft(CONFIG).garp, interval: "" },
      snmp: false,
    };
    assert.deepEqual(haGlobalsSaveOps(CONFIG, draft, { snmpTrap: true }), [
      { op: "delete_vrrp_global_parameters" },
      { op: "delete_vrrp_snmp" },
    ]);
  });

  it("edits leaves and the trap on its own", () => {
    const draft = {
      ...haGlobalsDraft(CONFIG),
      version: "2",
      garp: { ...haGlobalsDraft(CONFIG).garp, interval: "", master_delay: "4" },
      snmp_trap: false,
    };
    assert.deepEqual(haGlobalsSaveOps(CONFIG, draft, { snmpTrap: true }), [
      { op: "set_vrrp_global_version", value: "2" },
      { op: "delete_vrrp_global_garp_interval" },
      { op: "set_vrrp_global_garp_master_delay", value: "4" },
      { op: "delete_vrrp_snmp_trap" },
    ]);
  });

  it("never emits the trap where capabilities lack it", () => {
    const config = { ...CONFIG, vrrp: { ...CONFIG.vrrp, snmp_trap: false } };
    const draft = { ...haGlobalsDraft(config), snmp_trap: true };
    assert.deepEqual(haGlobalsSaveOps(config, draft, { snmpTrap: false }), []);
  });
});

describe("HA range edges", () => {
  const group = (over: Partial<ReturnType<typeof vrrpGroupDraft>>) =>
    vrrpGroupProblem(GROUP, { ...vrrpGroupDraft(GROUP), ...over }, [], [], RANGES);
  const garp = (interval: string) => group({ garp: { ...vrrpGroupDraft(GROUP).garp, interval } });
  const out = (field: keyof HARanges) => ({ problem: "outOfRange", params: { ...RANGES[field] }, field });
  const at = (field: keyof HARanges, address: string) => ({ ...out(field), params: { ...RANGES[field], address } });
  const NOT_WHOLE = ["+1", "-1", "1e3", "1.5", "1 0", "12345678901"];

  it("follows the served bounds", () => {
    const served = { ...RANGES, vrid: { min: 5, max: 9 }, persistence_timeout: { min: 3, max: 4 } };
    const draft = { ...vrrpGroupDraft(GROUP), vrid: "10" };
    assert.equal(vrrpGroupProblem(GROUP, draft, [], [], RANGES), null);
    assert.deepEqual(vrrpGroupProblem(GROUP, draft, [], [], served), { problem: "outOfRange", params: { min: 5, max: 9 }, field: "vrid" });
    const server = { ...virtualServerDraft(VS), persistence_timeout: "5" };
    assert.equal(virtualServerProblem(VS, server, [], RANGES), null);
    assert.deepEqual(virtualServerProblem(VS, server, [], served), { problem: "outOfRange", params: { min: 3, max: 4 }, field: "persistence_timeout" });
  });

  it("takes a blank optional value, both edges and surrounding spaces", () => {
    for (const ok of ["", "  ", "1", "255", " 100 "]) assert.equal(group({ priority: ok }), null, ok);
    for (const ok of ["1", "255", " 10 "]) assert.equal(group({ vrid: ok }), null, ok);
    for (const ok of ["", "0", "1000"]) assert.equal(group({ preempt_delay: ok }), null, ok);
    const hc = (interval: string) => group({ health_check: { ...vrrpGroupDraft(GROUP).health_check, interval } });
    for (const ok of ["", "1", "4294967295"]) assert.equal(hc(ok), null, ok);
    assert.deepEqual(hc("4294967296"), out("health_check_interval"));
    assert.deepEqual(hc("0"), out("health_check_interval"));
  });

  it("refuses a whole-number field outside the range or not a plain whole number", () => {
    for (const bad of ["0", "256", ...NOT_WHOLE]) assert.deepEqual(group({ priority: bad }), out("priority"), bad);
    for (const bad of ["0", "256", ...NOT_WHOLE]) assert.deepEqual(group({ vrid: bad }), out("vrid"), bad);
    for (const bad of ["1001", ...NOT_WHOLE]) assert.deepEqual(group({ preempt_delay: bad }), out("preempt_delay"), bad);
  });

  it("refuses number text a browser number field reported as blank, instead of a delete", () => {
    for (const bad of ["64e", "50abc", "1e3", "2.5", "-1"]) {
      assert.deepEqual(group({ vrid: bad }), out("vrid"), bad);
      assert.deepEqual(group({ priority: bad }), out("priority"), bad);
      assert.deepEqual(group({ advertise_interval: bad }), out("advertise_interval"), bad);
      assert.deepEqual(group({ preempt_delay: bad }), out("preempt_delay"), bad);
      assert.deepEqual(haGlobalsProblem({ ...haGlobalsDraft(CONFIG), startup_delay: bad }, RANGES), out("startup_delay"), bad);
      const loaded = virtualServerDraft(VS);
      const server = (over: Partial<typeof loaded>) => virtualServerProblem(VS, { ...loaded, ...over }, [], RANGES_1_5);
      assert.deepEqual(server({ port: bad }), out("port"), bad);
      assert.deepEqual(server({ port: "", fwmark: bad }), out("fwmark"), bad);
      assert.deepEqual(server({ delay_loop: bad }), out("delay_loop"), bad);
      assert.deepEqual(server({ persistence_timeout: bad }), { problem: "outOfRange", params: { min: 0, max: 86400 }, field: "persistence_timeout" }, bad);
      const [real] = loaded.real_servers;
      assert.deepEqual(server({ real_servers: [{ ...real, port: bad }] }), at("port", real.address), bad);
      assert.deepEqual(
        server({ real_servers: [{ ...real, connection_timeout: bad }] }), at("connection_timeout", real.address), bad,
      );
    }
  });

  it("keeps the required check ahead of the range check for a blank vrid", () => {
    assert.deepEqual(group({ vrid: " " }), { problem: "vridRequired", params: {} });
  });

  it("reads a leading-zero value by its number, as the emit sends it", () => {
    assert.equal(group({ priority: "00000000255" }), null);
    assert.deepEqual(group({ priority: "00000000256" }), out("priority"));
  });

  it("garp interval is a decimal with any number of fraction digits", () => {
    for (const ok of ["", "  ", "0", "1000", "0.5", "0.125", "1000.000", " 1.5 ", "001.5", "0.1234", "1.0000"]) assert.equal(garp(ok), null, ok);
    for (const bad of ["1000.001", "1001", "+1", "-1", "1e3", ".5", "1.", "1 .5", "1,5"]) {
      assert.deepEqual(garp(bad), out("garp_interval"), bad);
    }
  });

  it("checks the global startup delay and garp leaves", () => {
    const globals = (startup_delay: string, interval = "") =>
      haGlobalsProblem({ ...haGlobalsDraft(CONFIG), startup_delay, garp: { ...haGlobalsDraft(CONFIG).garp, interval } }, RANGES);
    for (const ok of ["", "1", "600", " 0600 "]) assert.equal(globals(ok), null, ok);
    for (const bad of ["0", "601", ...NOT_WHOLE]) assert.deepEqual(globals(bad), out("startup_delay"), bad);
    assert.equal(globals("5", "0.999"), null);
    assert.deepEqual(globals("5", "1000.1"), out("garp_interval"));
  });

  it("checks the virtual server leaves, the persistence range from capabilities", () => {
    const loaded = virtualServerDraft(VS);
    const persist = (value: string, ranges = RANGES) =>
      virtualServerProblem(VS, { ...loaded, persistence_timeout: value }, [], ranges);
    for (const ok of ["", "1", "86400", " 300 "]) assert.equal(persist(ok), null, ok);
    assert.equal(persist("0", RANGES_1_5), null);
    for (const bad of ["0", "86401", ...NOT_WHOLE]) {
      assert.deepEqual(persist(bad), { problem: "outOfRange", params: { ...RANGES.persistence_timeout }, field: "persistence_timeout" }, bad);
    }
    const port = (value: string) => virtualServerProblem(VS, { ...loaded, port: value }, [], RANGES_1_5);
    for (const ok of ["0", "65535", " 443 "]) assert.equal(port(ok), null, ok);
    for (const bad of ["65536", ...NOT_WHOLE]) assert.deepEqual(port(bad), out("port"), bad);
    const real = (over: Partial<(typeof loaded.real_servers)[number]>) =>
      virtualServerProblem(VS, { ...loaded, real_servers: [{ ...loaded.real_servers[0], ...over }] }, [], RANGES_1_5);
    const address = loaded.real_servers[0].address;
    for (const ok of ["", "1", "86400"]) assert.equal(real({ connection_timeout: ok }), null, ok);
    for (const bad of ["0", "86401", ...NOT_WHOLE]) {
      assert.deepEqual(real({ connection_timeout: bad }), at("connection_timeout", address), bad);
    }
  });
});

describe("HA leading zeros", () => {
  const loadedGroup = vrrpGroupDraft(GROUP);
  const loadedVs = virtualServerDraft(VS);

  it("emits nothing for a number that differs from the stored one only by leading zeros", () => {
    const group = {
      ...loadedGroup,
      vrid: "010",
      priority: " 0200 ",
      health_check: { ...loadedGroup.health_check, interval: "00000000010" },
    };
    assert.equal(vrrpGroupProblem(GROUP, group, [], [], RANGES), null);
    assert.deepEqual(vrrpGroupSaveOps(GROUP, group, V15), []);
    const server = {
      ...loadedVs,
      port: "080",
      real_servers: [{ ...loadedVs.real_servers[0], port: "08080", connection_timeout: "005" }],
    };
    assert.equal(virtualServerProblem(VS, server, [], RANGES_1_5), null);
    assert.deepEqual(virtualServerSaveOps(VS, server), []);
    assert.deepEqual(haGlobalsSaveOps(CONFIG, { ...haGlobalsDraft(CONFIG), startup_delay: "005" }, { snmpTrap: true }), []);
  });

  it("reads a stored padded number by its number", () => {
    const group: VrrpGroup = {
      ...GROUP,
      vrid: "010",
      priority: " 0200 ",
      health_check: { ...GROUP.health_check, interval: "0010" },
    };
    assert.deepEqual(vrrpGroupSaveOps(group, loadedGroup, V15), []);
    const server: VirtualServer = {
      ...VS,
      port: "080",
      real_servers: [{ ...VS.real_servers[0], port: "08080", connection_timeout: "05" }],
    };
    assert.deepEqual(virtualServerSaveOps(server, loadedVs), []);
    const config: HAConfig = {
      ...CONFIG,
      vrrp: { ...CONFIG.vrrp, global_parameters: { ...CONFIG.vrrp.global_parameters, startup_delay: "05" } },
    };
    assert.deepEqual(haGlobalsSaveOps(config, haGlobalsDraft(CONFIG), { snmpTrap: true }), []);
  });

  it("sends a padded number without its zeros", () => {
    const group = {
      ...loadedGroup,
      vrid: "011",
      priority: "0100",
      advertise_interval: "05",
      preempt_delay: "000",
      health_check: { ...loadedGroup.health_check, failure_count: "03", timeout: "020" },
      garp: { ...loadedGroup.garp, master_delay: "04", master_repeat: "0255" },
    };
    assert.equal(vrrpGroupProblem(GROUP, group, [], [], RANGES), null);
    assert.deepEqual(vrrpGroupSaveOps(GROUP, group, V15), [
      { op: "set_vrrp_group_vrid", value: "11" },
      { op: "set_vrrp_group_priority", value: "100" },
      { op: "set_vrrp_group_advertise_interval", value: "5" },
      { op: "set_vrrp_group_preempt_delay", value: "0" },
      { op: "set_vrrp_group_health_check_failure_count", value: "3" },
      { op: "set_vrrp_group_health_check_timeout", value: "20" },
      { op: "set_vrrp_group_garp_master_delay", value: "4" },
      { op: "set_vrrp_group_garp_master_repeat", value: "255" },
    ]);
    const sync = {
      ...vrrpSyncGroupDraft(null),
      name: "S9",
      members: ["G1"],
      health_check: { ...vrrpSyncGroupDraft(null).health_check, interval: "010", script: "/s" },
    };
    assert.deepEqual(vrrpSyncGroupSaveOps(null, sync, V15), [
      { op: "create_vrrp_sync_group" },
      { op: "set_vrrp_sync_group_member", value: "G1" },
      { op: "set_vrrp_sync_group_health_check_interval", value: "10" },
      { op: "set_vrrp_sync_group_health_check_script", value: "/s" },
    ]);
    const server = {
      ...loadedVs,
      port: "0443",
      delay_loop: "010",
      persistence_timeout: "0300",
      real_servers: [{ ...loadedVs.real_servers[0], port: "08081", connection_timeout: "007" }],
    };
    assert.deepEqual(virtualServerSaveOps(VS, server), [
      { op: "set_virtual_server_port", value: "443" },
      { op: "set_virtual_server_delay_loop", value: "10" },
      { op: "set_virtual_server_persistence_timeout", value: "300" },
      { op: "set_virtual_server_real_server_port", value: "192.0.2.60|8081" },
      { op: "set_virtual_server_real_server_connection_timeout", value: "192.0.2.60|7" },
    ]);
    assert.deepEqual(virtualServerSaveOps(VS, { ...loadedVs, port: "", fwmark: "005" }), [
      { op: "delete_virtual_server_port" },
      { op: "set_virtual_server_fwmark", value: "5" },
    ]);
    const globals = { ...haGlobalsDraft(CONFIG), startup_delay: "0060", garp: { ...haGlobalsDraft(CONFIG).garp, master_refresh: "09" } };
    assert.deepEqual(haGlobalsSaveOps(CONFIG, globals, { snmpTrap: true }), [
      { op: "set_vrrp_global_startup_delay", value: "60" },
      { op: "set_vrrp_global_garp_master_refresh", value: "9" },
    ]);
  });

  it("checks a padded number by its value: the maximum passes, one more is refused", () => {
    const out = (field: keyof HARanges) => ({ problem: "outOfRange", params: { ...RANGES[field] }, field });
    const at = (field: keyof HARanges, address: string) => ({ ...out(field), params: { ...RANGES[field], address } });
    const group = (over: Partial<typeof loadedGroup>) => vrrpGroupProblem(GROUP, { ...loadedGroup, ...over }, [], [], RANGES);
    assert.equal(group({ vrid: "0255" }), null);
    assert.deepEqual(group({ vrid: "0256" }), out("vrid"));
    assert.deepEqual(group({ vrid: "000" }), out("vrid"));
    const hc = (timeout: string, ranges = RANGES_1_5) =>
      vrrpGroupProblem(GROUP, { ...loadedGroup, health_check: { ...loadedGroup.health_check, timeout } }, [], [], ranges);
    assert.equal(hc("04294967295"), null);
    assert.deepEqual(hc("04294967296"), { problem: "outOfRange", params: { min: 1, max: 4294967295 }, field: "health_check_timeout" });
    const master = (master_delay: string) => group({ garp: { ...loadedGroup.garp, master_delay } });
    assert.equal(master("01000"), null);
    assert.deepEqual(master("01001"), out("garp_master_delay"));
    const port = (value: string) => virtualServerProblem(VS, { ...loadedVs, port: value }, [], RANGES_1_5);
    assert.equal(port("065535"), null);
    assert.deepEqual(port("065536"), out("port"));
    const real = (connection_timeout: string) =>
      virtualServerProblem(VS, { ...loadedVs, real_servers: [{ ...loadedVs.real_servers[0], connection_timeout }] }, [], RANGES_1_5);
    assert.equal(real("086400"), null);
    assert.deepEqual(real("086401"), at("connection_timeout", "192.0.2.60"));
    const globals = (startup_delay: string) => haGlobalsProblem({ ...haGlobalsDraft(CONFIG), startup_delay }, RANGES);
    assert.equal(globals("00000000600"), null);
    assert.deepEqual(globals("0601"), out("startup_delay"));
  });

  it("neither checks nor sends the script timeout on 1.4, which serves no bounds for it", () => {
    const group = { ...loadedGroup, health_check: { ...loadedGroup.health_check, timeout: "64e" } };
    assert.equal(vrrpGroupProblem(GROUP, group, [], [], RANGES), null);
    assert.equal(vrrpGroupProblem(GROUP, group, [], [], RANGES_1_5)?.problem, "outOfRange");
    assert.deepEqual(vrrpGroupSaveOps(GROUP, group, V14), []);
    const loaded = vrrpSyncGroupDraft(SYNC);
    const sync = { ...loaded, health_check: { ...loaded.health_check, timeout: "64e" } };
    assert.equal(vrrpSyncGroupProblem(SYNC, sync, [], [], RANGES), null);
    assert.equal(vrrpSyncGroupProblem(SYNC, sync, [], [], RANGES_1_5)?.problem, "outOfRange");
    assert.deepEqual(vrrpSyncGroupSaveOps(SYNC, sync, V14), []);
  });

  it("sends text and the decimal garp interval with a leading zero as typed", () => {
    const group = {
      ...loadedGroup,
      description: "007",
      auth_password: "007",
      garp: { ...loadedGroup.garp, interval: "01.50" },
      transition_script: { ...loadedGroup.transition_script, backup: "007" },
    };
    assert.equal(vrrpGroupProblem(GROUP, group, [], [], RANGES), null);
    assert.deepEqual(vrrpGroupSaveOps(GROUP, group, V15), [
      { op: "set_vrrp_group_description", value: "007" },
      { op: "set_vrrp_group_auth_password", value: "007" },
      { op: "set_vrrp_group_garp_interval", value: "01.50" },
      { op: "set_vrrp_group_transition_script_backup", value: "007" },
    ]);
    // A name is text: `007` is not the stored `7`.
    assert.equal(vrrpGroupProblem(null, { ...group, name: "007" }, ["7"], [], RANGES), null);
    assert.equal(vrrpGroupProblem(null, { ...group, name: "007" }, ["007"], [], RANGES)?.problem, "nameExists");
  });
});

describe("haService", () => {
  function capture() {
    const calls: Array<[string, BatchOperation[]]> = [];
    const service = Object.create(haService) as typeof haService;
    service.batchConfigure = async (itemName: string, operations: BatchOperation[]) => {
      calls.push([itemName, operations]);
      return { success: true };
    };
    return { service, calls };
  }

  it("posts the trimmed object name with the diff ops", async () => {
    const { service, calls } = capture();
    await service.saveVrrpGroup(GROUP, { ...vrrpGroupDraft(GROUP), name: "G1 ", priority: " 0100 " }, V15);
    await service.saveVirtualServer(VS, { ...virtualServerDraft(VS), protocol: "udp" });
    await service.saveGlobals(CONFIG, { ...haGlobalsDraft(CONFIG), startup_delay: "7" }, { snmpTrap: true });
    assert.deepEqual(calls, [
      ["G1", [{ op: "set_vrrp_group_priority", value: "100" }]],
      ["V1", [{ op: "set_virtual_server_protocol", value: "udp" }]],
      ["", [{ op: "set_vrrp_global_startup_delay", value: "7" }]],
    ]);
  });

  it("does not post an empty batch", async () => {
    const result = await haService.batchConfigure("G1", []);
    assert.deepEqual(result, { success: true });
  });
});
