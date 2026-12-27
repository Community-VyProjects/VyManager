"""The lab ``vrf-name`` validator facts more than one mapper needs."""

# The 1.5 validator adds a character class; 1.4 has none.
VRF_NAME_CHARACTERS_V1_5 = r"[A-Za-z0-9_-]+"
