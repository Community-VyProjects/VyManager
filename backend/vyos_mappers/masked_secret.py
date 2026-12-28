"""The mask a config response returns in place of a stored secret."""

from typing import Optional

# Every config walk returns this one, and the client reads it as "a secret is stored".
MASKED_SECRET = "***"


def mask_secret(stored: object) -> Optional[str]:
    """The mask when a secret is stored (a truthy leaf value, or the presence test itself), else None."""
    return MASKED_SECRET if stored else None
