"""The mask a config response returns in place of a stored secret."""

# Every config walk returns this one, and the client reads it as "a secret is stored".
MASKED_SECRET = "***"
