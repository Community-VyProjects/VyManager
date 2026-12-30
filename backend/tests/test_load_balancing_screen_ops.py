"""Every load-balancing batch op has a screen that sends it, and the screens send no op the builder lacks.

The op names are read from the frontend sources. A name built from a template is expanded with the
values below; a template that is not listed fails, so a new one cannot slip past unread.
"""

import re
from pathlib import Path

import pytest

from vyos_builders.load_balancing.load_balancing_batch_builder import LoadBalancingBatchBuilder

REPO = next((p for p in Path(__file__).resolve().parents if (p / "frontend/src/lib/api").is_dir()), None)
SOURCES = ("load-balancing.ts", "load-balancing-save-ops.ts", "load-balancing-wan-ops.ts")

# The router refuses the commit without these leaves, so a screen replaces their value and never deletes it.
REQUIRED_LEAF = {
    "delete_rp_service_port": "a service needs a port",
    "delete_rp_backend_server_port": "a server needs a port",
    "delete_wan_interface_health_nexthop": "a health check needs a next hop",
    "delete_wan_rule_inbound_interface": "a rule needs an inbound interface",
}

OWNERS = ("backend", "service")
SECTIONS = ("global", *OWNERS)
SIDES = ("source", "destination")

# Placeholder name -> values, per family of templates (the first pattern that matches decides).
PLACEHOLDERS = (
    (r"_rp_\$\{scope\}_logging", {"scope": SECTIONS}),
    (r"_rp_\$\{scope\}_http_response_header$", {"scope": OWNERS}),
    (r"_rp_backend_timeout_\$\{key\}$", {"key": ("check", "connect", "server", "tunnel")}),
    (r"_rp_timeout_\$\{key\}$", {"key": ("check", "client", "connect", "server", "tunnel")}),
    (r"_rp_\$\{kind\}_rule", {"kind": OWNERS, "key": ("begin", "end", "exact")}),
    (r"_wan_rule_limit_\$\{field\}$", {"field": ("burst", "period", "rate", "threshold")}),
    (r"_wan_rule_\$\{side\}(_|$)", {"side": SIDES, "kind": ("address", "network", "domain", "port")}),
)

OP_LITERAL = re.compile(r"""["'`]((?:set|delete|create)_(?:rp|wan)(?:_(?:\w|\$\{[^}]*\})*)?)["'`]""")


def _expand(template):
    names = re.findall(r"\$\{([^}]*)\}", template)
    if not names:
        return {template}
    values = next((v for pattern, v in PLACEHOLDERS if re.search(pattern, template)), {})
    missing = [name for name in names if name not in values]
    assert not missing, f"{template}: list the values of {missing} in PLACEHOLDERS"
    ops = {template}
    for name in names:
        ops = {op.replace("${" + name + "}", value) for op in ops for value in values[name]}
    return ops


def _screen_ops():
    if REPO is None:
        pytest.skip("the frontend sources are not beside the backend")
    ops = set()
    for name in SOURCES:
        text = (REPO / "frontend/src/lib/api" / name).read_text(encoding="utf-8")
        for template in OP_LITERAL.findall(text):
            ops |= _expand(template)
    return ops


def _builder_ops(section):
    found = {name for name in dir(LoadBalancingBatchBuilder) if re.match(rf"(set|delete|create)_{section}(_|$)", name)}
    assert found, f"no {section} op found on the builder"
    return found


@pytest.mark.parametrize("section", ["rp", "wan"])
def test_every_op_is_sent_by_a_screen(section):
    assert sorted(_builder_ops(section) - _screen_ops() - set(REQUIRED_LEAF)) == []


@pytest.mark.parametrize("section", ["rp", "wan"])
def test_every_op_a_screen_sends_exists(section):
    sent = {op for op in _screen_ops() if re.match(rf"[a-z]+_{section}(_|$)", op)}
    assert sorted(sent - _builder_ops(section)) == []


def test_exempt_ops_exist_and_stay_unsent():
    exempt = set(REQUIRED_LEAF)
    assert exempt <= _builder_ops("rp") | _builder_ops("wan")
    assert sorted(exempt & _screen_ops()) == []


def test_every_builder_op_belongs_to_a_section():
    ops = {name for name in vars(LoadBalancingBatchBuilder) if re.match(r"(set|delete|create)_", name)}
    assert sorted(ops - _builder_ops("rp") - _builder_ops("wan")) == []
