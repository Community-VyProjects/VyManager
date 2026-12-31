"""Read-model for SSH config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. A multi-value leaf keeps the device order (sshd reads the algorithm
lists in preference order); an unset leaf stays ``None``.
"""

from typing import TYPE_CHECKING, Any, Dict, List, Optional

if TYPE_CHECKING:
    from .ssh import SSHMapper


def _to_list(raw: Any) -> List[str]:
    if raw is None:
        return []
    if isinstance(raw, list):
        return [str(item) for item in raw]
    if isinstance(raw, dict):
        return list(raw.keys())
    return [str(raw)]


def _value(raw: Any) -> Optional[str]:
    if raw is None:
        return None
    if isinstance(raw, dict):
        return next(iter(raw), None)
    return str(raw)


def _node(raw: Any) -> Dict[str, Any]:
    return raw if isinstance(raw, dict) else {}


def parse_config(mapper: "SSHMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise the full VyOS config into the GET /vyos/ssh/config payload.

    ``configured`` and ``dynamic_protection.enabled`` are key membership: a
    bare node commits and has meaning (SSH on port 22, sshguard with its
    defaults).
    """
    service = _node(full_config.get("service"))
    raw = _node(service.get("ssh"))
    access = _node(raw.get("access-control"))
    allow = _node(access.get("allow"))
    deny = _node(access.get("deny"))
    protection = _node(raw.get("dynamic-protection"))
    fido = _node(raw.get("fido"))
    rekey = _node(raw.get("rekey"))

    return {
        "configured": "ssh" in service,
        "ports": _to_list(raw.get("port")),
        "listen_addresses": _to_list(raw.get("listen-address")),
        "vrfs": _to_list(raw.get("vrf")),
        "disable_host_validation": "disable-host-validation" in raw,
        "disable_password_authentication": "disable-password-authentication" in raw,
        "loglevel": _value(raw.get("loglevel")),
        "client_keepalive_interval": _value(raw.get("client-keepalive-interval")),
        "ciphers": _to_list(raw.get(mapper.cipher_node())),
        "macs": _to_list(raw.get("mac")),
        "key_exchanges": _to_list(raw.get("key-exchange")),
        "hostkey_algorithms": _to_list(raw.get("hostkey-algorithm")),
        "pubkey_accepted_algorithms": _to_list(raw.get("pubkey-accepted-algorithm")),
        "trusted_user_ca": _value(raw.get("trusted-user-ca")),
        "access_control": {
            "allow_users": _to_list(allow.get("user")),
            "allow_groups": _to_list(allow.get("group")),
            "deny_users": _to_list(deny.get("user")),
            "deny_groups": _to_list(deny.get("group")),
        },
        "dynamic_protection": {
            "enabled": "dynamic-protection" in raw,
            "allow_from": _to_list(protection.get("allow-from")),
            "block_time": _value(protection.get("block-time")),
            "detect_time": _value(protection.get("detect-time")),
            "threshold": _value(protection.get("threshold")),
        },
        "fido": {
            "pin_required": "pin-required" in fido,
            "touch_required": "touch-required" in fido,
        },
        "rekey": {
            "data": _value(rekey.get("data")),
            "time": _value(rekey.get("time")),
        },
    }
