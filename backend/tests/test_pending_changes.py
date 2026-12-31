"""Listing the changes staged for a router and taking them out again (#1067)."""

import dataclasses
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

import candidate_state
import fastapi_permissions
from config_candidate import masking
from config_candidate.store import StagedOperation
from routers.config import pending
from tests import test_candidate_state as candidate_tests
from tests.test_candidate_state import as_actor, verified_row

# The same key, store and "no actor unless a test sets one" as the candidate tests.
_master_key, stored, _no_actor = candidate_tests._master_key, candidate_tests.stored, candidate_tests._no_actor

ALICE = {"id": "u-alice", "name": "Alice"}
BOB = {"id": "u-bob", "name": "Bob"}
CAROL = {"id": "u-carol", "name": "Carol"}  # in another organization


def operation(*path, op="set"):
    return StagedOperation(op=op, path=tuple(path), observed={"node": list(path[:-1]), "objects": [], "value": None})


def staged(user, *operations, org="org-1", row="inst-1", train="rolling", feature="system"):
    as_actor(user_id=user["id"], name=user["name"], org=org)
    return candidate_state.stage(row, operations or (operation("system", "host-name", "edge"),), train, feature)


@pytest.fixture
def client(monkeypatch, stored):
    """The real router; who asks comes from request headers, permissions are allowed unless told otherwise."""
    verified_row("inst-1")
    verified_row("inst-2", org="org-2")
    refused = set()
    admins = set()
    orgs = {"alice": "org-1", "bob": "org-1", "carol": "org-2"}

    async def read(request, feature):
        if "read" in refused:
            raise pending.HTTPException(status_code=403, detail="no read")

    async def write(request, feature):
        if "write" in refused:
            raise pending.HTTPException(status_code=403, detail="no write")

    async def is_admin(conn, user_id):
        assert user_id, "asked about a caller with no user id"
        return user_id in admins

    class Conn:
        async def __aenter__(self):
            return object()

        async def __aexit__(self, *_exc):
            return False

    monkeypatch.setattr(pending, "require_read_permission", read)
    monkeypatch.setattr(pending, "require_write_permission", write)
    monkeypatch.setattr(fastapi_permissions, "_is_admin", is_admin)
    monkeypatch.setattr(fastapi_permissions, "request_scoped_conn", lambda request: Conn())

    app = FastAPI()

    @app.middleware("http")
    async def session(request: Request, call_next):
        who = request.headers.get("x-test-user", "alice")
        if who != "nobody":
            user = {"alice": ALICE, "bob": BOB, "carol": CAROL}[who]
            request.state.user = user
            request.state.org = {"id": orgs[who]} if orgs[who] else None
            request.state.auth_method = "session"
            if request.headers.get("x-test-token") == "read-only":
                request.state.api_token_scopes = ["read"]
            request.state.instance = {
                "id": "inst-2" if who == "carol" else "inst-1", "host": candidate_tests.HOST, "api_key": "k",
                "vyos_version": request.headers.get("x-test-version", "2026.09.23-0027-rolling"),
            }
        return await call_next(request)

    app.include_router(pending.router)
    return SimpleNamespace(http=TestClient(app), refused=refused, admins=admins, orgs=orgs)


def listed(client, user="alice", **headers):
    answer = client.http.get("/vyos/config/pending", headers={"x-test-user": user, **headers})
    assert answer.status_code == 200, answer.text
    return answer.json()["changes"]


def pending_ids():
    return [change.id for change in candidate_state.pending("inst-1")]


# ---------------------------------------------------------------------------
# The list
# ---------------------------------------------------------------------------


def test_the_list_is_every_change_on_the_router_oldest_first_with_who_staged_it(client):
    first = staged(ALICE, operation("system", "host-name", "edge"), feature="system")
    second = staged(BOB, operation("service", "ntp", "server", "192.0.2.1", op="delete"), feature="ntp")

    changes = listed(client)

    assert [change["id"] for change in changes] == [first.id, second.id]
    assert changes[0] == {
        "id": first.id, "seq": 1, "feature": "system", "created_at": first.created_at.isoformat(),
        "author": {"name": "Alice", "mine": True, "other_organization": False},
        "operations": [{"op": "set", "path": ["system", "host-name", "edge"]}],
        "for_this_version": True,
        "can_remove": True,
    }
    assert changes[1]["author"] == {"name": "Bob", "mine": False, "other_organization": False}
    assert changes[1]["operations"] == [{"op": "delete", "path": ["service", "ntp", "server", "192.0.2.1"]}]


def test_with_nothing_staged_the_list_is_empty(client):
    assert listed(client) == []


def test_a_user_in_another_organization_is_not_named_either_way(client):
    staged(ALICE)
    staged(CAROL, org="org-2", row="inst-2")

    seen_by_alice = [change["author"] for change in listed(client, "alice")]
    seen_by_carol = [change["author"] for change in listed(client, "carol")]

    assert seen_by_alice == [
        {"name": "Alice", "mine": True, "other_organization": False},
        {"name": None, "mine": False, "other_organization": True},
    ]
    assert seen_by_carol == [
        {"name": None, "mine": False, "other_organization": True},
        {"name": "Carol", "mine": True, "other_organization": False},
    ]


def test_with_no_organization_on_either_side_nobody_is_named_but_oneself(client, monkeypatch):
    staged(ALICE, org=None)
    staged(BOB, org=None)
    monkeypatch.setitem(client.orgs, "alice", None)

    assert [change["author"] for change in listed(client)] == [
        {"name": "Alice", "mine": True, "other_organization": False},
        {"name": None, "mine": False, "other_organization": False},
    ]


@pytest.mark.parametrize("theirs, viewers", [(None, "org-1"), ("org-1", None)])
def test_an_organization_known_on_one_side_only_is_not_called_another_one(client, monkeypatch, theirs, viewers):
    staged(BOB, org=theirs)
    monkeypatch.setitem(client.orgs, "alice", viewers)

    assert listed(client)[0]["author"] == {"name": None, "mine": False, "other_organization": False}


def test_ones_own_change_staged_in_another_organization_is_still_ones_own(client):
    staged(ALICE, org="org-2", row="inst-2")

    assert listed(client)[0]["author"] == {"name": "Alice", "mine": True, "other_organization": False}


def test_a_change_staged_with_no_user_is_nobodys(client):
    candidate_state.stage("inst-1", (operation("system", "host-name", "edge"),), "rolling", "system")

    assert listed(client)[0]["author"] == {"name": None, "mine": False, "other_organization": False}


M = masking.MASK


@pytest.mark.parametrize(
    "path, shown",
    [
        # The value of a secret leaf, one case per kind of name.
        ("system login user ops authentication plaintext-password hunter2", "system login user ops authentication plaintext-password M"),
        ("system login user ops authentication encrypted-password $6$x", "system login user ops authentication encrypted-password M"),
        ("container registry r1 authentication password pw", "container registry r1 authentication password M"),
        ("interfaces bonding bond0 eapol passphrase pp", "interfaces bonding bond0 eapol passphrase M"),
        ("vpn ipsec authentication psk peer1 secret s3cret", "vpn ipsec authentication psk M M M"),
        ("vpn l2tp remote-access lns shared-secret s", "vpn l2tp remote-access lns shared-secret M"),
        ("vpn ipsec profile p1 authentication pre-shared-secret s", "vpn ipsec profile p1 authentication pre-shared-secret M"),
        ("interfaces wireguard wg0 peer p1 preshared-key PSK=", "interfaces wireguard wg0 peer p1 preshared-key M"),
        ("interfaces wireguard wg0 private-key AAAA=", "interfaces wireguard wg0 private-key M"),
        ("service https api keys id vym key abc", "service https api keys id vym key M"),
        ("interfaces macsec macsec0 security mka cak CAK", "interfaces macsec macsec0 security mka cak M"),
        ("service monitoring telegraf influxdb authentication token T", "service monitoring telegraf influxdb authentication token M"),
        ("service monitoring telegraf azure-data-explorer authentication client-secret S",
         "service monitoring telegraf azure-data-explorer authentication client-secret M"),
        ("firewall global-options geoip maxmind-license-key K", "firewall global-options geoip maxmind-license-key M"),
        ("service salt-minion master-key K", "service salt-minion master-key M"),
        ("protocols ospf area 0 virtual-link 1.1.1.1 authentication md5 key-id 1 md5-key k",
         "protocols ospf area 0 virtual-link 1.1.1.1 authentication md5 key-id 1 md5-key M"),
        ("vpn l2tp remote-access ppp-options ipv6-peer-interface-id-secret S",
         "vpn l2tp remote-access ppp-options ipv6-peer-interface-id-secret M"),
        # A leaf that is the secret only as a leaf; the node of the same name hides nothing.
        # (Other leaves called ``authentication`` hold a mode and are hidden with it.)
        ("protocols ospf area 0 authentication md5", "protocols ospf area 0 authentication M"),
        ("protocols nhrp tunnel tun0 authentication NHRPSECRET", "protocols nhrp tunnel tun0 authentication M"),
        ("system login user ops authentication public-keys k1 type ssh-rsa", "system login user ops authentication public-keys k1 type ssh-rsa"),
        # The secret as an object's name, and everything after it.
        ("service snmp community s3cret authorization ro", "service snmp community M M M"),
        ("service dhcp-server dynamic-dns-update tsig-key k1 secret S", "service dhcp-server dynamic-dns-update tsig-key M M M"),
        # The secret two levels down.
        ("protocols isis area-password md5 ISISPW", "protocols isis area-password M M"),
        ("protocols isis domain-password plaintext-password PW", "protocols isis domain-password M M"),
        ("protocols isis interface eth0 password md5 PW", "protocols isis interface eth0 password M M"),
        ("system login user ops authentication otp key OTPKEY", "system login user ops authentication otp M M"),
        ("pki key-pair kp1 private key PEM", "pki key-pair kp1 private M M"),
        # A container's variables: the value is often a password.
        ("container name db environment MYSQL_ROOT_PASSWORD value hunter2", "container name db environment M M M"),
        # Nothing to hide: the leaf named without a value, an object that is only called like a secret.
        ("system login user ops authentication plaintext-password", "system login user ops authentication plaintext-password"),
        ("system login user password full-name Pass Word", None),
        ("system login user key authentication public-keys secret type ssh-rsa", "system login user key authentication public-keys secret type ssh-rsa"),
        ("system host-name password", "system host-name password"),
    ],
)
def test_a_secret_in_a_staged_path_is_not_shown(client, path, shown):
    parts = tuple(path.split()) if shown is not None else ("system", "login", "user", "password", "full-name", "Pass Word")
    expected = [M if part == "M" else part for part in shown.split()] if shown is not None else list(parts)
    staged(ALICE, operation(*parts))

    assert listed(client)[0]["operations"][0]["path"] == expected


@pytest.mark.parametrize("train", ["rolling", "sagitta"])
def test_the_password_inside_a_url_is_hidden_wherever_the_url_stands(train):
    location = ["system", "config-management", "commit-archive", "location"]

    def shown(url):
        return masking.masked([*location, url], train)[-1]

    assert shown("sftp://admin:hunter2@backup.lab/cfg") == f"sftp://admin:{masking.MASK}@backup.lab/cfg"
    assert shown("https://u:p%40ss@[2001:db8::1]:8443/x?y=1") == f"https://u:{masking.MASK}@[2001:db8::1]:8443/x?y=1"
    assert shown("scp://:onlypass@host/") == f"scp://:{masking.MASK}@host/"
    # A password typed with an @ in it is hidden whole: it ends at the last @ before the path.
    assert shown("sftp://user:SEKpart1@SEKpart2@host/dir") == f"sftp://user:{masking.MASK}@host/dir"
    # ... and after a login with an @ in it (an email address).
    assert shown("ftp://john@example.com:secret@host/dir") == f"ftp://john@example.com:{masking.MASK}@host/dir"
    assert shown("sftp://a@b@c:p:w@h") == f"sftp://a@b@c:{masking.MASK}@h"
    assert shown("sftp://admin@host:22/x") == "sftp://admin@host:22/x"  # the colon is the port's
    assert shown("ftp://u:@h/") == f"ftp://u:{masking.MASK}@h/"  # an empty password is not told from a set one
    # A URL that is an object's name, before the value, in a path the tree knows.
    assert masking.masked(["system", "login", "user", "ftp://u:pw@h", "full-name", "x"], train) == [
        "system", "login", "user", f"ftp://u:{masking.MASK}@h", "full-name", "x",
    ]
    # Nothing to hide: no password, or a colon that is a port's.
    for plain in ("sftp://admin@backup.lab/cfg", "tftp://backup.lab:69/cfg", "host:22"):
        assert shown(plain) == plain
    # A colon and a later @ behind the //: it can be a login, and where a password would end is not certain.
    assert shown("http://host/a:b@c") == masking.MASK
    # ... also in a path no tree knows.
    assert masking.masked(["no", "such", "node", "ftp://u:pw@h/"], train)[-1] == f"ftp://u:{masking.MASK}@h/"


LOGIN = "admin:S3cret@backup.lab"


@pytest.mark.parametrize("train", ["rolling", "sagitta"])
@pytest.mark.parametrize("path", [
    "system config-management commit-archive location",
    "system proxy url",
    "system update-check url",
    "service ntp server",  # a tag node: the host is the object's name
    "service dns dynamic name d1 server",
    "interfaces sstpc sstpc0 server",
    "interfaces openvpn vtun0 remote-host",
    "container registry",
    "vrf name red protocols bgp neighbor",
    "protocols bfd peer",  # written with the node over it
    "interfaces openvpn vtun0 server client c1 ip",  # ... over an object's name
])
def test_a_login_without_a_scheme_is_hidden_where_the_value_is_a_url_or_a_host(path, train):
    def shown(value):
        return masking.masked([*path.split(), value], train)

    for typed in (LOGIN, "admin:S3cret@backup.lab/dir?x=1", ":S3cret@h", "john@example.com:S3cret@h", "admin:S3@cret@h",
                  "admin:S3 cr/et@h", " admin:S3cret@h", "admin：S3cret＠h", "admin:S3cret@", "admin:S3//cret@h", "admin:S3://cret@h", "a b://S3cret@h",
                  "sftp:/admin:S3cret@h", "1x://u@h", "x_y://u@h"):
        assert shown(typed) == [*path.split(), M], repr(typed)
    # No password in it: only a user, a port, an address.
    for plain in ("backup.lab", "admin@backup.lab", "admin@backup.lab:22", "backup.lab:22", "2001:db8::1",
                  "admin@[2001:db8::1]:22", "https://backup.lab:8443/x", "sftp://admin@backup.lab/cfg", "git+ssh://git@h:22/x", "a-b.c2://git@h",
                  " Sftp:\\\\admin@h"):
        assert shown(plain) == [*path.split(), plain], repr(plain)


@pytest.mark.parametrize("train", ["rolling", "sagitta"])
@pytest.mark.parametrize("path, value", [
    ("system login banner pre-login", "Contact: noc@isp.example"),
    ("interfaces ethernet eth0 description", "NOC:noc@isp.example"),
    ("container name web image", "registry.lab:5000/app:1.2@sha256:0123abcd"),
    # These share their name with a URL's or a host's leaf, and hold free text or a command.
    ("service snmp location", "Rack 4, contact: noc@isp.example"),
    ("interfaces wireguard wg0 peer", "site:bob@hq"),
    ("high-availability vrrp group g1 transition-script master", "/config/scripts/mail to:noc@isp.example"),
])
def test_other_text_with_a_colon_and_an_at_is_shown_as_typed(path, value, train):
    assert masking.masked([*path.split(), value], train) == [*path.split(), value]


@pytest.mark.parametrize("train", ["rolling", "no-such-train"])
def test_a_login_without_a_scheme_is_hidden_after_a_hosts_node_in_a_path_no_tree_knows(train):
    def shown(path):
        return masking.masked(path, train)

    assert shown(["no-such", "server", LOGIN, "description", "Contact: a@b"]) == ["no-such", "server", M, "description", "Contact: a@b"]
    assert shown(["no-such", "commit-archive", "location", LOGIN]) == ["no-such", "commit-archive", "location", M]
    # Only the value right after it, and only after the whole of a name that is written with the node over it.
    assert shown(["no-such", "location", "Contact: a@b"]) == ["no-such", "location", "Contact: a@b"]
    assert shown(["no-such", "bfd", "x", "y", "peer", "Contact: a@b"]) == ["no-such", "bfd", "x", "y", "peer", "Contact: a@b"]
    assert shown(["Contact: a@b"]) == ["Contact: a@b"]


def test_a_login_without_a_scheme_is_hidden_in_the_routers_config_too():
    config = {
        "commit-archive": {"location": [LOGIN, "sftp://admin@backup.lab/cfg"]},
        "commit-revisions": "100",
    }
    assert masking.masked_node(["system", "config-management"], config, "rolling") == {
        "commit-archive": {"location": [M, "sftp://admin@backup.lab/cfg"]},
        "commit-revisions": "100",
    }
    # ... and as an object's name, with all that is under it.
    servers = {"server": {LOGIN: {"nts": {}}, "0.pool.ntp.org": {"pool": {}}}}
    assert masking.masked_node(["service", "ntp"], servers, "rolling") == {"server": {M: M, "0.pool.ntp.org": {"pool": {}}}}


def test_no_generated_value_keeps_what_can_be_a_urls_password():
    import random
    import re
    import unicodedata
    from urllib.parse import urlsplit

    draw = random.Random(1067)
    starts = ["sftp://", "https://", "//", "", " sftp://", "\tscp://", "\x00ftp://", "sf\ttp://", "sftp:/\t/", "sftp:\n//", "x-y+z.1://", "1ftp://", "ｓftp:／／", "http:", " http:\\\\", "x:", "\x1fFTP:", "wss:"]
    alphabet = "ab:@/?#.%[]1 \t\n\r\x00\x1fé√＠：\\"
    masked_urls = hidden_whole = plain = 0
    for _ in range(40000):
        url = draw.choice(starts) + "".join(draw.choice(alphabet) for _ in range(draw.randint(0, 14)))
        shown = masking._without_password(url)
        try:
            password = urlsplit(url).password
        except ValueError:
            password = None
        if shown == url:
            # Shown as typed: the parser finds no password, and nothing after a // or after a scheme
            # in front can be a login with one, with a backslash read as a slash.
            folded = unicodedata.normalize("NFKC", url).replace("\t", "").replace("\r", "").replace("\n", "")
            folded = folded.replace("\\", "/").lstrip("".join(chr(code) for code in range(33)))
            assert password is None and "@" not in folded.partition("//")[2].partition(":")[2], repr(url)
            scheme = re.match(r"(https?|wss?|ftp):", folded, re.IGNORECASE)
            assert scheme is None or "@" not in folded[scheme.end():].partition(":")[2], repr(url)
            assert not re.match(r"[A-Za-z][A-Za-z0-9+.-]*:[^\s/?#]*:[^\s/?#]*@", folded), repr(url)
            plain += 1
        elif shown == masking.MASK:
            hidden_whole += 1
        else:
            # Masked in place: the parser finds the mask where the password was, and no @ is left behind it.
            rebuilt = urlsplit(shown)
            assert password is not None and rebuilt.password == masking.MASK, repr(url)
            assert "@" not in rebuilt.path + rebuilt.query + rebuilt.fragment, repr(url)
            assert not re.search(re.escape(masking.MASK) + r"@.*@", shown), repr(url)
            masked_urls += 1
    assert min(masked_urls, hidden_whole, plain) > 20, (masked_urls, hidden_whole, plain)


def test_no_generated_login_is_shown_where_the_value_is_a_url_or_a_host():
    import random

    draw = random.Random(1783)
    alphabet = "ab1:@/?#.[] \t\n\x00\\"
    tried = 0
    for _ in range(40000):
        user = "".join(draw.choice(alphabet) for _ in range(draw.randint(0, 5)))
        password = "".join(draw.choice(alphabet) for _ in range(draw.randint(0, 5))) + "SEKRET"
        login = f"{draw.choice(['', ' ', 'sftp:', 'sftp://', '//', 'http:'])}{user}{draw.choice(':：')}{password}{draw.choice('@＠')}h"
        shown = masking._without_password(login, url_or_host=True)
        if "SEKRET" in shown:
            # The one login that is not told from a URL without a password: the user reads as its scheme.
            typed = login.replace("\t", "").replace("\n", "").replace("\\", "/").replace("：", ":").replace("＠", "@")
            scheme, slashes, rest = typed.partition("://")
            assert slashes and scheme.strip(" \x00").replace(".", "").isalnum(), repr(login)
            assert ":" not in rest.rpartition("@")[0], repr(login)
        else:
            tried += 1
    assert tried > 35000, tried


def test_a_url_is_masked_whatever_stands_before_it_or_is_missing_from_it():
    for url in (" sftp://u:pw@h/", "\tsftp://u:pw@h/", "\x00sftp://u:pw@h/", "sf\ttp://u:pw@h/", "sftp:/\t/u:pw@h/",
                "sftp:\n//u:pw@h/", "//u:pw@h/", "ftp://john@example.com:pw@host/dir"):
        shown = masking._without_password(url)
        assert "pw" not in shown and masking.MASK in shown, repr(url)


@pytest.mark.parametrize("url", [
    # A password typed with a character that ends the host part for the parser: where it ends is not certain.
    "scp://backup:Pa#55w0rd@10.0.0.1/cfg", "sftp://u:p/ss@h/dir", "sftp://u:p?ss@h/dir", "sftp://u:a@b/c:d@e",
    "sftp://u:pw＠h/dir",  # a full-width @, which the parser folds into one
    "sftp://u:p@#w＠h", "sftp://u:p@/w＠h",  # ... and one behind what the parser takes for the host
    "sftp://u:pw@[bad/",  # refused by the parser
    # Not a login for the router's parser, but one for a browser's.
    "http:\\\\admin:S3cret@h/x", "http:admin:S3cret@h", " http:admin:S3cret@h", "ｈttp:admin:S3cret@h", "x:/\\u:pw@h",
    "\x01http:admin:S3cret@h", "HTTPS:admin:S3cret@h", "ws:admin:S3cret@h", "wss:admin:S3cret@h", "ftp:admin:S3cret@h",
    # A location typed without its slashes, after any scheme.
    "sftp:admin:S3cret@backup", "scp:admin:S3cret@backup/cfg", "x:a:b@c", "sftp:a:b@c", " Sftp:\tadmin:S3cret@h",
    "sftp:john@example.com:S3cret@backup", "scp:ops@corp.example:Pa55@10.0.0.1", "svn+ssh:u:pw@h", "a.b-c1:u:pw@h",
    "SFTP:admin:S3cret@backup", "sCP:u:pw@h",
    "ht\ttp:admin:S3cret@h", "/\t/u:pw@[bad/",  # a tab is skipped by every parser, wherever it stands
    "sftp://u:]@[::/",  # read by the parser, but not once the mask stands in it
])
def test_a_value_whose_password_cannot_be_placed_for_certain_is_hidden_whole(url):
    assert masking._without_password(url) == masking.MASK


def test_a_long_value_of_colons_is_looked_at_once_not_at_every_colon():
    import time

    value = "a:" + ":" * 40000
    began = time.monotonic()
    for url_or_host in (False, True):
        assert masking._without_password(value, url_or_host) == value
    assert masking._without_password("a" * 40000 + ":" * 40000, url_or_host=True) == "a" * 40000 + ":" * 40000
    assert masking._without_password(value + "@") == masking.MASK
    assert time.monotonic() - began < 2


def test_a_value_outside_a_url_or_host_node_that_is_no_plain_login_is_shown_as_typed():
    for plain in ("sftp://[bad/", "tftp://backup.lab:69/cfg", "sftp://admin@backup.lab/cfg", "a:b@c", "host:22",
                  "mail me @ noon", "10.0.0.0/8", "see // the note", "2001:db8::1", "http://host/a@b",
                  "user:pw@host", "at 10:30 mail a@b", "\\\\server\\share", "1:2:3@4", "http:admin@h",
                  "WARNING: Authorized access only. Contact: security@corp.example",
                  "Uplink: ISP-A circuit 42, NOC: noc@isp.example", "registry.lab:5000/app:1.2@sha256:0123abcd",
                  "localhost:5000/app:1.2@sha256:0123abcd", "nginx:1.25@sha256:0123abcd", "Contact:noc@isp.example",
                  "note: see a:b@c", "sftp:dir/a:b@c", "9p:a:b@c",
                  "x:a:b c@d", "x:a:b/c@d", "x:a:b?c@d", "x:a:b#c@d", "x:a?b:c@d", "x:a#b:c@d", "x:a b:c@d"):
        assert masking._without_password(plain) == plain


def test_a_path_only_the_other_release_knows_is_masked_by_that_releases_tree(client):
    # NHRP's secret leaf is ``cisco-authentication`` on 1.4 and ``authentication`` on 1.5.
    staged(ALICE, operation("protocols", "nhrp", "tunnel", "tun0", "cisco-authentication", "S"), train="sagitta")

    assert listed(client)[0]["operations"][0]["path"] == ["protocols", "nhrp", "tunnel", "tun0", "cisco-authentication", M]


def test_a_change_is_masked_by_the_tree_of_the_release_it_was_staged_for(client):
    # 1.5 knows this path and takes ``password`` for the domain's name; 1.4 does not know it.
    path = ("protocols", "openfabric", "domain", "password", "domain-password", "md5", "S")
    staged(ALICE, operation(*path), train="rolling")
    staged(ALICE, operation(*path), train="sagitta")

    by_its_own_tree, by_no_tree = [change["operations"][0]["path"] for change in listed(client)]

    assert by_its_own_tree == ["protocols", "openfabric", "domain", "password", "domain-password", M, M]
    assert by_no_tree == ["protocols", "openfabric", "domain", "password", M, M, M]


@pytest.mark.parametrize("train", ["rolling", "no-such-train"])
def test_a_path_no_tree_knows_is_hidden_after_anything_that_could_be_a_secret(client, train):
    staged(
        ALICE,
        operation("no-such", "node", "authentication", "x", "y"),
        operation("no-such", "password", "x"),
        operation("no-such", "node", "plain", "x"),
        train=train,
    )

    assert [shown["path"] for shown in listed(client)[0]["operations"]] == [
        ["no-such", "node", "authentication", M, M],
        ["no-such", "password", M],
        ["no-such", "node", "plain", "x"],
    ]


# Every node name in the two reference trees that could be a secret's is
# either hidden (masking.SECRET_NODES / SECRET_LEAVES) or listed here as
# harmless. A new VyOS node that looks like one fails this until it is sorted.
LOOKS_SECRET = r"key|pass|secret|token|psk|cak|auth|community|credential|license|otp|private|environment"
HARMLESS = {
    "advertise-passive-only", "auth", "auth-mode", "authoritative", "authoritative-domain", "authorization", "cake",
    "community-list", "credentials-ttl", "disable-password-authentication", "disable-rekey", "disable-send-community",
    "dynamic-author", "extcommunity", "extcommunity-list", "hostkey-algorithm", "ikev2-reauth",
    "key-exchange", "key-id", "key-name", "key-pair", "keyboard-layout", "keys",
    "large-community", "large-community-list", "local-block-keyword", "otp-length", "passive", "passive-interface",
    "password-protected", "pubkey-accepted-algorithm", "public-key", "public-keys", "rekey", "remove-private-as",
    "rpki-extcommunity", "rsa-key-size", "secret-length", "secret-type", "token-type",
}


def test_every_node_that_looks_like_a_secrets_is_hidden_or_known_to_be_harmless():
    import re

    from config_candidate import kinds

    unsorted, seen = set(), set()

    def walk(node, path):
        for name, child in node.items():
            if name == kinds.KINDS_KEY:
                continue
            is_leaf = child.get(kinds.KINDS_KEY, "N").startswith("L")
            if re.search(LOOKS_SECRET, name):
                seen.add(name)
                hidden = name in masking.SECRET_NODES or (is_leaf and name in masking.SECRET_LEAVES)
                harmless = name in HARMLESS or (not is_leaf and name in masking.SECRET_LEAVES)
                if hidden == harmless:
                    unsorted.add((" ".join(path + [name]), "leaf" if is_leaf else "node"))
            walk(child, path + [name])

    for train in (kinds.SAGITTA, kinds.ROLLING):
        walk(kinds.kinds_of(train), [])

    assert unsorted == set()
    # And neither list names a node the trees do not have.
    assert (masking.SECRET_NODES | masking.SECRET_LEAVES | HARMLESS) - seen == set()


# The same for the names whose value looks like a URL, a host, an address or a domain
# (masking.URL_OR_HOST_NODES). What is listed here holds something else: a number, a mode, a
# prefix, a MAC address, a key, a fingerprint, an object's name, free text or a command.
LOOKS_LIKE_A_HOST = (
    r"(^|-)(ur[il]|hosts?|hostname|fqdn|servers?|address|domains?|remote|registry|origin|portal|controller|issuer|peers?"
    r"|relay|neighbor|gateway|location|master|target|cache|collector|nbma|dns|dnssl|suffix|axfr|bootfile|query|ok|block"
    r"|hop|nexthop|router|ping|ips?|inet|giaddr|zone|alias|replacement|source|multicast|src|reject|allow-list)(-|$)"
)
HOSTS_UNDER = (["records"], ["ipv6-next-hop"], ["gateway"], ["neighbor-proxy"])  # every name under these
NOT_A_HOST = {
    "6rd-relay-prefix", "address-group", "address-mapping", "address-mask", "aggregate-address", "all-ping",
    "allowed-ips", "arp-cache-timeout", "block-category", "block-len", "block-time", "bootfile-size",
    "broadcast-ping", "cache-entries", "cache-size", "client-ip-pool", "default-jump-target", "device source",
    "domain-group", "dynamic-address-group", "ether source", "hop-count", "hop-limit", "host-uniq",
    "hostname-char-replacement", "hostname-char-set", "interface-cache", "ip-src-route", "ip-version",
    "ipv4-address-group", "ipv6-address-group", "ipv6-peer-interface-id", "ipv6-peer-interface-id-secret",
    "ipv6-source-validation", "ipv6-src-route", "jump-target", "last-member-query-count",
    "last-member-query-interval", "ldap-ip-search", "local-block-keyword", "mac-address", "mac-address-mask",
    "master-delay", "master-key", "master-refresh", "master-refresh-repeat", "master-repeat", "match origin",
    "max-dns-retry", "max-hop-count", "max-zone-size", "mem-cache-size", "name-server-lifetime",
    "neighbor-access-list", "neighbor-access-list6", "next-hop-interface", "offload-target", "openfabric domain",
    "peer-description", "peer-fingerprint", "peer-group", "peer-name", "peer-session-id", "peer-tunnel-id", "peers",
    "port source", "preferred-ip-protocol", "query-interval", "query-max-response-time", "query-type",
    "relay-agents-packets", "remote-as", "remote-group", "remote-id", "remote-key", "remote-port",
    "reply-block-mime", "router-id", "server-mode", "set origin", "shortcut-target", "site-to-site peer",
    "snmp location", "source-group", "source-identifier", "source-interface", "source-port", "source-validation",
    "source-vrf", "static peer", "stats-block-usecs", "summary-address", "telegraf source", "time-zone",
    "transition-script master", "tunnel-all-dns", "volume source", "wireguard peer",
}


def test_every_node_that_looks_like_a_hosts_is_listed_as_one_or_known_not_to_be():
    import re

    from config_candidate import kinds

    unsorted, seen = set(), set()

    def walk(node, path):
        for name, child in node.items():
            if name == kinds.KINDS_KEY:
                continue
            code = child.get(kinds.KINDS_KEY, "N")
            names = {name, " ".join([*path[-1:], name])}
            looks_like_one = re.search(LOOKS_LIKE_A_HOST, name) or path[-1:] in HOSTS_UNDER
            if looks_like_one and code in ("T", "L", "Lm"):  # the ones a value follows
                seen.update(names)
                if bool(names & masking.URL_OR_HOST_NODES) == bool(names & NOT_A_HOST):
                    unsorted.add(" ".join([*path, name]))
            walk(child, [*path, name])

    for train in (kinds.SAGITTA, kinds.ROLLING):
        walk(kinds.kinds_of(train), [])

    assert unsorted == set()
    # And neither list names a node the trees do not have.
    assert (masking.URL_OR_HOST_NODES | NOT_A_HOST) - seen == set()


def test_a_change_that_does_not_open_or_is_for_another_release_is_listed_as_such(client):
    change = staged(ALICE, train="sagitta")
    key = candidate_tests.ROUTER
    candidate_state._candidates[key] = [dataclasses.replace(change, operations=None)]

    (shown,) = listed(client)
    assert (shown["operations"], shown["for_this_version"]) == (None, False)
    assert listed(client, **{"x-test-version": "1.4.3"})[0]["for_this_version"] is True


def test_without_read_on_the_configuration_the_list_holds_ones_own_changes_only(client):
    mine, _bobs = staged(ALICE), staged(BOB)
    client.refused.add("read")

    assert [change["id"] for change in listed(client)] == [mine.id]
    assert [change["id"] for change in listed(client, "carol")] == []

    client.refused.clear()
    assert len(listed(client)) == 2


def test_the_list_needs_an_instance_and_passes_any_other_refusal_on(client, monkeypatch):
    assert client.http.get("/vyos/config/pending", headers={"x-test-user": "nobody"}).status_code == 400

    async def unauthenticated(request, feature):
        raise pending.HTTPException(status_code=401, detail="Not authenticated")

    monkeypatch.setattr(pending, "require_read_permission", unauthenticated)
    assert client.http.get("/vyos/config/pending").status_code == 401


def test_the_list_says_which_changes_the_caller_may_remove(client):
    staged(ALICE), staged(BOB)

    assert [change["can_remove"] for change in listed(client)] == [True, False]

    client.admins.add(ALICE["id"])
    assert [change["can_remove"] for change in listed(client)] == [True, True]

    client.refused.add("write")  # an administrator who may not write the configuration here
    assert [change["can_remove"] for change in listed(client)] == [True, False]


def test_a_read_only_token_is_told_it_can_remove_nothing(client):
    mine = staged(ALICE)
    token = {"x-test-token": "read-only"}

    assert [change["can_remove"] for change in listed(client, **token)] == [False]
    assert client.http.delete(f"/vyos/config/pending/{mine.id}", headers=token).status_code == 403


# ---------------------------------------------------------------------------
# Telling the rows on the router
# ---------------------------------------------------------------------------


@pytest.fixture
def told(monkeypatch):
    events = []
    monkeypatch.setattr(
        candidate_state.event_manager, "emit_to_instance", lambda instance_id, kind, data: events.append((instance_id, kind, data)),
    )
    return events


def test_every_row_on_the_router_is_told_when_a_change_is_staged_or_taken_out(client, told):
    change = staged(ALICE)
    everyone = [("inst-1", "pending_changes", None), ("inst-2", "pending_changes", None)]
    assert sorted(told) == everyone  # a signal to fetch, never the changes themselves

    del told[:]
    assert client.http.delete(f"/vyos/config/pending/{change.id}").status_code == 200
    assert sorted(told) == everyone


def test_nobody_is_told_when_nothing_was_taken_out(client, told):
    staged(ALICE)
    del told[:]

    assert candidate_state.remove_on(candidate_tests.ROUTER, ["no-such-id"]) == []
    assert client.http.post("/vyos/config/pending/discard", headers={"x-test-user": "bob"}).json()["removed"] == 0
    assert told == []


# ---------------------------------------------------------------------------
# Taking a change out
# ---------------------------------------------------------------------------


def test_a_user_removes_their_own_change(client):
    mine, bobs = staged(ALICE), staged(BOB)

    answer = client.http.delete(f"/vyos/config/pending/{mine.id}")

    assert (answer.status_code, answer.json()) == (200, {"success": True, "removed": 1})
    assert pending_ids() == [bobs.id]


def test_another_users_change_can_only_be_removed_by_an_administrator(client):
    bobs = staged(BOB)

    refused = client.http.delete(f"/vyos/config/pending/{bobs.id}")
    assert refused.status_code == 403 and "administrator" in refused.json()["detail"]
    assert pending_ids() == [bobs.id]

    client.admins.add("u-alice")
    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").json() == {"success": True, "removed": 1}
    assert pending_ids() == []


def test_a_change_with_no_user_is_not_the_callers_even_when_the_caller_has_no_user_id(client, monkeypatch):
    change = candidate_state.stage("inst-1", (operation("system", "host-name", "edge"),), "rolling", "system")
    assert change.author.user_id is None
    monkeypatch.setitem(ALICE, "id", None)

    assert client.http.delete(f"/vyos/config/pending/{change.id}").status_code == 403
    assert pending_ids() == [change.id]


def test_a_change_taken_out_while_the_caller_was_being_checked_is_a_404(client, monkeypatch):
    bobs = staged(BOB)

    async def is_admin(conn, user_id):
        candidate_state.remove_on(candidate_tests.ROUTER, [bobs.id])  # its author discards it meanwhile
        return True

    monkeypatch.setattr(fastapi_permissions, "_is_admin", is_admin)

    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").status_code == 404


def test_removing_a_change_that_is_not_pending_is_a_404(client):
    staged(ALICE)

    assert client.http.delete("/vyos/config/pending/no-such-id").status_code == 404
    assert len(pending_ids()) == 1


def test_a_change_on_another_router_cannot_be_removed_from_here(client):
    verified_row("inst-9", host="r9.lab")
    elsewhere = staged(ALICE, row="inst-9")

    assert client.http.delete(f"/vyos/config/pending/{elsewhere.id}").status_code == 404
    assert [change.id for change in candidate_state.pending("inst-9")] == [elsewhere.id]


def test_ones_own_change_is_removed_without_write_on_the_configuration(client):
    first, second, bobs = staged(ALICE), staged(ALICE), staged(BOB)
    client.refused.add("write")

    assert client.http.delete(f"/vyos/config/pending/{first.id}").json() == {"success": True, "removed": 1}
    assert client.http.post("/vyos/config/pending/discard", json={}).json() == {"success": True, "removed": 1}
    assert client.http.post("/vyos/config/pending/discard").json() == {"success": True, "removed": 0}
    assert pending_ids() == [bobs.id] and second.id not in pending_ids()


def test_anything_but_ones_own_needs_write_on_the_configuration(client):
    mine, bobs = staged(ALICE), staged(BOB)
    client.admins.add(ALICE["id"])
    client.refused.add("write")

    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").status_code == 403
    # An id that is not pending answers the same: nothing to learn from it.
    assert client.http.delete("/vyos/config/pending/no-such-id").status_code == 403
    assert client.http.post("/vyos/config/pending/discard", json={"scope": "all"}).status_code == 403
    assert pending_ids() == [mine.id, bobs.id]

    client.refused.clear()
    assert client.http.delete("/vyos/config/pending/no-such-id").status_code == 404


def test_a_read_only_token_removes_nothing_not_even_its_users_own(client):
    mine = staged(ALICE)
    token = {"x-test-token": "read-only"}

    assert client.http.delete(f"/vyos/config/pending/{mine.id}", headers=token).status_code == 403
    assert client.http.post("/vyos/config/pending/discard", json={}, headers=token).status_code == 403
    assert pending_ids() == [mine.id]


# ---------------------------------------------------------------------------
# Discarding
# ---------------------------------------------------------------------------


def test_discard_takes_out_the_callers_own_changes_and_leaves_the_rest(client):
    staged(ALICE)
    bobs = staged(BOB)
    staged(ALICE)

    answer = client.http.post("/vyos/config/pending/discard", json={})

    assert answer.json() == {"success": True, "removed": 2}
    assert pending_ids() == [bobs.id]


def test_discard_with_no_body_is_the_callers_own(client):
    staged(ALICE)
    bobs = staged(BOB)

    answer = client.http.post("/vyos/config/pending/discard")

    assert (answer.status_code, answer.json()) == (200, {"success": True, "removed": 1})
    assert pending_ids() == [bobs.id]


def test_discard_with_nothing_of_ones_own_removes_nothing_and_asks_nobody(client, monkeypatch):
    bobs = staged(BOB)
    monkeypatch.setattr(fastapi_permissions, "_is_admin", lambda *_args: pytest.fail("asked"))

    assert client.http.post("/vyos/config/pending/discard", json={"scope": "mine"}).json() == {"success": True, "removed": 0}
    assert pending_ids() == [bobs.id]


def test_discard_all_with_another_users_change_in_it_is_for_an_administrator(client):
    staged(ALICE)
    staged(BOB)

    refused = client.http.post("/vyos/config/pending/discard", json={"scope": "all"})
    assert refused.status_code == 403
    assert len(pending_ids()) == 2  # all or nothing: the caller's own stay as well

    client.admins.add("u-alice")
    assert client.http.post("/vyos/config/pending/discard", json={"scope": "all"}).json() == {"success": True, "removed": 2}
    assert pending_ids() == []


def test_discard_all_of_only_ones_own_changes_needs_no_administrator(client):
    staged(ALICE)
    staged(ALICE)

    assert client.http.post("/vyos/config/pending/discard", json={"scope": "all"}).json() == {"success": True, "removed": 2}


# ---------------------------------------------------------------------------
# Other users' changes taken out: written down, so their authors are told
# ---------------------------------------------------------------------------

@pytest.fixture
def noted(monkeypatch):
    entries = []
    monkeypatch.setattr(pending.config_commits, "record", lambda **entry: entries.append(entry))
    return entries


def test_removing_another_users_change_is_written_into_the_routers_history(client, noted):
    bobs = staged(BOB, operation("system", "login", "user", "bob", "authentication", "plaintext-password", "s3cret"), feature="system/login")
    client.admins.add("u-alice")

    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").status_code == 200

    assert noted == [{
        "device_key": candidate_state.router_of("inst-1"), "instance_id": "inst-1",
        "actor_id": "u-alice", "actor_name": "Alice", "actor_org_id": "org-1",
        "scope": "remove", "status": "removed",
        "changes": [{
            "id": bobs.id, "feature": "system/login", "train": "rolling",
            "author_id": "u-bob", "author_name": "Bob", "author_org_id": "org-1",
            "operations": [{"op": "set", "path": ["system", "login", "user", "bob", "authentication", "plaintext-password", masking.MASK]}],
        }],
    }]


def test_a_removal_notes_a_change_as_it_is_under_the_lock(client, noted, monkeypatch):
    # A later save of Bob's cut his change down after the route read it, before the removal took the lock.
    bobs = staged(BOB, operation("system", "host-name", "edge"), operation("system", "domain-name", "x"))
    router = candidate_state.router_of("inst-1")
    assert bobs is not None and bobs.operations is not None and router is not None
    cut = dataclasses.replace(bobs, operations=bobs.operations[1:])
    read_by_the_route = candidate_state.pending("inst-1")
    candidate_state._candidates[router] = [cut]
    monkeypatch.setattr(pending.candidate_state, "pending", lambda instance_id: read_by_the_route)
    client.admins.add("u-alice")

    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").status_code == 200

    (entry,) = noted
    assert entry["changes"][0]["operations"] == [{"op": "set", "path": ["system", "domain-name", "x"]}]


def test_what_a_user_takes_out_of_their_own_is_not_history(client, noted):
    mine, more = staged(ALICE), staged(ALICE)

    assert client.http.delete(f"/vyos/config/pending/{mine.id}").status_code == 200
    assert client.http.post("/vyos/config/pending/discard").json()["removed"] == 1
    assert pending_ids() == [] and more.id
    assert noted == []


def test_discarding_everything_notes_only_the_other_users_changes(client, noted):
    staged(ALICE)
    bobs, bobs_too = staged(BOB), staged(BOB)
    client.admins.add("u-alice")

    assert client.http.post("/vyos/config/pending/discard", json={"scope": "all"}).json()["removed"] == 3

    assert [(entry["scope"], [change["id"] for change in entry["changes"]]) for entry in noted] == [
        ("remove", [bobs.id, bobs_too.id]),
    ]


def test_a_refused_removal_and_one_that_found_nothing_left_are_not_history(client, noted, monkeypatch):
    bobs = staged(BOB)
    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").status_code == 403

    client.admins.add("u-alice")
    monkeypatch.setattr(candidate_state, "remove_on", lambda router, ids: [])  # a commit took it first
    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").status_code == 404
    assert noted == []


def test_of_several_asked_for_only_the_ones_really_taken_out_are_noted(client, noted, monkeypatch):
    first, second = staged(BOB), staged(BOB)
    client.admins.add("u-alice")
    remove_on = candidate_state.remove_on
    monkeypatch.setattr(candidate_state, "remove_on", lambda router, ids: remove_on(router, [second.id]))

    assert client.http.post("/vyos/config/pending/discard", json={"scope": "all"}).json()["removed"] == 1

    assert [[change["id"] for change in entry["changes"]] for entry in noted] == [[second.id]]
    assert pending_ids() == [first.id]


def test_a_removal_is_noted_for_the_router_it_was_made_on_though_the_row_loses_it_meanwhile(client, noted, monkeypatch):
    bobs = staged(BOB)
    client.admins.add("u-alice")
    router = candidate_state.router_of("inst-1")
    remove_on = candidate_state.remove_on

    def then_the_router_refuses_the_row(key, ids):
        removed = remove_on(key, ids)
        pending.device_keys.rejected("inst-1")  # as a 401 from the router does
        return removed

    monkeypatch.setattr(candidate_state, "remove_on", then_the_router_refuses_the_row)

    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").status_code == 200

    assert candidate_state.router_of("inst-1") is None
    assert [(entry["device_key"], [change["id"] for change in entry["changes"]]) for entry in noted] == [(router, [bobs.id])]


def test_nothing_is_removed_for_a_row_that_does_not_share_the_router(client, noted):
    bobs = staged(BOB)
    pending.device_keys.rejected("inst-1")  # it still names the router

    assert pending._remove_between_commits("inst-1", [bobs], None) == []

    assert candidate_state.pending_on(candidate_tests.ROUTER) == (bobs,)
    assert noted == []


def test_the_router_is_looked_up_once_for_a_removal(client, noted, monkeypatch):
    bobs = staged(BOB)
    client.admins.add("u-alice")
    router_of = candidate_state.router_of

    def then_the_router_refuses_the_row(instance_id):
        router = router_of(instance_id)
        pending.device_keys.rejected(instance_id)  # a second lookup would find no router
        return router

    monkeypatch.setattr(candidate_state, "router_of", then_the_router_refuses_the_row)

    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").json() == {"success": True, "removed": 1}

    assert len(noted) == 1 and candidate_state.pending_on(candidate_tests.ROUTER) == ()


def test_a_removal_is_noted_before_the_routers_write_lock_is_let_go(client, monkeypatch):
    bobs = staged(BOB)
    client.admins.add("u-alice")
    held = []
    monkeypatch.setattr(
        pending.config_commits, "record", lambda **entry: held.append(pending.device_keys.write_lock("inst-1")._is_owned()),
    )

    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").status_code == 200

    assert held == [True]  # so it comes before the entry of a commit that waits for the lock


def test_a_removal_is_shown_in_the_history_as_what_it_is(client, monkeypatch):
    import config_commits
    from datetime import datetime, timezone

    entry = config_commits.Entry(
        id="e1", device_key="r", instance_id="inst-1", actor_id="u-bob", actor_name="Bob", actor_org_id="org-1",
        scope=config_commits.REMOVE, status=config_commits.REMOVED, created_at=datetime(2026, 12, 3, tzinfo=timezone.utc),
        changes=[{"id": "c1", "feature": "system", "train": "rolling", "author_id": "u-alice", "author_name": "Alice",
                  "author_org_id": "org-1", "operations": [{"op": "set", "path": ["system", "host-name", "edge"]}]}],
    )

    async def recent(router, limit):
        return [entry]

    monkeypatch.setattr(pending.config_commits, "recent", recent)

    shown = client.http.get("/vyos/config/pending/history").json()["commits"]

    assert [(commit["scope"], commit["status"], commit["actor"]["name"], commit["confirmation"]) for commit in shown] == [
        ("remove", "removed", "Bob", None),
    ]
    assert shown[0]["changes"][0]["author"] == {"name": "Alice", "mine": True, "other_organization": False}


def test_an_unknown_scope_is_refused(client):
    staged(ALICE)

    assert client.http.post("/vyos/config/pending/discard", json={"scope": "theirs"}).status_code == 422
    assert len(pending_ids()) == 1


def test_a_removed_change_is_deleted_from_the_store(client, stored):
    mine, kept = staged(ALICE), staged(ALICE)

    assert client.http.delete(f"/vyos/config/pending/{mine.id}").json() == {"success": True, "removed": 1}
    stored.run(candidate_state.flush_and_detach_store())

    deletes = [args for statement, args in stored.pool.statements if statement == "DELETE"]
    assert deletes == [(mine.id,)] and kept.id not in deletes[0]
    assert stored.pool.deleted_on == [candidate_tests.ROUTER]


def test_the_routes_are_part_of_the_application():
    from app import app

    paths = app.openapi()["paths"]

    assert "get" in paths["/vyos/config/pending"]
    assert "delete" in paths["/vyos/config/pending/{change_id}"]
    assert "post" in paths["/vyos/config/pending/discard"]
    assert "get" in paths["/vyos/config/pending/diff"]
