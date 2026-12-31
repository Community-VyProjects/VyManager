"""Every HTTP route of the backend's routers, for tests that hold a rule over all of them."""

import importlib
import pkgutil
from typing import Dict, Tuple

from fastapi import APIRouter
from fastapi.routing import APIRoute

import routers
from app import app

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def backend_routes() -> Dict[Tuple[str, str], APIRoute]:
    """``(method, path)`` of each route: those of the router modules, and those set on the app itself."""
    found: Dict[Tuple[str, str], APIRoute] = {}
    for route in app.routes:
        if isinstance(route, APIRoute):
            found.update({(method, route.path): route for method in route.methods})
    for info in pkgutil.walk_packages(routers.__path__, "routers."):
        for value in vars(importlib.import_module(info.name)).values():
            if not isinstance(value, APIRouter):
                continue
            for route in value.routes:
                if isinstance(route, APIRoute):
                    found.update({(method, route.path): route for method in route.methods})
    return found
