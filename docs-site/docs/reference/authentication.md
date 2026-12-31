---
id: authentication
title: Authentication
sidebar_position: 1
---

# Authentication

Two ways to authenticate against the backend API.

## Browser session

The web UI logs in through the frontend (Better Auth) and receives the signed `better-auth.session_token` cookie. The frontend's proxy routes forward that cookie to the backend, which verifies the signature and loads the session. Sessions expire on inactivity (default 30 minutes, see [Sessions and authentication](../architecture/sessions-and-auth)). This flow is what the UI uses; scripts should use API tokens instead.

## API tokens

Create a token in Site Manager under API Tokens (see [Settings and administration](../user-guide/settings#api-tokens)). Send it as a bearer token:

```bash
curl -H "Authorization: Bearer vym_..." \
     -H "X-VyOS-Instance-Id: <instance-id>" \
     https://vymanager.example.com:8000/vyos/ethernet/config
```

Rules:

- Tokens act as their owner and never exceed the owner's permissions.
- A read-only token (the default) is rejected on every write operation, even if the owner is an admin.
- No token can change who has access. Creating or revoking API tokens, changing users, grants, organizations and their members, single sign-on or the two-factor policy, reading or ending login sessions, and restoring a backup (its preview included) answer 403 to every token: sign in to the web UI for those.
- No token can use the bug reporter (`/vyos/bug-report/...`), which posts with the GitHub account its owner connected in the browser. It answers 403.
- No token can open the live overview of a site (`GET /vyos/sites/{site_id}/overview/stream`), which belongs to a page of the web UI. It answers 403.
- A token restricted to specific sites or instances never creates, edits, moves or deletes a site or an instance, not even one it is restricted to. It cannot export a backup, and cannot read users, grants, organizations, single sign-on settings, the two-factor policy or your token list. These answer 403. The site, instance and organization lists (`GET /session/sites`, `GET /session/sites/{site_id}/instances`, `GET /session/organizations`) and the update check of a site hold only what it is restricted to. The router setup, the SSH key and the pinned certificate of an instance it is restricted to work as for its owner.
- A token without that restriction can do all of this as far as its owner may; the writes and the backup export also need a token that is not read-only.
- Token clients have no persistent instance connection. Every request that touches a router must name the target with the `X-VyOS-Instance-Id` header; without it, endpoints that need a router answer as if you were disconnected.
- A token restricted to specific sites or instances is rejected on any other instance, regardless of the owner's grants.
- Expired or revoked tokens return `401 Invalid or expired API token`.

## Public endpoints

A handful of endpoints work without authentication: the API root `/`, the interactive docs at `/docs` and `/redoc`, the spec at `/openapi.json`, `/session/onboarding-status`, `/oauth-config/public` (the login page's provider list) and `/vyos/version/check`. `/session/restore` and `/session/restore/preview` work without one only while no user exists and `VYMANAGER_ALLOW_EMPTY_RESTORE` is set. `/internal/sso-reconcile` is for the frontend and takes a shared secret instead. Everything else requires a session or token.
