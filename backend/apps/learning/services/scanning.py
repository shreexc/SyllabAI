"""Malware scanner integration point; uploaded files are never executed."""

import socket
import struct

from django.conf import settings
from django.utils.module_loading import import_string


def clamd_scan(upload) -> str:
    """Stream an upload to the private ClamAV service using clamd's INSTREAM protocol."""
    with socket.create_connection(
        (settings.CLAMAV_HOST, settings.CLAMAV_PORT),
        timeout=settings.CLAMAV_TIMEOUT,
    ) as connection:
        connection.settimeout(settings.CLAMAV_TIMEOUT)
        connection.sendall(b"zINSTREAM\0")
        for chunk in upload.chunks():
            connection.sendall(struct.pack("!I", len(chunk)) + chunk)
        connection.sendall(b"\0\0\0\0")

        response = bytearray()
        while not response.endswith(b"\0"):
            chunk = connection.recv(4096)
            if not chunk:
                raise RuntimeError("ClamAV closed the connection without a scan result.")
            response.extend(chunk)
            if len(response) > 4096:
                raise RuntimeError("ClamAV returned an invalid scan response.")

    result = response.rstrip(b"\0").decode("utf-8", errors="replace")
    if result.endswith(": OK"):
        return "clean"
    if result.endswith(" FOUND"):
        return "infected"
    raise RuntimeError("ClamAV returned an invalid scan response.")


def scan_upload(upload) -> str:
    """Run an optional dotted-path scanner returning ``clean`` or ``infected``."""
    scanner_path = settings.LEARNING_MALWARE_SCANNER
    if scanner_path == "disabled":
        upload.seek(0)
        return "not_configured"
    scanner = import_string(scanner_path)
    try:
        state = scanner(upload)
    finally:
        upload.seek(0)
    if state != "clean":
        raise ValueError("The uploaded file did not pass malware scanning.")
    return "clean"
