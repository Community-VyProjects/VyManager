---
id: load-balancing
title: Load balancing
sidebar_position: 8
---

# Load balancing

Two pages: HAProxy (reverse proxy) and WAN load balancing.

## HAProxy

Manages the router's HAProxy: `load-balancing reverse-proxy` on VyOS 1.4, `load-balancing haproxy` on 1.5. Tabs for Backends and Services, with counters for backends, services and total servers.

- **Global Settings** — maximum connections, minimum TLS version, TLS ciphers, logging, VRF, and on 1.5 the default timeouts.
- **Backends** — mode, balance algorithm, servers, health check, SSL to the servers, timeouts, response headers and logging; on 1.5 also the tunnel timeout, closing the server connection after each response, and a check port per server. Clicking a backend opens its detail page, where the configuration and the rules are edited. A backend that a service uses cannot be deleted.
- **Services** — mode, port, listen addresses, backends, certificates, HTTP to HTTPS redirect, TCP inspect delay, response headers and logging; on 1.5 also compression, the client timeout and the PROXY protocol per listen address. Each service has its own detail page.
- **Rules** — on a service, a rule sends matching requests to a backend; on a backend, to a server. Either can redirect to a path instead. A rule matches domain names (on 1.5 also their subdomains), the SSL server name (SNI) and URL paths, and keeps its number.

A Quick Setup dialog creates a backend and a service together. The page warns when the configuration is incomplete: VyOS requires at least one backend and one service to exist together. Deleting the last of either removes the whole HAProxy configuration, as does **Remove HAProxy configuration**.

## WAN

Manages `load-balancing wan`: outbound traffic distribution across multiple uplinks.

- **Global Settings** — disable source NAT, balance local traffic, flush connections on failover, sticky connections, a hook script, and on 1.5 only-default-route.
- **Interface health** — per uplink the next hop (an IPv4 address or `dhcp`), the failure and success counts (default 1 each) and the health tests: `ping`, `ttl` or a `user-defined` script.
- **Rules** — number, inbound interface, protocol, outbound interfaces with weights, failover, per-packet balancing, rate limit, and the source and destination to match; on 1.5 these can also be firewall groups. An excluded rule keeps its traffic out of load balancing and takes no failover or rate limit. Ports need the protocol `tcp` or `udp`, on 1.5 also `tcp_udp`.

VyOS keeps WAN rules and settings only with at least one interface health check, so add that first. Deleting the last one while rules or settings remain removes the whole WAN configuration, as does **Remove WAN load balancing**. Deleting a rule leaves the numbers of the others as they are.

Both pages require load-balancing write permission for any change; deletes confirm first.
