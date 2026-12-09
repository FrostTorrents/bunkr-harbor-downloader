"""Separate download process so Stop can interrupt network waits immediately."""
import json
import logging
import os
from pathlib import Path
import sys
import time

from gallery_dl import config, job, output

VIDEO_EXTENSIONS = {"mp4", "mkv", "webm", "mov", "avi", "m4v", "wmv", "flv", "ts"}
IMAGE_EXTENSIONS = {"jpg", "jpeg", "png", "gif", "webp", "bmp", "avif", "heic", "tif", "tiff", "svg"}
SELECTION = {"videos": True, "images": True, "other": True}


def file_type(extension):
    extension = str(extension).lower()
    return "videos" if extension in VIDEO_EXTENSIONS else "images" if extension in IMAGE_EXTENSIONS else "other"


def selected(kwdict):
    return SELECTION[file_type(kwdict.get("extension", ""))]


def emit(event, **data):
    print(json.dumps({"event": event, **data}), flush=True)


class ProgressOutput(output.NullOutput):
    last_update = 0
    expected_size = 0
    finished = False
    failed = False

    def start(self, path):
        self.last_update = 0
        emit("start", path=path)

    def skip(self, path):
        self.finished = True
        self.failed = True
        emit("failed", path=path, size=self.expected_size, reason="engine_did_not_save")

    def success(self, path):
        self.finished = True
        actual_size = Path(path).stat().st_size
        self.failed = bool(self.expected_size and actual_size != self.expected_size)
        emit("failed" if self.failed else "success", path=path,
             size=self.expected_size if self.failed else actual_size,
             reason="size_mismatch" if self.failed else "downloaded")

    def progress(self, bytes_total, bytes_downloaded, bytes_per_second):
        now = time.monotonic()
        if now - self.last_update >= 0.2:
            self.last_update = now
            emit("progress", total=bytes_total, downloaded=bytes_downloaded,
                 speed=bytes_per_second)


class CountJob(job.Job):
    """Use the same extractor and filters, without fetching file contents."""
    def __init__(self, url, parent=None):
        super().__init__(url, parent)
        self.count = self.bytes_total = self.known_sizes = 0
        self.excluded = {"images": 0, "videos": 0, "other": 0}

    def handle_url(self, url, kwdict):
        if not selected(kwdict):
            self.excluded[file_type(kwdict.get("extension", ""))] += 1
            return
        self.count += 1
        size = kwdict.get("size")
        if isinstance(size, (int, float)) and size > 0:
            self.bytes_total += size
            self.known_sizes += 1
        emit("scanning", count=self.count)

    def handle_queue(self, url, kwdict):
        # Bunkr currently emits file messages directly. Fail rather than undercount.
        raise RuntimeError("Unexpected nested album. Please use its direct album link.")


class DownloadJob(job.DownloadJob):
    def handle_url(self, url, kwdict):
        if not selected(kwdict):
            return
        self.out.expected_size = kwdict.get("size") or 0
        self.out.finished = False
        self.out.failed = False
        self.pathfmt.set_filename(kwdict)
        self.pathfmt.build_path()
        local = Path(self.pathfmt.path)
        # History alone cannot prove that a moved/deleted file still exists.
        if self.out.expected_size > 0 and local.is_file() and local.stat().st_size == self.out.expected_size:
            emit("skip", path=str(local), size=self.out.expected_size, reason="existing_verified")
            return
        super().handle_url(url, kwdict)
        if self.out.failed:
            self.status |= 4
        if not self.out.finished:
            self.status |= 4
            emit("failed", path=self.pathfmt.path or url, size=self.out.expected_size)


class ErrorCounter(logging.Handler):
    errors = 0

    def emit(self, record):
        self.errors += 1


def configure(destination, videos=True, images=True, other=True):
    SELECTION.update(videos=videos, images=images, other=other)
    output.initialize_logging(logging.INFO)
    config.set(("extractor",), "base-directory", str(destination))
    config.set(("extractor",), "archive", None)
    config.set(("extractor",), "skip", False)
    config.set(("extractor", "bunkr"), "filename", "{name|filename} [{id_url|id|slug}].{extension}")
    config.set(("extractor",), "path-restrict", "windows")
    config.set(("extractor",), "retries", 3)
    config.set(("extractor",), "timeout", 30)
    config.set(("downloader",), "retries", 3)
    config.set(("downloader",), "progress", 0.2)
    config.set(("extractor",), "image-filter", None)
    # This adapter is checked against the pinned gallery-dl version.
    output.select = ProgressOutput


def main():
    if sys.argv[1:] == ["--self-test-wait"]:
        emit("ready", pid=os.getpid())
        time.sleep(60)
        return 0
    destination, selection_json, mode, url = sys.argv[1:]
    selection = json.loads(selection_json)
    if mode not in ("scan", "download"):
        raise ValueError("Unknown engine mode")
    configure(destination, bool(selection["videos"]), bool(selection["images"]), bool(selection["other"]))
    errors = ErrorCounter(logging.ERROR)
    logging.getLogger().addHandler(errors)
    if mode == "scan":
        scan = CountJob(url)
        code = scan.run() or bool(errors.errors)
        emit("scan_result", count=scan.count, bytes_total=scan.bytes_total,
             known_sizes=scan.known_sizes, excluded=scan.excluded, ok=not code)
        return code
    return DownloadJob(url).run() or bool(errors.errors)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        emit("error", message=str(exc))
        sys.exit(1)
