"""The lab ``vrf-name`` validator facts more than one mapper needs."""

# The 1.5 validator adds a character class; 1.4 has none.
VRF_NAME_CHARACTERS_V1_5 = r"[A-Za-z0-9_-]+"
# What a 1.4 commit takes. Its script puts the name unquoted into `ip link add`
# and `nft add element` command lines: any other character fails the commit, or
# would reach a shell, and so does a leading hyphen.
VRF_NAME_COMMITS_V1_4 = r"[A-Za-z0-9_][A-Za-z0-9_.-]*"
