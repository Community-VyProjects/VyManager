"""The suite asks no name server (conftest._no_name_lookup). No database required."""

import socket

import pytest


@pytest.mark.parametrize("host", ["router.example", b"router.example"])
def test_a_host_name_does_not_resolve(host):
    with pytest.raises(socket.gaierror, match="no name lookup in this test"):
        socket.getaddrinfo(host, 22)


@pytest.mark.parametrize("host", [None, "localhost", "127.0.0.1", "::1", "2130706433"])
def test_what_needs_no_name_server_stays_real(host):
    assert socket.getaddrinfo(host, 22, type=socket.SOCK_STREAM)


def test_an_address_parse_of_a_name_is_refused_by_the_real_call():
    with pytest.raises(socket.gaierror) as raised:
        socket.getaddrinfo("router.example", None, flags=socket.AI_NUMERICHOST)
    assert "no name lookup" not in str(raised.value)


def test_a_reverse_lookup_is_refused():
    """socket.getfqdn(), which an asyncssh server calls for its GSS default, falls back to the plain name."""
    with pytest.raises(socket.herror, match="no name lookup in this test"):
        socket.gethostbyaddr("shorthost")
    assert socket.getfqdn("shorthost") == "shorthost"
