---
id: sessions-and-auth
title: Sessions and authentication
sidebar_position: 3
---

# Sessions and authentication

## Login sessions

The frontend owns login. Better Auth authenticates users against the `users` table and stores sessions in the `sessions` table. The browser gets a signed cookie, `better-auth.session_token` (or `__Secure-better-auth.session_token` with secure cookies enabled), in the format:

```
{session_id}.{base64(HMAC-SHA256(BETTER_AUTH_SECRET, session_id))}
```

The backend does not call the frontend to validate requests. It verifies the cookie signature itself with the shared `BETTER_AUTH_SECRET` (`session_cookie.py`), then loads the session row from PostgreSQL and checks expiry. This is why the secret must be identical in both services.

Email and password sign-in can require a second factor. Better Auth's twoFactor plugin stores an encrypted TOTP secret and backup codes on `twoFactor`, plus `users.twoFactorEnabled`. After a correct password the session is withheld until the user submits an authenticator code, an email OTP (only when `SMTP_HOST` and `SMTP_FROM` are set), or a backup code. Enrollment is self-service under User Management, Two-factor. An admin can require it for the organization; password users who are not enrolled must finish setup on login. API tokens are not challenged.

## Backend middleware chain

Requests pass through four middlewares, in this order:

1. **AuthenticationMiddleware** — verifies the cookie signature or API token, loads the session, attaches `request.state.user`. Rejects with 401 otherwise. A small set of paths is public (`/`, `/docs`, `/redoc`, `/openapi.json`, `/session/onboarding-status`, `/oauth-config/public`, the Better Auth sign-in, sign-up, sign-out and session paths, and `/vyos/version/check`); so is `/internal/sso-reconcile`, which checks a secret shared with the frontend instead. `/session/restore` and `/session/restore/preview` authenticate only if a session is present — the handler decides, so a backup can be restored on a system that has no users yet.
2. **SessionMiddleware** — resolves which VyOS instance the user is connected to and attaches `request.state.instance` and `request.state.site`, including the instance's API key (wrapped so it never appears in logs or serialized output).
3. **ConfigRevisionMiddleware** — adds the revision of the configuration a handler read, and whether it staged a change, to the response headers.
4. **AuditMiddleware** — records the mutating calls (POST/PUT/PATCH/DELETE) of a signed-in user to the `audit_logs` table, refused and failed ones included. It covers calls to a router (`/vyos/*`), sites, instances, connections, backups, ended logins and the two-factor policy (`/session/*`), users and their permissions (`/user-management`), API tokens (`/tokens`), organizations and their members (`/organizations`), and single sign-on providers and role mappings (`/oauth-config`). Each row holds the user, action, path, status code, auth method, token ID, IP address and user agent. A call whose path names an instance or a site holds that one and its organization; for one that does not exist, or that the call deleted, only the ID. Any other call to a router holds the connected instance with its site and organization. The other admin calls hold no instance or site, only an organization: the one that was changed for `/organizations`, none for `/oauth-config`, which belongs to the whole deployment, and the one the user acted in for the rest, which is empty for a system administrator who acts across organizations. Not recorded are a user's own page layouts, the roles and grants that a single sign-on login applies (`/internal/sso-reconcile`), and a restore onto an empty system without a login. Audit failures never break the request being recorded.

CORS is handled after all of these and allows exactly one origin: `FRONTEND_URL`. A preflight request passes the others without a login.

## Inactivity timeout

Every authenticated request updates the session's `lastActivityAt` — except a set of background polling endpoints (`/vyos/config/diff`, `/session/current`, the SSE banner stream and others), so an idle browser tab does not keep a session alive. A background task runs every `SESSION_CLEANUP_INTERVAL` minutes and deletes sessions idle longer than `SESSION_INACTIVITY_TIMEOUT` minutes (default 30). This removes both the instance connection and the login session — the user is logged out. An open page asks about its login every minute, and at once when one of its requests is answered by the login page or with `401`; once the login is gone it goes to the login page, which says the user was signed out. These checks are not activity and do not move the session's expiry. The session is also read again when the user returns to the tab.

## Instance sessions

Being logged in and being connected to a router are separate things. The `active_sessions` table holds one row per user: the instance they are currently managing, set by `POST /session/connect` from the Sites page. `SessionMiddleware` reads it on every request; when it is missing, handlers that use the router's API return 400 ("No active instance"), and permission checks and handlers that do not use that API (stored page data, commands over SSH) return 404.

The row also stores the login session token it was created under. If the same user logs in from another device, the stored token no longer matches and the instance connection is cleared — the user must reconnect to an instance on the new device.

The middlewares do not run for a WebSocket. The console and monitoring sockets sign in through `sign_in_websocket` (`stream_auth.py`), which goes by the same rules: a login that exists and has not expired, and the instance that login is connected to. While a socket is open, the login, the connection to the instance and the write permission are asked again every 30 seconds, and at once when an access revocation arrives. When one no longer holds, the socket is closed with the reason and the SSH command or shell ends.

## API tokens

Non-browser clients authenticate with a personal access token in the `Authorization: Bearer vym_...` header. The middleware hashes the presented token and looks it up in `api_tokens`; revoked or expired tokens are rejected, and `lastUsedAt` is updated on use. A valid token attaches the owner's identity to the request exactly like a cookie session, so RBAC and audit behave identically.

Token clients have no `active_sessions` row. They select the target router per request with the `X-VyOS-Instance-Id` header; the middleware validates that the token's owner has a grant on that instance, and additionally that the token's own scope allows it. Everything the request then does goes by that instance, as it goes by the connected instance for a browser: the permission checks, the permission list, the console and monitoring status, and the banner and dashboard streams. A stream is asked again every 30 seconds whether it still holds its instance. For a browser and a token alike the owner's grants must still reach the instance. A token must also still allow the instance and be neither revoked nor expired; a browser's login must still exist and not have expired, and still be connected to the instance by that same login. The browser's connection is not a token's: `GET /session/current` answers `null` to a token, and `POST /session/connect` and `POST /session/disconnect` refuse one with 403. Tokens carry:

- **scopes** — a token whose scopes include `read` is read-only: write operations are rejected even if the owner is an admin
- **allowedInstanceIds / allowedSiteIds** — optional restriction to specific instances or sites; empty means any instance the owner can reach

Tokens are managed in the settings UI. `GET /tokens` lists your own; creating and revoking one takes a browser login.

A token can expire, be revoked and be limited, so it must not be able to make something that is none of those. The routes that change who can sign in or what they may do refuse every token through `require_browser_login` (`fastapi_permissions.py`); a new route of that kind takes the same dependency. The bug reporter takes it too: it posts with the GitHub account the owner connected in the browser. They are listed in [Authentication](../reference/authentication#api-tokens).
