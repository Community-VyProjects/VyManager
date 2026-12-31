"""The 400 text of an op whose last value kept a separator and was then refused."""


def kept_separator_detail(op: str, count: int, refusal: str, separator: str = ",") -> str:
    takes = "1 value" if count == 1 else f"{count} values"
    last = "it" if count == 1 else "the last"
    return f"Operation {op} takes {takes} and reads any further '{separator}' as part of {last}: {refusal}"
