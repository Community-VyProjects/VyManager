"""What an API token may not do: change who can sign in or what they may do.

A token limited to one instance, with an expiry date, could create a user, grant access or
restore a database, and so leave its holder more than it was given and for longer. Those
routes take a browser login. What the requests are answered is in
``adversarial/test_token_accounts.py``, which needs a database.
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
    ("POST", "/session/backup"): "reject_limited_token: a script may export, one limited to some instances not",
    ("POST", "/session/sites"): "sites and instances: a token's limits there are #2178",
    ("PUT", "/session/sites/{site_id}"): "#2178",
    ("DELETE", "/session/sites/{site_id}"): "#2178",
    ("POST", "/session/instances"): "#2178",
    ("PUT", "/session/instances/{instance_id}"): "#2178",
    ("DELETE", "/session/instances/{instance_id}"): "#2178",
    ("POST", "/session/instances/{instance_id}/api-certificate/reset"): "managed_instance applies the limits",
    ("POST", "/session/instances/{instance_id}/router-access"): "managed_instance applies the limits",
    ("POST", "/session/instances/{instance_id}/router-access/save"): "managed_instance applies the limits",
    ("DELETE", "/session/instances/{instance_id}/router-access"): "managed_instance applies the limits",
    ("POST", "/dashboard/layout"): "the look of the owner's dashboard",
    ("PUT", "/user/table-layouts/{key}"): "the look of the owner's tables",
    ("DELETE", "/user/table-layouts/{key}"): "the look of the owner's tables",
    ("POST", "/vyos/bug-report/preview"): "sends nothing",
    ("POST", "/vyos/bug-report/submit"): "the owner's GitHub connection: #2626",
    ("POST", "/vyos/bug-report/github/device/start"): "#2626",
    ("POST", "/vyos/bug-report/github/device/poll"): "#2626",
}


def _about_one_router(path):
    return path.startswith("/vyos/") and not path.startswith("/vyos/bug-report/")


BROWSER_ONLY = {
    key: route for key, route in ROUTES.items()
    if require_browser_login in [dependency.call for dependency in route.dependant.dependencies]
}


def _request(**state):
    return SimpleNamespace(state=SimpleNamespace(**state))


def test_every_write_outside_a_router_takes_a_browser_login_or_says_why_not():
    writes = {key for key in ROUTES if key[0] in UNSAFE_METHODS and not _about_one_router(key[1])}
    assert writes - set(BROWSER_ONLY) == set(NOT_BROWSER_ONLY)
    assert not set(BROWSER_ONLY) & set(NOT_BROWSER_ONLY)


def test_the_logins_of_the_owner_are_read_in_a_browser_only():
    """The answer holds the session token of each login. It is the only read that is refused."""
    assert {key for key in BROWSER_ONLY if key[0] == "GET"} == {("GET", "/session/auth-sessions")}


@pytest.mark.parametrize("key", sorted(BROWSER_ONLY), ids=" ".join)
def test_a_token_is_refused_before_a_connection_opens(key):
    """A connection would first ask a token of a member of several organizations to name one."""
    calls = [dependency.call for dependency in BROWSER_ONLY[key].dependant.dependencies]
    connections = [call for call in calls if getattr(call, "__module__", None) == org_scope.__name__]
    assert connections
    assert calls.index(require_browser_login) < min(calls.index(call) for call in connections)


@pytest.mark.parametrize("scopes", [[], ["read"]])
def test_the_refusal_says_where_it_can_be_done(scopes):
    with pytest.raises(HTTPException) as refused:
        require_browser_login(_request(auth_method="api_token", api_token_scopes=scopes))
    assert refused.value.status_code == 403
    assert refused.value.detail == "An API token cannot do this. Sign in to VyManager in a browser."


def test_a_browser_is_not_refused():
    require_browser_login(_request())
    reject_limited_token(_request(), "no")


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
        reject_limited_token(request, "too wide")
        return
    with pytest.raises(HTTPException) as refused:
        reject_limited_token(request, "too wide")
    assert (refused.value.status_code, refused.value.detail) == (403, "too wide")
