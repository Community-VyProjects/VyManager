"""Sample VyOS trees for the system config parse tests.

``TREE_V1_5`` and ``TREE_V1_4`` hold every key ``vyos_mappers/system/config_parse.py``
reads, in the place that version keeps it. Each tree also carries the other
version's syslog, flow-accounting and conntrack-timeout keys, so a parse that
reads the wrong key for its version shows up in the result.
"""

from copy import deepcopy
from typing import Any, Dict

_RULE: Dict[str, Any] = {
    "description": "skip",
    "protocol": "tcp",
    "source": {"address": "192.0.2.0/24", "port": "1024"},
    "destination": {"address": "198.51.100.7", "port": "443"},
    "inbound-interface": "eth0",
}

_CUSTOM_RULES: Dict[str, Any] = {
    "ipv4": {
        "rule": {
            "20": {
                "source": {"address": "192.0.2.0/24"},
                "destination": {"address": "198.51.100.0/24"},
                "protocol": {
                    "tcp": {
                        "close": "10",
                        "close-wait": "60",
                        "established": "7200",
                        "fin-wait": "120",
                        "last-ack": "30",
                        "syn-recv": "61",
                        "syn-sent": "121",
                        "time-wait": "122",
                    }
                },
            },
            "5": {"protocol": {"udp": {"other": "30", "stream": "180"}}},
        }
    },
    "ipv6": {"rule": {"7": {}}},
}

# Keys both labs keep in the same place.
_SHARED_SYSTEM: Dict[str, Any] = {
    "host-name": "edge",
    "domain-name": "example.net",
    "domain-search": {"domain": ["a.example.net", "b.example.net"]},
    "name-server": ["192.0.2.53", "2001:db8::53"],
    "time-zone": "Europe/Amsterdam",
    "login": {
        "user": {
            "alice": {
                "full-name": "Alice Example",
                "authentication": {
                    "encrypted-password": "$6$abc",
                    "public-keys": {
                        "laptop": {"type": "ssh-ed25519", "key": "AAAA"},
                        "bare": {},
                    },
                },
            },
            "bob": {},
        },
        "timeout": "600",
        "max-login-session": "4",
        "banner": {"pre-login": "Authorized use only", "post-login": "Welcome"},
        "radius": {
            "server": {
                "192.0.2.20": {"port": "1812", "timeout": "5", "key": "secret"},
                "192.0.2.21": {},
            },
            "source-address": ["192.0.2.1"],
            "timeout": "9",
        },
        "tacacs": {
            "server": {"192.0.2.30": {"port": "49", "timeout": "4"}},
            "source-address": "192.0.2.1",
            "timeout": "8",
        },
    },
    "conntrack": {
        "modules": {"ftp": {}, "sip": {}},
        "table-size": "262144",
        "hash-size": "32768",
        "expect-table-size": "2048",
        "tcp": {"loose": "enable", "half-open-connections": "512", "max-retrans": "3"},
        "log": {
            "event": {"new": {"tcp": {}, "udp": {}}},
            "timestamp": {},
            "log-level": "info",
        },
        "ignore": {
            "ipv4": {"rule": {"10": deepcopy(_RULE), "2": {}}},
            "ipv6": {"rule": {"3": {"protocol": "udp"}}},
        },
    },
    "ip": {
        "arp": {"table-size": "4096"},
        "disable-forwarding": {},
        "multipath": {"ignore-unreachable-nexthops": {}, "layer4-hashing": {}},
        "nht": {"no-resolve-via-default": {}},
    },
    "ipv6": {
        "disable-forwarding": {},
        "multipath": {"layer4-hashing": {}},
        "nht": {"no-resolve-via-default": {}},
        "strict-dad": {},
        "neighbor": {"table-size": "8192"},
    },
    "config-management": {
        "commit-revisions": "20",
        "commit-archive": {"location": ["scp://backup.example/cfg", "sftp://b/cfg/"]},
    },
    "static-host-mapping": {
        "host-name": {
            "gw.example.net": {"inet": ["192.0.2.1", "2001:db8::1"], "alias": ["gw"]},
            "one.example.net": {"inet": "192.0.2.2", "alias": "one"},
            "bare.example.net": {},
        }
    },
    "console": {"device": {"ttyS0": {"speed": "115200", "powersave": {}}, "ttyS1": {}}},
    "sysctl": {
        "parameter": {
            "net.ipv4.tcp_syncookies": {"value": "1"},
            "net.core.somaxconn": {},
        }
    },
    "lcd": {"device": "ttyS1", "address": "0x27", "model": "cfa-533"},
    "logs": {
        "logrotate": {
            "atop": {"max-size": "10", "rotate": "5"},
            "messages": {"max-size": "20", "rotate": "7"},
        }
    },
    "proxy": {
        "url": "http://proxy.example.net",
        "port": "3128",
        "username": "proxyuser",
        "password": "proxypass",
        "no-proxy": ["localhost", "example.net"],
    },
    "task-scheduler": {
        "task": {
            "backup": {
                "crontab-spec": "0 2 * * *",
                "executable": {"path": "/config/scripts/backup.sh", "arguments": "--full"},
            },
            "poll": {"interval": "5m", "executable": {"path": "/config/scripts/poll.sh"}},
        }
    },
    "update-check": {"url": "https://example.net/version.json", "auto-install-packages": {}},
    "acceleration": {"qat": {"dev": ["qat0", "qat1"]}},
}

_SYSLOG_V1_5: Dict[str, Any] = {
    "local": {"facility": {"all": {"level": "info"}, "kern": {}}},
    "preserve-fqdn": {},
    "marker": {"interval": "1200", "disable": {}},
    "remote": {
        "192.0.2.10": {
            "facility": {"auth": {"level": "err"}},
            "port": "6514",
            "protocol": "tcp",
            "format": {"include-timezone": {}, "octet-counted": {}},
        },
        "192.0.2.12": {},
    },
    "console": {"facility": {"daemon": {"level": "warning"}}},
}

_SYSLOG_V1_4: Dict[str, Any] = {
    "global": {
        "facility": {"kern": {"level": "warning"}, "local7": {"level": "debug"}},
        "preserve-fqdn": {},
        "marker": {"interval": "60"},
    },
    "host": {
        "192.0.2.11": {
            "facility": {"daemon": {"level": "notice"}},
            "port": "514",
            "protocol": "udp",
        }
    },
    "file": {"router.log": {"facility": {"all": {"level": "notice"}}}, "empty.log": {}},
    "user": {"alice": {"facility": {"auth": {"level": "alert"}}}, "bob": {}},
}

_FLOW_V1_5: Dict[str, Any] = {
    "netflow": {
        "interface": ["eth1", "eth2"],
        "engine-id": "100",
        "max-flows": "50000",
        "sampling-rate": "128",
        "version": "9",
        "server": {
            "192.0.2.40": {"port": "2055", "source-address": "192.0.2.1"},
            "192.0.2.41": {},
        },
    }
}

_FLOW_V1_4: Dict[str, Any] = {
    "interface": ["eth0"],
    "netflow": {
        "engine-id": "7",
        "max-flows": "1000",
        "sampling-rate": "64",
        "source-address": "192.0.2.1",
        "version": "10",
        "server": {"192.0.2.42": {"port": "2056"}},
        "timeout": {
            "expiry-interval": "60",
            "flow-generic": "3600",
            "icmp": "300",
            "max-active-life": "604800",
            "tcp-fin": "301",
            "tcp-generic": "3601",
            "udp": "302",
        },
    },
    "sflow": {
        "agent-address": "10.0.0.2",
        "sampling-rate": "512",
        "server": {"192.0.2.9": {"port": "6343"}, "192.0.2.8": {}},
    },
}

_CONNTRACK_TIMEOUT_V1_4: Dict[str, Any] = {
    "icmp": "30",
    "other": "600",
    "tcp": {
        "close": "10",
        "close-wait": "60",
        "established": "7440",
        "fin-wait": "120",
        "last-ack": "30",
        "syn-recv": "60",
        "syn-sent": "121",
        "time-wait": "122",
    },
    "udp": {"other": "31", "stream": "181"},
}

_SFLOW: Dict[str, Any] = {
    "agent-address": "10.0.0.1",
    "sampling-rate": "64",
    "server": {"192.0.2.8": {"port": "6343", "source-address": "192.0.2.1"}, "192.0.2.7": {}},
}


def _tree(version_keys: Dict[str, Any]) -> Dict[str, Any]:
    system = deepcopy(_SHARED_SYSTEM)
    for key, value in version_keys.items():
        if isinstance(value, dict) and isinstance(system.get(key), dict):
            system[key] = {**system[key], **deepcopy(value)}
        else:
            system[key] = deepcopy(value)
    # The parse reads sflow at the top of the tree.
    return {"sflow": deepcopy(_SFLOW), "system": system}


# A 1.5 device: its own keys first, then the keys only 1.4 has.
TREE_V1_5: Dict[str, Any] = _tree(
    {
        "syslog": {**_SYSLOG_V1_5, **{k: v for k, v in _SYSLOG_V1_4.items() if k in ("global", "host")}},
        "flow-accounting": {**_FLOW_V1_4, **_FLOW_V1_5, "netflow": {**_FLOW_V1_4["netflow"], **_FLOW_V1_5["netflow"]}},
        "conntrack": {"timeout": {**_CONNTRACK_TIMEOUT_V1_4, "custom": _CUSTOM_RULES}},
        "login": {"operator-group": {"noc": {"command-policy": {"allow": ["show *"]}}, "audit": {}}},
        "option": {
            "performance": ["network-latency", "power-save"],
            "keyboard-layout": "us",
            "time-format": "24-hour",
            "ctrl-alt-delete": "ignore",
            "startup-beep": {},
            "disable-usb-autosuspend": {},
            "reboot-on-panic": {},
            "root-partition-auto-resize": {},
            "reboot-on-upgrade-failure": "10",
            "resource-limits": {"max-map-count": "262144", "shmmax": "8589934592"},
            "kernel": {
                "disable-hpet": {},
                "disable-mce": {},
                "disable-softlockup": {},
                "cpu": {
                    "disable-nmi-watchdog": {},
                    "isolate-cpus": "2-3",
                    "nohz-full": "2-3",
                    "rcu-no-cbs": "2-3",
                },
                "memory": {
                    "default-hugepage-size": "2M",
                    "disable-numa-balancing": {},
                    # The lab leaf is a tag node (``hugepage-size 2M hugepage-count N``);
                    # the parse and the response model take a plain string.
                    "hugepage-size": "2M",
                },
            },
            "http-client": {"source-address": "192.0.2.1", "source-interface": "eth0"},
            "ssh-client": {"source-address": "192.0.2.1", "source-interface": "eth0"},
        },
        "watchdog": {"timeout": "30", "reboot-timeout": "120", "module": "softdog"},
        "wireless": {"country-code": "nl"},
        "frr": {
            "profile": "datacenter",
            "bmp": {"target": {"collector": {"address": "192.0.2.50", "port": "5000"}, "bare": {}}},
        },
    }
)

# A 1.4 device: its own keys first, then the keys only 1.5 has.
TREE_V1_4: Dict[str, Any] = _tree(
    {
        "syslog": {**_SYSLOG_V1_4, **_SYSLOG_V1_5},
        "flow-accounting": {**_FLOW_V1_4, "netflow": {**_FLOW_V1_5["netflow"], **_FLOW_V1_4["netflow"]}},
        "conntrack": {"timeout": {**_CONNTRACK_TIMEOUT_V1_4, "custom": _CUSTOM_RULES}},
        "option": {
            "performance": "throughput",
            "keyboard-layout": "de",
            "time-format": "12-hour",
            "ctrl-alt-delete": "reboot",
            "kernel": {"disable-mitigations": {}, "quiet": {}},
            "http-client": {"source-address": "192.0.2.1"},
            "ssh-client": {"source-interface": "eth0"},
        },
        "frr": {"bmp": {}},
    }
)

# A device with nothing under ``system`` at all.
TREE_UNCONFIGURED: Dict[str, Any] = {}
