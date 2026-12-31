"""The request field types of a rule number, shared by every router whose rules are numbered.

A rule number travels as text, spelled as the router stores it (``010`` is
another rule than ``10`` there), so a config read, an edit, a delete and a
reorder all name the same node. A request may send a plain JSON number too.
"""

from functools import cache
from typing import Annotated, Any, List, Mapping, Optional, Type, Union

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, create_model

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


class RuleMove(BaseModel):
    """A rule's current number and its new one; ``null`` deletes the rule."""

    model_config = ConfigDict(extra="forbid")
    old_number: str
    new_number: Optional[str]


@cache
def _rule_move(label: str, low: int, high: int) -> Type[RuleMove]:
    """``RuleMove`` inside the bounds; one model per bounds, so the schema publishes it once."""
    number = rule_number_field(label, {"min": low, "max": high})
    number_or_delete: Any = Optional[number]
    return create_model(
        "RuleMove",
        __base__=RuleMove,
        __doc__=RuleMove.__doc__,
        old_number=(number, ...),
        new_number=(number_or_delete, ...),
    )


def _one_place_each(moves: List[RuleMove]) -> List[RuleMove]:
    """Two rules on one number would merge their leaves in the commit."""
    for field in ("old_number", "new_number"):
        numbers = [number for move in moves if (number := getattr(move, field)) is not None]
        if len(numbers) != len(set(numbers)):
            raise ValueError(f"{field} values must be unique")
    return moves


def rule_moves_field(label: str, bounds: Mapping[str, int]) -> Any:
    """The type of a request's list of rules to renumber or delete; rules left out keep their number."""
    move = _rule_move(label, bounds["min"], bounds["max"])
    return Annotated[List[move], Field(min_length=1), AfterValidator(_one_place_each)]
