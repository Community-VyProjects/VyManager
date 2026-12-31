"""Names under ``protocols segment-routing`` that more than one read model serves."""

from typing import Any, List


def srv6_locator_names(protocols: Any) -> List[str]:
    """Configured ``protocols segment-routing srv6 locator`` names, sorted.

    ``protocols`` is the ``protocols`` node of the config (anything else gives
    no names). A ``srv6 locator`` leaf of a routing protocol picks from these.
    """
    locators = (
        ((protocols.get("segment-routing") or {}).get("srv6") or {}).get("locator") or {}
    ) if isinstance(protocols, dict) else {}
    return sorted(locators) if isinstance(locators, dict) else []
