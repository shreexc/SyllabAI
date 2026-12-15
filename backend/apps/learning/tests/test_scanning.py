from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings

from apps.learning.services.scanning import clamd_scan, scan_upload


class FakeClamAVConnection:
    def __init__(self, response: bytes):
        self.response = response
        self.sent = bytearray()

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def settimeout(self, _timeout):
        pass

    def sendall(self, data: bytes):
        self.sent.extend(data)

    def recv(self, _size: int) -> bytes:
        response, self.response = self.response, b""
        return response


class ClamAVScanTests(SimpleTestCase):
    @override_settings(CLAMAV_HOST="scanner.internal", CLAMAV_PORT=3310, CLAMAV_TIMEOUT=10)
    @patch("apps.learning.services.scanning.socket.create_connection")
    def test_streams_upload_and_accepts_clean_result(self, create_connection):
        connection = FakeClamAVConnection(b"stream: OK\0")
        create_connection.return_value = connection
        upload = SimpleUploadedFile("notes.txt", b"private study notes")

        self.assertEqual(clamd_scan(upload), "clean")
        self.assertTrue(connection.sent.startswith(b"zINSTREAM\0"))
        self.assertTrue(connection.sent.endswith(b"\0\0\0\0"))
        create_connection.assert_called_once_with(("scanner.internal", 3310), timeout=10)

    @patch("apps.learning.services.scanning.socket.create_connection")
    def test_rejects_infected_result(self, create_connection):
        create_connection.return_value = FakeClamAVConnection(
            b"stream: Eicar-Signature FOUND\0",
        )

        self.assertEqual(clamd_scan(SimpleUploadedFile("sample.txt", b"content")), "infected")

    @override_settings(LEARNING_MALWARE_SCANNER="apps.learning.services.scanning.clamd_scan")
    @patch("apps.learning.services.scanning.clamd_scan", return_value="clean")
    def test_rewinds_upload_after_scanning(self, _scanner):
        upload = SimpleUploadedFile("notes.txt", b"private study notes")
        upload.read()

        self.assertEqual(scan_upload(upload), "clean")
        self.assertEqual(upload.tell(), 0)

    @override_settings(LEARNING_MALWARE_SCANNER="apps.learning.services.scanning.clamd_scan")
    @patch("apps.learning.services.scanning.clamd_scan", return_value="infected")
    def test_rejects_infected_upload_and_rewinds_it(self, _scanner):
        upload = SimpleUploadedFile("sample.txt", b"content")
        upload.read()

        with self.assertRaises(ValueError):
            scan_upload(upload)

        self.assertEqual(upload.tell(), 0)
