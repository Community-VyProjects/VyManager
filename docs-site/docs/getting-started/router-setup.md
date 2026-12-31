---
id: router-setup
title: Set up a new router
sidebar_position: 7
---

# Set up a new router

A router fresh from the installer routes nothing. The setup on the dashboard gives it a WAN, a LAN with DHCP and DNS, NAT, IPv6 and a firewall, as one change.

It opens by itself once after you connect to a router that has at least two free Ethernet ports and no firewall, NAT or DHCP server. **Skip** closes it; **Set up this router** on the dashboard opens it again for as long as that is true. On an [on-box install](install-vyos) the rules that publish VyManager do not count, nor does the DHCP server the installer gives a new home network. The setup replaces that one. You need write permission on every page it sets, and on the configuration.

## What you pick

| Step | Choices |
|---|---|
| WAN | Port, DHCP, static address or PPPoE, an optional VLAN, IPv6 and the prefix length to ask the provider for |
| LAN | Port and the router's address on it. The usual `192.168.1.1/24` is replaced when the router is on that network already |
| Router | Host name, time zone and the firewall style |
| Review | Every command, part by part, with the page to edit it on later |

**Simple** puts the rules on the input and forward filters. **Zones** puts the same rules between a LAN, a WAN and a local zone, for a router that will get more networks. Zones are refused while another interface has an address, because it would be in no zone. Changing the style later means rewriting the firewall.

Forwarding is offloaded in software. Hardware offload is offered only when the network cards of both ports have it.

## What the firewall does

| Traffic | Accepted |
|---|---|
| To the router from the LAN | API, SSH, DNS and ping. Over IPv4 also DHCP |
| To the router from the WAN | Ping, five a second. With IPv6 also DHCPv6 replies to the link-local address |
| To the router over IPv6 from anywhere | The ICMPv6 types of neighbour discovery and path MTU discovery |
| From the LAN to the WAN | Everything |
| From the WAN to the LAN | Only replies |
| From the router | Everything |

IPv4 and IPv6 get the same rules but for these differences. On an on-box install the LAN also reaches VyManager's page and API, and nothing else of its containers.

The address VyManager comes from keeps the API and SSH wherever it is: it goes into the address group `VYMANAGER`, the same one the [WAN limit](../operations/hosted-router-access) uses. Rules of that limit are replaced by the new ones, and the addresses in the group stay.

## Keeping it

On VyOS 1.5 the router takes the setup back unless you press **Keep this setup** in time, so a setup that cuts you off undoes itself. See [commit-confirm](../reference/commit-confirm) for what the router does then. Save the configuration afterwards.

The API of VyOS 1.4 has no such timer. There the setup is refused unless VyManager is sure to reach the router afterwards. Either VyManager is on one of the router's networks and stays there, or the WAN is DHCP or static and stays as it is. In the second case the LAN port has to stay as it is too, unless nothing is set up on the router beside its WAN.

A WAN with DHCP that has no lease yet may later get an address in the LAN's network. Pick another LAN network if your provider's modem uses `192.168.1.0/24`.

A site admin is then offered **Give the router its own certificate**, when the instance's certificate is pinned and the router has none of its own. VyOS image upgrades keep that certificate, so the pin needs no reset after one. It also saves the configuration. See [Securing the API](./vyos-http-api#securing-the-api).
