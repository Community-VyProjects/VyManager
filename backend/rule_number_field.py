"""The request field types of a rule number, shared by every router whose rules are numbered.

A rule number travels as text, spelled as the router stores it (``010`` is
another rule than ``10`` there), so a config read, an edit, a delete and a
reorder all name the same node. A request may send a plain JSON number too.
"""

from typing import Annotated, Any, List, Mapping, Union

from pydantic import AfterValidator, BeforeValidator, Field

from vyos_builders.value_checks import stored_number


def rule_number_field(label: str, bounds: Mapping[str, int]) -> Any:
    """The type of one number of a request, inside the inclusive ``min``/``max`` bounds."""

    def check(value: Any) -> str:
        if isinstance(value, bool) or not isinstance(value, (int, str)):
            raise ValueError(f"{label} must be a number from {bounds['min']} to {bounds['max']}")
        return stored_number(label, str(value), bounds)

    # What the published schema says a request may hold; ``check`` is what refuses.
    accepted = Union[Annotated[int, Field(ge=bounds["min"], le=bounds["max"])], Annotated[str, Field(pattern="^[0-9]+$")]]
    return Annotated[str, BeforeValidator(check, json_schema_input_type=accepted)]


def _no_repeat(numbers: List[str]) -> List[str]:
    if len(set(numbers)) != len(numbers):
        raise ValueError("a rule number must not repeat")
    return numbers


def rule_order_field(label: str, bounds: Mapping[str, int]) -> Any:
    """The type of a request's list of rule numbers in their new order, each listed once."""
    return Annotated[List[rule_number_field(label, bounds)], AfterValidator(_no_repeat)]
