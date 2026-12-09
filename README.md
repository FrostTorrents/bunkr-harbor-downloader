# Bunkr Harbor — Bunkr Album & Video Downloader

A Windows **Bunkr downloader** built with **Rust and Tauri**, with a dark
interface for downloading albums, videos, images and other files.
The main controls fit in one window; only long link lists and Activity scroll.

## Download

Get the Windows installer or portable ZIP from
[Releases](https://github.com/FrostTorrents/bunkr-harbor-downloader/releases).
The portable ZIP contains the app and its download engine; keep them together.
No separate Python installation is required. Windows 10/11 x64 and WebView2
are required; the installer can install WebView2 if it is missing.

## Use

1. Paste Bunkr album or individual file links, or import a `.txt` list.
2. Choose a download folder. Videos, Images and Other files start enabled.
3. Click **Scan & download**. Every link is scanned before transfers begin.
4. Watch file counts, queue progress, transfer speed and the estimated finish.

**Stop** interrupts the active helper process immediately. Partial downloads
remain on disk and resume when the server supports byte ranges. Use **Retry
unfinished links** after a failure or stop. Existing complete files in those
links are checked again and skipped without downloading.

Your links, destination and file-type preferences are stored locally in the
app's WebView profile. No telemetry, account or donations are included.
Ctrl+Enter starts the queue.

## How skipping works

- **Already on disk:** a local file exists and its size matches Bunkr's metadata.
- **Excluded:** its file type is unchecked. Images and other files have their
  own counters and do not inflate the selected queue's remaining count.
- **Failed:** a transfer did not complete; it is never counted as saved.

The app does **not** trust old `.downloads.sqlite3` history to prove a file
exists. Deleted or truncated files download again. Old history files can stay
where they are; this version ignores them. If metadata has no trustworthy size,
the app downloads again rather than assuming an existing file is complete.
Unique Bunkr IDs are included in filenames to avoid same-name collisions.
The first run of Harbor may therefore download files saved under the old
prototype's naming convention again.

## Estimates and limitations

Queue ETA uses total bytes and observed speed when all file sizes are known,
otherwise observed time per file and current-file progress. It is an estimate,
not a guaranteed finish time. Scanning large albums takes time, because the
extractor resolves each file. Album pages are read again before downloading
to obtain fresh media links; edits to the remote album can change the count.
Overlapping album/file links may be counted twice, although verified existing
files will not be downloaded twice.

Downloads are sequential in this version. There is no multi-connection
acceleration or Linux/macOS package. Host changes, deleted files, expired links,
maintenance and anti-bot challenges can prevent downloads. No CAPTCHA bypass
or authentication automation is included. Download only files you may access.

## Build from source

Requires Windows x64, Node.js 22+, Rust (MSVC), Visual Studio C++ Build Tools,
WebView2 and Python 3.11–3.14 for building the bundled engine.

```powershell
npm ci
npm run engine
npm run tauri dev
```

To make an installer: `npm run tauri build`. Outputs are under
`src-tauri/target/release/bundle/nsis/`. `scripts/package-release.ps1` also
creates a portable ZIP and SHA-256 checksums under `build/release/`.

```powershell
npm test
.venv/Scripts/python.exe -m unittest -v
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

## Architecture

Rust owns input validation, the queue, process lifecycle, cancellation, native
dialogs and fixed external links. The frontend renders typed JSON events with
no remote content in the application WebView. A bundled Python helper uses
the pinned gallery-dl extractor, with a small adapter for counts, verified
file checks, filtering and progress. It is a Rust/Tauri app with a Python
download helper, not a pure Rust extractor.

The frontend is plain JavaScript and CSS without a UI framework. Dependencies
are recorded in lockfiles. Tests cover ETA math, selected/excluded counts,
URL validation, duplicate skipping, deleted/truncated file recovery and stop.

## Project comparison

[ZeroHackz/BunkrDownloader-Portable](https://github.com/ZeroHackz/BunkrDownloader-Portable)
was inspected as a benchmark. It already has portable builds, download
concurrency, filters, resumable transfers and Linux support. Harbor focuses
on a Tauri dark interface, preflight totals, a GUI queue ETA, immediate Stop,
verified local-file skipping and explicit filter explanations. It is not
claimed to beat that project on every feature or transfer speed.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE) and
[third-party notices](THIRD_PARTY_NOTICES.md). Independent software, not
affiliated with Bunkr.
