"""Parser and models for VyOS hardware temperature sensors from `show environment sensors`."""

import re
from typing import List, Optional

from pydantic import BaseModel, Field

from gql_show import gql_errors, gql_text, show_field
from vyos_mappers.system.environment import SystemEnvironmentMapper

HARDWARE_ALIAS = "HardwareSensors"

# Shown when ``show environment sensors`` failed and the device sent no error line.
HARDWARE_READ_FAILED = "Unable to read hardware sensors"


class HardwareSensor(BaseModel):
    name: str
    value: str
    status: str = "ok"
    high: Optional[str] = None
    critical: Optional[str] = None


class HardwareSensorsResponse(BaseModel):
    sensors: List[HardwareSensor] = Field(default_factory=list)
    raw: str = ""
    summary: str = ""
    error: Optional[str] = None


# ``sensors`` scales electrical readings and limits one by one: ``800.00 mW  (crit =   6.00 W)``.
_PREFIXES = {"n": 1e-9, "u": 1e-6, "m": 1e-3, "k": 1e3, "M": 1e6, "G": 1e9}
_NUMBER = re.compile(r"([-+]?\d+(?:\.\d+)?)(?:\s*([numkMG])[WVAJ]\b)?")


def _as_numeric(value: Optional[str]) -> Optional[float]:
    """The first number in ``value``, in its base unit."""
    match = _NUMBER.search(value or "")
    if not match:
        return None
    return float(match.group(1)) * _PREFIXES.get(match.group(2), 1)


def _threshold(name: str, text: str) -> Optional[str]:
    """The threshold ``name`` as printed, unit included: the reading may be in another one."""
    match = re.search(rf"\b{name}\s*=\s*([^,)]+)", text)
    return match.group(1).strip() if match else None


def _build_hardware_summary(sensors: List[HardwareSensor]) -> str:
    """Return a compact global status sentence from the parsed sensor states."""
    critical_count = sum(1 for sensor in sensors if sensor.status == "critical")
    warning_count = sum(1 for sensor in sensors if sensor.status == "warning")

    if critical_count == 0 and warning_count == 0:
        return "No issues"

    parts: List[str] = []
    if critical_count:
        parts.append(f"{critical_count} in critical" if critical_count != 1 else "1 in critical")
    if warning_count:
        parts.append(f"{warning_count} in warning" if warning_count != 1 else "1 in warning")

    return " and ".join(parts)


def parse_hardware_sensors(text: str) -> HardwareSensorsResponse:
    """Parse VyOS ``show environment sensors`` output format.
    
    Handles output like:
    ```
    k10temp-pci-00c3
    temp1:        +54.6°C  (high = +70.0°C)
                           (crit = +105.0°C, hyst = +104.0°C)
    
    fam15h_power-pci-00c4
    power1:        3.28 W  (interval =   0.01 s, crit =   6.00 W)
    ```
    
    And handles hypervisor/bare metal cases:
    - "VyOS running under hypervisor, no sensors available"
    - "No sensors found"
    """
    sensors: List[HardwareSensor] = []
    
    # Check for no sensors available
    lower_text = (text or "").lower().strip()
    if "not authorized to run this command" in lower_text:
        return HardwareSensorsResponse(
            sensors=[],
            raw=text or "",
            error=(text or "").strip(),
        )
    if "no sensors available" in lower_text or "no sensors found" in lower_text:
        return HardwareSensorsResponse(sensors=[], raw=text or "", summary="")
    
    # Thresholds that do not fit are wrapped onto lines of their own, each opening
    # with a parenthesis: join them to the sensor they belong to.
    lines = re.sub(r"\n[ \t]*\(", " (", text or "").splitlines()
    current_adapter = None
    
    for raw_line in lines:
        line = raw_line.rstrip()
        stripped = line.strip()
        
        # Skip empty lines
        if not stripped:
            continue
            
        # Adapter/Device name lines (no colon)
        if ":" not in stripped:
            current_adapter = stripped
            continue
            
        # Sensor data lines (contain colon)
        match = re.match(r"^([^:]+):\s*(.+)$", stripped)
        if not match:
            continue
        
        sensor_name, raw_value = match.groups()
        
        # Build full sensor name with adapter prefix
        full_name = f"{current_adapter}: {sensor_name}" if current_adapter else sensor_name
        
        # The reading ends at the limits, or at the two spaces before ``ALARM`` or ``sensor = ...``
        sensor_value = re.split(r"\(|\s{2,}", raw_value, maxsplit=1)[0].strip()
        
        high = _threshold("high", raw_value)
        # Voltages and currents name it "crit max"
        critical = _threshold("crit(?: max)?", raw_value)
        reading = _as_numeric(sensor_value)
        high_value = _as_numeric(high)
        critical_value = _as_numeric(critical)
        
        # Determine status
        if reading is not None:
            if critical_value is not None and reading >= critical_value:
                status = "critical"
            elif high_value is not None and reading >= high_value:
                status = "warning"
            else:
                status = "ok"
        elif "ALARM" in raw_value or "FAULT" in raw_value:
            status = "critical"
        else:
            status = "ok"
        
        sensors.append(HardwareSensor(
            name=full_name.strip(),
            value=sensor_value,
            status=status,
            high=high,
            critical=critical,
        ))
    
    return HardwareSensorsResponse(sensors=sensors, raw=text or "", summary=_build_hardware_summary(sensors))


def hardware_gql_fields(key_literal: str, mapper: SystemEnvironmentMapper) -> List[str]:
    """GraphQL alias field fetching ``show environment sensors`` via ``Show``.

    ``key_literal`` must be a JSON-encoded API key (``json.dumps(key)``), matching
    the other ``*_gql_fields`` helpers folded into the dashboard broadcaster query.
    """
    return [show_field(HARDWARE_ALIAS, key_literal, mapper.get_sensors_show_path())]


def build_hardware_status(gql: dict) -> Optional[dict]:
    """Build the ``hardware-sensors`` payload, or ``None`` when the ``Show`` failed."""
    text = gql_text(gql, HARDWARE_ALIAS)
    if text is None:
        return None
    return parse_hardware_sensors(text).model_dump()


def hardware_read_failed(gql: dict) -> dict:
    """The ``hardware-sensors`` payload for a failed read: its ``error`` line, no sensors."""
    error = gql_errors(gql, HARDWARE_ALIAS) or HARDWARE_READ_FAILED
    return HardwareSensorsResponse(error=error).model_dump()
