from transceiver_status import parse_transceiver_output
from hardware_status import parse_hardware_sensors


def test_parse_transceiver_output():
    result = parse_transceiver_output("eth2", """Transceiver type: SFP+\nVendor name: Acme\nPart number: OPT-10G\nSerial number: ABC123\nModule temperature: 31.2 C\nTX optical power: -2.1 dBm\nAlarm flags: None\nWarning flags: Rx power low\n""")

    assert result.present is True
    assert result.transceiver == "SFP+"
    assert result.vendor == "Acme"
    assert result.measurements["temperature"].value == "31.2 C"
    assert result.measurements["tx_power"].value == "-2.1 dBm"
    assert result.warnings == ["Rx power low"]
    assert result.alarms == []


def test_parse_absent_transceiver():
    result = parse_transceiver_output("eth3", "Transceiver: not present")

    assert result.present is False
    assert result.transceiver is None
    assert result.unsupported is False
    assert result.read_error is False


def test_parse_copper_port_is_not_an_optic():
    # GraphQL Show on the 1.4 and 1.5 labs returned this line for a non-fiber port.
    # The SSH op wrapper's "Invalid command: [ethtool]" is a different invocation.
    result = parse_transceiver_output("eth2", "netlink error: Operation not supported")

    assert result.present is False
    assert result.transceiver is None
    assert result.unsupported is True
    assert result.read_error is False
    assert result.alarms == []
    assert result.warnings == []


def test_parse_eeprom_read_error_is_not_unsupported():
    result = parse_transceiver_output("eth2", "netlink error: Input/output error")

    assert result.unsupported is False
    assert result.read_error is True
    assert result.present is False


def test_parse_1_4_wrapper_failure_is_not_a_module_reading():
    # The op wrapper failed before ethtool ran. That is not evidence of no EEPROM.
    result = parse_transceiver_output("eth0", "Invalid command: [ethtool]")

    assert result.present is False
    assert result.unsupported is False
    assert result.read_error is True


def test_parse_empty_output_is_not_an_error_grade():
    result = parse_transceiver_output("eth0", "")

    assert result.present is False
    assert result.unsupported is False
    assert result.read_error is False


def test_parse_transceiver_ignores_inactive_flags_and_thresholds():
    result = parse_transceiver_output("eth2", """Identifier: SFP+
Vendor PN: OPT-10G
Vendor SN: ABC123
Module temperature: 31.2 C
Module temperature high alarm threshold: 90 C
Laser output power: -2.1 dBm
Laser bias current high alarm: Off
Alarm flags: None
Warning flags: Rx power low
Alarm/warning flags implemented: Yes
""")

    assert result.transceiver == "SFP+"
    assert result.part_number == "OPT-10G"
    assert result.serial_number == "ABC123"
    assert result.measurements["temperature"].value == "31.2 C"
    assert result.measurements["tx_power"].value == "-2.1 dBm"
    assert result.warnings == ["Rx power low"]
    assert result.alarms == []


def test_parse_hardware_sensors_ignores_threshold_values_for_status():
    result = parse_hardware_sensors("k10temp-pci-00c3\ntemp1:        +40°C  (high = +80°C, crit = +100°C)")

    assert result.sensors[0].status == "ok"


def test_parse_hardware_sensors_handles_hypervisor():
    result = parse_hardware_sensors("VyOS running under hypervisor, no sensors available")
    
    assert result.sensors == []
    assert "no sensors available" in result.raw.lower()


def test_parse_hardware_sensors_handles_no_sensors():
    result = parse_hardware_sensors("No sensors found")
    
    assert result.sensors == []
    assert "no sensors found" in result.raw.lower()


def test_parse_hardware_sensors_preserves_authorization_error():
    result = parse_hardware_sensors("This account is not authorized to run this command\n")

    assert result.sensors == []
    assert result.error == "This account is not authorized to run this command"


def test_parse_hardware_sensors_summary_is_global_health_sentence():
    result = parse_hardware_sensors("""k10temp-pci-00c3
temp1:        +54.6°C  (high = +70.0°C)
                       (crit = +105.0°C, hyst = +104.0°C)

fam15h_power-pci-00c4
power1:        3.28 W  (interval =   0.01 s, crit =   6.00 W)""")

    assert result.summary == "No issues"


def test_parse_hardware_sensors_full_format():
    result = parse_hardware_sensors("""k10temp-pci-00c3
temp1:        +54.6°C  (high = +70.0°C)
                       (crit = +105.0°C, hyst = +104.0°C)

fam15h_power-pci-00c4
power1:        3.28 W  (interval =   0.01 s, crit =   6.00 W)""")
    
    assert len(result.sensors) == 2
    assert result.sensors[0].name == "k10temp-pci-00c3: temp1"
    assert result.sensors[0].value == "+54.6°C"
    assert result.sensors[0].status == "ok"
    assert result.sensors[0].high == "+70.0°C"
    assert result.sensors[0].critical == "+105.0°C"
    
    assert result.sensors[1].name == "fam15h_power-pci-00c4: power1"
    assert result.sensors[1].value == "3.28 W"
    assert result.sensors[1].status == "ok"
    assert result.sensors[1].critical == "6.00 W"


def test_parse_hardware_sensors_wrapped_thresholds_are_not_a_chip_name():
    result = parse_hardware_sensors("""nvme-pci-0100
Composite:    +38.9°C  (low  = -273.1°C, high = +81.8°C)
                       (crit = +84.8°C)
Sensor 1:     +38.9°C  (low  = -273.1°C, high = +65261.8°C)""")

    assert [sensor.name for sensor in result.sensors] == [
        "nvme-pci-0100: Composite",
        "nvme-pci-0100: Sensor 1",
    ]
    assert result.sensors[0].critical == "+84.8°C"


def test_parse_hardware_sensors_does_not_borrow_the_next_sensors_thresholds():
    result = parse_hardware_sensors("""nct6775-isa-0290
fan1:        1200 RPM
temp1:        +45.0°C  (high = +80.0°C, crit = +100.0°C)""")

    assert result.sensors[0].status == "ok"
    assert result.sensors[0].critical is None
    assert result.summary == "No issues"


def test_parse_hardware_sensors_joins_every_wrapped_line():
    result = parse_hardware_sensors("""coretemp-isa-0000
temp1:        +90.0°C  (low  =  +0.0°C, high = +120.0°C)
                       (hyst = +75.0°C)
                       (crit = +85.0°C, hyst = +80.0°C)  sensor = thermistor""")

    assert [sensor.name for sensor in result.sensors] == ["coretemp-isa-0000: temp1"]
    assert result.sensors[0].critical == "+85.0°C"
    assert result.sensors[0].status == "critical"


def test_parse_hardware_sensors_compares_electrical_readings_in_one_unit():
    result = parse_hardware_sensors("""ina226-i2c-1-40
power1:      800.00 mW (crit =   6.00 W)
power2:        1.20 kW (crit = 900.00 W)
curr1:         7.00 A  (crit min =  +0.00 A, max =  +5.00 A)
                       (crit max =  +6.00 A)""")

    assert [sensor.status for sensor in result.sensors] == ["ok", "critical", "critical"]
    assert result.sensors[2].critical == "+6.00 A"
    assert result.sensors[0].critical == "6.00 W"


def test_parse_hardware_sensors_reports_a_missing_reading_only_when_the_device_does():
    result = parse_hardware_sensors("""nct6775-isa-0290
temp1:            N/A  (high = +80.0°C, crit = +100.0°C)
temp2:           FAULT  (high = +80.0°C, crit = +100.0°C)
fan1:           FAULT  (min =    0 RPM)
intrusion0:  ALARM
intrusion1:  OK""")

    assert [sensor.status for sensor in result.sensors] == ["ok", "critical", "critical", "critical", "ok"]


def test_parse_hardware_sensors_keeps_only_the_reading_as_the_value():
    result = parse_hardware_sensors("""nct6775-isa-0290
fan1:        1200 RPM  ALARM
temp1:        +45.0°C    sensor = thermistor
in0:           1.02 V  (min =  +0.00 V, max =  +1.74 V)  ALARM""")

    assert [sensor.value for sensor in result.sensors] == ["1200 RPM", "+45.0°C", "1.02 V"]
