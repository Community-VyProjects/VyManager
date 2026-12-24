"""A certificate of its own for a router's API, so that its pin outlives VyOS image upgrades (#2189).

One of the changes ``router_access`` offers. VyOS makes the API's default
certificate anew for every installed image, so after an upgrade the pinned one
(``utils.api_cert``) is no longer presented and the router is refused. A
certificate in the PKI that ``service https`` names is part of the config,
which an upgrade carries over once it is saved.

It is offered only where the certificate is pinned: with "Verify SSL" on, a
self-signed one would be refused, and over HTTP there is none. A certificate
the router's administrator put there is left alone.

This module makes the certificate, builds the operations and sees the change
through once it is committed; reading, staging and committing are
``router_access``'s.
"""

import base64
import datetime
import itertools
import logging
import time
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, cast

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from fastapi import HTTPException

import saved_config
from events.event_manager import EVENT_CONFIG_DIFF, event_manager
from utils import api_cert
from vyos_builders.https import HTTPSBatchBuilder
from vyos_builders.pki import PKIBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.https import HTTPSMapper
from vyos_mappers.pki import PKIMapper
from vyos_service import SETTINGS_CHANGED, VyOSService

logger = logging.getLogger(__name__)

# The certificate's name in the router's PKI; a number follows it when the name is taken.
NAME = "vymanager-api"
# The pin does not look at the dates, and a renewal would need a new pin: valid for longer than the router lasts.
VALID_DAYS = 365 * 30
# How long the new certificate is waited for once the commit is over, and how often it is looked for.
PRESENT_SECONDS = 60.0
POLL_SECONDS = 1.0

# Why the change was not seen through: reason codes, as those of ``router_access``.
NOT_PRESENTED = "certificate_not_presented"
NOT_SAVED = "not_saved"
INSTANCE_CHANGED = "instance_changed"

Config = Dict[str, Any]
Operations = List[Dict[str, Any]]


@dataclass(frozen=True)
class Certificate:
    """A certificate and its private key as the router's PKI stores them (base64, no PEM lines)."""

    certificate: str
    private_key: str
    fingerprint: str


# In place of the certificate in the commands shown: it is made when the change is applied.
PLACEHOLDER = Certificate("<certificate>", "<key>", "")


def generate() -> Certificate:
    """A new self-signed certificate.

    Its private key stays on the router only. Until the commit is over it is
    in the staged change that carries it, encrypted as every staged change is.
    """
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, NAME)])
    now = datetime.datetime.now(datetime.timezone.utc)
    certificate = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        # A router's clock can be behind.
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=VALID_DAYS))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    der = certificate.public_bytes(serialization.Encoding.DER)
    private = key.private_bytes(
        serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption(),
    )
    return Certificate(
        base64.b64encode(der).decode("ascii"), base64.b64encode(private).decode("ascii"), api_cert.fingerprint(der),
    )


def installed(config: Config, version: str) -> bool:
    """Whether the router's API has a certificate of its own, whoever set it."""
    https = cast(HTTPSMapper, CommandMapperRegistry.get_mapper("https", version)).parse_config(config)
    return bool(https["certificates"]["certificate"])


def _free_name(config: Config, version: str) -> str:
    """A name no certificate in the router's PKI has: one that is there may be used elsewhere."""
    pki = cast(PKIMapper, CommandMapperRegistry.get_mapper("pki", version)).parse_config(config)
    taken = {certificate["name"] for certificate in pki["certificates"]}
    numbered = (f"{NAME}-{number}" for number in itertools.count(2))
    return next(name for name in itertools.chain([NAME], numbered) if name not in taken)


def operations(config: Config, version: str, certificate: Certificate) -> Operations:
    """What gives the API this certificate; nothing when it has one of its own."""
    if installed(config, version):
        return []
    name = _free_name(config, version)
    return [
        *(
            PKIBatchBuilder(version)
            .set_certificate_cert(name, certificate.certificate)
            .set_certificate_private_key(name, certificate.private_key)
            .get_operations()
        ),
        *HTTPSBatchBuilder(version).set_certificates_certificate(name).get_operations(),
    ]


@dataclass(frozen=True)
class Unfinished:
    reason: str
    # The router's own text, when it sent one.
    detail: Optional[str] = None


def _edited(refusal: Exception) -> bool:
    """Whether the service was retired, so that nothing more goes to the router: the instance was edited."""
    return isinstance(refusal, HTTPException) and refusal.detail == SETTINGS_CHANGED


def _clock() -> float:
    return time.monotonic()


def _sleep(seconds: float) -> None:
    time.sleep(seconds)


def finish(service: VyOSService, endpoint: api_cert.Endpoint) -> Optional[Unfinished]:
    """See a committed certificate through; None when that worked. Waits for the router.

    The router presents the new certificate some seconds after the commit.
    Once it does, the config is saved, so that the certificate survives a
    restart and an upgrade, and only then is the old one no longer accepted:
    a router restarted before the save presents the old one again.
    """
    end = _clock() + PRESENT_SECONDS
    while not api_cert.presents_new(endpoint):
        if _clock() >= end:
            return Unfinished(NOT_PRESENTED)
        _sleep(POLL_SECONDS)
        try:
            service.get_full_config(refresh=True)
        except Exception as exc:
            if _edited(exc):
                return Unfinished(INSTANCE_CHANGED)
            # The API restarts with the new certificate; what it presents is all that counts here.
            logger.info("Config read while waiting for a new API certificate failed: %s", type(exc).__name__)
    instance_id = service.config.instance_id
    try:
        saved = saved_config.save_boot_config(service, instance_id)
    except HTTPException as refused:
        if _edited(refused):
            return Unfinished(INSTANCE_CHANGED)
        # A commit-confirm was started on the router meanwhile.
        return Unfinished(NOT_SAVED, str(refused.detail))
    except Exception as exc:
        logger.warning("Saving the config with a new API certificate failed: %s", type(exc).__name__)
        return Unfinished(NOT_SAVED)
    if saved.status != 200:
        return Unfinished(NOT_SAVED, str(saved.error or "") or None)
    event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
    # Not when it was restarted before the save: it then booted without the certificate.
    return None if api_cert.finish_replacing(endpoint) else Unfinished(NOT_PRESENTED)
