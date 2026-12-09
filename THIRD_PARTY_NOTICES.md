# Third-party software

Bunkr Harbor is licensed under GPL-3.0-or-later. It is an independent project
and is not affiliated with Bunkr.

The bundled extraction/download helper uses gallery-dl 1.32.22, copyright
Mike Fährmann and contributors, licensed under GPL-2.0-or-later.
Its original license is in `licenses/gallery-dl.txt`.
Source: https://github.com/mikf/gallery-dl/tree/v1.32.22
The integration source is `worker.py`; no gallery-dl source is modified.
To obtain the complete pinned engine source and dependencies, run
`python -m pip download --no-binary :all: -r requirements.txt`.

Tauri and its JavaScript API are MIT/Apache-2.0 licensed; Vite is MIT licensed.
Rust dependency versions are recorded in `src-tauri/Cargo.lock` and JavaScript
dependencies in `package-lock.json`, with upstream license metadata.

Python is PSF licensed. The helper also bundles Requests (Apache-2.0),
urllib3 (MIT), idna (BSD-3-Clause), charset-normalizer (MIT), certifi (MPL-2.0),
and PyInstaller's bootloader (GPL with the bootloader exception).
Installed Python distribution license texts are included under `licenses/`
in release archives. Python's license is included there as well.

ZeroHackz/BunkrDownloader-Portable was inspected as a feature benchmark;
no code or assets were copied from that project.
