"""What an API token may not do: change who can sign in or what they may do.

A token limited to one instance, with an expiry date, could create a user, grant access or
restore a database, and so leave its holder more than it was given and for longer. Those
routes take a browser login, as does the bug reporter, which posts with the GitHub account the
owner connected in the browser. A token limited to some sites or instances is also refused where a
route covers the whole deployment or changes a site or an instance. What the requests are
answered is in ``adversarial/test_token_accounts.py``, which needs a database.
"""

from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import org_scope
from fastapi_permissions import reject_limited_token, require_browser_login
from middleware.session import token_allows_instance, token_is_limited
from tests.backend_routes import UNSAFE_METHODS, backend_routes

ROUTES = backend_routes()

# The writes that are not about one router, and that a token may call or that refuse it another
# way. A new one is given ``require_browser_login`` or a reason here.
NOT_BROWSER_ONLY = {
    ("POST", "/internal/sso-reconcile"): "the frontend's, with a shared secret",
    ("POST", "/session/connect"): "reject_api_token: the browser's connection",
    ("POST", "/session/connect-local"): "reject_api_token: the browser's connection",
    ("POST", "/session/disconnect"): "reject_api_token: the browser's connection",
    ("POST", "/session/backup"): "reject_limited_token: a token without limits may",
    ("POST", "/session/sites"): "reject_limited_token: a token without limits may",
    ("PUT", "/session/sites/{site_id}"): "reject_limited_token: a token without limits may",
    ("DELETE", "/session/sites/{site_id}"): "reject_limited_token: a token without limits may",
    ("POST", "/session/instances"): "reject_limited_token: a token without limits may",
    ("PUT", "/session/instances/{instance_id}"): "reject_limited_token: a token without limits may",
    ("DELETE", "/session/instances/{instance_id}"): "reject_limited_token: a token without limits may",
    ("POST", "/session/instances/{instance_id}/api-certificate/reset"): "managed_instance applies the limits",
    ("POST", "/session/instances/{instance_id}/router-access"): "managed_instance applies the limits",
    ("POST", "/session/instances/{instance_id}/router-access/save"): "managed_instance applies the limits",
    ("DELETE", "/session/instances/{instance_id}/router-access"): "managed_instance applies the limits",
    ("POST", "/vyos/monitoring/instances/{instance_id}/ssh-key/generate"): "managed_instance applies the limits",
    ("POST", "/vyos/monitoring/instances/{instance_id}/ssh-key/mark-configured"): "managed_instance applies the limits",
    ("DELETE", "/vyos/monitoring/instances/{instance_id}/ssh-key"): "managed_instance applies the limits",
    ("POST", "/vyos/monitoring/instances/{instance_id}/ssh-host-key/reset"): "managed_instance applies the limits",
    ("POST", "/dashboard/layout"): "the look of the owner's dashboard",
    ("PUT", "/user/table-layouts/{key}"): "the look of the owner's tables",
    ("DELETE", "/user/table-layouts/{key}"): "the look of the owner's tables",
}

# The reads that are not about one router and that a limited token may call. A new one is given
# ``reject_limited_token`` or a reason here.
READ_BY_A_LIMITED_TOKEN = {
    ("GET", "/"): "public",
    ("GET", "/session/onboarding-status"): "public",
    ("GET", "/oauth-config/public"): "public",
    ("GET", "/session/current"): "none for a token",
    ("GET", "/session/sites"): "filtered",
    ("GET", "/session/sites/{site_id}/instances"): "filtered",
    ("GET", "/session/organizations"): "filtered",
    ("GET", "/session/instances/{instance_id}/api-certificate"): "managed_instance applies the limits",
    ("GET", "/session/instances/{instance_id}/router-access"): "managed_instance applies the limits",
    ("GET", "/session/instances/{instance_id}/router-access/wan"): "managed_instance applies the limits",
    ("GET", "/user-management/my-permissions"): "on the instance the request names",
    ("GET", "/dashboard/layout"): "the look of the owner's dashboard",
    ("GET", "/user/table-layouts"): "the look of the owner's tables",
    ("GET", "/vyos/monitoring/instances/{instance_id}/ssh-key/status"): "managed_instance applies the limits",
    ("GET", "/vyos/operations"): "what the backend can do, the same for everyone",
    ("GET", "/vyos/operations/{feature:path}"): "what the backend can do, the same for everyone",
    ("GET", "/vyos/sites/{site_id}/updates"): "filtered",
    ("GET", "/vyos/version/check"): "public",
}


def _about_one_router(path):
    """Whether the route acts on the router the request names, which the session middleware holds to the limits."""
    return path.startswith("/vyos/") and not path.startswith((
        "/vyos/bug-report/", "/vyos/monitoring/instances/", "/vyos/operations", "/vyos/sites/", "/vyos/version/",
    ))


def _guarded_by(guard):
    return {
        key: route for key, route in ROUTES.items()
        if guard in [dependency.call for dependency in route.dependant.dependencies]
    }


BROWSER_ONLY = _guarded_by(require_browser_login)
NOT_LIMITED = _guarded_by(reject_limited_token)


def _request(**state):
    return SimpleNamespace(state=SimpleNamespace(**state))


def test_every_write_outside_a_router_takes_a_browser_login_or_says_why_not():
    writes = {key for key in ROUTES if key[0] in UNSAFE_METHODS and not _about_one_router(key[1])}
    assert writes - set(BROWSER_ONLY) == set(NOT_BROWSER_ONLY)
    assert not set(BROWSER_ONLY) & set(NOT_BROWSER_ONLY)


def test_the_reads_refused_to_every_token():
    """The owner's logins, answered with the session token of each, their GitHub connection, and a page's stream."""
    assert {key for key in BROWSER_ONLY if key[0] == "GET"} == {
        ("GET", "/session/auth-sessions"), ("GET", "/vyos/bug-report/status"),
        ("GET", "/vyos/sites/{site_id}/overview/stream")}


def test_every_read_outside_a_router_is_refused_to_a_limited_token_or_says_why_not():
    reads = {key for key in ROUTES if key[0] == "GET" and not _about_one_router(key[1])}
    assert reads - set(BROWSER_ONLY) - set(NOT_LIMITED) == set(READ_BY_A_LIMITED_TOKEN)
    assert not set(NOT_LIMITED) & set(READ_BY_A_LIMITED_TOKEN)


def test_the_writes_said_to_refuse_a_limited_token_do():
    said = {key for key, reason in NOT_BROWSER_ONLY.items() if reason.startswith("reject_limited_token")}
    assert said == {key for key in NOT_LIMITED if key[0] in UNSAFE_METHODS}


@pytest.mark.parametrize("key, guard", [
    *((key, require_browser_login) for key in sorted(BROWSER_ONLY)),
    *((key, reject_limited_token) for key in sorted(NOT_LIMITED)),
], ids=lambda value: " ".join(value) if isinstance(value, tuple) else value.__name__)
def test_a_token_is_refused_before_a_connection_opens(key, guard):
    """A connection would first ask a token of a member of several organizations to name one."""
    calls = [dependency.call for dependency in ROUTES[key].dependant.dependencies]
    connections = [call for call in calls if getattr(call, "__module__", None) == org_scope.__name__]
    # The stream opens its connections itself, once its guards have passed.
    assert connections or key[1].startswith("/vyos/bug-report/") or key[1].endswith("/overview/stream")
    assert all(calls.index(guard) < calls.index(call) for call in connections)


@pytest.mark.parametrize("scopes", [[], ["read"]])
def test_the_refusal_says_where_it_can_be_done(scopes):
    with pytest.raises(HTTPException) as refused:
        require_browser_login(_request(auth_method="api_token", api_token_scopes=scopes))
    assert refused.value.status_code == 403
    assert refused.value.detail == "An API token cannot do this. Sign in to VyManager in a browser."


def test_a_browser_is_not_refused():
    require_browser_login(_request())
    reject_limited_token(_request())


@pytest.mark.parametrize("instances, sites, limited", [
    ([], [], False),
    (["inst-1"], [], True),
    ([], ["site-1"], True),
    (["inst-1"], ["site-1"], True),
])
def test_a_token_is_limited_by_instances_or_by_sites(instances, sites, limited):
    request = _request(
        auth_method="api_token", api_token_allowed_instance_ids=instances, api_token_allowed_site_ids=sites)
    assert token_is_limited(request) is limited
    assert token_allows_instance(request, "inst-2", "site-2") is not limited
    if not limited:
        reject_limited_token(request)
        return
    with pytest.raises(HTTPException) as refused:
        reject_limited_token(request)
    assert (refused.value.status_code, refused.value.detail) == (
        403, "This API token is limited to some instances or sites and cannot do this.")
