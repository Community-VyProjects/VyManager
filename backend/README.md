# VyManager Backend API

FastAPI backend that provides version-aware VyOS router management. Translates API requests into the VyOS commands of the version set on the instance (1.4 or 1.5).

## What This Does

Frontend sends simple JSON requests → Backend translates to version-specific VyOS commands → Executes on VyOS device in optimized batches.

**Key Benefits:**
- ✅ Frontend doesn't need to know VyOS command syntax
- ✅ Handles version differences automatically (VyOS 1.4 vs 1.5)
- ✅ Batches multiple changes into ONE API call (faster!)
- ✅ Caches configuration for fast reads
- ✅ One structure for every feature: router, builder, mapper

---

## Quick Start

### 1. Install and Run

Create `backend/.env` first: see [Install without Docker](../docs-site/docs/getting-started/install-manual.md).

```bash
# Install dependencies
pip install -r requirements.txt

# Run development server (pass proxy headers when behind a reverse proxy)
uvicorn app:app --reload --proxy-headers
```

> If you're reverse-proxying HTTPS traffic (Traefik/Nginx), forward `X-Forwarded-Proto`/`X-Forwarded-Port` so redirects keep the HTTPS scheme.

Routers are added as instances in the web UI.

### 2. View Interactive Docs

Visit `http://localhost:8000/docs` to see all endpoints and try them in your browser!

### 3. Example API Calls

Every call needs an API token and the instance it is for: see [Authentication](../docs-site/docs/reference/authentication.md). The batch calls need a token that allows writes.

```bash
export TOKEN=<api-token> INSTANCE=<instance-id>
```

**Get firewall group capabilities:**
```bash
curl "http://localhost:8000/vyos/firewall/groups/capabilities" \
  -H "Authorization: Bearer $TOKEN" -H "X-VyOS-Instance-Id: $INSTANCE"
```

**Configure ethernet interface (batch):**
```bash
curl -X POST "http://localhost:8000/vyos/ethernet/batch" \
  -H "Authorization: Bearer $TOKEN" -H "X-VyOS-Instance-Id: $INSTANCE" \
  -H "Content-Type: application/json" \
  -d '{
    "interface": "eth0",
    "operations": [
      {"op": "set_interface_description", "value": "WAN Interface"},
      {"op": "set_interface_address", "value": "10.0.0.1/24"},
      {"op": "set_interface_mtu", "value": "1500"}
    ]
  }'
```

**Create VLAN:**
```bash
curl -X POST "http://localhost:8000/vyos/ethernet/batch" \
  -H "Authorization: Bearer $TOKEN" -H "X-VyOS-Instance-Id: $INSTANCE" \
  -H "Content-Type: application/json" \
  -d '{
    "interface": "eth0",
    "operations": [
      {"op": "set_vif", "value": "100"},
      {"op": "set_vif_description", "value": "100:VLAN 100"},
      {"op": "set_vif_address", "value": "100:192.168.100.1/24"}
    ]
  }'
```

**Read ethernet configuration:**
```bash
curl "http://localhost:8000/vyos/ethernet/config" \
  -H "Authorization: Bearer $TOKEN" -H "X-VyOS-Instance-Id: $INSTANCE"
```

**Refresh config cache:**
```bash
curl -X POST "http://localhost:8000/vyos/config/refresh" \
  -H "Authorization: Bearer $TOKEN" -H "X-VyOS-Instance-Id: $INSTANCE"
```

---

## How It Works (Simple Explanation)

```
┌─────────────┐
│  Frontend   │  Sends: {"interface": "eth0", "operations": [...]}
└──────┬──────┘
       │
       ▼
┌─────────────────────────────────────────────────────────┐
│  FastAPI Router (routers/interfaces/ethernet.py)        │
│  - Checks the permission                                │
│  - Validates JSON with Pydantic models                  │
│  - Calls one builder method per operation               │
└──────┬──────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────┐
│  Builder (vyos_builders/interfaces/ethernet.py)         │
│  - One method per operation                             │
│  - Collects set and delete commands into one batch      │
│  - Gets every command path from the mapper              │
└──────┬──────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────┐
│  Mapper (vyos_mappers/interfaces/ethernet.py)           │
│  - Holds the command paths                              │
│  - A 1.5 subclass adds the paths only 1.5 has           │
│  - Example: ["interfaces", "ethernet", "eth0", ...]     │
└──────┬──────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────┐
│  VyOS Device                                            │
│  Executes: set interfaces ethernet eth0 description WAN │
└─────────────────────────────────────────────────────────┘
```

**For READ operations:**
```
┌─────────────┐
│  Frontend   │  GET request
└──────┬──────┘
       │
       ▼
┌─────────────────────────────────────────────────────────┐
│  FastAPI Router (routers/interfaces/ethernet.py)        │
│  - Retrieves cached config from service                 │
│  - Calls mapper to parse VyOS data                      │
│  - Returns structured JSON                              │
└─────────────────────────────────────────────────────────┘
```

**In short:**
1. **Router** = API endpoint (receives/returns JSON)
2. **Builder** = collects the commands of one batch
3. **Mapper** = translates to and from VyOS syntax, and is the only layer that knows the versions apart

---

## Project Structure

```
backend/
├── app.py                              # Main FastAPI app
├── vyos_service.py                     # Router connection, config cache, commits
├── session_vyos_service.py             # The VyOS service of a request's instance
├── batch_dispatch.py                   # Resolves operation names onto a builder
├── fastapi_permissions.py              # require_read_permission, require_write_permission
├── rbac_permissions.py                 # FeatureGroup and how grants are resolved
│
├── routers/                            # API endpoints
│   ├── interfaces/
│   │   ├── interface_batch.py          # Batch request and dispatch every interface type shares
│   │   └── dummy.py
│   └── ntp/
│       └── ntp.py
│
├── vyos_builders/                      # Batch operation builders
│   ├── base.py                         # BatchBuilder
│   ├── value_checks.py                 # Checks of client values
│   ├── interfaces/
│   │   └── dummy.py
│   └── ntp/
│       └── ntp_batch_builder.py
│
└── vyos_mappers/                       # VyOS command mappers
    ├── __init__.py                     # Registers every mapper
    ├── base.py                         # BaseFeatureMapper, VersionedNodeMapper, CommandMapperRegistry
    ├── interfaces/
    │   ├── dummy.py                    # Commands both versions have
    │   ├── dummy_config_parse.py       # GET /config walk
    │   └── dummy_versions/
    │       ├── __init__.py             # Picks the class for a version
    │       └── v1_5.py                 # Commands only 1.5 has (subclass)
    └── ntp/
        ├── ntp.py
        ├── config_parse.py
        └── ntp_versions/
```

---

## How to Add a New Feature

The code below is taken from the dummy interface, which is small and has nearly every part (step 3 names a builder that checks values, which this one does not). `tests/test_contributor_docs.py` compares it with the files, so it stays what the code does. `# ...` marks lines left out.

Interface types are files inside the shared `interfaces/` packages and firewall features are files inside `firewall/`; WireGuard and the firewall's global options are the exceptions. They and every other feature have a package of their own; NTP is a small example with the same parts:

| Part | Interface type | Any other feature |
|---|---|---|
| Mapper | `vyos_mappers/interfaces/dummy.py` | `vyos_mappers/ntp/ntp.py` |
| Config walk | `vyos_mappers/interfaces/dummy_config_parse.py` | `vyos_mappers/ntp/config_parse.py` |
| Version subclass | `vyos_mappers/interfaces/dummy_versions/v1_5.py` | `vyos_mappers/ntp/ntp_versions/v1_5.py` |
| Builder | `vyos_builders/interfaces/dummy.py` | `vyos_builders/ntp/ntp_batch_builder.py` |
| Router | `routers/interfaces/dummy.py` | `routers/ntp/ntp.py` |

Start from the command templates on a VyOS router, `/opt/vyatta/share/vyatta-cfg/templates`, on 1.4 and on 1.5. The `node.def` files there say which commands exist on each version and which values they take.

### Step 1: Create the Mapper

One class holds the commands both versions have. A path method returns the words of one command; nothing outside the mapper writes a path.

**File:** `vyos_mappers/interfaces/dummy.py`

```python
RANGES: Dict[str, Dict[str, int]] = {
    "mtu": {"min": 68, "max": 16000},
}


class DummyInterfaceMapper(VersionedNodeMapper):
    """Dummy interface mapper with all dummy interface operations."""

    # Version-only node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "mac": (
            "get_mac",
            "get_mac_path",
        ),
        # ...
    }
    _NODE_LABEL = "dummy {node}"

    # ...
    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ...
    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

    # ...
    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .dummy_config_parse import parse_config as parse_dummy_config

        return parse_dummy_config(self, full_config)

    # ...
    def get_description(self, interface: str, description: str) -> List[str]:
        return self._base(interface) + ["description", description]

    def get_description_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["description"]
```

`VersionedNodeMapper`, `_VERSIONED_NODES` and `_NODE_LABEL` are only needed when the versions differ (step 2); a mapper without version-only commands extends `BaseFeatureMapper`. `VersionedNodeMapper` has the two methods that read the table: `versioned_nodes` returns the nodes this device has, and `require_node` raises `ValueError` for one it does not have. `_NODE_LABEL` is what that error says before `is not supported on this device`; `{node}` in it stands for the node (`dummy mac is not supported on this device`), and without a label the error names the node alone. A fixed list of values a command takes is a mapper method too (`source_validation_values`). The bounds of every number a command takes are in `RANGES`; the screen reads them from the capabilities and keeps no copy.

The walk that turns the VyOS config into the `GET /config` answer has a file of its own and returns plain dicts:

**File:** `vyos_mappers/interfaces/dummy_config_parse.py`

```python
def parse_config(_mapper: "DummyInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    # ...
    interfaces_tree = _section(full_config, "interfaces")
    dummy_tree = _section(interfaces_tree, "dummy")
    # ...
    return {
        "interfaces": interfaces,
        "total": len(interfaces),
        "by_type": {"dummy": len(interfaces)},
        "by_vrf": by_vrf,
        "netns_names": netns_names,
    }
```

### Step 2: Add a Subclass Where the Versions Differ

Skip this step when both versions have the same commands: register the class itself and add no version files.

A command only one version has is a method on that version's subclass. The shared class does not get it.

**File:** `vyos_mappers/interfaces/dummy_versions/v1_5.py`

```python
class DummyMapper_v1_5(DummyInterfaceMapper):
    """VyOS 1.5 dummy interface mapper with additional features."""

    # ...
    def get_mac(self, interface: str, mac: str) -> List[str]:
        return self._base(interface) + ["mac", mac]

    def get_mac_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mac"]
```

The bound of a number only one version has, or that the versions limit differently, goes on the subclass too: a `RANGES_V1_5` table in the version file, and a `ranges()` that returns `{**super().ranges(), ...}` with copies of its rows. `vyos_mappers/ospf/ospf_versions/v1_5.py` is an example. The shared `RANGES` never holds the bound of a command one of the versions does not have.

The factory is the only place that decides by the version string:

**File:** `vyos_mappers/interfaces/dummy_versions/__init__.py`

```python
def get_dummy_mapper(version: str) -> DummyInterfaceMapper:
    # ...
    if "1.4" in version:
        return DummyInterfaceMapper(version)
    return DummyMapper_v1_5(version)
```

### Step 3: Create the Builder

One method per operation, named `set_...`, `delete_...` or `create_...`. The router calls it by that name, so its parameters are the values the client sends.

**File:** `vyos_builders/interfaces/dummy.py`

```python
class DummyInterfaceBuilderMixin(BatchBuilder):
    """Complete batch builder for dummy interface operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_mapper_key = "interface_dummy"
        self.mappers = {self.interface_mapper_key: CommandMapperRegistry.get_mapper(self.interface_mapper_key, version)}

    # ...
    def _versioned_path(self, node: str, method: str, *args: str) -> List[str]:
        """Path of a leaf under a version-only node; ValueError when the device lacks it."""
        mapper = self._mapper()
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    # ...
    def get_capabilities(self) -> Dict[str, Any]:
        mapper = self._mapper()
        nodes = mapper.versioned_nodes()
        return {
            "version": self.version,
            "features": {
                # ...
                "mac": {"supported": "mac" in nodes, "description": "MAC address configuration"},
                # ...
            },
            "values": {
                "source_validation": mapper.source_validation_values(),
            },
            "ranges": mapper.ranges(),
        }

    # ...
    def set_interface_description(self, interface: str, description: str) -> "DummyInterfaceBuilderMixin":
        path = self._mapper().get_description(interface, description)
        return self.add_set(path)

    def delete_interface_description(self, interface: str) -> "DummyInterfaceBuilderMixin":
        path = self._mapper().get_description_path(interface)
        return self.add_delete(path)

    # ...
    def set_mac(self, interface: str, mac: str) -> "DummyInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("mac", "get_mac", interface, mac))
```

`get_capabilities` reads the mapper and never the version string. Raise `ValueError` for a value VyOS would refuse, so that it is answered with a 400 and never sent. The checks more than one feature needs are in `vyos_builders/value_checks.py`; `vyos_builders/rpki/rpki_batch_builder.py` uses them.

### Step 4: Create the Router

Three endpoints: `GET /capabilities`, `GET /config` and `POST /batch`. Each checks its permission first, and everything that talks to VyOS runs through `run_in_threadpool`, because a call on the event loop holds up every other request.

**File:** `routers/interfaces/dummy.py`

```python
@router.get("/capabilities")
async def get_capabilities(request: Request) -> Dict[str, Any]:
    """Return version-aware feature capabilities for dummy interfaces."""
    await require_read_permission(request, FeatureGroup.DUMMY)
    service = get_session_vyos_service(request)
    builder = DummyInterfaceBuilderMixin(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=DummyInterfacesConfigResponse)
async def get_config(http_request: Request, refresh: bool = False) -> DummyInterfacesConfigResponse:
    """Get all dummy interface configurations from VyOS."""
    await require_read_permission(http_request, FeatureGroup.DUMMY)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = cast(
            DummyInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_dummy", service.get_version()),
        )
        return DummyInterfacesConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure(http_request: Request, request: BatchRequest) -> VyOSResponse:
    # ...
    await require_write_permission(http_request, FeatureGroup.DUMMY)

    service = get_session_vyos_service(http_request)
    batch = DummyInterfaceBuilderMixin(version=service.get_version())
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=DUMMY_NAME_PATTERN
    )
```

`run_interface_batch` is the shared batch handler of the interface types. Any other feature calls the operations itself:

**File:** `routers/ntp/ntp.py`

```python
        try:
            for operation in body.operations:
                call_comma_batch_op(builder, operation.op, operation.value)
        except ValueError as e:
            # ...
            raise HTTPException(status_code=400, detail=str(e))

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "NTP configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        # ...
        raise
    except Exception:
        logger.exception("Unhandled error in ntp_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
```

- Operation names only reach the builder through `batch_dispatch.py`: `call_comma_batch_op`, `call_item_batch_op` when the request names one object for all its operations, or `resolve_batch_method` under both. Never call `getattr(builder, op)` in a router.
- Catch `ValueError` around the operations only. `execute_batch` raises one for an empty batch, and that is not the client's 400.
- The text of an unexpected exception goes to the log, not into the answer: it can hold the address of the VyOS router.
- A commit VyOS rejects is an HTTP 200 with `success: false` and the text of VyOS in `error`.

### Step 5: Register Everything

**File:** `vyos_mappers/__init__.py`

```python
from .interfaces.dummy_versions import get_dummy_mapper
# ...
CommandMapperRegistry.register_feature("interface_dummy", get_dummy_mapper)
```

Without version files, register the class in place of the factory.

**File:** `app.py`

```python
app.include_router(dummy.router)
```

A builder needs no registration to be used: import it from the package that owns it. Its operations are listed under `GET /vyos/operations/{feature}`: add it to `_BUILDER_REGISTRY` in `routers/operations/operations.py`, and to `_BINDINGS` there when its batch handler does more than split an op's value on `,` into the parameters of the builder method (an argument from the request body, another separator, a field that limits the operations of a request). A builder that resolves operations in `__getattr__` also needs a function listing them in `_NAMED_OPERATIONS`. A builder method takes each value as a parameter of its own and never splits one itself. `tests/test_operations_router.py` fails for a feature that is missing or described wrongly.

A feature with a permission of its own also needs its `FeatureGroup` in `rbac_permissions.py`: the enum, the feature list (`_INSTANCE_ADMIN_FEATURES`) and its parent's children.

### Step 6: Add the Screen

An operation no screen sends is not finished. The frontend part is:

- the client in `frontend/src/lib/api/`, the page and its dialogs: see the [frontend README](../frontend/README.md)
- the menu entry in `frontend/src/lib/navigation.ts`
- the strings in English and Chinese: see [Messages](../frontend/messages/README.md)
- for a permission of its own, the `FeatureGroup` value in `frontend/src/lib/api/user-management.ts`, its category and its name in `frontend/src/lib/feature-permissions.ts`, and its icon in `frontend/src/components/user-management/ViewInstanceAccessModal.tsx`

### Step 7: Test It

Add tests under `backend/tests/` for the paths of every operation on 1.4 and 1.5, the config walk, and the router with a stubbed service. [Tests](../docs-site/docs/contributing/tests.md) says how to run them. Then try every operation on a router of each version.

---

## Quick Reference Checklist

`<feature>` is the feature's name, the same in every path. An interface type uses the paths in the table above.

```
☐ vyos_mappers/<feature>/<feature>.py                    - Commands both versions have
☐ vyos_mappers/<feature>/config_parse.py                 - GET /config walk
☐ vyos_mappers/<feature>/<feature>_versions/__init__.py  - Factory   (only when the versions differ)
☐ vyos_mappers/<feature>/<feature>_versions/v1_5.py      - Commands only 1.5 has (v1_4.py: only 1.4)
☐ vyos_mappers/__init__.py                               - Register the mapper
☐ vyos_builders/<feature>/<feature>_batch_builder.py     - Operations and get_capabilities
☐ routers/<feature>/<feature>.py                         - GET /capabilities, GET /config, POST /batch
☐ routers/operations/operations.py                       - List the operations
☐ rbac_permissions.py                                    - Permission, when the feature has its own
☐ app.py                                                 - Include the router
☐ tests/                                                 - Paths, config walk, router
☐ frontend/                                              - Client, page, menu entry, strings, permission
```

---

## Architecture Patterns

### Configuration Caching (for READ operations)

`VyOSService.get_full_config()` returns the router's whole config from memory and reads the router only when nothing is cached or `refresh=True` is passed. For a request whose saves are staged, the pending changes are laid over it. A `GET /config` works on that one tree instead of reading its own part from the router. See [Talking to VyOS](../docs-site/docs/architecture/vyos-communication.md).

### Version Differences

| Difference | Where it goes |
|---|---|
| A command only one version has | Path method on that version's subclass, and a row in `_VERSIONED_NODES` |
| A list of values that differs | Mapper method on the shared class, overridden on the subclass |
| No difference | One class, no version files |

An operation for a command the version does not have raises `ValueError` in `require_node`, which the batch endpoint answers with a 400. There is no `if version` in a router, a builder or a config walk.

### Batch Operations

```python
# Single operation
{
    "interface": "eth0",
    "operations": [
        {"op": "set_interface_description", "value": "WAN"}
    ]
}

# Multiple operations in one batch
{
    "interface": "eth0",
    "operations": [
        {"op": "set_interface_description", "value": "WAN"},
        {"op": "set_interface_address", "value": "10.0.0.1/24"},
        {"op": "set_interface_mtu", "value": "9000"},
        {"op": "delete_interface_disable"}
    ]
}
```

The operations of one request stay together. A save from the browser is staged and committed later with the other pending changes; a call with an API token is committed at once, as one commit, unless it asks to be staged (`X-VyManager-Stage: 1`).

---

## API Endpoints

Visit `http://localhost:8000/docs` for full interactive documentation.

### Configuration Management
- `GET /vyos/config/diff` - Changes that are not saved yet
- `POST /vyos/config/save` - Save the running config
- `POST /vyos/config/refresh` - Read the router's config again

### Firewall Groups
- `GET /vyos/firewall/groups/capabilities` - Get version-specific capabilities
- `GET /vyos/firewall/groups/config` - Get all firewall groups
- `POST /vyos/firewall/groups/batch` - Create/modify firewall groups

### Ethernet Interfaces
- `GET /vyos/ethernet/capabilities` - Get version-specific capabilities
- `GET /vyos/ethernet/config` - Get all ethernet interfaces
- `POST /vyos/ethernet/batch` - Configure ethernet interface (batch, including VLANs)

---

## Documentation & Support

**Project Documentation:**
- **Main README**: See `../README.md`
- **Contributing**: See `../CONTRIBUTING.md`
- **Frontend README**: See `../frontend/README.md` for frontend integration
- **API Docs**: http://localhost:8000/docs (interactive)

**VyOS Documentation:**
- VyOS 1.4: https://docs.vyos.io/en/sagitta/
- VyOS 1.5: https://docs.vyos.io/en/latest/
