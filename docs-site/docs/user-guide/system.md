---
id: system
title: System
sidebar_position: 11
---

# System

## System settings

Configures the router's `system` tree in tabs: General (hostname and basics), Users & Login (the router's own system accounts and SSH keys — not VyManager users), Syslog, Conntrack, Host Mapping, IP Settings, Scheduler (cron tasks), Flow Accounting, and Advanced. Without system write permission the page is read-only and says so.

The Advanced tab holds watchdog settings and **config management**: commit history size and archive locations. From there, "Browse backups" opens the archive viewer:

- Lists the router's archived config versions.
- Shows a diff of any archive against the running configuration — added, removed and modified paths, plus the equivalent `set`/`delete` commands. Secrets (passwords, keys) are hidden in it.
- Restores an archive to the running configuration after an explicit confirmation that it replaces the running config immediately.

The list and the diff are read by VyManager itself, from the server it runs on, so the archive location must be reachable from there. It reads SFTP, SCP, FTP, HTTP and HTTPS locations; a TFTP or git location is not listed. An SFTP, SCP or FTP location may be on a private network. An HTTP or HTTPS location must be a public address. Loopback (`localhost`) and link-local addresses are refused for every protocol. A backup larger than 16 MiB is not compared. The restore is loaded by the router, not by VyManager.

## Containers

Manages the router's container support (Podman on VyOS): containers, networks, registries, images and an app catalog with a setup wizard. Configuration changes batch through the API as usual; image pulls, container restarts and logs use the router's API, file browsing its SSH connection. Pulls and restarts also need an SSH key on the instance. On first use the page asks for a base directory for container volumes.

## Power actions

Scheduled reboot and poweroff live on the [Settings](settings) page: run now, at a specific time with an optional date, or in N minutes. While an action is scheduled, a banner on every page shows a live countdown, who scheduled it, and a Cancel button.

The Logs, Services and Users entries under System are placeholders in this release.
