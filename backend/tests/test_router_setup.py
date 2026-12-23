"""The first-run router setup: when it is offered, what a choice sends, and what it refuses (#2176)."""

from ipaddress import IPv4Interface
from typing import Any

import pytest

import appliance_mode
import router_access
import router_setup
import router_setup_firewall as firewall
import wan_access

VERSIONS = ["1.4", "1.5"]
ME, GATEWAY, ADDRESS = "192.0.2.10", "198.51.100.1", "198.51.100.2"
OWN = wan_access.ApiConnection(source=ME, reached="192.168.1.1")


def config(**top: Any) -> Any:
    made = {
        "interfaces": {"ethernet": {"eth0": {}, "eth1": {"address": "192.168.1.1/24"}}, "loopback": {"lo": {}}},
        "service": {"https": {"api": {}}, "ssh": {}},
        "system": {"host-name": "vyos"},
    }
    return {**made, **top}


def router(version: str = "1.5", made: Any = None, connection: Any = OWN, **shown: Any) -> router_setup.Router:
    return router_setup.Router(
        made or config(), version,
        {"eth0": [], "eth1": ["192.168.1.1/24"], "lo": ["127.0.0.1/8", "::1/128"], **shown}, connection,
    )


def choice(wan: Any = None, **changed: Any) -> router_setup.Choice:
    made = {
        "lan_port": "eth1", "lan_address": IPv4Interface("192.168.1.1/24"), "host_name": "home", "time_zone": "UTC",
    }
    return router_setup.Choice(wan=wan or router_setup.Wan("eth0", router_setup.WanMode.DHCP), **{**made, **changed})


STATIC = router_setup.Wan(
    "eth0", router_setup.WanMode.STATIC, address=IPv4Interface(f"{ADDRESS}/24"), gateway=GATEWAY, name_servers=("9.9.9.9",),
)
PPPOE = router_setup.Wan("eth0", router_setup.WanMode.PPPOE, username="me@isp", password="s3cret")


def parts(on: router_setup.Router, wanted: router_setup.Choice) -> Any:
    found = router_setup.sections(on, wanted)
    assert not isinstance(found, router_setup.Refusal), found
    return {section.id: router_access.command_lines(section.operations) for section in found}


def every(on: router_setup.Router, wanted: router_setup.Choice) -> Any:
    return [line for lines in parts(on, wanted).values() for line in lines]


def refused(on: router_setup.Router, wanted: router_setup.Choice) -> Any:
    found = router_setup.sections(on, wanted)
    return found.reason if isinstance(found, router_setup.Refusal) else None


@pytest.fixture
def appliance(monkeypatch):
    monkeypatch.setattr(router_setup, "is_appliance", lambda: True)


def installed(interface: str = "eth1", **network: Any) -> Any:
    """The config install-vyos.sh leaves: the page and the API published to its containers."""
    return config(
        nat={"destination": {"rule": {
            "9000": {"description": "VyManager UI", "inbound-interface": {"name": interface}},
            "9001": {"description": "VyManager API", "inbound-interface": {"name": interface}},
        }}},
        container={"network": {appliance_mode.STACK_NETWORK_NAME: {"prefix": "172.31.255.0/24", **network}}},
    )


# ---------------------------------------------------------------------------
# When it is offered
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("version", VERSIONS)
def test_it_is_offered_to_a_router_with_no_firewall_nat_or_dhcp_server(version):
    assert router_setup.offered(router(version))


@pytest.mark.parametrize("top", [
    {"nat": {"source": {"rule": {"10": {"outbound-interface": {"name": "eth0"}}}}}},
    {"nat": {"destination": {"rule": {"10": {"description": "VyManager UI"}}}}},  # no appliance: a user's own rule
    {"service": {"https": {}, "dhcp-server": {"shared-network-name": {"X": {"subnet": {}}}}}},
    {"firewall": {"ipv4": {"input": {"filter": {"default-action": "drop"}}}}},
    {"firewall": {"ipv4": {"forward": {"filter": {"rule": {"5": {"action": "accept"}}}}}}},
    {"firewall": {"ipv4": {"name": {"MINE": {}}}}},
    {"firewall": {"zone": {"LAN": {}}}},
    {"firewall": {"global-options": {"state-policy": {"established": {"action": "accept"}}}}},
    {"firewall": {"ipv4": {"input": {"filter": {"rule": {"10": {"action": "drop", "description": "mine"}}}}}}},
])
def test_it_is_not_offered_to_a_router_that_does_any_of_it(top):
    assert not router_setup.offered(router(made=config(**top)))


def test_groups_and_the_wan_limit_are_no_firewall_of_its_own():
    limited = {
        "group": {"address-group": {"VYMANAGER": {"address": ME}}},
        "ipv4": {"input": {"filter": {"rule": {"10": {"description": wan_access.ACCEPT_DESCRIPTION}}}}},
        "global-options": {"all-ping": "enable"},
    }

    assert router_setup.offered(router(made=config(firewall=limited)))


def test_it_needs_two_free_ports():
    one = config(interfaces={"ethernet": {"eth0": {}, "eth1": {"vrf": "MGMT"}}})
    bonded = config(interfaces={
        "ethernet": {"eth0": {}, "eth1": {}}, "bonding": {"bond0": {"member": {"interface": ["eth1"]}}},
    })

    assert not router_setup.offered(router(made=one))
    assert not router_setup.offered(router(made=bonded))


def test_a_port_with_no_config_counts():
    found = router_setup.ports(router(made=config(interfaces={"ethernet": {"eth0": {}}})))

    assert [port.name for port in found] == ["eth0", "eth1"]


@pytest.mark.usefixtures("appliance")
def test_an_appliance_is_offered_it_though_the_installer_publishes_vymanager():
    assert router_setup.offered(router(made=installed()))
    assert not router_setup.offered(router(made=installed(vrf="MGMT")))


# ---------------------------------------------------------------------------
# What a choice sends
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("version", VERSIONS)
def test_a_dhcp_wan_and_its_lan(version):
    sent = parts(router(version), choice())

    assert sent["wan"] == ["set interfaces ethernet eth0 address dhcp"]
    assert "lan" not in sent  # the port has the address already
    assert "ipv6" not in sent
    assert "route" not in sent
    assert sent["dns"] == [
        "set service dns forwarding listen-address 192.168.1.1", "set service dns forwarding allow-from 192.168.1.0/24",
        "set service dns forwarding system",
    ]
    assert "set nat source rule 100 outbound-interface name eth0" in sent["nat"]
    assert "set nat source rule 100 translation address masquerade" in sent["nat"]
    assert "set system name-server eth0" in sent["system"]
    subnet = "set service dhcp-server shared-network-name LAN subnet 192.168.1.0/24"
    assert (f"{subnet} subnet-id 1" in sent["dhcp"]) is (version == "1.5")
    assert (f"{subnet} range 0 start 192.168.1.128" in sent["dhcp"]) and (f"{subnet} range 0 stop 192.168.1.254" in sent["dhcp"])


def test_a_static_wan_brings_its_route_and_name_servers():
    present = config(
        protocols={"static": {"route": {"0.0.0.0/0": {"next-hop": {"203.0.113.1": {}}}}}},
        system={"host-name": "vyos", "name-server": ["1.1.1.1"]},
    )
    sent = parts(router(made=present), choice(STATIC))

    assert sent["wan"] == [f"set interfaces ethernet eth0 address {ADDRESS}/24"]
    assert sent["route"] == [
        "delete protocols static route 0.0.0.0/0", f"set protocols static route 0.0.0.0/0 next-hop {GATEWAY}",
    ]
    assert "delete system name-server 1.1.1.1" in sent["system"]
    assert "set system name-server 9.9.9.9" in sent["system"]


@pytest.mark.parametrize("version", VERSIONS)
def test_pppoe_on_a_vlan_clamps_the_mss_and_is_the_wan_of_every_rule(version):
    wan = router_setup.Wan("eth0", router_setup.WanMode.PPPOE, vlan=35, username="me@isp", password="s3cret", prefix_length=56)
    sent = parts(router(version), choice(wan))

    assert "set interfaces ethernet eth0 vif 35" in sent["wan"]
    for line in (
        "source-interface eth0.35", "ip adjust-mss clamp-mss-to-pmtu", "ipv6 adjust-mss clamp-mss-to-pmtu",
        "dhcpv6-options pd 0 length 56", "dhcpv6-options pd 0 interface eth1 address 1",
    ):
        assert f"set interfaces pppoe pppoe0 {line}" in sent["wan"]
    assert "set nat source rule 100 outbound-interface name pppoe0" in sent["nat"]
    assert "set system name-server pppoe0" in sent["system"]
    # The flowtable is on the port: the interfaces on it come and go.
    assert "set firewall flowtable FT-SETUP interface eth0" in sent["offload"]
    assert not any("pppoe0" in line or "eth0.35" in line for line in sent["offload"])


def test_ipv6_asks_for_a_prefix_and_announces_it():
    sent = parts(router(), choice(router_setup.Wan("eth0", router_setup.WanMode.DHCP, prefix_length=60)))

    assert "set interfaces ethernet eth0 ipv6 address autoconf" in sent["wan"]
    assert "set interfaces ethernet eth0 dhcpv6-options pd 0 length 60" in sent["wan"]
    assert sent["ipv6"] == ["set service router-advert interface eth1 prefix ::/64"]
    assert not any("nat66" in line for lines in sent.values() for line in lines)


def test_time_servers_are_only_added_to_a_router_with_none():
    with_one = config(service={"https": {}, "ntp": {"server": {"ntp.example.net": {}}}})

    assert len(parts(router(), choice())["ntp"]) == 3
    assert "ntp" not in parts(router(made=with_one), choice())


@pytest.mark.parametrize("address, first, last", [
    ("192.168.1.1/24", "192.168.1.128", "192.168.1.254"),
    ("192.168.1.254/24", "192.168.1.127", "192.168.1.253"),
    ("10.0.0.1/8", "10.255.252.23", "10.255.255.254"),
    ("192.168.1.1/29", "192.168.1.4", "192.168.1.6"),
])
def test_the_dhcp_range_leaves_out_the_router_and_room_for_fixed_addresses(address, first, last):
    assert router_setup.dhcp_range(IPv4Interface(address)) == (first, last)


# ---------------------------------------------------------------------------
# The firewall
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("zones", [False, True])
def test_the_global_state_policy_is_used_only_where_it_offloads(zones):
    old, new = every(router("1.4"), choice(zones=zones)), every(router("1.5"), choice(zones=zones))

    assert not any("global-options" in line for line in old)
    for family in ("ipv4", "ipv6"):
        # First in the chain, and never beside the policy that would hide it.
        assert f"set firewall {family} forward filter rule 10 action offload" in old
        assert f"set firewall {family} forward filter rule 10 offload-target FT-SETUP" in old
    assert "set firewall global-options state-policy offload offload-target FT-SETUP" in new
    assert "set firewall global-options state-policy invalid action drop" in new
    assert not any("action offload" in line or " state " in line for line in new)


@pytest.mark.parametrize("version", VERSIONS)
def test_simple_drops_by_default_in_both_families_and_lets_only_the_lan_out(version):
    sent = parts(router(version), choice())["firewall"]

    for family in ("ipv4", "ipv6"):
        for chain in ("input", "forward"):
            assert f"set firewall {family} {chain} filter default-action drop" in sent
        out = [line for line in sent if f"{family} forward" in line and "outbound-interface" in line]
        assert len(out) == 1 and out[0].endswith("outbound-interface name eth0")
    assert not any(" output " in line for line in sent)


def _rules(sent: Any, chain: str) -> Any:
    """The rules of a chain as {number: {the rest of each line}}."""
    found: Any = {}
    for line in sent:
        if line.startswith(f"set firewall {chain} rule "):
            number, _, rest = line[len(f"set firewall {chain} rule "):].partition(" ")
            found.setdefault(int(number), set()).add(rest)
    return found


@pytest.mark.parametrize("version", VERSIONS)
def test_the_wan_gets_ping_at_a_rate_and_dhcpv6_replies_and_nothing_else(version):
    sent = parts(router(version), choice(router_setup.Wan("eth0", router_setup.WanMode.DHCP, prefix_length=56)))["firewall"]

    def from_wan(family):
        return [rule for rule in _rules(sent, f"{family} input filter").values() if "inbound-interface name eth0" in rule]

    assert [("limit rate 5/second" in rule, "destination port 546" in rule) for rule in from_wan("ipv4")] == [(True, False)]
    assert [("limit rate 5/second" in rule, "destination port 546" in rule) for rule in from_wan("ipv6")] == [
        (True, False), (False, True),
    ]


def test_vymanagers_own_address_keeps_api_and_ssh_from_wherever_it_comes():
    sent = parts(router(), choice())["firewall"]

    assert f"set firewall group address-group VYMANAGER address {ME}" in sent
    assert {"source group address-group VYMANAGER", "destination port 443,22", "action accept"} <= next(
        rule for rule in _rules(sent, "ipv4 input filter").values() if "source group address-group VYMANAGER" in rule
    )
    # On the LAN it has the LAN's rules.
    inside = router(connection=wan_access.ApiConnection("192.168.1.50", "192.168.1.1"))
    assert not any("VYMANAGER" in line for line in every(inside, choice()))


def test_the_wan_limits_rules_make_way_and_its_group_stays():
    office = "203.0.113.7"
    limited = config(firewall={
        "group": {"address-group": {"VYMANAGER": {"address": office}}},
        "ipv4": {"input": {"filter": {"rule": {
            "10": {"description": wan_access.ACCEPT_DESCRIPTION}, "11": {"description": wan_access.DROP_DESCRIPTION},
        }}}},
    })
    sent = parts(router(made=limited), choice())["firewall"]

    assert "delete firewall ipv4 input filter rule 10" in sent and "delete firewall ipv4 input filter rule 11" in sent
    assert f"set firewall group address-group VYMANAGER address {ME}" in sent
    assert not any(line.startswith("delete firewall group") for line in sent)


@pytest.mark.parametrize("version, member", [("1.4", "interface"), ("1.5", "member interface")])
def test_zones_use_each_versions_member_and_name_only_rulesets_that_exist(version, member):
    sent = parts(router(version), choice(zones=True))["firewall"]

    assert f"set firewall zone LAN {member} eth1" in sent
    assert f"set firewall zone WAN {member} eth0" in sent
    assert "set firewall zone LOCAL local-zone" in sent
    for family, leaf in (("ipv4", "name"), ("ipv6", "ipv6-name")):
        made = {line.split()[4] for line in sent if line.startswith(f"set firewall {family} name ")}
        used = {line.split()[-1] for line in sent if " from " in line and f" firewall {leaf} " in line}
        assert used == made == {"LAN-WAN", "WAN-LAN", "LAN-LOCAL", "WAN-LOCAL", "LOCAL-LAN", "LOCAL-WAN"}
        # Nothing new from the WAN to the LAN: at most the state rules.
        assert not any(
            "action accept" in rule and "state established" not in rule
            for rule in _rules(sent, f"{family} name WAN-LAN").values()
        )


@pytest.mark.parametrize("wanted", [False, True])
def test_hardware_offload_also_turns_it_on_on_both_ports(wanted):
    sent = parts(router(), choice(hardware_offload=wanted))["offload"]

    assert f"set firewall flowtable FT-SETUP offload {'hardware' if wanted else 'software'}" in sent
    assert ("set interfaces ethernet eth0 offload hw-tc-offload" in sent) is wanted
    assert ("set interfaces ethernet eth1 offload hw-tc-offload" in sent) is wanted


@pytest.mark.usefixtures("appliance")
@pytest.mark.parametrize("zones", [False, True])
@pytest.mark.parametrize("version", VERSIONS)
def test_an_appliance_keeps_its_page_and_containers_reachable(version, zones):
    sent = every(router(version, installed()), choice(zones=zones))

    if zones:
        assert any(line.startswith("set firewall zone VYMANAGER ") and line.endswith(" pod-vymanager") for line in sent)
        assert "set firewall ipv4 name LAN-VYMANAGER rule 10 action accept" in sent or version == "1.4"
    else:
        rules = _rules(sent, "ipv4 forward filter").values()
        assert any({"inbound-interface name eth1", "outbound-interface name pod-vymanager", "action accept"} <= r for r in rules)
        assert any("inbound-interface name pod-vymanager" in r for r in _rules(sent, "ipv4 input filter").values())
    assert not any("nat destination" in line or line.split()[1] == "container" for line in sent)


# ---------------------------------------------------------------------------
# What is refused
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("wanted, reason", [
    (choice(router_setup.Wan("eth7", router_setup.WanMode.DHCP)), router_setup.WAN_PORT),
    (choice(lan_port="eth0"), router_setup.LAN_PORT),
    (choice(lan_port="eth7"), router_setup.LAN_PORT),
])
def test_a_port_the_router_does_not_offer(wanted, reason):
    assert refused(router(), wanted) == reason


def test_the_lan_may_not_overlap_the_network_the_wan_is_on():
    leased = router(eth0=["192.168.1.77/24"])
    static = router_setup.Wan("eth0", router_setup.WanMode.STATIC, address=IPv4Interface("192.168.1.9/24"), gateway="192.168.1.254", name_servers=("9.9.9.9",))

    assert refused(leased, choice()) == router_setup.LAN_OVERLAP
    assert refused(router(), choice(static)) == router_setup.LAN_OVERLAP
    assert refused(router(eth2=["192.168.0.1/16"]), choice()) == router_setup.LAN_OVERLAP


@pytest.mark.parametrize("version", VERSIONS)
def test_the_address_vymanager_reaches_the_router_on_has_to_stay(version):
    moved = choice(lan_address=IPv4Interface("10.0.0.1/24"))
    over_wan = router(version, eth0=[f"{ADDRESS}/24"], connection=wan_access.ApiConnection("198.51.100.9", ADDRESS))

    assert refused(router(version), moved) == router_setup.CUT_OFF
    assert refused(over_wan, choice(PPPOE)) == router_setup.CUT_OFF
    # A lease goes on, and so does the same address made static.
    assert refused(over_wan, choice()) is None
    assert refused(over_wan, choice(STATIC)) is None


def test_an_unknown_connection_is_refused_only_without_a_rollback_timer():
    unknown = wan_access.ApiConnection()

    assert refused(router("1.4", connection=unknown), choice()) == router_setup.SOURCE_UNKNOWN
    assert refused(router("1.5", connection=unknown), choice()) is None


def test_a_changed_default_route_is_refused_without_a_rollback_timer():
    routed = config(protocols={"static": {"route": {"0.0.0.0/0": {"next-hop": {"192.168.1.254": {}}}}}})

    assert refused(router("1.4", routed), choice()) == router_setup.ROUTE_UNSAFE
    assert refused(router("1.5", routed), choice()) is None


def test_zones_need_vymanager_to_come_in_through_one_of_them():
    third = router(eth2=["10.9.9.1/24"], connection=wan_access.ApiConnection("10.9.9.5", "10.9.9.1"))

    assert refused(third, choice(zones=True)) == router_setup.UNZONED
    assert refused(third, choice()) is None


@pytest.mark.usefixtures("appliance")
def test_an_appliances_page_has_to_be_on_the_lan():
    assert refused(router(made=installed("eth0")), choice()) == router_setup.UI_ELSEWHERE


def test_a_router_set_up_meanwhile_is_refused():
    assert refused(router(made=config(firewall={"zone": {"LAN": {}}})), choice()) == router_setup.NOT_OFFERED


def test_the_flowtable_name_is_the_one_the_rules_use():
    assert firewall.FLOWTABLE == "FT-SETUP"
