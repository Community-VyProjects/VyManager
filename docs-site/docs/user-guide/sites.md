---
id: sites
title: Sites
sidebar_position: 10
---

# Sites

On-box appliance installs hide this page. Users, OIDC, tokens, backup, and this router's instance settings are under Administration. See [On-box VyOS install](../getting-started/install-vyos).

Site Manager is the entry hub for Docker / multi-site: whenever you are not connected to an instance, VyManager sends you here. (The one exception: on a fresh install with no instances at all, the dashboard shows a "Connect your first VyOS instance" panel instead of redirecting.) It has its own left rail with four sections — Sites, User Management, Authentication and API Tokens (the last three are covered in [Settings and administration](settings)).

## Sites and instances

The site list shows every site you can see, with your role per site. Selecting a site lists its instances as cards or a table: name, host and port, active/inactive, whether you are connected, and a reachability dot.

Site admins can create, edit and delete sites (deleting warns that it removes the site's instances) and manage instances: create, edit, move to another site, delete. Instance settings cover connection details (host, port, protocol, API key, verify SSL, timeout, and the pinned API certificate with its reset and the button that gives the router its own certificate), the VyOS version, the SSH port and the router setup for monitoring/console, and per-instance commit-confirm (enabled flag plus timer minutes).

Changing an instance's host or port, or its protocol from HTTPS to HTTP, needs the API key entered again in the same save. The stored key is sent only to the address it was entered for.

An instance whose SSH login has not worked yet shows **SSH unavailable** in the list. For a site admin the mark opens the instance's SSH tab.

For routers reached over the internet, see [Reaching routers from a hosted VyManager](../operations/hosted-router-access): a WAN firewall rule at the least, a WireGuard tunnel for preference.

**Connect** on an instance card makes it your active instance and takes you to the dashboard. Disconnect (in the sidebar of any page) brings you back here. Inactive instances refuse connections.

## Adding an instance

An instance needs the router's address and an API key ([Enabling the VyOS HTTP API](../getting-started/vyos-http-api)). Once it is saved, the dialog goes on to the router setup. The first instance added during the first-run setup gets the same step.

1. VyManager tests the API with the address and key. A failed test says why and can be tried again. The instance is saved either way, and the dialog can be closed.
2. It lists the changes it would make on the router, each with its exact commands and a checkbox to leave it out:
   - GraphQL with key authentication (`service https api graphql`), which the live dashboard cards read.
   - A login user `vymanager` with no password, holding a public key that VyManager generates for this instance. Monitoring, the console and container files log in over SSH as this user.
   - A certificate of its own for the API (`pki certificate vymanager-api`, named in `service https certificates`), offered while the instance's certificate is pinned. VyOS image upgrades keep it, so the pin needs no reset after one. With this change VyManager also saves the router's whole configuration. It is ticked when an instance was just added, and not in the setup of a saved one. See [Securing the API](../getting-started/vyos-http-api#securing-the-api).
   - A limit on the API and SSH ports on the WAN: they accept the addresses you list, VyManager's own among them, and drop everyone else there. This one is not ticked by default; see [Reaching routers from a hosted VyManager](../operations/hosted-router-access#from-vymanager).

   A change the router already has is shown as already on the router, without commands. GraphQL counts as already there whatever its authentication type; VyManager does not change a GraphQL setting it finds. Nothing is sent until you press **Apply**, and **Skip** leaves the router as it is.
3. VyManager commits the accepted changes itself. They do not wait among the pending changes, and other users' pending changes on that router stay pending. If a pending change on that router already touches the same settings, nothing is sent and the step says so; commit or discard that change first. The commit is recorded in the router's commit history. If commit-confirm is on for the instance, or the WAN limit is part of the commit on VyOS 1.5, VyManager confirms the commit once the API answers again.
4. After a new certificate was committed, it waits until the router presents it, saves the configuration and pins the certificate.
5. It saves the router's configuration, so that a restart keeps the setup. What an earlier run left unsaved is saved as well. A router can only save everything it is running, so VyManager saves nothing when the router has other unsaved changes, made on its console for example, or when it cannot tell. The step then says so, and **Save now** saves everything, those changes included. When the new certificate of step 4 was not finished, nothing is saved: run the setup again. Until the configuration is saved, a restart undoes the setup.
6. It logs in over SSH as `vymanager`, which pins the router's host key, and shows each step with its result.

A failed SSH login (port not reachable, key refused, host key changed) undoes nothing. The instance and the committed changes stay, the list shows **SSH unavailable**, and **Retry** shows the changes as read from the router again. While **Save now** is offered it comes first, and **Retry** follows once the configuration is saved. With the key already on the router, **Try the SSH login** then tries the login without sending anything; otherwise **Apply** sends what is listed.

While a commit on the router waits to be confirmed (a commit-confirm rollback timer is running), the setup and the removal stop and say so. Confirm the commit in the commit-confirm banner, or wait for the timer to run out, then try again.

An instance that is created inactive gets no setup step: VyManager does not set up the router of an inactive instance. Activate it and use the SSH tab. For a saved inactive instance the SSH tab offers no setup: it says to activate the instance and save, or to save first while the form has unsaved changes. For an instance on the `vymanager` user, **Remove from the router** stays available there once the form has no unsaved changes.

## The SSH tab

The SSH tab of the instance dialog shows the router setup with the state of the SSH login. **Set up** (**Retry** after a failed login, **Check the router** once it works or for an SSH user of your own) reads the router and offers the same changes as above. Save changes to the address, ports, protocol, API key, Verify SSL, timeout, VyOS version, commit-confirm settings, active flag or SSH username first; the setup works from the saved instance.

Once the setup has run, the instance logs in as `vymanager`. The tab then also offers **Remove from the router**, which deletes this instance's key from the router (and the `vymanager` user when no other key is left under it) and clears the key VyManager stored, and **Reset host key** for a router whose SSH host key changed. If the removal says the router's answer was lost, the router may still have carried it out: press it again, and VyManager reads the router first and finishes what is left.

The removal is saved like the setup. When it cannot be, for example because the router has other unsaved changes, the key is off the router but still in its saved configuration, and a restart would bring it back. The question says so, and **Save now** saves the whole configuration. While a new API certificate is not finished it cannot be saved: finish the certificate in the setup first. Until then VyManager keeps the key and shows **SSH unavailable**; **Remove from the router** finishes the removal later.

The SSH username is under **Advanced**:

- Empty: VyManager can set up its own `vymanager` user. Until the setup has run, an instance with no username logs in as `vyos`; that is also how an instance from before this setup, with a key installed by hand, keeps working.
- `vymanager`, written by the setup: the field is locked. To use another user, remove VyManager's access from the router first.
- A user of your own: enter its name and save. The setup then leaves out the SSH change, and the key is installed with the manual key setup below. Saving another SSH username marks the instance **SSH unavailable** until the key is set up for that user.

The manual key setup is under **Advanced** for every instance that is not on the `vymanager` user. **Generate SSH Keypair** needs a session connected to that instance: it creates the keypair and stages the public key as a pending change, which you commit like any other change. The key is staged for the saved SSH username, or for `vyos` when none is saved. The `set system login user ... authentication public-keys ...` commands it shows are the alternative by hand, for when no pending change holds the key. Either way, press **I've Configured the Key** once the key is on the router. Saving the instance generates nothing.

## Deleting an instance

Deleting an instance that is not on an SSH user of your own, active or inactive, offers **Also remove the vymanager user's key from the router**. It is ticked by default when the instance is on the `vymanager` user, that is, once the router setup has stored a key for it; for an instance that never ran the setup it starts unticked. When it is ticked, VyManager deletes this instance's key from the router, and the `vymanager` user as well when no other key is left under it, before it deletes the instance. A router that holds no such key is left as it is. If the router cannot be changed, the reason is shown and nothing is deleted. When the reason is that the router's answer was lost, the key may be gone all the same: try the delete again. When the reason is that the removal could not be saved, the key is already off the router, but a restart would bring it back: **Save and delete** saves everything the router is running, other unsaved changes included, and deletes the instance. It is not offered while a new API certificate is not finished. Untick the box to delete the instance and leave the router as it is; a removal that was not saved then comes undone with a restart.

Deleting a site that has such instances offers the same for all of them, ticked by default when at least one of them is on the `vymanager` user. The keys are removed one instance at a time before the site is deleted. The first router that cannot be changed stops the delete: the message names the instance and the reason, the site and its instances stay, and keys already removed stay removed. Trying the delete again passes the routers that no longer hold a key. A removal that could not be saved stops the delete too: **Save and delete** saves that router's whole configuration and goes on, and asks again for the next router that needs it.

## Site overview

A selected site has two tabs, **Overview** and **Instances**; the browser remembers which one you used last. Overview shows every router of the site live, one row each: CPU load, memory, disk, WAN traffic with a graph of the last two minutes, and the state of its VRRP groups. Clicking a row connects to that router.

Routers with a problem come first, and each row names its worst one. The buttons above the list count the routers per kind of problem and limit the list to that kind. On a site with more than 10 routers, those without a problem are folded away while others have one. Once the page is open, high CPU, memory or disk use has to last 20 seconds before it counts, and a VRRP problem 45 seconds, so a short spike or a normal failover raises nothing. What is already wrong when the page opens shows at once. A value that cannot be read shows as a dash, and the row says so; it is never taken for healthy.

WAN traffic is that of the interface the default route leaves by. Pick another one under the numbers; the choice is kept in this browser. The same VRRP group on two routers is recognised by its VRID and virtual addresses, whatever each router calls it.

You see the routers you have access to, and of each only what your permissions allow. The data is read over GraphQL, so a router with GraphQL turned off shows **No live data**. Counters are read every 5 seconds, the other values every 15, and VRRP states every 30, only on routers that have VRRP configured. Nothing is read while nobody has an overview open.

## Fleet updates

A rollup panel above the instance list summarizes `show system updates` across the site: how many routers have updates available, how many are unreachable or failed the check. A detail dialog lists per-instance status — up to date, update available with version, not configured, check failed (the router got no version from its check URL, or refused the read), inactive, unreachable — with a re-check button. This is informational only; nothing here installs updates. The reachability dot on each instance card comes from the same poll. A router whose API certificate was refused shows as unreachable here; connecting to it says why.

## Backup and restore

The Backup & Restore dialog exports and imports VyManager's own state: users, sites, instances including API keys and SSH keys, permission grants and OAuth providers — not router configuration.

- **Backup** — choose a passphrase (minimum 8 characters); VyManager downloads an encrypted `.vymgr` file. The file contains secrets and the passphrase is not recoverable.
- **Restore** — upload the file with its passphrase and review the preview (record counts, creation date, warnings) before applying. Two modes: **Merge** upserts records and deletes nothing; **Replace** wipes existing data, restores the backup exactly, and signs you out.
