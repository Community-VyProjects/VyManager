---
id: vyos-http-api
title: Enabling the VyOS HTTP API
sidebar_position: 5
---

# Enabling the VyOS HTTP API

VyManager talks to each router over the VyOS HTTP API. Enable it on every router you want to manage before adding the router in the UI.

Connect to the router over SSH and run:

```bash
# Enter configuration mode
configure

# Create an API key (replace YOUR_SECURE_API_KEY with a strong random key)
set service https api keys id vymanager key YOUR_SECURE_API_KEY

# Enable REST functionality (VyOS 1.5 only; on 1.4 the API is active once a key exists)
set service https api rest

# Enable GraphQL (required for the live dashboard cards)
set service https api graphql

# Authenticate GraphQL with the API key defined above
set service https api graphql authentication type key

# Save and apply
commit
save
exit
```

GraphQL is required for the streaming dashboard data: interface counters, system info, the network speed graph and WireGuard peers. Everything else works over the REST endpoints, but the dashboard cards stay empty without GraphQL. If you leave the two GraphQL lines out, VyManager offers to enable GraphQL itself after the instance is added.

You enter the API key later in the VyManager UI when adding the router as an instance.

The dialog that adds an instance, and the instance step of the first-run setup, show the commands for the selected VyOS version under **Prepare the router**, with a key generated in your browser and already filled in as the instance's API key. The key gets a key id of its own (`vymanager-` and eight hex digits), so pasting the commands does not replace a key the router already has. Paste them on the router, then save the instance. When you type your own key the commands are no longer shown; **Generate API key** brings them back with a new key.

After the instance is saved, VyManager tests the API and lists what it would set up on the router. GraphQL is always listed, as already on the router when it is there. A `vymanager` login user with an SSH key for monitoring and the console is listed unless the instance has an SSH username of your own. You accept or leave out each needed change before anything is sent. See [Adding an instance](../user-guide/sites#adding-an-instance).

## Securing the API

The API key grants full configuration access to the router. Treat it like a root credential.

- Generate a long random key: `openssl rand -hex 32`. Use a separate key per router so one leaked key does not expose the whole fleet.
- Keep the API on HTTPS (port 443, the default). Do not switch an instance to plain HTTP outside of isolated lab networks — the key travels with every request. VyManager warns and asks for confirmation before it saves an HTTP instance whose host is not a private, loopback or link-local address; a hostname counts as not private.
- "Verify SSL" is off when adding an instance, because most routers ship self-signed certificates. VyManager then pins the router's certificate instead: the certificate presented on the first connection is remembered, and a later connection that presents a different one is refused before the API key is sent. The first connection is trusted as it is, so add the instance from a network you trust. After the router's certificate changes for a known reason, a site admin resets the pin under Site Manager → edit instance → Connection. A VyOS image upgrade is such a reason: the default self-signed certificate is created per installed image, so the router presents a new one after it boots the new image. A certificate from the router's PKI set under `service https certificates` is part of the saved configuration and stays the same across upgrades.
- VyManager can give the router such a certificate. It is one of the changes of the router setup shown after an instance is added, it is offered to a site admin at the end of [Set up a new router](./router-setup), and for an existing instance it is the button "Give the router its own certificate" under Site Manager → edit instance → Connection. VyManager makes a self-signed certificate, commits it to the router's PKI as `vymanager-api` (with a number behind it when that name is taken), waits until the router presents it, saves the router's whole configuration and pins that certificate. VyManager does not keep the private key once the change is committed. A certificate already set under `service https certificates` is left alone.
- With a certificate from your CA on the router, enable "Verify SSL" on the instance instead; the certificate is then checked against the CA and not pinned, so renewals need no reset. If the CA is private, add it to the backend trust store — see [Custom CA certificates](install-docker#custom-ca-certificates).
- Restrict who can reach the router's HTTPS port. Use the router's own firewall to allow the VyManager host and management networks only; [Reaching routers from a hosted VyManager](../operations/hosted-router-access) has the commands.
