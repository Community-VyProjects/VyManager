"""The WAN limit of the router setup: what it reads, decides and sends, and that it cannot lock VyManager out (#2170)."""

import asyncio
import json
from types import SimpleNamespace
from typing import Any

import pytest
import requests

import appliance_mode
import commit_confirm_state
import router_access
import vyos_service
import wan_access
from system_connections import parse_established
from tests import test_router_access as setup
from tests.test_router_access import ROW, answered, config, provision, row, service, unanswered
from tests.test_staged_save import reply
from vyos_mappers import CommandMapperRegistry

Limit = wan_access.Limit
_master_key, stored, events, ssh, history = setup._master_key, setup.stored, setup.events, setup.ssh, setup.history

VERSIONS = ["1.4", "1.5"]
ME, OFFICE, ME6 = "203.0.113.10", "198.51.100.7", "2001:db8::10"
WAN = "198.51.100.2"
CONNECTIONS = ["system", "connections"]


def router(firewall: Any = None, interfaces: Any = None, https: Any = None, ssh_ports: Any = None) -> Any:
    made = config(graphql={})
    made["interfaces"] = interfaces or {
        "ethernet": {"eth0": {"address": f"{WAN}/24", "description": "uplink"}, "eth1": {"address": ["192.168.1.1/24"]}},
        "loopback": {"lo": {}},
    }
    if firewall is not None:
        made["firewall"] = firewall
    made["service"]["https"].update(https or {})
    if ssh_ports is not None:
        made["service"]["ssh"] = {"port": ssh_ports}
    return made


def netstat(*established: str, port: int = 443) -> str:
    """``show system connections`` as both labs print it, with these remote columns connected to the API."""
    lines = [
        "Active Internet connections (servers and established)",
        "Proto Recv-Q Send-Q Local Address           Foreign Address         State      ",
        f"tcp        0      0 0.0.0.0:{port}             0.0.0.0:*               LISTEN     ",
        "tcp        0      0 198.51.100.2:22         192.0.2.200:55076       ESTABLISHED",
        *(f"tcp        0      0 {WAN}:{port}        {remote}     ESTABLISHED" for remote in established),
        "udp        0      0 0.0.0.0:123             0.0.0.0:*                          ",
        "Active UNIX domain sockets (servers and established)",
        "Proto RefCnt Flags       Type       State         I-Node   Path",
        "unix  3      [ ]         STREAM     CONNECTED     12345    /run/api.sock",
    ]
    return "\n".join(lines) + "\n"


def reached(live: Any, version: str = "1.5", connections: Any = None, commit_confirm: bool = False) -> Any:
    """A service whose router answers ``show system connections`` too."""
    svc = service(live, version, commit_confirm)
    show = svc.device.show

    def answering(path=None):
        if path != CONNECTIONS:
            return show(path)
        if isinstance(connections, Exception):
            raise connections
        return connections if not isinstance(connections, str) else answered(200, connections)

    svc.device.show = answering
    return svc


def rule(number: int, action: str, interface: str, source: bool, ports: str = "443,22") -> Any:
    made = {
        "action": action, "inbound-interface": {"name": interface}, "protocol": "tcp", "destination": {"port": ports},
    }
    if source:
        made["source"] = {"group": {"address-group": "VYMANAGER"}}
    return {str(number): made}


def lines(decided: Any) -> Any:
    assert not isinstance(decided, wan_access.Refusal), decided
    return router_access.command_lines(decided)


def rules(family: str, accept: Any, drop: Any, interface: str = "eth0", ports: str = "443,22") -> Any:
    root = f"set firewall {family} input filter rule"
    made = []
    for number, action, text in ((accept, "accept", "VyManager API and SSH"), (drop, "drop", "Nobody else on the WAN")):
        if number is None:
            continue
        made += [
            f"{root} {number} description '{text}'", f"{root} {number} action {action}",
            f"{root} {number} inbound-interface name {interface}", f"{root} {number} protocol tcp",
            f"{root} {number} destination port {ports}",
        ]
        if action == "accept":
            made.append(f"{root} {number} source group address-group VYMANAGER")
    return made


def member(address: str, op: str = "set") -> str:
    kind = "ipv6-address-group" if ":" in address else "address-group"
    return f"{op} firewall group {kind} VYMANAGER address {address}"


# ---------------------------------------------------------------------------
# What is sent
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("version", VERSIONS)
def test_an_open_router_lets_the_addresses_in_and_drops_everyone_else_in_both_families(version):
    decided = wan_access.operations(router(), version, Limit("eth0", (ME, OFFICE)), ME)

    # No IPv6 address is listed, and the ports are open over IPv6 all the same: only the drop rule there.
    assert lines(decided) == [member(ME), member(OFFICE), *rules("ipv4", 10, 11), *rules("ipv6", None, 10)]


@pytest.mark.parametrize("version", VERSIONS)
def test_each_address_goes_to_the_group_of_its_family(version):
    decided = wan_access.operations(router(), version, Limit("eth0", (ME, ME6)), ME)

    assert lines(decided) == [member(ME), *rules("ipv4", 10, 11), member(ME6), *rules("ipv6", 10, 11)]


def test_a_filter_that_drops_by_default_gets_the_accept_rule_only():
    closed = {family: {"input": {"filter": {"default-action": "drop"}}} for family in ("ipv4", "ipv6")}

    assert lines(wan_access.operations(router(closed), "1.5", Limit("eth0", (ME,)), None)) == [
        member(ME), *rules("ipv4", 10, None),
    ]


def test_each_family_goes_by_its_own_default():
    half = {"ipv4": {"input": {"filter": {"default-action": "drop"}}}}

    assert lines(wan_access.operations(router(half), "1.5", Limit("eth0", (ME,)), None)) == [
        member(ME), *rules("ipv4", 10, None), *rules("ipv6", None, 10),
    ]


def test_the_rules_go_before_every_rule_the_filter_has():
    """A rule above them that accepts the ports would leave them open; a disabled rule holds its number too."""
    open_rule = {"ipv4": {"input": {"filter": {"rule": {
        "20": {"action": "accept"}, "5": {"action": "accept", "disable": {}},
    }}}}}

    decided = lines(wan_access.operations(router(open_rule), "1.5", Limit("eth0", (ME,)), None))

    assert decided[1:12] == rules("ipv4", 3, 4)


@pytest.mark.parametrize("first, refused", [(3, False), (2, True), (1, True)])
def test_a_filter_with_no_number_left_before_its_first_rule_is_refused(first, refused):
    full = {"ipv4": {"input": {"filter": {"rule": {str(first): {"action": "accept"}}}}}}

    decided = wan_access.operations(router(full), "1.5", Limit("eth0", (ME,)), None)

    if refused:
        assert decided == wan_access.Refusal("wan_no_room", "firewall ipv4 input filter")
    else:
        assert lines(decided)[1:12] == rules("ipv4", 1, 2)


def test_the_ports_are_the_ones_the_router_listens_on():
    live = router(https={"port": "8443"}, ssh_ports=["22", "2222"])

    decided = lines(wan_access.operations(live, "1.5", Limit("eth0", (ME,)), None))

    assert decided[1:12] == rules("ipv4", 10, 11, ports="8443,22,2222")
    assert decided[12:] == rules("ipv6", None, 10, ports="8443,22,2222")


# ---------------------------------------------------------------------------
# What is there already
# ---------------------------------------------------------------------------


def limited(members: Any = (ME,), interface: str = "eth0", first: int = 10, **ports: Any) -> Any:
    return {
        "group": {"address-group": {"VYMANAGER": {"address": list(members)}}},
        "ipv4": {"input": {"filter": {"rule": {
            **rule(first, "accept", interface, True, **ports), **rule(first + 1, "drop", interface, False, **ports),
        }}}},
        "ipv6": {"input": {"filter": {"rule": rule(first, "drop", interface, False, **ports)}}},
    }


def test_what_the_limit_sends_is_found_in_place_and_not_sent_again():
    live = router(limited())

    assert wan_access.limited_on(live, "1.5") == ["eth0"]
    assert wan_access.operations(live, "1.5", Limit("eth0", (ME,)), None) == []


def without(live: Any, *path: str) -> Any:
    node = live
    for name in path[:-1]:
        node = node[name]
    del node[path[-1]]
    return live


@pytest.mark.parametrize("live", [
    router(),
    without(router(limited()), "firewall", "group"),
    without(router(limited()), "firewall", "ipv6"),  # open over IPv6
    without(router(limited()), "firewall", "ipv4", "input", "filter", "rule", "11"),  # the drop rule is gone
    without(router(limited()), "firewall", "ipv4", "input", "filter", "rule", "10"),
    router(limited(ports="443")),  # SSH is open
    router(limited(), https={"port": "8443"}),  # the API moved
    router(limited(interface="wg0")),  # an interface that is not a WAN of this router
])
def test_a_limit_with_a_part_missing_is_not_in_place(live):
    assert wan_access.limited_on(live, "1.5") == []


@pytest.mark.parametrize("change", [
    {"disable": {}}, {"state": {"new": {}}}, {"source": {"address": "192.0.2.0/24"}}, {"protocol": "udp"},
])
def test_a_drop_rule_that_does_not_drop_everyone_is_no_limit(change):
    live = router(limited())
    live["firewall"]["ipv4"]["input"]["filter"]["rule"]["11"].update(change)

    assert wan_access.limited_on(live, "1.5") == []


@pytest.mark.parametrize("match", [
    {"recent": {"count": "3"}}, {"limit": {"rate": "1/second"}}, {"time": {"starttime": "08:00:00"}},
    {"destination": {"port": "443,22", "address": "192.0.2.1"}}, {"tcp": {"flags": {"syn": {}}}}, {"packet-length": "60"},
    {"ipsec": {"match-ipsec-in": {}}}, {"mark": "1"}, {"fib": {"x": {}}}, {"a-leaf-of-a-later-vyos": {}},
    {"inbound-interface": {"group": "WAN"}}, {"destination": {"port": "443"}},
])
def test_a_drop_rule_that_matches_some_packets_only_is_no_limit(match):
    live = router(limited())
    live["firewall"]["ipv4"]["input"]["filter"]["rule"]["11"].update(match)

    assert wan_access.limited_on(live, "1.5") == []


OPENING = [
    {"action": "accept"},
    {"action": "accept", "inbound-interface": {"name": "eth0"}},
    {"action": "accept", "inbound-interface": {"name": "eth*"}},
    {"action": "accept", "inbound-interface": {"name": "!eth1"}},
    {"action": "accept", "inbound-interface": {"group": "WAN"}},
    {"action": "accept", "protocol": "tcp", "destination": {"port": "20-30"}},
    {"action": "accept", "protocol": "tcp", "destination": {"port": "ssh"}},
    {"action": "accept", "protocol": "tcp_udp", "destination": {"group": {"port-group": "MGMT"}}},
    {"action": "accept", "protocol": "!udp"},
    {"action": "accept", "state": ["new", "established"]},
    {"action": "accept", "source": {"address": OFFICE}},
    {"action": "jump", "jump-target": "WAN_LOCAL"},
    {"action": "return"},
]
HARMLESS = [
    {"action": "accept", "disable": {}},
    {"action": "accept", "state": ["established", "related"]},
    {"action": "accept", "state": "established"},
    {"action": "accept", "protocol": "udp"},
    {"action": "accept", "protocol": "icmp"},
    {"action": "accept", "inbound-interface": {"name": "eth1"}},
    {"action": "accept", "protocol": "tcp", "destination": {"port": "80,8000-9000"}},
    {"action": "drop", "state": "invalid"},
    {"action": "continue"},
]


@pytest.mark.parametrize("before, limited_there", [(rule, []) for rule in OPENING] + [(rule, ["eth0"]) for rule in HARMLESS])
def test_a_rule_ahead_of_the_limit_that_may_let_others_in_undoes_it(before, limited_there):
    live = router(limited())
    live["firewall"]["ipv4"]["input"]["filter"]["rule"]["5"] = before

    assert wan_access.limited_on(live, "1.5") == limited_there
    # Behind the drop rule it is not reached.
    chain = live["firewall"]["ipv4"]["input"]["filter"]["rule"]
    chain["20"] = chain.pop("5")
    assert wan_access.limited_on(live, "1.5") == ["eth0"]


@pytest.mark.parametrize("other, drop", [(rule, 19) for rule in OPENING] + [(rule, None) for rule in HARMLESS])
def test_a_filter_that_drops_by_default_and_lets_others_in_gets_the_drop_rule_too(other, drop):
    chain = {"default-action": "drop", "rule": {"20": other}}
    live = router({"ipv4": {"input": {"filter": chain}}, "ipv6": {"input": {"filter": {"default-action": "drop"}}}})

    decided = wan_access.operations(live, "1.5", Limit("eth0", (ME,)), ME)

    assert lines(decided) == [member(ME), *rules("ipv4", 18 if drop else 19, drop)]


@pytest.mark.parametrize("closing", [
    {"action": "drop"}, {"action": "reject", "protocol": "all"}, {"action": "drop", "inbound-interface": {"name": "eth0"}},
    {"action": "drop", "protocol": "tcp_udp", "destination": {"port": "1-1024"}, "log": {}},
])
def test_a_wider_drop_rule_of_the_users_closes_the_ports_as_well(closing):
    live = router(limited())
    live["firewall"]["ipv4"]["input"]["filter"]["rule"]["11"] = closing

    assert wan_access.limited_on(live, "1.5") == ["eth0"]


def test_a_drop_rule_above_the_accept_rule_is_no_limit():
    live = router(limited())
    chain = live["firewall"]["ipv4"]["input"]["filter"]["rule"]
    chain["9"] = chain.pop("11")

    assert wan_access.limited_on(live, "1.5") == []


def test_a_family_that_drops_by_default_is_limited_without_a_drop_rule():
    live = router(limited())
    live["firewall"]["ipv6"] = {"input": {"filter": {"default-action": "drop"}}}
    del live["firewall"]["ipv4"]["input"]["filter"]["rule"]["11"]
    live["firewall"]["ipv4"]["input"]["filter"]["default-action"] = "drop"

    assert wan_access.limited_on(live, "1.5") == ["eth0"]


def test_the_group_becomes_the_listed_addresses_and_keeps_a_range_the_list_cannot_show():
    live = router(limited(members=[ME, "192.0.2.1", "192.0.2.10-192.0.2.20"]))

    assert wan_access.addresses(live, "1.5", None) == [ME, "192.0.2.1"]
    assert lines(wan_access.operations(live, "1.5", Limit("eth0", (ME, OFFICE)), None)) == [
        member(OFFICE), member("192.0.2.1", "delete"),
    ]


def test_a_group_that_includes_another_lets_its_members_in():
    live = router(limited(members=[]))
    live["firewall"]["group"]["address-group"]["VYMANAGER"] = {"include": "OFFICES"}

    assert wan_access.limited_on(live, "1.5") == ["eth0"]
    # Nobody is listed for IPv4, and those of the other group keep their accept rule.
    decided = lines(wan_access.operations(router({"group": live["firewall"]["group"]}), "1.5", Limit("eth0", (ME6,)), None))
    assert decided[:11] == rules("ipv4", 10, 11)


def test_a_member_is_compared_as_an_address_and_deleted_as_the_router_spells_it():
    live = router({"group": {"ipv6-address-group": {"VYMANAGER": {"address": ["2001:DB8:0::10", "2001:DB8::1"]}}}})

    decided = lines(wan_access.operations(live, "1.5", Limit("eth0", (ME6,)), None))

    assert [line for line in decided if "group ipv6-address-group" in line] == [member("2001:DB8::1", "delete")]


def test_the_list_starts_with_who_is_let_in_and_the_address_vymanager_comes_from():
    assert wan_access.addresses(router(), "1.5", None) == []
    assert wan_access.addresses(router(), "1.5", ME) == [ME]
    assert wan_access.addresses(router(limited(members=[OFFICE])), "1.5", ME) == [OFFICE, ME]
    assert wan_access.addresses(router(limited(members=[ME])), "1.5", ME) == [ME]


# ---------------------------------------------------------------------------
# The interfaces
# ---------------------------------------------------------------------------


def test_the_wan_is_an_interface_a_rule_on_arriving_traffic_can_name():
    live = router(interfaces={
        "ethernet": {
            "eth0": {"description": "uplink", "vif": {"10": {}}, "vif-s": {"20": {"vif-c": {"30": {"description": "isp"}}}}},
            "eth1": {}, "eth2": {}, "eth3": {"vrf": "MGMT"}, "eth4": {},
        },
        "bridge": {"br0": {"member": {"interface": {"eth1": {}}}}},
        "bonding": {"bond0": {"member": {"interface": ["eth2"]}}},
        "pppoe": {"pppoe0": {"source-interface": "eth4"}},
        "wireguard": {"wg0": {}}, "loopback": {"lo": {}}, "dummy": {"dum0": {}},
    })

    assert [(found.name, found.type, found.description) for found in wan_access.interfaces(live)] == [
        ("bond0", "bonding", None), ("br0", "bridge", None), ("eth0", "ethernet", "uplink"),
        ("eth0.10", "ethernet", None), ("eth0.20", "ethernet", None), ("eth0.20.30", "ethernet", "isp"),
        ("pppoe0", "pppoe", None),
    ]
    assert wan_access.interfaces({}) == []
    # A node the router holds in no usable shape is an interface with no settings.
    odd = router(interfaces={"ethernet": {"eth0": None, "eth1": {"vif": {"10": "x"}}}, "bridge": None})
    assert [found.name for found in wan_access.interfaces(odd)] == ["eth0", "eth1", "eth1.10"]


@pytest.mark.parametrize("interface", ["eth9", "lo", ""])
def test_an_interface_that_is_not_offered_is_refused(interface):
    decided = wan_access.operations(router(), "1.5", Limit(interface, (ME,)), ME)

    assert decided == wan_access.Refusal("wan_interface")


# ---------------------------------------------------------------------------
# VyManager's own address
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("connections, found", [
    (netstat(f"{ME}:50026"), ME),
    (netstat(f"{ME}:50026", f"{ME}:50030"), ME),
    (netstat(f"::ffff:{ME}:50026"), None),  # too long for the table: it may be cut
    (netstat(f"::ffff:{ME}:80"), ME),
    (netstat(f"{ME}:50026", "192.0.2.66:1234"), None),  # which of them is VyManager is not known
    (netstat(), None),
    (answered(200, None), None),
    (answered(200, netstat(f"{ME}:1"), error="no"), None),
    (unanswered(503), None),
    (requests.exceptions.ConnectTimeout("no"), None),
])
def test_the_address_is_the_one_the_router_sees_the_api_call_come_from(version, connections, found):
    live = router()

    assert wan_access.source_of(reached(live, version, connections), live) == found


def test_the_api_port_is_the_routers_own():
    live = router(https={"port": "8443"})

    assert wan_access.source_of(reached(live, connections=netstat(f"{ME}:5", port=8443)), live) == ME
    assert wan_access.source_of(reached(live, connections=netstat(f"{ME}:5")), live) == None


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("remote, address", [
    ("192.168.9.132:50026", "192.168.9.132"),
    ("2001:db8::10:50026", "2001:db8::10"),
    ("2001:db8:1234:567:47366", None),  # lab output: 2001:db8:1234:5678:9abc:def0:1234:5678 cut to fit
    ("2001:db8::1234:56:47366", None),  # reads as an address, but may be cut
])
def test_an_address_netstat_may_have_cut_is_not_read(version, remote, address):
    mapper: Any = CommandMapperRegistry.get_mapper("system_connections", version)
    table = f"tcp6       0      0 2001:db8::1:443         {remote} ESTABLISHED\n"

    (found,) = parse_established(table)

    assert (found.local_port, found.remote_address) == ("443", address)
    assert mapper.get_connections_show_path() == CONNECTIONS


@pytest.mark.parametrize("version, source, refused", [
    ("1.5", ME, None),
    ("1.4", ME, None),
    ("1.5", "192.0.2.9", ("wan_cut_off", "192.0.2.9")),
    ("1.4", "192.0.2.9", ("wan_cut_off", "192.0.2.9")),
    # In the LAN's network by the config, which does not tell where its traffic arrives.
    ("1.4", "192.168.1.9", ("wan_cut_off", "192.168.1.9")),
    # Not known: the rollback timer takes a wrong list back, and 1.4 has none.
    ("1.5", None, None),
    ("1.4", None, ("wan_source_unknown", None)),
])
def test_a_list_that_would_lock_vymanager_out_is_refused(version, source, refused):
    decided = wan_access.operations(router(), version, Limit("eth0", (ME,)), source)

    assert (tuple(decided) if isinstance(decided, wan_access.Refusal) else None) == refused


@pytest.mark.parametrize("typed, written", [
    (" 203.0.113.10 ", ME), ("2001:DB8:0::10", ME6), (f"::ffff:{ME}", ME),
])
def test_an_address_is_written_as_the_router_writes_it(typed, written):
    assert wan_access.normalized(typed) == written


@pytest.mark.parametrize("typed", ["", "vpn.example", "203.0.113.0/24", "fe80::1%eth0", "0.0.0.0", "::", "224.0.0.1", "1.2.3"])
def test_what_is_not_the_address_of_a_host_is_refused(typed):
    with pytest.raises(ValueError):
        wan_access.normalized(typed)


# ---------------------------------------------------------------------------
# In the plan and the run
# ---------------------------------------------------------------------------


def change_of(live: Any) -> Any:
    return next((change for change in router_access.plan(live, "1.5", row()) if change.id == "wan"), None)


def test_the_plan_offers_the_limit_where_there_is_a_wan(monkeypatch):
    offered = change_of(router())
    assert (offered.needed, offered.commands) == (True, [])
    assert change_of(router(limited())).needed is False
    assert change_of(router(interfaces={"loopback": {"lo": {}}})) is None
    monkeypatch.setenv(appliance_mode.MODE_ENV, "appliance")
    assert change_of(router()) is None


def run(svc, limit, the_row=None, accepted=()):
    steps, _ = asyncio.run(router_access.provision(
        svc, the_row or row(username="own"), setup.ALICE, accepted, False, setup.RowStore([]), setup.open_conn, wan=limit,
    ))
    return [(step.id, step.status, step.reason, step.detail) for step in steps]


def test_the_limit_is_never_sent_unless_it_is_asked_for(stored, ssh, history, events):
    svc = reached(router(), connections=netstat(f"{ME}:5"))

    provision(svc, row(), events)

    assert "firewall" not in json.dumps(svc.device.commits)


@pytest.mark.parametrize("limit, refused", [
    (Limit("eth0", (OFFICE,)), ("wan_cut_off", ME)), (Limit("eth9", (ME,)), ("wan_interface", None)),
])
def test_a_refused_limit_fails_the_commit_with_nothing_sent(stored, ssh, history, limit, refused):
    """Nor any other accepted change: the user asked for them in one commit."""
    live = router()
    del live["service"]["https"]["api"]["graphql"]
    svc = reached(live, connections=netstat(f"{ME}:5"))

    steps = run(svc, limit, accepted=("graphql",))

    assert steps[1] == ("commit", "failed", *refused)
    assert (svc.device.checks, svc.device.commits, history) == ([], [], [])


@pytest.fixture
def posting(stored, monkeypatch):
    """The API calls of a run on an instance with commit-confirm off."""

    def made(version: str) -> Any:
        svc = reached(router(), version, netstat(f"{ME}:5"))
        svc.posts = []

        def post_api(endpoint, data, patient=False):
            # 1.4 gets the operations as a list: there is no timer to ask for.
            timer = data.get("confirm_time") if isinstance(data, dict) else None
            svc.posts.append((endpoint, timer, patient))
            if endpoint != "configure":
                return reply()
            return svc.device.configure_multiple_op(op_path=data["commands"] if isinstance(data, dict) else data)

        monkeypatch.setattr(svc, "_post_api", post_api)
        assert svc.get_full_config(refresh=True)
        return svc

    return made


def test_the_commit_has_a_rollback_timer_also_with_commit_confirm_off(posting, ssh, history):
    svc = posting("1.5")

    steps = run(svc, Limit("eth0", (ME,)))

    assert [step[:2] for step in steps] == [("api", "ok"), ("commit", "ok"), ("confirm", "ok"), ("save", "ok"), ("ssh", "skipped")]
    assert svc.device.saves == [svc.device.live]
    assert svc.posts == [("configure", 5, True), ("config-file", None, False)]
    assert wan_access.limited_on(svc.device.live, "1.5") == ["eth0"]
    assert commit_confirm_state.blocking(ROW) is None and len(history) == 1


def test_a_router_that_no_longer_answers_after_it_is_left_to_the_timer(posting, ssh, history):
    svc = posting("1.5")
    configure = svc.device.configure_multiple_op

    def cut_off(op_path=None):
        answer = configure(op_path=op_path)
        if svc.device.commits:
            svc.device.read_answer = unanswered(503)
        return answer

    svc.device.configure_multiple_op = cut_off

    steps = run(svc, Limit("eth0", (ME,)))

    assert steps[2][:3] == ("confirm", "failed", "confirm_failed")
    assert svc.posts == [("configure", 5, True)] and commit_confirm_state.blocking(ROW) is not None


def test_a_version_without_a_timer_commits_a_list_the_router_vouches_for(posting, ssh, history):
    svc = posting("1.4")

    steps = run(svc, Limit("eth0", (ME,)))

    assert [step[1] for step in steps] == ["ok", "ok", "skipped", "ok", "skipped"]
    assert svc.posts == [("configure", None, True)] and wan_access.limited_on(svc.device.live, "1.4") == ["eth0"]


@pytest.mark.parametrize("limit, commit_confirm", [(Limit("eth0", (ME,)), False), (None, True)])
def test_undoing_a_rejected_commit_waits_as_long_as_the_commit(posting, ssh, history, limit, commit_confirm):
    """Whichever asked for the timer: the limit, or the instance's commit-confirm."""
    svc = posting("1.5")
    svc.config.commit_confirm_enabled = commit_confirm
    del svc.device.live["service"]["https"]["api"]["graphql"]
    send, waits = svc._post_api, []

    def half_rejected(endpoint, data, patient=False):
        waits.append(patient)
        answer = send(endpoint, data, patient)
        # The first commit is live and rejected all the same; the undo after it goes through.
        return answer if len(waits) > 1 else answered(400, None, error="commit failed")

    svc._post_api = half_rejected

    steps = run(svc, limit, accepted=("graphql",))

    assert (steps[1][:2], waits) == (("commit", "failed"), [True, True])
    assert "graphql" not in svc.device.live["service"]["https"]["api"]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("instance_timeout, answer", [(10, 60), (120, 120)])
def test_the_commit_waits_for_a_slow_router_and_not_for_one_that_is_gone(
    stored, ssh, history, monkeypatch, version, instance_timeout, answer,
):
    """A first firewall commit outlasts the default timeout; its lost answer would leave the timer unconfirmed."""
    svc = reached(router(), version, netstat(f"{ME}:5"))
    svc.config.timeout = instance_timeout
    waits = []

    def post(url, data, verify, timeout):
        waits.append((url.rsplit("/", 1)[1], timeout))
        sent = json.loads(data["data"])
        if url.endswith("/configure"):
            svc.device.configure_multiple_op(op_path=sent["commands"] if isinstance(sent, dict) else sent)
        return SimpleNamespace(status_code=200, json=lambda: {"success": True, "data": None, "error": None})

    monkeypatch.setattr(vyos_service.api_cert, "post", post)
    assert svc.get_full_config(refresh=True)

    steps = run(svc, Limit("eth0", (ME,)))

    assert [step[1] for step in steps][:2] == ["ok", "ok"]
    assert waits[0] == ("configure", (instance_timeout, answer))
    assert waits[1:] == ([] if version == "1.4" else [("config-file", instance_timeout)])


def test_a_run_without_the_limit_arms_no_timer(posting, ssh, history, events):
    svc = posting("1.5")

    provision(svc, row(), events)

    assert svc.posts == [] and len(svc.device.commits) == 1


# ---------------------------------------------------------------------------
# The address VyManager goes to
# ---------------------------------------------------------------------------


def _table(*locals_: str) -> str:
    return "Proto Recv-Q Send-Q Local Address           Foreign Address         State\n" + "".join(
        f"tcp        0      0 {local:<23} {ME}:5{number}        ESTABLISHED\n" for number, local in enumerate(locals_)
    )


@pytest.mark.parametrize("ends, found", [
    ((f"{WAN}:443",), WAN),
    ((f"{WAN}:443", f"{WAN}:443"), WAN),
    ((f"{WAN}:443", "192.168.1.1:443"), None),  # which one is this call's cannot be told
    ((f"{WAN}:22",), None),
    ((f"::ffff:{WAN}:443",), None),  # as wide as the column: it may be cut off
    (("::ffff:10.0.0.1:443",), "10.0.0.1"),
    ((), None),
])
def test_the_address_vymanager_goes_to_is_known_when_every_connection_has_it(ends, found):
    live = router()

    assert wan_access.api_connection(reached(live, connections=_table(*ends)), live).reached == found
