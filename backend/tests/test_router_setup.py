"""The first-run router setup: when it is offered, what a choice sends, and what it refuses (#2176)."""

from ipaddress import IPv4Interface
from typing import Any

import pytest

import appliance_mode
import router_access
import router_setup
import wan_access

VERSIONS = ["1.4", "1.5"]
ME, GATEWAY, ADDRESS = "192.0.2.10", "198.51.100.1", "198.51.100.2"
# VyManager on the LAN, and one that comes in from the internet.
OWN = wan_access.ApiConnection(source="192.168.1.50", reached="192.168.1.1")
OUTSIDE = wan_access.ApiConnection(source=ME, reached=ADDRESS)


def config(**top: Any) -> Any:
    made = {
        "interfaces": {"ethernet": {"eth0": {}, "eth1": {"address": "192.168.1.1/24"}}, "loopback": {"lo": {}}},
        "service": {"https": {"api": {}}, "ssh": {}},
        "system": {"host-name": "vyos"},
    }
    return {**made, **top}


def router(version: str = "1.5", made: Any = None, connection: Any = OWN, **shown: Any) -> router_setup.Router:
    interfaces = {"eth0": [], "eth1": ["192.168.1.1/24"], "lo": ["127.0.0.1/8", "::1/128"], **shown}
    return router_setup.Router(made or config(), version, interfaces, frozenset(interfaces), connection)


def outside(version: str = "1.5", made: Any = None) -> router_setup.Router:
    """A router VyManager reaches on the WAN's own address."""
    return router(version, made, OUTSIDE, eth0=[f"{ADDRESS}/24"])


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
    {"nat66": {"source": {"rule": {"10": {}}}}},
    {"service": {"https": {}, "dhcpv6-server": {"shared-network-name": {"X": {}}}}},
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


def with_installer_dhcp(version: str, **more: Any) -> Any:
    """The home network install-vyos.sh gives a blank router."""
    made = installed()
    subnet = {"range": {"0": {"start": "192.168.1.128", "stop": "192.168.1.254"}}}
    subnet.update({"subnet-id": "1", "option": {"default-router": "192.168.1.1"}} if version == "1.5" else {"default-router": "192.168.1.1"})
    server = {"shared-network-name": {router_setup.INSTALLER_DHCP: {"subnet": {"192.168.1.0/24": subnet}}, **more}}
    if version == "1.5":
        server["listen-interface"] = "eth1"
    made["service"]["dhcp-server"] = server
    return made


@pytest.mark.usefixtures("appliance")
@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("address", ["192.168.1.1/24", "192.168.1.1/25"])
def test_the_installers_dhcp_server_does_not_count_and_makes_way(version, address):
    on = router(version, with_installer_dhcp(version))

    assert router_setup.offered(on)
    sent = parts(on, choice(lan_address=IPv4Interface(address)))["dhcp"]
    assert sent[0] == f"delete service dhcp-server shared-network-name {router_setup.INSTALLER_DHCP}"
    assert [line for line in sent if line.startswith("delete")] == sent[:1]
    assert not router_setup.offered(router(version, with_installer_dhcp(version, MINE={"subnet": {}})))


def test_a_dhcp_server_of_that_name_is_the_users_own_where_no_installer_ran():
    made = with_installer_dhcp("1.5")
    del made["nat"]

    assert not router_setup.offered(router(made=made))
    del made["service"]["dhcp-server"]
    assert router_setup.offered(router(made=made))


@pytest.mark.usefixtures("appliance")
@pytest.mark.parametrize("version", VERSIONS)
def test_an_appliance_without_that_dhcp_server_has_nothing_to_delete(version):
    assert not [line for line in parts(router(version, installed()), choice())["dhcp"] if line.startswith("delete")]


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
    sent = parts(outside(), choice())["firewall"]

    assert f"set firewall group address-group VYMANAGER address {ME}" in sent
    assert {"source group address-group VYMANAGER", "destination port 443,22", "action accept"} <= next(
        rule for rule in _rules(sent, "ipv4 input filter").values() if "source group address-group VYMANAGER" in rule
    )
    # What comes in on the LAN port has the LAN's rules, a neighbour or not.
    for source in ("192.168.1.50", ME):  # 1.5: the way back to the second is for the rollback timer
        inside = router(connection=wan_access.ApiConnection(source, "192.168.1.1"))
        assert not any("VYMANAGER" in line for line in every(inside, choice()))


def test_the_wan_limits_rules_make_way_and_its_group_stays():
    office = "203.0.113.7"
    limited = config(firewall={
        "group": {"address-group": {"VYMANAGER": {"address": office}}},
        "ipv4": {"input": {"filter": {"rule": {
            "10": {"description": wan_access.ACCEPT_DESCRIPTION}, "011": {"description": wan_access.DROP_DESCRIPTION},
        }}}},
    })
    sent = parts(outside(made=limited), choice())["firewall"]

    assert "delete firewall ipv4 input filter rule 10" in sent and "delete firewall ipv4 input filter rule 011" in sent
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
        opened = [rule for rule in _rules(sent, "ipv4 name LAN-VYMANAGER").values() if not any("state " in line for line in rule)]
    else:
        rules = _rules(sent, "ipv4 forward filter").values()
        opened = [r for r in rules if "outbound-interface name pod-vymanager" in r]
        assert any("inbound-interface name pod-vymanager" in r for r in _rules(sent, "ipv4 input filter").values())
    # Only what the installer publishes: the database listens on that network too.
    assert len(opened) == 1 and {"action accept", "protocol tcp", "connection-status nat destination"} <= opened[0]
    assert not any(line.startswith(("set nat destination", "delete nat destination")) or line.split()[1] == "container" for line in sent)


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
    behind = wan_access.ApiConnection(ME, "192.168.1.1")

    assert refused(router("1.4", routed, behind), choice()) == router_setup.ROUTE_UNSAFE
    assert refused(router("1.5", routed, behind), choice()) is None
    # A neighbour is not answered through it.
    assert refused(router("1.4", routed), choice()) is None


def test_zones_need_vymanager_to_come_in_through_one_of_them():
    third = router(eth2=["10.9.9.1/24"], connection=wan_access.ApiConnection("10.9.9.5", "10.9.9.1"))

    assert refused(third, choice(zones=True)) == router_setup.UNZONED
    assert refused(third, choice()) is None


@pytest.mark.usefixtures("appliance")
def test_an_appliances_page_has_to_be_on_the_lan():
    assert refused(router(made=installed("eth0")), choice()) == router_setup.UI_ELSEWHERE


def test_a_router_set_up_meanwhile_is_refused():
    assert refused(router(made=config(firewall={"zone": {"LAN": {}}})), choice()) == router_setup.NOT_OFFERED


@pytest.mark.parametrize("version", VERSIONS)
def test_a_source_in_the_lans_network_that_comes_in_elsewhere_is_refused(version):
    """The router would answer it on the LAN, which has no address yet."""
    elsewhere = router(
        version, connection=wan_access.ApiConnection("192.168.1.50", ADDRESS), eth0=[f"{ADDRESS}/24"], eth1=[],
    )

    assert refused(elsewhere, choice()) == router_setup.SOURCE_LAN
    # With the LAN out of its way it is a routed source, and this WAN brings a default route.
    clear = refused(elsewhere, choice(lan_address=IPv4Interface("192.168.5.1/24")))
    assert clear == (router_setup.ROUTE_UNSAFE if version == "1.4" else None)


@pytest.mark.parametrize("version", VERSIONS)
def test_a_lan_that_shrinks_away_from_its_neighbour_is_refused(version):
    neighbour = router(version, connection=wan_access.ApiConnection("192.168.1.50", "192.168.1.1"))

    assert refused(neighbour, choice(lan_address=IPv4Interface("192.168.1.1/28"))) == router_setup.SOURCE_LAN
    assert refused(neighbour, choice(lan_address=IPv4Interface("192.168.1.1/25"))) is None


def test_a_wan_that_shrinks_away_from_its_neighbour_needs_a_rollback_timer():
    small = router_setup.Wan(
        "eth0", router_setup.WanMode.STATIC, address=IPv4Interface(f"{ADDRESS}/30"), gateway=GATEWAY,
        name_servers=("9.9.9.9",),
    )
    routed = config(protocols={"static": {"route": {"0.0.0.0/0": {"next-hop": {GATEWAY: {}}}}}})
    near = wan_access.ApiConnection("198.51.100.200", ADDRESS)

    assert refused(router("1.4", routed, near, eth0=[f"{ADDRESS}/24"]), choice(small)) == router_setup.ROUTE_UNSAFE
    assert refused(router("1.4", routed, near, eth0=[f"{ADDRESS}/24"]), choice(STATIC)) is None
    assert refused(router("1.5", routed, near, eth0=[f"{ADDRESS}/24"]), choice(small)) is None


def test_ipv6_access_is_not_touched_by_the_ipv4_settings():
    """IPv6 addresses stay on their ports, and the IPv4 default route is not the way back."""
    routed = config(protocols={"static": {"route": {"0.0.0.0/0": {"next-hop": {"192.168.1.254": {}}}}}})
    over_lan = router(
        "1.4", routed, wan_access.ApiConnection("2001:db8::9", "2001:db8:1::1"),
        eth1=["192.168.1.1/24", "2001:db8:1::1/64"],
    )

    assert refused(over_lan, choice(lan_address=IPv4Interface("10.0.0.1/24"))) is None


def test_the_port_under_pppoe_is_in_no_zone():
    over_port = router(
        connection=wan_access.ApiConnection("2001:db8::9", "2001:db8:1::1"), eth0=["2001:db8:1::1/64"],
    )

    assert refused(over_port, choice(PPPOE, zones=True)) == router_setup.UNZONED
    assert refused(over_port, choice(PPPOE)) is None


@pytest.mark.parametrize("version", VERSIONS)
def test_zones_are_refused_while_another_interface_would_be_outside_them(version):
    """The WAN could reach it: a zone filters what goes into the zone."""
    third = router(version, eth2=["10.9.9.1/24"], TVRF=["::1/128"])

    found = router_setup.sections(third, choice(zones=True))
    assert found == router_setup.Refusal(router_setup.OUTSIDE_ZONES, "eth2")
    assert refused(third, choice()) is None
    assert refused(router(version, TVRF=["::1/128"]), choice(zones=True)) is None


@pytest.mark.usefixtures("appliance")
@pytest.mark.parametrize("version", VERSIONS)
def test_the_address_an_appliances_page_is_published_on_has_to_stay(version):
    made = installed()
    made["nat"]["destination"]["rule"]["9000"]["destination"] = {"address": "192.168.1.1", "port": "443"}
    inside = wan_access.ApiConnection("172.31.255.3", "172.31.255.1")
    on = router(version, made, inside, **{"pod-vymanager": ["172.31.255.1/24"]})

    assert refused(on, choice(lan_address=IPv4Interface("10.0.0.1/24"))) == router_setup.CUT_OFF
    assert refused(on, choice()) is None
    assert refused(on, choice(zones=True)) is None


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("zones", [False, True])
def test_dhcpv6_replies_are_taken_on_the_link_local_address_only(version, zones):
    wan = router_setup.Wan("eth0", router_setup.WanMode.DHCP, prefix_length=56)
    sent = every(router(version), choice(wan, zones=zones))
    chain = "ipv6 name WAN-LOCAL" if zones else "ipv6 input filter"

    (reply,) = [rule for rule in _rules(sent, chain).values() if "destination port 546" in rule]
    assert "destination address fe80::/10" in reply


@pytest.mark.usefixtures("appliance")
@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("zones", [False, True])
def test_no_value_the_setup_makes_holds_a_quote(version, zones):
    """VyOS refuses one in any value, and the whole setup with it."""
    wan = router_setup.Wan("eth0", router_setup.WanMode.PPPOE, vlan=35, username="me", password="x", prefix_length=56)
    found = router_setup.sections(router(version, installed()), choice(wan, zones=zones))
    assert not isinstance(found, router_setup.Refusal)

    values = [part for section in found for operation in section.operations for part in operation["path"]]
    assert values and not [value for value in values if "'" in value or '"' in value]


@pytest.mark.usefixtures("appliance")
def test_every_zone_pair_that_is_let_through_also_lets_the_answers_back():
    """1.4 has no global state policy: a pair with no ruleset drops the answers too."""
    sent = every(router("1.4", installed()), choice(zones=True))

    opened = {
        tuple(line.split()[4].split("-")) for line in sent
        if line.startswith("set firewall ipv4 name ") and line.endswith("action accept")
    }
    for source, target in opened:
        back = f"{target}-{source}"
        assert (
            f"set firewall ipv4 name {back} default-action accept" in sent
            or f"set firewall ipv4 name {back} rule 10 state established" in sent
        ), back


# ---------------------------------------------------------------------------
# The way back to VyManager
# ---------------------------------------------------------------------------

LAN_10 = {"lan_address": IPv4Interface("10.0.0.1/24")}
DHCP_THERE = {"ethernet": {"eth0": {"address": "dhcp"}, "eth1": {"address": "192.168.1.1/24"}}}
ON_THIRD = {"eth2": ["10.20.0.5/24"]}


@pytest.mark.parametrize("source, reached, wanted, shown, made, on_1_4", [
    # A neighbour on the LAN that goes to the WAN's address: answered on the LAN before and after.
    ("192.168.1.50", ADDRESS, {}, {"eth0": [f"{ADDRESS}/24"]}, {}, None),
    ("192.168.1.50", ADDRESS, LAN_10, {"eth0": [f"{ADDRESS}/24"]}, {}, router_setup.SOURCE_LAN),
    # A routed source: a WAN that brings a default route of its own takes the answers with it.
    (ME, "10.20.0.5", {}, ON_THIRD, {}, router_setup.ROUTE_UNSAFE),
    (ME, "10.20.0.5", {"wan": PPPOE}, ON_THIRD, {}, router_setup.ROUTE_UNSAFE),
    # One that is there already and stays as it is does not.
    (ME, ADDRESS, {}, {"eth0": [f"{ADDRESS}/24"]}, {"interfaces": DHCP_THERE}, None),
    # A routed source that the new LAN would take for a neighbour.
    ("10.0.0.77", ADDRESS, LAN_10, {"eth0": [f"{ADDRESS}/24"]}, {}, router_setup.SOURCE_LAN),
    # A neighbour on a third port is not touched by either.
    ("10.20.0.9", "10.20.0.5", {"wan": PPPOE}, ON_THIRD, {}, None),
])
def test_the_router_keeps_answering_on_the_same_way(source, reached, wanted, shown, made, on_1_4):
    connection = wan_access.ApiConnection(source, reached)
    # What only the default route decides is left to the timer where there is one.
    on_1_5 = None if on_1_4 == router_setup.ROUTE_UNSAFE else on_1_4

    for version, expected in (("1.4", on_1_4), ("1.5", on_1_5)):
        found = refused(router(version, config(**made), connection, **shown), choice(**wanted))
        assert found == expected, version


HOSTED = {
    "interfaces": {"ethernet": {"eth0": {"address": f"{ADDRESS}/24"}, "eth1": {}}},
    "protocols": {"static": {"route": {"0.0.0.0/0": {"next-hop": {GATEWAY: {}}}}}},
}


def _hosted(version: str, lan: Any = (), **ethernet: Any) -> router_setup.Router:
    """A router a routed VyManager reaches on its static WAN; ``ethernet`` in place of a port's settings."""
    ports = {**HOSTED["interfaces"]["ethernet"], **ethernet}
    return router(
        version, config(**{**HOSTED, "interfaces": {"ethernet": ports}}), OUTSIDE,
        eth0=[f"{ADDRESS}/24"], eth1=list(lan),
    )


@pytest.mark.parametrize("version", VERSIONS)
def test_a_hosted_router_that_keeps_its_wan_can_be_set_up(version):
    """The usual case of a VyManager elsewhere: only IPv6 is new on the WAN, and the LAN port was unused."""
    wan = router_setup.Wan(
        "eth0", router_setup.WanMode.STATIC, address=IPv4Interface(f"{ADDRESS}/24"), gateway=GATEWAY,
        name_servers=("9.9.9.9",), prefix_length=56,
    )

    for zones in (False, True):
        assert refused(_hosted(version), choice(wan, zones=zones)) is None


@pytest.mark.parametrize("ports, lan, changed", [
    # The port was off: what it brings is not known.
    ({"eth0": {"address": f"{ADDRESS}/24", "disable": {}}}, (), {}),
    # A next hop may be on the LAN's present network.
    ({"eth1": {"address": "192.168.1.1/24"}}, ("192.168.1.1/24",), {"lan_address": IPv4Interface("192.168.1.1/25")}),
    ({"eth1": {"address": "dhcp"}}, ("192.168.9.20/24",), {}),
    # A second address of the WAN goes.
    ({"eth0": {"address": [f"{ADDRESS}/24", "203.0.113.9/24"]}}, (), {}),
])
def test_a_routed_source_needs_an_untouched_way_or_a_rollback_timer(ports, lan, changed):
    assert refused(_hosted("1.4", lan, **ports), choice(STATIC, **changed)) == router_setup.ROUTE_UNSAFE
    assert refused(_hosted("1.5", lan, **ports), choice(STATIC, **changed)) is None


def _wakes(via: str, table: str = "") -> Any:
    """A static tree with a route to VyManager's network that is dormant until the LAN is there."""
    route = {"route": {"192.0.2.0/24": {via: {"192.168.1.254" if via == "next-hop" else "eth1": {}}}}}
    return {"static": {"table": {table: route}} if table else route}


@pytest.mark.parametrize("more", [
    {"protocols": _wakes("next-hop")},
    {"protocols": _wakes("interface")},
    {"protocols": _wakes("next-hop", table="10"), "policy": {"local-route": {"rule": {"5": {"set": {"table": "10"}}}}}},
    {"protocols": {"ospf": {"area": {"0": {"network": "192.168.1.0/24"}}}}},
    {"vrf": {"name": {"red": {"table": "100", "protocols": _wakes("next-hop")}}}},
    {"high-availability": {"vrrp": {"group": {"G": {"interface": "eth1", "address": {"192.0.2.1/24": {}}}}}}},
    {"vpn": {"ipsec": {"site-to-site": {"peer": {"P": {"local-address": "192.168.1.1"}}}}}},
    {"interfaces": {"pppoe": {"pppoe1": {"source-interface": "eth1"}}}},
    {"interfaces": {"pseudo-ethernet": {"peth0": {"source-interface": "eth1", "address": "dhcp"}}}},
    {"interfaces": {"openvpn": {"vtun0": {"local-host": "192.168.1.1"}}}},
    {"interfaces": {"ethernet": {"eth1": {"disable": {}, "vif": {"10": {"address": "dhcp"}}}}}},
    {"interfaces": {"ethernet": {"eth1": {"vif-s": {"20": {"address": "dhcp"}}}}}},
])
def test_a_new_lan_that_could_wake_something_needs_a_rollback_timer(more):
    ports = {**HOSTED["interfaces"]["ethernet"], **more.get("interfaces", {}).get("ethernet", {})}
    static = more.get("protocols", {}).get("static", {})
    routes = {**HOSTED["protocols"]["static"]["route"], **static.get("route", {})}
    made = config(**{
        **more,
        "interfaces": {**more.get("interfaces", {}), "ethernet": ports},
        "protocols": {**more.get("protocols", {}), "static": {**static, "route": routes}},
    })

    for version, expected in (("1.4", router_setup.ROUTE_UNSAFE), ("1.5", None)):
        on = router(version, made, OUTSIDE, eth0=[f"{ADDRESS}/24"], eth1=[])
        assert refused(on, choice(STATIC)) == expected, version


def test_a_port_with_only_its_hardware_set_is_not_used():
    blank = {
        "hw-id": "0c:87:6c:4e:00:01", "description": "spare", "disable": {}, "offload": {"gro": {}},
        "disable-flow-control": {},
    }

    assert refused(_hosted("1.4", eth1=blank, eth10={"address": "10.9.0.1/24"}), choice(STATIC)) is None


def test_a_lan_that_stays_as_it_is_wakes_nothing():
    ports = {"eth0": {"address": f"{ADDRESS}/24"}, "eth1": {"address": "192.168.1.1/24"}}
    routes = {**HOSTED["protocols"]["static"]["route"], "203.0.113.0/24": {"next-hop": {"192.168.1.254": {}}}}
    made = config(interfaces={"ethernet": ports}, protocols={"static": {"route": routes}})

    assert refused(router("1.4", made, OUTSIDE, eth0=[f"{ADDRESS}/24"]), choice(STATIC)) is None


def test_the_same_address_moved_to_a_vlan_is_another_way():
    moved = router_setup.Wan(
        "eth0", router_setup.WanMode.STATIC, vlan=35, address=IPv4Interface(f"{ADDRESS}/24"), gateway=GATEWAY,
        name_servers=("9.9.9.9",),
    )
    third = wan_access.ApiConnection(ME, "10.255.0.1")
    on = router("1.4", config(**HOSTED), third, eth0=[f"{ADDRESS}/24"], eth1=[], dum0=["10.255.0.1/32"])

    assert refused(on, choice(moved)) == router_setup.ROUTE_UNSAFE


def test_a_pppoe_session_vymanager_uses_is_not_rewritten_without_a_rollback_timer():
    made = config(interfaces={"ethernet": {"eth0": {}, "eth1": {}}, "pppoe": {"pppoe0": {"source-interface": "eth0"}}})
    over = wan_access.ApiConnection(ME, "203.0.113.9")

    def on(version):
        return router(version, made, over, eth1=[], pppoe0=["203.0.113.9/32"])

    assert refused(on("1.4"), choice(PPPOE)) == router_setup.CUT_OFF
    assert refused(on("1.5"), choice(PPPOE)) is None


def _off(on: router_setup.Router, name: str) -> router_setup.Router:
    """The router with this interface disabled, without a link, or in a VRF: its address is shown all the same."""
    return router_setup.Router(on.config, on.version, on.shown, on.connected - {name}, on.connection)


def test_a_source_in_the_network_of_an_unconnected_port_is_no_neighbour():
    """The router answers it through its default route, which this WAN changes."""
    near = wan_access.ApiConnection("10.5.0.9", "10.255.0.1")
    made = config(interfaces=DHCP_THERE)
    on = router("1.4", made, near, eth0=["203.0.113.50/24"], eth2=["10.5.0.1/24"], dum0=["10.255.0.1/32"])

    assert refused(on, choice(STATIC)) is None
    assert refused(_off(on, "eth2"), choice(STATIC)) == router_setup.ROUTE_UNSAFE


def test_an_unconnected_port_is_no_way_back_after_the_setup_either():
    """The source is routed before and after, and the way there stays as it is."""
    near = wan_access.ApiConnection("10.5.0.9", ADDRESS)
    on = router("1.4", config(**HOSTED), near, eth0=[f"{ADDRESS}/24"], eth1=[], eth2=["10.5.0.1/24"])

    assert refused(_off(on, "eth2"), choice(STATIC)) is None


def test_the_lease_of_a_wan_without_a_link_is_no_way_back_either():
    near = wan_access.ApiConnection("198.51.100.200", "10.255.0.1")
    made = config(interfaces={"ethernet": {"eth0": {"address": "dhcp"}, "eth1": {}}})
    on = router("1.4", made, near, eth0=[f"{ADDRESS}/24"], eth1=[], dum0=["10.255.0.1/32"])

    assert refused(_off(on, "eth0"), choice()) is None


@pytest.mark.parametrize("version", VERSIONS)
def test_a_disabled_lan_port_does_not_answer_until_the_setup_enables_it(version):
    ports = {"eth0": {"address": f"{ADDRESS}/24"}, "eth1": {"address": "192.168.1.1/24", "disable": {}}}
    made = config(**{**HOSTED, "interfaces": {"ethernet": ports}})
    on = router(version, made, wan_access.ApiConnection("192.168.1.50", ADDRESS), eth0=[f"{ADDRESS}/24"])

    assert refused(_off(on, "eth1"), choice(STATIC)) == router_setup.SOURCE_LAN


def test_another_pages_network_is_not_told():
    found = router_setup.sections(router(wg0=["192.168.1.9/24"]), choice())

    assert found == router_setup.Refusal(router_setup.LAN_OVERLAP, "wg0")
