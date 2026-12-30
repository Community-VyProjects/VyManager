"""Dynamic DNS operational status.

``ShowDynamicStatusDns`` is the typed GraphQL op for ``show dns dynamic status``
on both 1.4 and 1.5. It calls ``show_dynamic_status(raw=True)`` and normalizes
cache keys (``status-ipv4`` becomes ``status_ipv4``) before the response.
1.4 folds legacy ``ip`` / ``status`` cache keys into ``ipv4`` / ``ipv6`` inside
that script, so the typed op does not return them.

The result is one record per hostname, not per configured service name. The
config table joins on ``host-name``.
"""

import json
import logging
from typing import Any, List, Optional

import httpx
from pydantic import BaseModel

from gql_show import gql_errors, gql_result, gql_succeeded, op_field, op_unconfigured

logger = logging.getLogger(__name__)

_STATUS_OP = "ShowDynamicStatusDns"


class DynamicDnsHostStatus(BaseModel):
    """One hostname from the ddclient cache."""

    host: str
    ipv4: Optional[str] = None
    ipv6: Optional[str] = None
    status_ipv4: Optional[str] = None
    status_ipv6: Optional[str] = None


class DynamicDnsStatusResponse(BaseModel):
    """Live dynamic DNS cache. ``available`` is false when the read was missed."""

    available: bool = True
    hosts: List[DynamicDnsHostStatus] = []


def dynamic_status_gql_query(key_literal: str) -> dict:
    """GraphQL body for ``ShowDynamicStatusDns``.

    ``key_literal`` must be a JSON-encoded API key (``json.dumps(key)``).
    Forwarding statistics are a different op and are not requested.
    """
    return {"query": "{ " + op_field(_STATUS_OP, _STATUS_OP, key_literal, op_error=True) + " }"}


def _text(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _field(entry: dict, *keys: str) -> Optional[str]:
    for key in keys:
        if key in entry:
            text = _text(entry.get(key))
            if text is not None:
                return text
    return None


def parse_dynamic_dns_status(result: Any) -> List[DynamicDnsHostStatus]:
    """Parse ``ShowDynamicStatusDns`` ``data.result`` into host records.

    ``result`` is a list of dicts. Some deployments return that list as a
    JSON string. Empty address fields are absent, not a resolved IP. Rows
    without a hostname are dropped.
    """
    if isinstance(result, str):
        try:
            result = json.loads(result)
        except ValueError:
            return []
    if not isinstance(result, list):
        return []

    hosts: List[DynamicDnsHostStatus] = []
    for entry in result:
        if not isinstance(entry, dict):
            continue
        host = _field(entry, "host")
        if not host:
            continue
        hosts.append(
            DynamicDnsHostStatus(
                host=host,
                ipv4=_field(entry, "ipv4"),
                ipv6=_field(entry, "ipv6"),
                status_ipv4=_field(entry, "status_ipv4", "status-ipv4"),
                status_ipv6=_field(entry, "status_ipv6", "status-ipv6"),
            )
        )
    return hosts


def _status_from(gql: Optional[dict]) -> DynamicDnsStatusResponse:
    if op_unconfigured(gql, _STATUS_OP):
        return DynamicDnsStatusResponse(available=True, hosts=[])
    if not gql_succeeded(gql, _STATUS_OP):
        logger.warning("%s op failed: %s", _STATUS_OP, gql_errors(gql, _STATUS_OP))
        return DynamicDnsStatusResponse(available=False)
    return DynamicDnsStatusResponse(available=True, hosts=parse_dynamic_dns_status(gql_result(gql, _STATUS_OP)))


async def fetch_dynamic_dns_status(service) -> DynamicDnsStatusResponse:
    """Fetch the ddclient cache. A timeout or transport failure is a missed sample.

    ``available`` is false and ``hosts`` is empty. The caller keeps the last
    sample. An unconfigured service is an empty cache, not a miss.
    """
    api_key = str(service.config.apikey)
    url = f"{service.config.protocol}://{service.config.hostname}:{service.config.port}/graphql"
    payload = dynamic_status_gql_query(json.dumps(api_key))
    try:
        async with httpx.AsyncClient(verify=service.config.verify, timeout=15.0) as client:
            resp = await client.post(url, json=payload, auth=("vyos", api_key))
        if resp.status_code != 200:
            logger.warning("ShowDynamicStatusDns HTTP error %d", resp.status_code)
            return DynamicDnsStatusResponse(available=False)
        body = resp.json()
        if body.get("errors"):
            logger.warning("ShowDynamicStatusDns field errors: %s", body["errors"])
        return _status_from(body.get("data"))
    except Exception as exc:
        if isinstance(exc, httpx.TimeoutException):
            logger.warning("ShowDynamicStatusDns fetch timed out")
        else:
            logger.exception("ShowDynamicStatusDns fetch failed")
        return DynamicDnsStatusResponse(available=False)
