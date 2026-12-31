---
id: errors
title: Errors
sidebar_position: 2
---

# Errors

## HTTP errors

Errors raised by the API use FastAPI's standard envelope:

```json
{ "detail": "Insufficient permissions. Write access to Firewall required." }
```

`detail` is usually a string. A few endpoints return a structured detail, for example when no instance is connected (an API token client is told to name the instance in the `X-VyOS-Instance-Id` header instead: it cannot connect):

```json
{
  "detail": {
    "error": "No active instance",
    "message": "Please connect to an instance first.",
    "redirect": "/sites"
  }
}
```

Common status codes:

| Status | Meaning |
|---|---|
| 400 | No active instance, inactive instance, or invalid input |
| 401 | Missing/invalid session cookie or API token, or a bug report without a valid GitHub connection |
| 403 | Authenticated but not permitted: RBAC denial, read-only token on a write, any API token on a change to accounts or access or on the bug reporter, a token limited to sites or instances on a change to a site or an instance or on a read of the whole deployment, sign-up after onboarding |
| 404 | Resource not found; also used for "no active instance" by permission checks and by routes that do not use the router's API (stored page data, commands over SSH) |
| 409 | A commit-confirm is pending on the router (any commit, including from another instance row on the same router), or confirming with none pending; a name that is already taken (an organization, a site, an instance within its site) |
| 429 | Login rate limit (10 attempts per minute per IP, enforced by the frontend), or the limit on bug reports (5 per user and 50 in total per hour) |
| 502 | A read or an operational command failed on the router, or GitHub failed or did not answer (bug reports) |
| 503 | Database unavailable, the router could not be reached, or bug reporting is not configured on this server |
| 504 | The router did not answer within the instance's timeout (at least 60 seconds for a commit with a rollback timer) |

## Router errors inside 200 responses

Feature `/batch` endpoints and similar write operations return HTTP 200 with a success flag when the request itself was well-formed but VyOS rejected the commit:

```json
{ "success": false, "error": "Configuration path: [interfaces ethernet eth9] is not valid" }
```

Always check `success`, not just the HTTP status. On success, `data` (when present) carries any output from the router.
