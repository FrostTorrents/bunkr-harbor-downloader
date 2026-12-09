import contextlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
from pathlib import Path
import re
import tempfile
import threading
import time
import unittest

from gallery_dl.extractor.common import Extractor, Message
import worker


class EngineTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.payload = b"test video bytes" * 16384
        payload = self.payload
        self.ranges = []
        ranges = self.ranges

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                header = self.headers.get("Range")
                ranges.append(header)
                offset = int(header.split("=")[1].split("-")[0]) if header else 0
                self.send_response(206 if header else 200)
                self.send_header("Content-Length", str(len(payload) - offset))
                if header:
                    self.send_header("Content-Range", f"bytes {offset}-{len(payload)-1}/{len(payload)}")
                self.end_headers()
                try:
                    for pos in range(offset, len(payload), 32768):
                        self.wfile.write(payload[pos:pos + 32768])
                        self.wfile.flush()
                        time.sleep(0.04)
                except (ConnectionError, OSError):
                    pass

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.url = f"http://127.0.0.1:{self.server.server_port}/sample.mp4"
        worker.configure(self.folder.name)

    def fixture(self, sizes=True):
        payload = self.payload

        class Fixture(Extractor):
            category = "fixture"
            subcategory = "album"

            def items(self):
                data = {"filename": "sample", "extension": "mp4"}
                if sizes:
                    data["size"] = len(payload)
                yield Message.Directory, "", data
                yield Message.Url, self.url, data

        return Fixture(re.match(".*", self.url))

    def download(self, sizes=True):
        stream = io.StringIO()
        with contextlib.redirect_stdout(stream):
            self.assertEqual(worker.DownloadJob(self.fixture(sizes)).run(), 0)
        return [json.loads(line) for line in stream.getvalue().splitlines()]

    @property
    def local(self):
        return Path(self.folder.name) / "fixture" / "sample.mp4"

    def test_progress_and_verified_existing_skip(self):
        events = self.download()
        self.assertEqual(self.local.read_bytes(), self.payload)
        progress = [e for e in events if e["event"] == "progress"]
        self.assertTrue(progress)
        self.assertEqual(progress[-1]["total"], len(self.payload))
        self.assertGreater(progress[-1]["speed"], 0)
        events = self.download()
        self.assertEqual([e["event"] for e in events], ["skip"])
        self.assertEqual(events[0]["reason"], "existing_verified")
        self.assertEqual(len(self.ranges), 1)

    def test_deleted_and_truncated_files_download_again(self):
        self.download()
        self.local.unlink()
        self.assertTrue(any(e["event"] == "success" for e in self.download()))
        self.local.write_bytes(b"truncated")
        self.assertTrue(any(e["event"] == "success" for e in self.download()))
        self.assertEqual(self.local.read_bytes(), self.payload)
        self.assertEqual(len(self.ranges), 3)

    def test_unknown_size_is_not_assumed_complete(self):
        self.download(sizes=False)
        self.local.write_bytes(b"bad file")
        self.assertTrue(any(e["event"] == "success" for e in self.download(sizes=False)))
        self.assertEqual(self.local.read_bytes(), self.payload)

    def test_partial_download_resumes_by_range(self):
        self.local.parent.mkdir(parents=True)
        offset = 65536
        self.local.with_suffix(".mp4.part").write_bytes(self.payload[:offset])
        self.download()
        self.assertEqual(self.local.read_bytes(), self.payload)
        self.assertIn(f"bytes={offset}-", self.ranges)

    def test_scan_filters_and_exclusions_without_downloading(self):
        class Fixture(Extractor):
            category = "fixture"
            subcategory = "album"

            def items(self):
                yield Message.Directory, "", {}
                for name, ext, size in (("first", "mp4", 1000), ("photo", "jpg", 2000),
                                        ("second", "webm", 3000), ("archive", "zip", 4000)):
                    yield Message.Url, "https://example.invalid/" + name, {
                        "filename": name, "extension": ext, "size": size}

        worker.configure(self.folder.name, True, False, False)
        scan = worker.CountJob(Fixture(re.match(".*", "https://example.invalid/album")))
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(scan.run(), 0)
        self.assertEqual(scan.count, 2)
        self.assertEqual(scan.bytes_total, 4000)
        self.assertEqual(scan.excluded, {"videos": 0, "images": 1, "other": 1})
        self.assertEqual(self.ranges, [])
        self.assertFalse(list(Path(self.folder.name).rglob("*.mp4")))

    def test_all_file_types_enabled_by_default(self):
        worker.configure(self.folder.name)
        for extension in ("MP4", "jpeg", "zip", "pdf", "unknown", ""):
            self.assertTrue(worker.selected({"extension": extension}))

    def test_engine_skip_without_verified_file_is_failure(self):
        stream = io.StringIO()
        with contextlib.redirect_stdout(stream):
            out = worker.ProgressOutput()
            out.skip("missing.mp4")
        event = json.loads(stream.getvalue())
        self.assertEqual(event["event"], "failed")
        self.assertEqual(event["reason"], "engine_did_not_save")

    def test_size_mismatch_is_not_counted_as_success(self):
        self.local.parent.mkdir(parents=True)
        self.local.write_bytes(b"bad")
        stream = io.StringIO()
        with contextlib.redirect_stdout(stream):
            out = worker.ProgressOutput()
            out.expected_size = 100
            out.success(str(self.local))
        self.assertEqual(json.loads(stream.getvalue())["event"], "failed")


if __name__ == "__main__":
    unittest.main()
