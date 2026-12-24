"""Save a router's running configuration for a flow of VyManager's own, with the reason when that failed.

``saved_config.save_boot_config`` does the saving. The flows that use this
(``router_access``, ``own_certificate``) report a step instead of raising.
"""

import logging
from dataclasses import dataclass
from typing import Optional

from fastapi import HTTPException

import saved_config
from events.event_manager import EVENT_CONFIG_DIFF, event_manager
from vyos_service import SETTINGS_CHANGED, VyOSService

logger = logging.getLogger(__name__)

# Why the configuration was not saved: reason codes, as those of ``router_access``.
SAVE_FAILED = "save_failed"
COMMIT_CONFIRM_PENDING = "commit_confirm_pending"
INSTANCE_CHANGED = "instance_changed"


@dataclass(frozen=True)
class NotSaved:
    reason: str
    # The router's own text, when it sent one.
    detail: Optional[str] = None


def edited(refusal: Exception) -> bool:
    """Whether the service was retired, so that nothing more goes to the router: the instance was edited."""
    return isinstance(refusal, HTTPException) and refusal.detail == SETTINGS_CHANGED


def refused(refusal: HTTPException) -> NotSaved:
    """A refusal of the service or of the write lock: the instance was edited, or a rollback timer is pending.

    Without the refusal's text, which can name the user who started the timer.
    """
    return NotSaved(INSTANCE_CHANGED if edited(refusal) else COMMIT_CONFIRM_PENDING)


def save(service: VyOSService) -> Optional[NotSaved]:
    """Save everything the router is running; None when that worked. Waits for the router."""
    instance_id = service.config.instance_id
    try:
        saved = saved_config.save_boot_config(service, instance_id)
    except HTTPException as refusal:
        return refused(refusal)
    except Exception as exc:
        logger.warning("Saving the config of instance %s failed: %s", instance_id, type(exc).__name__)
        return NotSaved(SAVE_FAILED)
    if saved.status != 200:
        return NotSaved(SAVE_FAILED, str(saved.error or "") or None)
    event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
    return None
