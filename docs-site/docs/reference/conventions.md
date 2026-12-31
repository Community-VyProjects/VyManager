---
id: conventions
title: API conventions
sidebar_position: 3
---

# API conventions

## The endpoint triple

Most VyOS features expose the same three endpoints under `/vyos/<feature>`:

- `GET /vyos/<feature>/capabilities` — feature flags for the connected VyOS version: `{version, features: {<name>: {supported, description}}}`. Read this before assuming a field exists.
- `GET /vyos/<feature>/config` — the feature's configuration, normalized from the router's config tree. Served from the backend's in-memory config cache; pass `?refresh=true` to force a re-read from the router.
- `POST /vyos/<feature>/batch` — set/delete operations applied and committed atomically. Body shape is feature-specific (see the generated reference); the response is `{success, data?, error?}`.

Rule-based features (firewall, NAT, policies) additionally expose a `/reorder` endpoint that renumbers rules in one commit.

## Config lifecycle

VyOS distinguishes the running config from the saved boot config. VyManager tracks this per router (instance rows that point at the same `host:port` share it) under `/vyos/config`:

- `GET /vyos/config/diff` — structured diff of running config vs. the config as of the last save: what is unsaved. Secrets in it are masked.
- `POST /vyos/config/save` — write the running config to `/config/config.boot` and reset the saved baseline.
- `POST /vyos/config/discard` — revert the unsaved changes by computing and applying the reverse of the diff. Changes under `service https`, to the PKI objects it names, to the table of its VRF and to which saved interfaces are in that VRF, are left alone and stay unsaved, because VyManager reaches the router through that service.
- `POST /vyos/config/refresh` — drop the backend's cached config and re-read from the router.

The unsaved-changes banner listens on the `/vyos/events/banners` SSE stream: a `config_diff` event that carries the diff is applied as is, and one without a payload makes the banner fetch the diff endpoint. Every user of the instance can open the stream and is sent the events they may read: `config_diff`, `commit_confirm` and `config_committed` need read on the configuration, `power_status` needs read on power, and `pending_changes`, a signal without a payload, goes to everyone.

## No pagination

No endpoint is paginated. Collection responses return the full set; sizes are bounded by what fits in a router configuration.

## Identifiers

Sites, instances, users and tokens use database IDs (cuid strings). Router-side objects (interfaces, rules, groups) are addressed by their VyOS names and rule numbers.
