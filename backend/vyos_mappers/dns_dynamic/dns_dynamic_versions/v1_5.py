"""VyOS 1.5 DNS Dynamic mapper.

The leaves match 1.4. Two values differ: the ``protocol`` completion lists
``ddns.fm``, ``he.net``, ``inwx`` and ``porkbun`` and drops ``googledomains``
and ``woima``, and ``password`` takes up to 512 characters (128 on 1.4).
"""

from typing import List

from ..dns_dynamic import DNSDynamicMapper

# `name <tag> protocol` allowed: completion output on the 1.5 lab.
PROTOCOL_VALUES_V1_5 = [
    "1984",
    "changeip",
    "cloudflare",
    "ddns.fm",
    "digitalocean",
    "dinahosting",
    "dnsexit2",
    "dnsmadeeasy",
    "domeneshop",
    "dondominio",
    "dslreports1",
    "duckdns",
    "dyndns1",
    "dyndns2",
    "easydns",
    "enom",
    "freedns",
    "freemyip",
    "gandi",
    "godaddy",
    "he.net",
    "hetzner",
    "infomaniak",
    "inwx",
    "keysystems",
    "mythicdyn",
    "namecheap",
    "nfsn",
    "njalla",
    "noip",
    "nsupdate",
    "ovh",
    "porkbun",
    "regfishde",
    "sitelutions",
    "yandex",
    "zoneedit1",
]


class DNSDynamicMapperV1_5(DNSDynamicMapper):
    """VyOS 1.5 DNS Dynamic mapper: the 1.5 protocol list and password length."""

    def protocol_values(self) -> List[str]:
        return list(PROTOCOL_VALUES_V1_5)

    def password_max_length(self) -> int:
        return 512
