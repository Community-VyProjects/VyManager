"""Read-model for load-balancing config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree.
"""

from typing import TYPE_CHECKING, Any, Dict, List, Optional, Tuple

from ..local_addresses import local_addresses

if TYPE_CHECKING:
    from .load_balancing import LoadBalancingMapper


def _to_list(val: Any) -> List[str]:
    """Return a multi leaf as a list whether VyOS sent one value or several."""
    if val is None:
        return []
    if isinstance(val, str):
        return [val]
    return list(val) if isinstance(val, (list, dict)) else []


def _sorted_ids(tag_cfg: Dict[str, Any]) -> List[Tuple[str, Any]]:
    return sorted(tag_cfg.items(), key=lambda x: int(x[0]) if x[0].isdigit() else 0)


def _parse_logging(log_cfg: Dict[str, Any]) -> Dict[str, Dict[str, Optional[str]]]:
    result: Dict[str, Dict[str, Optional[str]]] = {}
    for fac, fac_cfg in (log_cfg.get("facility") or {}).items():
        result[fac] = {"level": fac_cfg.get("level") if isinstance(fac_cfg, dict) else None}
    return result


def _parse_headers(headers_cfg: Optional[Dict[str, Any]]) -> Dict[str, Optional[str]]:
    headers: Dict[str, Optional[str]] = {}
    for hdr, hdr_cfg in (headers_cfg or {}).items():
        headers[hdr] = hdr_cfg.get("value") if isinstance(hdr_cfg, dict) else None
    return headers


def _parse_reverse_proxy(rp: Dict[str, Any], configured: bool) -> Dict[str, Any]:
    global_params = rp.get("global-parameters", {}) or {}
    timeout = rp.get("timeout", {}) or {}

    return {
        "configured": configured,
        "global_parameters": {
            "max_connections": global_params.get("max-connections"),
            "ssl_bind_ciphers": _to_list(global_params.get("ssl-bind-ciphers")),
            "tls_version_min": global_params.get("tls-version-min"),
            "logging": _parse_logging(global_params.get("logging", {}) or {}),
        },
        "timeout": {
            "check": timeout.get("check"),
            "client": timeout.get("client"),
            "connect": timeout.get("connect"),
            "server": timeout.get("server"),
            "tunnel": timeout.get("tunnel"),
        },
        "vrf": rp.get("vrf"),
        "backends": _parse_backends(rp.get("backend", {}) or {}),
        "services": _parse_services(rp.get("service", {}) or {}),
    }


def _parse_backends(backends_cfg: Dict[str, Any]) -> List[Dict[str, Any]]:
    result = []
    for name, cfg in backends_cfg.items():
        if not isinstance(cfg, dict):
            cfg = {}

        http_check_cfg = cfg.get("http-check", {}) or {}
        expect_cfg = http_check_cfg.get("expect", {}) or {}
        ssl_cfg = cfg.get("ssl", {}) or {}
        timeout_cfg = cfg.get("timeout", {}) or {}

        result.append({
            "name": name,
            "description": cfg.get("description"),
            "balance": cfg.get("balance"),
            "mode": cfg.get("mode"),
            "health_check": cfg.get("health-check"),
            "http_check": {
                "method": http_check_cfg.get("method"),
                "uri": http_check_cfg.get("uri"),
                "expect": {
                    "status": expect_cfg.get("status"),
                    "string": expect_cfg.get("string"),
                },
            } if "http-check" in cfg else None,
            "http_response_headers": _parse_headers(cfg.get("http-response-headers")),
            "http_server_close": "http-server-close" in cfg,
            "logging": _parse_logging(cfg.get("logging", {}) or {}),
            "ssl": {
                "ca_certificate": ssl_cfg.get("ca-certificate"),
                "no_verify": "no-verify" in ssl_cfg,
            } if "ssl" in cfg else None,
            "timeout": {
                "check": timeout_cfg.get("check"),
                "connect": timeout_cfg.get("connect"),
                "server": timeout_cfg.get("server"),
                "tunnel": timeout_cfg.get("tunnel"),
            },
            "servers": _parse_backend_servers(cfg.get("server", {}) or {}),
            "rules": _parse_rules(cfg.get("rule", {}) or {}, is_service=False),
        })
    return result


def _parse_backend_servers(servers_cfg: Dict[str, Any]) -> List[Dict[str, Any]]:
    result = []
    for name, cfg in servers_cfg.items():
        if not isinstance(cfg, dict):
            cfg = {}
        check_cfg = cfg.get("check", {}) or {}
        result.append({
            "name": name,
            "address": cfg.get("address"),
            "port": cfg.get("port"),
            "backup": "backup" in cfg,
            "check": "check" in cfg,
            "check_port": check_cfg.get("port") if isinstance(check_cfg, dict) else None,
            "send_proxy": "send-proxy" in cfg,
            "send_proxy_v2": "send-proxy-v2" in cfg,
        })
    return result


def _parse_rules(rules_cfg: Dict[str, Any], is_service: bool) -> List[Dict[str, Any]]:
    result = []
    for rule_id, cfg in _sorted_ids(rules_cfg):
        if not isinstance(cfg, dict):
            cfg = {}

        url_path_cfg = cfg.get("url-path", {}) or {}
        set_cfg = cfg.get("set", {}) or {}

        entry: Dict[str, Any] = {
            "rule_id": rule_id,
            "domain_name": _to_list(cfg.get("domain-name")),
            "wildcard_domain": "wildcard-domain" in cfg,
            "ssl": cfg.get("ssl"),
            "url_path": {
                "begin": _to_list(url_path_cfg.get("begin")),
                "end": _to_list(url_path_cfg.get("end")),
                "exact": _to_list(url_path_cfg.get("exact")),
            },
            "set": {
                "redirect_location": set_cfg.get("redirect-location"),
            },
        }
        if is_service:
            entry["set"]["backend"] = set_cfg.get("backend")
        else:
            entry["set"]["server"] = set_cfg.get("server")

        result.append(entry)
    return result


def _parse_listen_addresses(la_raw: Any) -> List[Dict[str, Any]]:
    """1.5 ``listen-address`` is a tag node; 1.4 is a multi leaf."""
    if isinstance(la_raw, dict):
        return [
            {"address": addr, "accept_proxy": isinstance(la_cfg, dict) and "accept-proxy" in la_cfg}
            for addr, la_cfg in la_raw.items()
        ]
    return [{"address": addr, "accept_proxy": False} for addr in _to_list(la_raw)]


def _parse_services(services_cfg: Dict[str, Any]) -> List[Dict[str, Any]]:
    result = []
    for name, cfg in services_cfg.items():
        if not isinstance(cfg, dict):
            cfg = {}

        ssl_cfg = cfg.get("ssl", {}) or {}
        timeout_cfg = cfg.get("timeout", {}) or {}
        tcp_request_cfg = cfg.get("tcp-request", {}) or {}
        http_compression_cfg = cfg.get("http-compression", {}) or {}

        result.append({
            "name": name,
            "description": cfg.get("description"),
            "mode": cfg.get("mode"),
            "port": cfg.get("port"),
            "listen_addresses": _parse_listen_addresses(cfg.get("listen-address")),
            "backends": _to_list(cfg.get("backend")),
            "redirect_http_to_https": "redirect-http-to-https" in cfg,
            "ssl": {
                "certificates": _to_list(ssl_cfg.get("certificate")),
            } if "ssl" in cfg else None,
            "http_compression": {
                "algorithm": http_compression_cfg.get("algorithm"),
                "mime_types": _to_list(http_compression_cfg.get("mime-type")),
            } if "http-compression" in cfg else None,
            "http_response_headers": _parse_headers(cfg.get("http-response-headers")),
            "logging": _parse_logging(cfg.get("logging", {}) or {}),
            "tcp_request": {
                "inspect_delay": tcp_request_cfg.get("inspect-delay"),
            } if "tcp-request" in cfg else None,
            "timeout": {
                "client": timeout_cfg.get("client"),
            },
            "rules": _parse_rules(cfg.get("rule", {}) or {}, is_service=True),
        })
    return result


def _parse_wan(wan: Dict[str, Any], configured: bool) -> Dict[str, Any]:
    sticky = wan.get("sticky-connections", {}) or {}
    return {
        "configured": configured,
        "disable_source_nat": "disable-source-nat" in wan,
        "enable_local_traffic": "enable-local-traffic" in wan,
        "flush_connections": "flush-connections" in wan,
        "only_default_route": "only-default-route" in wan,
        "hook": wan.get("hook"),
        "sticky_connections": {
            "inbound": "inbound" in sticky,
        },
        "interface_health": _parse_interface_health(wan.get("interface-health", {}) or {}),
        "rules": _parse_wan_rules(wan.get("rule", {}) or {}),
    }


def _parse_interface_health(ih_cfg: Dict[str, Any]) -> List[Dict[str, Any]]:
    result = []
    for iface, cfg in ih_cfg.items():
        if not isinstance(cfg, dict):
            cfg = {}
        tests = []
        for test_id, test_cfg in _sorted_ids(cfg.get("test") or {}):
            if not isinstance(test_cfg, dict):
                test_cfg = {}
            tests.append({
                "test_id": test_id,
                "type": test_cfg.get("type"),
                "target": test_cfg.get("target"),
                "resp_time": test_cfg.get("resp-time"),
                "ttl_limit": test_cfg.get("ttl-limit"),
                "test_script": test_cfg.get("test-script"),
            })
        result.append({
            "interface": iface,
            "nexthop": cfg.get("nexthop"),
            "failure_count": cfg.get("failure-count"),
            "success_count": cfg.get("success-count"),
            "tests": tests,
        })
    return result


def _parse_group(grp: Dict[str, Any]) -> Optional[Dict[str, Optional[str]]]:
    if not grp:
        return None
    return {
        "address_group": grp.get("address-group"),
        "network_group": grp.get("network-group"),
        "domain_group": grp.get("domain-group"),
        "port_group": grp.get("port-group"),
    }


def _parse_endpoint(end_cfg: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if not end_cfg:
        return None
    return {
        "address": end_cfg.get("address"),
        "port": end_cfg.get("port"),
        "group": _parse_group(end_cfg.get("group", {}) or {}),
    }


def _parse_wan_rules(rules_cfg: Dict[str, Any]) -> List[Dict[str, Any]]:
    result = []
    for rule_id, cfg in _sorted_ids(rules_cfg):
        if not isinstance(cfg, dict):
            cfg = {}

        interfaces = []
        for iface, iface_cfg in (cfg.get("interface") or {}).items():
            weight = iface_cfg.get("weight") if isinstance(iface_cfg, dict) else None
            interfaces.append({"interface": iface, "weight": weight})

        limit_cfg = cfg.get("limit", {}) or {}

        result.append({
            "rule_id": rule_id,
            "description": cfg.get("description"),
            "inbound_interface": cfg.get("inbound-interface"),
            "exclude": "exclude" in cfg,
            "failover": "failover" in cfg,
            "per_packet_balancing": "per-packet-balancing" in cfg,
            "protocol": cfg.get("protocol"),
            "interfaces": interfaces,
            "limit": {
                "burst": limit_cfg.get("burst"),
                "period": limit_cfg.get("period"),
                "rate": limit_cfg.get("rate"),
                "threshold": limit_cfg.get("threshold"),
            } if "limit" in cfg else None,
            "source": _parse_endpoint(cfg.get("source", {}) or {}),
            "destination": _parse_endpoint(cfg.get("destination", {}) or {}),
        })
    return result


def parse_config(mapper: "LoadBalancingMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Parse ``load-balancing`` into the shape the router's ``LBConfig`` declares.

    The reverse-proxy section key comes from the mapper (``reverse-proxy`` on
    1.4, ``haproxy`` on 1.5). ``configured`` says the section's node is there,
    with nothing under it too, so the screen can offer to remove it.
    """
    lb_config = full_config.get("load-balancing", {}) or {}
    rp_key = mapper.rp_section()
    return {
        "local_addresses": local_addresses(full_config.get("interfaces")),
        "reverse_proxy": _parse_reverse_proxy(lb_config.get(rp_key, {}) or {}, rp_key in lb_config),
        "wan": _parse_wan(lb_config.get("wan", {}) or {}, "wan" in lb_config),
    }
