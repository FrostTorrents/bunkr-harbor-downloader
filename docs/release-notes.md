Bunkr Harbor is a free, open-source Bunkr album and video downloader for Windows,
built with Rust and Tauri and a bundled gallery-dl download helper.

- Dark, single-screen workspace with a custom lighthouse icon.
- Scan all links first, then show selected file counts, remaining files and a
  queue-wide estimated finish time.
- Separate Videos, Images and Other files checkboxes; all start enabled.
- Clear distinction between excluded files, verified files already on disk,
  and failed transfers.
- Deleted or truncated files download again. Old download-history entries
  cannot hide missing files.
- Immediate Stop terminates the whole engine process group, including the
  packaged worker. Partial transfers resume where the server supports ranges.
- Import text lists, remember local settings and retry unfinished links.
- No donation links, account or app telemetry.

Download the installer, or extract the portable ZIP and run `bunkr-harbor.exe`.
Keep the portable engine beside the app. Windows 10/11 x64 and WebView2 are
required. These binaries are unsigned.

Tests cover local HTTP transfers, byte-range resume, missing/truncated files,
filtering, URL normalization, ETA math, changing album counts and terminating
the actual packaged engine descendant. Rust Clippy and formatting checks pass.

Live Bunkr albums have not been validated in this build. Host changes or
anti-bot challenges may affect extraction. Downloads are sequential; this
release does not claim feature or speed superiority over other downloaders.
