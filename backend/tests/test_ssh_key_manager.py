"""Per-instance SSH key derivation and the pre-migration fallback."""

import base64
import os

import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

os.environ.setdefault("SSH_ENCRYPTION_KEY", "11" * 32)

import ssh_key_manager as skm

PEM = b"-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END-----\n"


def test_derived_keys_differ_per_instance():
    a = skm._derive_instance_key("inst-a")
    b = skm._derive_instance_key("inst-b")
    assert a != b
    assert len(a) == 32
    # deterministic
    assert a == skm._derive_instance_key("inst-a")


def test_generate_and_decrypt_round_trip():
    kp = skm.generate_keypair("inst-x")
    plain = skm.decrypt_private_key(
        kp["encrypted_private_key"], kp["nonce"], "inst-x")
    assert plain  # decrypts under the derived key
    assert "public_key" in kp


def test_decrypt_wrong_instance_fails_without_master_match():
    kp = skm.generate_keypair("inst-x")
    # A different instance id derives a different key; with no master fallback
    # match it must not silently decrypt to the same plaintext.
    other = skm.decrypt_private_key(
        kp["encrypted_private_key"], kp["nonce"], "inst-x")
    with pytest.raises(Exception):
        AESGCM(skm._derive_instance_key("inst-y")).decrypt(
            base64.b64decode(kp["nonce"]),
            base64.b64decode(kp["encrypted_private_key"]), None)
    assert other  # sanity: the right instance still decrypts


def test_fallback_reads_master_encrypted_ciphertext():
    # Simulate a pre-migration ciphertext: encrypted under the raw master.
    master = skm.master_key()
    nonce = os.urandom(12)
    enc = AESGCM(master).encrypt(nonce, PEM, None)
    enc_b64 = base64.b64encode(enc).decode()
    nonce_b64 = base64.b64encode(nonce).decode()
    # decrypt_private_key falls back to the master when the derived key fails.
    assert skm.decrypt_private_key(enc_b64, nonce_b64, "any-instance") == PEM
    # and still works with no instance id at all (pure master path).
    assert skm.decrypt_private_key(enc_b64, nonce_b64) == PEM


def test_encrypt_helper_round_trips():
    out = skm.encrypt_private_key_pem(PEM, "inst-z")
    got = AESGCM(skm._derive_instance_key("inst-z")).decrypt(
        base64.b64decode(out["nonce"]),
        base64.b64decode(out["encrypted_private_key"]), None)
    assert got == PEM


def _openssh(private_key, encryption=None):
    from cryptography.hazmat.primitives import serialization

    return private_key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.OpenSSH,
        encryption or serialization.NoEncryption(),
    )


def test_keypair_from_pem_gives_the_public_half_and_the_pem_back_decrypted():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    private_key = Ed25519PrivateKey.generate()
    pem = _openssh(private_key)

    kp = skm.keypair_from_pem(pem, "inst-p")

    assert set(kp) == {"public_key", "encrypted_private_key", "nonce"}
    assert kp["public_key"].encode() == private_key.public_key().public_bytes(
        serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH)
    assert skm.decrypt_private_key(kp["encrypted_private_key"], kp["nonce"], "inst-p") == pem


def test_generate_keypair_stores_the_private_half_of_its_public_key():
    from cryptography.hazmat.primitives import serialization

    kp = skm.generate_keypair("inst-g")
    pem = skm.decrypt_private_key(kp["encrypted_private_key"], kp["nonce"], "inst-g")
    private_key = serialization.load_ssh_private_key(pem, password=None)

    assert kp["public_key"].startswith("ssh-ed25519 ")
    assert kp["public_key"].encode() == private_key.public_key().public_bytes(
        serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH)


def test_keypair_from_pem_refuses_what_is_not_an_unencrypted_ed25519_key():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    ed25519 = Ed25519PrivateKey.generate()
    refused = [
        b"",
        PEM,
        _openssh(rsa.generate_private_key(public_exponent=65537, key_size=2048)),
        _openssh(ed25519, serialization.BestAvailableEncryption(b"passphrase")),
    ]
    for pem in refused:
        with pytest.raises(ValueError):
            skm.keypair_from_pem(pem, "inst-r")


# ---------------------------------------------------------------------------
# open_private_key: the one way a stored key is opened for a login (#2197)
# ---------------------------------------------------------------------------


def test_a_stored_key_opens_for_its_instance():
    kp = skm.generate_keypair("inst-open")
    key = skm.open_private_key(kp["encrypted_private_key"], kp["nonce"], "inst-open")
    assert key is not None
    assert key.export_public_key().decode().split()[:2] == kp["public_key"].split()[:2]


@pytest.mark.parametrize("encrypted, nonce", [(None, "n"), ("e", None), ("", ""), (None, None)])
def test_no_stored_key_opens_nothing(encrypted, nonce):
    assert skm.open_private_key(encrypted, nonce, "inst-open") is None


@pytest.mark.parametrize("master", [None, "short"])
def test_no_key_opens_while_the_master_key_is_missing_and_the_server_says_so(monkeypatch, caplog, master):
    kp = skm.generate_keypair("inst-open")
    if master is None:
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")
    else:
        monkeypatch.setenv("SSH_ENCRYPTION_KEY", master)
    with caplog.at_level("ERROR"):
        assert skm.open_private_key(kp["encrypted_private_key"], kp["nonce"], "inst-open") is None
    assert "SSH_ENCRYPTION_KEY is missing or malformed" in caplog.text


def test_a_key_that_does_not_open_for_another_reason_is_not_logged_as_the_servers(monkeypatch, caplog):
    kp = skm.generate_keypair("inst-open")
    monkeypatch.setenv("SSH_ENCRYPTION_KEY", "22" * 32)
    with caplog.at_level("ERROR"):
        assert skm.open_private_key(kp["encrypted_private_key"], kp["nonce"], "inst-open") is None
    assert caplog.text == ""


@pytest.mark.parametrize("encrypted", [
    "not base64!",
    base64.b64encode(b"short").decode(),
])
def test_a_damaged_key_does_not_open(encrypted):
    kp = skm.generate_keypair("inst-open")
    assert skm.open_private_key(encrypted, kp["nonce"], "inst-open") is None


def test_a_stored_text_that_is_no_key_does_not_open():
    stored = skm.encrypt_private_key_pem(PEM, "inst-open")
    assert skm.open_private_key(stored["encrypted_private_key"], stored["nonce"], "inst-open") is None


def test_the_ssh_routers_open_a_stored_key_only_through_open_private_key():
    """No second copy of decrypt-and-import: every login opens the key the same way."""
    from pathlib import Path

    backend = Path(__file__).resolve().parent.parent
    for name in (
        "router_access.py", "routers/monitoring/monitoring.py", "routers/console/console.py",
        "routers/container/container.py",
    ):
        source = (backend / name).read_text()
        assert "decrypt_private_key" not in source and "import_private_key" not in source, name
        assert "open_private_key(" in source, name
