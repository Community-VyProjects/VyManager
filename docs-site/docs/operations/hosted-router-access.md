---
id: hosted-router-access
title: Reaching routers from a hosted VyManager
sidebar_position: 4
---

# Reaching routers from a hosted VyManager

When VyManager runs away from its routers (a VPS, another site) the router's API and SSH ports are reached over the internet. This page says what protects that path, the least you should do, and the setup we recommend. It does not apply to [appliance mode](../getting-started/install-vyos), where the traffic stays on the router.

## What is protected

| Path | Encrypted | How the router is told from an impostor |
| --- | --- | --- |
| SSH (monitoring, console, container files) | Yes | The router's host key is pinned on the first connection, which is the login test of the router setup when VyManager sets SSH up. A different key later is refused until a site admin resets it. |
| API over HTTPS, "Verify SSL" off (the default) | Yes | The router's certificate is pinned on the first connection. A different certificate later is refused, before the API key is sent, until a site admin resets it. |
| API over HTTPS, "Verify SSL" on | Yes | The certificate must come from a CA the backend trusts and match the host name. |
| API over HTTP | No | Nothing. The API key crosses the network in the clear. |

What this does not cover:

- The first connection is trusted as it is. Add the instance, and connect to it the first time, from a network where nobody can answer in the router's place.
- VyOS creates its default self-signed certificate per installed image. After an image upgrade the router presents a new certificate, the connection is refused, and a site admin resets the pin (Site Manager → edit instance → Connection). A certificate from the router's PKI set under `service https certificates` is part of the saved configuration and stays the same across upgrades; VyManager can set one, see [Securing the API](../getting-started/vyos-http-api#securing-the-api).
- Pinning says who VyManager talks to. It does not stop anyone else from reaching the router's API and SSH ports and trying keys and passwords against them. That needs the firewall rule or the tunnel below.

The API key can change any configuration on the router. See [Securing the API](../getting-started/vyos-http-api#securing-the-api).

## The minimum: a WAN firewall rule

Let only the VyManager host reach the API and SSH ports on the WAN interface. LAN and management networks keep their access, so someone on site can still log in.

### From VyManager

The [router setup](../user-guide/sites#adding-an-instance), which follows adding an instance and is on the SSH tab of a saved one, offers this as **Limit the API and SSH ports on the WAN to the addresses you list**. It is off until you tick it. Pick the WAN interface, check the list of addresses, and the commands are shown before anything is sent.

- The list starts with the single addresses already in the groups `VYMANAGER`, and the address the router sees VyManager come from, when the router shows it. Add an office or a jump host. An address you take out of the list is taken out of the group. A range or another group in it is not listed and stays; add one on the firewall groups page.
- The rules go before the input filter's first rule, for IPv4 and IPv6, and use the ports the router's API and SSH listen on. The addresses are in the groups `VYMANAGER`. In a family whose input filter already has `default-action drop`, only the accept rule is added, unless a rule there may let someone else reach the ports.
- If the router shows VyManager's address and it is not listed, nothing is sent. That goes for a VyManager on the LAN too.
- On VyOS 1.5 the commit always has a rollback timer, also when commit-confirm is off for the instance. VyManager confirms it once the API answers over a new connection. If it does not answer, the router takes the change back when the timer runs out. By default VyOS does that with a reboot; `set system config-management commit-confirm action reload` avoids it.
- VyOS 1.4 has no such timer on its API. There nothing is sent either when the router does not show VyManager's address.
- An interface in a VRF is not offered, nor is a member of a bridge or bond or the port under a PPPoE interface.
- Removing VyManager's key from the router or deleting the instance leaves these rules in place.

To change who has access later, edit the group `VYMANAGER` on the firewall groups page. The setup does not offer the change again while the ports are limited on an interface, and names that interface. For a second WAN, add the same rules for it by hand. When the VyManager host's address changes, access from it stops until the group is edited from the LAN or the console.

### By hand

Replace `eth0` with the WAN interface, `203.0.113.10` with the public address of the VyManager host, and the ports if you changed them. Add more addresses to the group for an office or a jump host.

```
configure
set firewall group address-group VYMANAGER address 203.0.113.10
set firewall ipv4 input filter rule 10 description 'VyManager API and SSH'
set firewall ipv4 input filter rule 10 action accept
set firewall ipv4 input filter rule 10 inbound-interface name eth0
set firewall ipv4 input filter rule 10 protocol tcp
set firewall ipv4 input filter rule 10 destination port 443,22
set firewall ipv4 input filter rule 10 source group address-group VYMANAGER
set firewall ipv4 input filter rule 11 description 'Nobody else on the WAN'
set firewall ipv4 input filter rule 11 action drop
set firewall ipv4 input filter rule 11 inbound-interface name eth0
set firewall ipv4 input filter rule 11 protocol tcp
set firewall ipv4 input filter rule 11 destination port 443,22
commit
save
```

The commands are the same on VyOS 1.4 and 1.5.

- Pick rule numbers below any existing rule that accepts these ports. Rules are matched in order.
- If the input filter already has `default-action drop`, rule 10 alone is enough.
- If the router has an IPv6 address on the WAN, add the same two rules under `firewall ipv6 input filter`, with the addresses in an `ipv6-address-group`. Without them the ports stay open over IPv6.
- Commit from the console or the LAN. A wrong address in the group cuts VyManager off from the WAN side.
- When the VyManager host's address changes, access from it stops until the group is edited from the LAN or the console.

Do not use `service ssh listen-address` or the API's allowed-client list for this: they apply to every interface, the LAN included.

## Recommended: a WireGuard tunnel

With a tunnel between the VyManager host and each router, the API and SSH are not open on the WAN at all, and the instance is added by its tunnel address.

The examples use `10.99.0.0/24` for the tunnel: `10.99.0.1` is the VyManager host and each router takes the next address. Use a range that is free on both sides.

### Router

Generate the router's key pair in operational mode and note both keys:

```
generate pki wireguard key-pair
```

Then, with the public key of the VyManager host (next section):

```
configure
set interfaces wireguard wg0 address 10.99.0.2/24
set interfaces wireguard wg0 port 51820
set interfaces wireguard wg0 private-key '<router private key>'
set interfaces wireguard wg0 peer vymanager public-key '<host public key>'
set interfaces wireguard wg0 peer vymanager allowed-ips 10.99.0.1/32
commit
save
```

On the WAN interface, let WireGuard in and keep everyone away from the API and SSH ports. The two `delete` lines are for a router that has rules 10 and 11 of the previous section: rule 10 would keep its source group. Leave them out otherwise.

```
configure
delete firewall ipv4 input filter rule 10
delete firewall ipv4 input filter rule 11
set firewall ipv4 input filter rule 10 description 'WireGuard'
set firewall ipv4 input filter rule 10 action accept
set firewall ipv4 input filter rule 10 inbound-interface name eth0
set firewall ipv4 input filter rule 10 protocol udp
set firewall ipv4 input filter rule 10 destination port 51820
set firewall ipv4 input filter rule 11 description 'No API or SSH from the WAN'
set firewall ipv4 input filter rule 11 action drop
set firewall ipv4 input filter rule 11 inbound-interface name eth0
set firewall ipv4 input filter rule 11 protocol tcp
set firewall ipv4 input filter rule 11 destination port 443,22
commit
save
```

`allowed-ips 10.99.0.1/32` means the router accepts only the VyManager host through the tunnel.

If the router has an IPv6 address on the WAN, add the drop rule under `firewall ipv6 input filter` as well, and delete the IPv6 accept rule of the previous section if you added it. Without the drop rule the API and SSH ports stay open over IPv6.

### VyManager host

Install WireGuard (`wireguard-tools` on Debian and Ubuntu) and generate the host's key pair:

```bash
wg genkey | tee /etc/wireguard/host.key | wg pubkey
```

Create `/etc/wireguard/wg0.conf`, with one `[Peer]` block per router:

```ini
[Interface]
Address = 10.99.0.1/24
PrivateKey = <host private key>

[Peer]
# router 1
PublicKey = <router public key>
AllowedIPs = 10.99.0.2/32
Endpoint = <router WAN address>:51820
PersistentKeepalive = 25
```

Start it now and at boot:

```bash
chmod 600 /etc/wireguard/wg0.conf /etc/wireguard/host.key
systemctl enable --now wg-quick@wg0
```

The Docker Compose stack needs no change: the backend container reaches `10.99.0.2` through the host, and the router sees the host's tunnel address.

### Add the instance

In Site Manager, add the router with host `10.99.0.2`, HTTPS and port 443. The SSH port stays 22. The certificate and the SSH host key are pinned on the first connection through the tunnel. The router setup that follows the add (the `vymanager` SSH user and its key, see [Adding an instance](../user-guide/sites#adding-an-instance)) goes through the tunnel as well.

## Routers without a reachable public address

Behind CGNAT, a dynamic address or another firewall, the router cannot be called. Let it start the tunnel instead and keep it open.

Router (this one takes `10.99.0.3`, and has no `port` of its own):

```
configure
set interfaces wireguard wg0 address 10.99.0.3/24
set interfaces wireguard wg0 private-key '<router private key>'
set interfaces wireguard wg0 peer vymanager public-key '<host public key>'
set interfaces wireguard wg0 peer vymanager allowed-ips 10.99.0.1/32
set interfaces wireguard wg0 peer vymanager address 203.0.113.10
set interfaces wireguard wg0 peer vymanager port 51820
set interfaces wireguard wg0 peer vymanager persistent-keepalive 25
commit
save
```

`203.0.113.10` is the public address of the VyManager host. The router's WAN needs no rule that lets WireGuard in, as long as its input filter accepts the replies to traffic the router started (the default action is accept; a filter that drops by default needs a rule for established traffic). Keep the rule that drops the API and SSH ports there.

VyManager host: give the interface a fixed port and leave the endpoint out of that router's peer:

```ini
[Interface]
Address = 10.99.0.1/24
PrivateKey = <host private key>
ListenPort = 51820

[Peer]
# router behind CGNAT
PublicKey = <router public key>
AllowedIPs = 10.99.0.3/32
```

Open UDP port 51820 on the host's own firewall. Add this instance with host `10.99.0.3`.
