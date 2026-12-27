"""
System-related mappers (general system settings, op-mode updates and connections).
"""

from .connections import SystemConnectionsMapper
from .system import SystemMapper
from .updates import SystemUpdatesMapper

__all__ = ["SystemConnectionsMapper", "SystemMapper", "SystemUpdatesMapper"]
