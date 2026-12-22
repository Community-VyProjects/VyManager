"""Lab value checks shared by the policy builders.

Each check raises ValueError before the op is queued, so the batch router
answers 400 with the text instead of the device refusing the set.
"""

# The lab regex `.{0,255}` of a policy description counts bytes: 85 three-byte
# characters pass, 86 do not (prefix-list, access-list, route-map and the BGP
# policy lists, 1.4 and 1.5).
DESCRIPTION_MAX_LENGTH = 255


def unquoted(label: str, value: str) -> str:
    """Both labs refuse a single or double quote in any config value at set."""
    if "'" in value or '"' in value:
        raise ValueError(f"{label} must not contain a quote character")
    return value


def description(value: str) -> str:
    # `.` takes no line break.
    if len(value.encode("utf-8")) > DESCRIPTION_MAX_LENGTH or "\n" in value or "\r" in value:
        raise ValueError(f"description must be one line of at most {DESCRIPTION_MAX_LENGTH} bytes")
    return unquoted("description", value)


def choice(label: str, value: str, allowed: tuple[str, ...]) -> str:
    if value not in allowed:
        raise ValueError(f"{label} must be one of: {', '.join(allowed)}")
    return value
