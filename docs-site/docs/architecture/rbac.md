---
id: rbac
title: RBAC and permissions
sidebar_position: 4
---

# RBAC and permissions

Access control has two tiers: a global role on the user account, and per-instance roles with optional feature-level permissions.

## Global role

`users.role` is either `ADMIN` or `VIEWER`. A global ADMIN is a super admin: they bypass all permission checks, see every site and instance, and are the only ones who can manage users, sites, instances and permission grants. The first account created during onboarding gets this role.

Everyone else starts with no access. What they can do is defined entirely by grants.

## Instance grants

A grant (`user_instance_roles`) ties a user to either one instance or a whole site — a site grant covers every instance in the site, including instances added later. Each grant carries a role:

| Role | Effect |
|---|---|
| `ADMIN` | Full write access to all VyOS features on the granted instance(s) |
| `OPERATOR` | Access only to the features listed in the grant's feature permissions, with per-feature read or write |
| `VIEWER` | Read-only access to the features listed in the grant's feature permissions: a VIEWER grant never gives write |

(`EDITOR` still exists in the database enum for compatibility; it is deprecated in favor of `OPERATOR`.)

If a user holds multiple grants that reach the same instance (for example an instance grant and a site grant), the grants are merged feature by feature and the higher level wins for each feature: an ADMIN grant gives write on every VyOS feature, and two OPERATOR grants add up. A VIEWER grant adds read and never lowers the write another grant gives.

## Feature permissions

For OPERATOR and VIEWER grants, `user_feature_permissions` rows list the allowed features with `canView`/`canEdit` flags. A VIEWER grant holds view rows only: the grant and role-mapping endpoints refuse one with `canEdit` set (400), and a row stored with it earlier is read as a view row everywhere (the permission check, the grant lists, SSO role mapping). Live monitoring, the SSH console and saving the dashboard layout ask for write, so they need an OPERATOR or ADMIN grant. Features come from the `FeatureGroup` taxonomy in `backend/rbac_permissions.py` — roughly 100 keys covering every dashboard area, from broad parents (`FIREWALL`, `ROUTING`, `VPN`, `SERVICE`) down to individual pages (`FIREWALL_ZONES`, `BGP`, `WIREGUARD`, `SSH_CONSOLE`).

Parents propagate to children: granting `ROUTING` grants `UNICAST_PROTOCOLS` and through it `BGP`, `OSPF` and the other unicast protocols at the same level. Permission levels are `NONE`, `READ`, `WRITE`.

A user who may write `CONFIGURATION` (save the running configuration) also reads what a save covers: `FIREWALL`, `NAT`, `DHCP`, `INTERFACES`, `STATIC_ROUTES`, `ROUTING_POLICIES` and `SYSTEM`, and with the three parents among them every firewall page, every routing-policy page and every interface type under `INTERFACES`. It is never more than `READ`.

Every interface type except L2TPv3 has its own feature group (`ETHERNET`, `BONDING`, `TUNNEL`, `VPP`, `WWAN` and the rest; L2TPv3 goes by `INTERFACES` itself). The endpoint checks the dedicated group, and `INTERFACES` is its parent: a role holding `INTERFACES` holds those groups at the same level, so granting only `INTERFACES` covers them. The two exceptions are WireGuard and OpenVPN interfaces, whose groups (`WIREGUARD`, `OPENVPN`) are under `VPN` and not under `INTERFACES`.

## Enforcement

Every feature endpoint calls `require_read_permission` or `require_write_permission` with its feature group before doing anything. The check order is:

1. Not authenticated → 401.
2. Request authenticated with a read-only API token and the operation is a write → 403. This runs before the admin bypass, so even an admin's read-only token cannot write.
3. Global ADMIN → allowed.
4. No active instance → 404.
5. Otherwise the user's effective permission for the feature on the active instance is computed from their grants; insufficient level → 403.

Administrative endpoints (user management, sites and instances) instead require the global ADMIN role outright. The ones that change accounts or access also refuse every API token (see [Authentication](../reference/authentication#api-tokens)), and the ones that cover the whole deployment or change a site or an instance refuse a token limited to sites or instances through `reject_limited_token`. Any user manages their own API tokens, signed in to the web UI.

## The permissions endpoint

`GET /user-management/my-permissions` returns the caller's effective permission level for every feature group on their active instance. The frontend fetches this after connecting to an instance and hides or disables UI the user cannot use. Hiding is cosmetic; the backend check on each endpoint is the enforcement.
