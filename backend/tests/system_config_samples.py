"""Sample VyOS trees for the system config parse tests.

``TREE_V1_5`` and ``TREE_V1_4`` hold every leaf ``vyos_mappers/system/config_parse.py``
reads, in the place and shape that version's lab template keeps it (a flag is a
bare ``{}``, a multi leaf a list or a single string, a tag node a dict of
entries). Each tree also carries the other version's syslog, flow-accounting and
conntrack-timeout keys, so a parse that reads the wrong key for its version
shows up in the result.
"""

from copy import deepcopy
from typing import Any, Dict

_MATCH: Dict[str, Any] = {
    "description": "skip",
    "source": {"address": "192.0.2.0/24", "port": "1024"},
    "destination": {"address": "198.51.100.7", "port": "443"},
    "inbound-interface": "eth0",
}

_CUSTOM_RULES: Dict[str, Any] = {
    "ipv4": {
        "rule": {
            "20": {
                **deepcopy(_MATCH),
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
                    },
                    "udp": {"replied": "30", "unreplied": "180"},
                },
            },
            "5": {"protocol": {"udp": {"unreplied": "40"}}},
        }
    },
    "ipv6": {"rule": {"7": {}}},
}

# Keys both labs keep in the same place.
_SHARED_SYSTEM: Dict[str, Any] = {
    "host-name": "edge",
    "domain-name": "example.net",
    "domain-search": ["a.example.net", "b.example.net"],
    "name-server": ["192.0.2.53", "2001:db8::53"],
    "time-zone": "Europe/Amsterdam",
    "login": {
        "user": {
            "alice": {
                "full-name": "Alice Example",
                "authentication": {
                    "encrypted-password": "$6$abc",
                    "plaintext-password": "",
                    "public-keys": {
                        "laptop": {"type": "ssh-ed25519", "key": "AAAA", "options": "no-pty,from=&quot;192.0.2.0/24&quot;"},
                        "bare": {},
                    },
                    "otp": {
                        "key": "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
                        "rate-limit": "5",
                        "rate-time": "60",
                        "window-size": "4",
                    },
                },
                "home-directory": "/home/noc",
                "disable": {},
            },
            "bob": {"authentication": {"otp": {}}},
        },
        "timeout": "600",
        "max-login-session": "4",
        "banner": {"pre-login": "Authorized use only", "post-login": "Welcome"},
        "radius": {
            "server": {
                "192.0.2.20": {"port": "1812", "priority": "2", "timeout": "5", "key": "secret", "disable": {}},
                "192.0.2.21": {"key": "secret2"},
            },
            "security-mode": "mandatory",
            "source-address": ["192.0.2.1", "2001:db8::1"],
            "vrf": "MGMT",
        },
        "tacacs": {
            "server": {"192.0.2.30": {"port": "49", "key": "secret", "disable": {}}, "192.0.2.31": {"key": "k"}},
            "security-mode": "optional",
            "source-address": "192.0.2.1",
            "timeout": "8",
            "vrf": "MGMT",
        },
    },
    "conntrack": {
        "modules": {"ftp": {}, "sip": {}},
        "table-size": "262144",
        "hash-size": "32768",
        "expect-table-size": "2048",
        "flow-accounting": {},
        "tcp": {"loose": "enable", "half-open-connections": "512", "max-retrans": "3"},
        "log": {
            "event": {"new": {"tcp": {}, "udp": {}}, "destroy": {"icmp": {}}},
            "timestamp": {},
            "log-level": "info",
            "queue-size": "1000",
        },
        "ignore": {
            "ipv4": {"rule": {"10": {**deepcopy(_MATCH), "protocol": "tcp"}, "2": {}}},
            "ipv6": {
                "rule": {
                    "3": {
                        "protocol": "tcp",
                        "source": {"group": {"address-group": "LAN6", "mac-group": "PHONES"}},
                        "destination": {"group": {"network-group": "!DMZ6"}},
                        "tcp": {"flags": {"syn": {}, "not": {"ack": {}, "rst": {}}}},
                    }
                }
            },
        },
    },
    "ip": {
        "arp": {"table-size": "4096"},
        "disable-forwarding": {},
        "import-table": {"100": {"distance": "20"}, "200": {}},
        "multipath": {"ignore-unreachable-nexthops": {}, "layer4-hashing": {}},
        "nht": {"no-resolve-via-default": {}},
        "tcp": {"mss": {"base": "1024", "floor": "536", "probing": "force"}},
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
        "commit-archive": {"location": ["scp://backup.example/cfg", "sftp://b/cfg/", "sftp://backup:s3cret@192.0.2.9/cfg"]},
    },
    "static-host-mapping": {
        "host-name": {
            "gw.example.net": {"inet": ["192.0.2.1", "2001:db8::1"], "alias": ["gw"]},
            "one.example.net": {"inet": "192.0.2.2", "alias": "one"},
            "bare.example.net": {},
        }
    },
    "console": {"device": {"ttyS0": {"speed": "115200"}, "ttyS1": {}}, "powersave": {}},
    "sysctl": {
        "parameter": {
            "net.ipv4.tcp_syncookies": {"value": "1"},
            "net.core.somaxconn": {},
        }
    },
    "lcd": {"device": "ttyS1", "model": "cfa-533"},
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
    },
    "frr": {"bmp": {}, "descriptors": "4096", "irdp": {}, "snmp": {"bgpd": {}, "zebra": {}}},
    "sflow": {
        "agent-address": "10.0.0.1",
        "agent-interface": "eth0",
        "drop-monitor-limit": "50",
        "interface": ["eth0", "eth1"],
        "polling": "30",
        "sampling-rate": "64",
        "server": {"192.0.2.8": {"port": "6343"}, "192.0.2.7": {}},
        "vrf": "MGMT",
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
    "update-check": {"url": "https://example.net/version.json", "auto-check": {}},
    "acceleration": {"qat": {}},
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
            "source-address": "192.0.2.1",
            "vrf": "MGMT",
            "tls": {
                "auth-mode": "name",
                "ca-certificate": "LOG-CA",
                "certificate": "router",
                "permitted-peer": ["logs.example.com", "SHA1:AA:BB"],
            },
            "format": {"include-timezone": {}, "octet-counted": {}},
        },
        "192.0.2.12": {},
        "192.0.2.13": {"protocol": "tcp", "tls": {}},
        "192.0.2.14": {"protocol": "tcp", "tls": {"permitted-peer": "logs.example.com"}},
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
            "source-address": "192.0.2.1",
            "format": {"octet-counted": {}},
        }
    },
    "file": {
        "router.log": {"facility": {"all": {"level": "notice"}}, "archive": {"file": "0", "size": "1024"}},
        "empty.log": {"archive": {}},
    },
    "vrf": "MGMT",
    "user": {"alice": {"facility": {"auth": {"level": "alert"}}}, "bob": {}},
}

_FLOW_SHARED: Dict[str, Any] = {"enable-egress": {}, "vrf": "MGMT"}

_FLOW_V1_5: Dict[str, Any] = {
    "netflow": {
        "interface": ["eth1", "eth2"],
        "engine-id": "100",
        "max-flows": "50000",
        "sampling-rate": "128",
        "version": "9",
        "active-timeout": "120",
        "inactive-timeout": "15",
        "server": {
            "192.0.2.40": {"port": "2055", "source-address": "192.0.2.1", "source-interface": "eth0"},
            "192.0.2.41": {},
        },
    }
}

_FLOW_V1_4: Dict[str, Any] = {
    "interface": ["eth0"],
    "buffer-size": "20",
    "disable-imt": {},
    "packet-length": "256",
    "syslog-facility": "local3",
    "netflow": {
        "engine-id": "7:1",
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
            "tcp-rst": "120",
            "udp": "302",
        },
    },
    "sflow": {
        "agent-address": "10.0.0.2",
        "sampling-rate": "512",
        "source-address": "192.0.2.1",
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


def _tree(version_keys: Dict[str, Any]) -> Dict[str, Any]:
    system = deepcopy(_SHARED_SYSTEM)
    for key, value in version_keys.items():
        if isinstance(value, dict) and isinstance(system.get(key), dict):
            system[key] = {**system[key], **deepcopy(value)}
        else:
            system[key] = deepcopy(value)
    return {"system": system}


# A 1.5 device: its own keys first, then the keys only 1.4 has.
TREE_V1_5: Dict[str, Any] = _tree(
    {
        "syslog": {**_SYSLOG_V1_5, **{k: v for k, v in _SYSLOG_V1_4.items() if k in ("global", "host")}},
        "flow-accounting": {
            **_FLOW_SHARED,
            **_FLOW_V1_4,
            **_FLOW_V1_5,
            "netflow": {**_FLOW_V1_4["netflow"], **_FLOW_V1_5["netflow"]},
        },
        "conntrack": {"timeout": {**_CONNTRACK_TIMEOUT_V1_4, "custom": _CUSTOM_RULES}},
        "login": {"operator-group": {"noc": {"command-policy": {"allow": ["show *", "ping *"]}}, "audit": {}}},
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
            "resource-limits": {"max-map-count": "262144", "shmmax": "auto"},
            "kernel": {
                "quiet": {},
                "disable-mitigations": {},
                "disable-power-saving": {},
                "debug": {"wireguard": {}},
                "amd-pstate-driver": "passive",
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
                    "hugepage-size": {"1G": {"hugepage-count": "4"}, "2M": {}},
                },
            },
            "http-client": {"source-address": "192.0.2.1", "source-interface": "eth0"},
            "ssh-client": {"source-address": "192.0.2.1", "source-interface": "eth0"},
        },
        "watchdog": {"timeout": "30", "reboot-timeout": "120", "shutdown-timeout": "300", "module": "softdog"},
        "wireless": {"country-code": "nl"},
        "frr": {"profile": "datacenter"},
        "sflow": {"enable-egress": {}, "vpp": {}},
    }
)

# A 1.4 device: its own keys first, then the keys only 1.5 has.
TREE_V1_4: Dict[str, Any] = _tree(
    {
        "syslog": {**_SYSLOG_V1_4, **_SYSLOG_V1_5},
        "flow-accounting": {
            **_FLOW_SHARED,
            **_FLOW_V1_4,
            "netflow": {**_FLOW_V1_5["netflow"], **_FLOW_V1_4["netflow"]},
        },
        "conntrack": {"timeout": {**_CONNTRACK_TIMEOUT_V1_4, "custom": _CUSTOM_RULES}},
        "option": {
            "performance": "throughput",
            "keyboard-layout": "de",
            "time-format": "12-hour",
            "ctrl-alt-delete": "reboot",
            "kernel": {"disable-mitigations": {}, "quiet": {}, "amd-pstate-driver": "active"},
            "http-client": {"source-address": "192.0.2.1"},
            "ssh-client": {"source-interface": "eth0"},
        },
    }
)

# A device with nothing under ``system`` at all.
TREE_UNCONFIGURED: Dict[str, Any] = {}
