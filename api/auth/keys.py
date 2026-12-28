"""API key generation and SHA-256 hashing.

Raw keys are shown ONCE on creation/rotation and never stored in the database or logs.
"""

import hashlib
import secrets

KEY_PREFIX = "pmt_live_"
DISPLAY_PREFIX_LEN = 17


def generate_api_key() -> tuple[str, str, str]:
    """Return (raw_key, key_prefix, key_hash)."""
    raw = KEY_PREFIX + secrets.token_urlsafe(32)
    return raw, raw[:DISPLAY_PREFIX_LEN], hash_api_key(raw)


def hash_api_key(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()
