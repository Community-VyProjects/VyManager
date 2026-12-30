---
id: monitoring
title: Monitoring and console
sidebar_position: 9
---

# Monitoring and console

Both pages run over SSH to the router, not the HTTP API, using a per-instance SSH key that the backend generates and stores encrypted. Without SSH set up, both pages tell you to configure it first.

## SSH setup

VyManager sets SSH up itself when an instance is added, and later from the SSH tab of the instance dialog (**Set up**, or **Retry** after a failed login). It lists the changes first, creates a login user `vymanager` on the router with a generated ed25519 public key, commits, and tests the login. See [Adding an instance](sites#adding-an-instance). On an [on-box install](../getting-started/install-vyos) the installer adds that user and key itself.

To log in as a user of your own instead, enter its name as the SSH username under **Advanced** on that tab and save. Then use the manual key setup there: with a session connected to that instance, **Generate SSH Keypair** creates an ed25519 keypair server-side and stages the public key for that user (for `vyos` when no username is saved) as a pending change, which you commit. The `set system login user ... authentication public-keys ...` commands shown with the public key are the alternative by hand. Once the key is on the router, mark it as configured. See [The SSH tab](sites#the-ssh-tab).

The SSH port (default 22) is stored on the instance. The private key never leaves the backend; the browser talks to the backend over a WebSocket authenticated by your login session. A running capture or shell ends within about 30 seconds of your login ending, of your disconnecting from the instance or connecting to another, or of the permission being removed.

## Monitoring

Live command output streamed over a WebSocket. Pick a command from the list the backend offers and press Start:

- **Traffic capture** (`monitor traffic`) — choose an interface and optionally a BPF filter; a filter-builder dialog composes expressions from protocol/host/port conditions. Output is parsed into a packet table with protocol badges, source/destination, TCP flags and sizes. You can pause with buffering, inspect a packet's raw line, add fields to the filter from a context menu, and export the capture as a PCAP file assembled in the browser.
- **Logs** (`monitor log`, tail variants, VPN/OpenVPN/L2TP logs, BGP and OSPF protocol logs) — severity-colored log viewer with severity filter and search.

Stop ends the command; output is capped to a few thousand lines client-side.

## Console

A full interactive shell on the connected router, rendered with xterm.js: connect, type, resize — keystrokes and terminal size go over the WebSocket to an SSH session the backend opens with the stored key. Requires the SSH console permission, which is separate from the monitoring permission.
