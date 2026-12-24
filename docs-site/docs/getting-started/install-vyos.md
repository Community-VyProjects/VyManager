---
id: install-vyos
title: On-box VyOS install
sidebar_position: 2.5
---

# On-box VyOS install

Run VyManager as three containers on the router it manages. After you create the first admin, login goes to this box's dashboard. There is no site list.

This is optional. Multi-site Docker Compose on a Linux host is still the default: [Docker Compose install](install-docker).

VyOS has no Compose. First boot is `set container`. The UI cannot install itself.

## What you need

- VyOS 1.4 or 1.5
- About 4 GB of RAM for postgres, backend, and frontend. 2 GB with 1 GB free is too tight. If Postgres is killed, the whole app returns 503.
- Persistent disk. Database files live at `/config/containers/vymanager-postgres` so they survive `add system image`. Overlay or flash is not enough.
- An IPv4 address you will type in the browser. This installer does not publish an IPv6 UI.
- Reachability to `ghcr.io` (default routing table, or a VRF you can name)
- SSH as the `vyos` user. Keep SSH. If the UI dies, SSH is how you get back in.

Do not put the UI on the VyOS HTTPS API port (443 by default). GraphQL stays on that API port.

Do not expose the UI port on the WAN unless you mean to. Prefer a management LAN or VPN address.

## Install

SSH in, or use the local console. Save the script, read it, then run it. Do not pipe curl into `vbash`.

```bash
curl -fsSL https://raw.githubusercontent.com/Community-VyProjects/VyManager/beta/install-vyos.sh -o install-vyos.sh
less install-vyos.sh
vbash install-vyos.sh --defaults
```

From a clone of the `beta` branch:

```bash
vbash install-vyos.sh --defaults
```

With `--defaults` the script takes every value it detected or has a default for, and asks yes or no to the `set` list. A value it cannot detect is still asked, and so is whether to set up a home network on [a router with nothing set up](#a-router-with-nothing-set-up). Leave the flag off to be asked for each value in [Prompts](#prompts).

Run it from a normal `vbash` prompt, not from `configure`. The script opens its own configure session. Nested configure hangs after the image pull and never commits.

It prints the exact `set` list and asks for yes before `commit; save`. Nothing is committed until you agree. Commit can take several minutes with no output while images pull.

## A router with nothing set up

On a router fresh from the VyOS installer, with two or more Ethernet ports, the script also sets up the network. You need the console and an internet connection on one port:

```bash
sudo dhclient eth0
curl --doh-url https://1.1.1.1/dns-query -fsSL https://raw.githubusercontent.com/Community-VyProjects/VyManager/beta/install-vyos.sh -o install-vyos.sh
vbash install-vyos.sh
```

Type the port your internet is on in place of `eth0`. `--doh-url` is needed because VyOS does not use the name servers of that connection yet.

If your network blocks 1.1.1.1, or your provider needs a static address or PPPoE, set up the internet port in configure mode first, with `system name-server`, and commit. Then use `curl` without `--doh-url`. The script leaves that port as it is.

The script first asks whether to set up a home network. Answer `y`: when the internet port was set up by hand, the default is no. It lists the ports, shows which have a cable, and asks for:

1. **Port the internet is on.** Default is the port with the default route. Not asked when it is set up already.
2. **Port for your home network.** Default is the only other port, or the only other one with a cable.
3. **Address of this router on your home network.** Default is `192.168.1.1/24`, or another network when the router is on that one already.

It takes the defaults for everything under [Prompts](#prompts). With `--defaults` it asks whether to set up the network, and then only for what it cannot tell. The list you confirm then also has:

- DHCP on the internet port, and its name servers for the router
- The address on the home port, and a DHCP server for that network. On VyOS 1.5 it listens on that port only
- SSH on the home address only, if SSH was not on yet

Connect a computer to the home port before you confirm. On VyOS 1.5 the DHCP server waits five minutes for a cable; after that, type `restart dhcp server`. Then open the printed URL.

The router has no firewall yet, and the home network no internet, until you finish [the router setup](router-setup) that VyManager offers after login. It adds NAT, DNS and a firewall, and replaces the DHCP server. Do it right away.

The script offers this only on a router without VyManager, NAT, a firewall, a DHCP server, a VRF, or interfaces other than Ethernet and PPPoE, where at most the internet port is in use.

This was tested on VyOS 1.5. On 1.4 it has not been run from start to end.

## Prompts

Without `--defaults` the script asks for each of these, with its default filled in. Override a default when it is wrong. With `--defaults` it asks only for the ones marked as having no default in your case.

1. **Family:** 1.4 or 1.5 (detected).
2. **IP for the web UI:** one address already on this router, not `0.0.0.0`. This becomes `http://<ip>:<port>`. You do not type a URL. Default is the private address that is not on the way to the internet. With more than one of those, it is the one you came in on over SSH. When the only private address is on the way to the internet, that one. No default when it is not clear, or when the router has only a public address or one your provider shares (`100.64.0.0/10`).
3. **UI port:** default `3000`. Cannot be `8000` or the HTTPS API port. If something on the box already owns 3000, pick another port. No default when the HTTPS API port is 3000.
4. **Inbound interface for dest NAT:** the NIC your browser traffic arrives on. Default is the interface that owns the UI IP. No default when no interface owns it.
5. **Two dest NAT rule numbers:** labels in the NAT table. Defaults start at 9000 if those numbers are free. They must differ, and they must not already exist.
6. **VRF:** only if `ghcr.io` is unreachable from the default table. That VRF is used for the image pull and the container network. It has no default.

Then it shows the URL and the proposed `set` list (secrets redacted). Yes commits and saves. No aborts with no configure session.

The installer does not start on a router that uses VyOS's new configuration backend (vyconf), or when its output goes to a file. To keep a copy of the output, type `script install.log` first.

The installer stops when something goes wrong, and says what:

- The router refuses a `set`: nothing is committed.
- The commit fails: nothing is saved. Parts of the list can be running; restarting the router takes them back.
- The save fails: VyManager is running, but a restart undoes it. Free some space if the disk is full, then save in configure mode. On VyOS 1.4 a full disk can also damage the saved configuration. The installer then tells you not to restart the router before a save works.

Images that already pulled may stay.

Re-run is safe when the stack already exists: it will not rewrite container env or images, and it does not add the `vymanager` login user. It can still add dest NAT if those rule numbers are free, which is how you fix a box that has containers but no UI reachability.

## The `vymanager` login user

Console, monitoring, and containers work over SSH. The installer sets that up, so nothing is left to do in the UI:

- It generates an SSH keypair on the router and puts the public key under a login user `vymanager`. If the router has no such user, the two `set` lines create it, with no password. Both lines are in the list you confirm.
- It hands the private key to the backend once, in the file `/config/containers/vymanager-handoff/backend/ssh_key`. The file is mode 600 and owned by uid 1000, the user the backend container runs as, in a directory whose parent only root can enter. The backend stores the key encrypted in its database and deletes the file when it starts. If the installer ends before the commit went through, or the commit fails, it deletes the file itself, unless its committing process was killed outright (`kill -9`): the commit may still go through, so the file stays.
- The backend then logs in over SSH as `vymanager`. The first login pins the router's SSH host key.

If that login fails (SSH on another port, a firewall between the container network and the router), the UI still works. Fix the cause, then restart the backend container or retry under Administration, This router, Edit instance, SSH tab.

## Dest NAT (why those prompts exist)

The three containers sit on a private network (`172.31.x.0/24`). Your browser never uses those addresses. The containers talk to each other there. They reach the VyOS HTTPS API at the same IPv4 you picked for the UI, not `127.0.0.1` (that would be inside the container, not the router).

VyOS cannot publish `container … port` on that kind of network. Mapping host ports that way leaves a listening socket that TCP-connects and then hangs.

So the installer does not publish container ports. It adds two **destination NAT** rules on the router:

1. **Web UI.** A TCP packet that arrives on the inbound interface, destined to `UI_IP:UI_PORT`, is rewritten to the frontend container, port 3000.
2. **API / websocket.** A TCP packet to `UI_IP:8000` on that same interface is rewritten to the backend container, port 8000. The dashboard, console, and monitoring need this.

Example: UI IP `10.10.10.1`, inbound `eth1`, UI port `3000`.

- You open `http://10.10.10.1:3000`. Dest NAT sends that session to the frontend container.
- The browser also uses `10.10.10.1:8000` for websockets. Dest NAT sends that to the backend container.

Which interface to pick: the one the packet hits the router on. Opening the UI from the LAN that owns that IP: keep the default. Reaching it through VPN or another NIC: select that interface. Wrong interface means the NAT rule never matches and the page hangs. One install covers one arrival path.

What dest NAT is **not**:

- Not source NAT / masquerade. Outbound internet from the router is unchanged.
- Not a firewall rule. If a firewall or zone-policy drops 3000 or 8000, the page will not load. The installer does not write firewall, source NAT, or zone-policy. Those stay yours.
- Not a change to an existing `service ssh` or `service https`. Its listen-address and port are left alone.

Rule numbers (9000 / 9001 or whatever you picked) are only IDs in `nat destination`. They do not have to match the UI port.

If you later filter traffic, allow TCP to the UI IP on the UI port and on 8000 from the networks that should reach the management UI. Do not open those ports on the WAN as a shortcut.

## What the script will not do

- Write firewall, source NAT, or zone-policy
- Disable SSH, or change an existing SSH listen-address or port
- Change any login user other than `vymanager`
- Change an existing HTTPS listen-address or port
- Bind the UI to the VyOS API port
- Use a well-known API key (`vyos`)
- Delete or restart containers it does not own

If SSH is missing, it enables `service ssh`, on the home address only when it sets up the home network. On a first install it also adds the `vymanager` login user and its key, as described above. If HTTPS is new, API listen-address is the UI IP, not every interface.

## After commit

1. Open the printed URL (`http://<ip>:3000`).
2. Create the first local admin. That is the only onboarding step. No site, no host form. Registration closes after that.
3. Login lands on the dashboard and connects to this router.
4. Console, monitoring, and containers use SSH as the `vymanager` user the installer added. If the instance shows "SSH unavailable", or the stack was installed before the installer added that user: Administration, This router, Edit instance, SSH tab. Config UI still works without it.

Users, OIDC, API tokens, backup, and this router's instance settings (API key, version, SSH, commit-confirm, timeout) live under **Administration**. Instance timeout defaults to 300 seconds so large commits do not look like a hang.

After a VyOS image upgrade the router presents a new API certificate (the default self-signed one is created per installed image), and VyManager refuses it: "The router's API certificate changed; connection refused". Reset the pin under Administration, This router, Edit instance, Connection. See [Securing the API](vyos-http-api#securing-the-api).

Do not delete `vymanager-postgres`, `vymanager-backend`, `vymanager-frontend`, network `vymanager`, or `/config/containers/vymanager-*` from Containers / Apps. That would drop the UI and the database. Updates are image pull then restart: Administration, Update VyManager. A re-run of `install-vyos.sh` over an existing stack pulls no images. Restart is allowed. Delete is not.

## If the UI dies

SSH in. That is the out-of-band path.

If a firewall, NAT, VRF, or `service https` edit cuts the UI before you confirm, [commit-confirm](../reference/commit-confirm) rolls the change back. Do not disable commit-confirm on this box.

A reboot takes the UI down with the router. SSH still works. The containers start again with the router.

## Backup

A `.vymgr` backup of **this** router restores. A multi-site / fleet backup is refused so it cannot import extra routers or wipe the seeded instance. See [Backups](../operations/backups).

## TRUSTED_ORIGINS

The installer sets `TRUSTED_ORIGINS` (and the Better Auth URL) to the one URL it built, for example `http://10.10.10.1:3000`. Login cookies and websockets only work from that origin.

If you later open the UI by another name (VPN hostname, reverse proxy), add that exact URL to the container environment and restart. Raw IP plus a hostname as two different URLs without listing both will break login. OIDC also needs the router to reach the IdP. Local password always remains.

Details: [Environment variables](environment-variables).
