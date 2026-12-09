$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not (Test-Path '.venv/Scripts/python.exe')) {
    if ($env:pythonLocation) {
        & (Join-Path $env:pythonLocation 'python.exe') -m venv .venv
    } else {
        py -3 -m venv .venv
    }
    if ($LASTEXITCODE -ne 0) { throw 'Python environment setup failed.' }
}
& .venv/Scripts/python.exe -m pip install -r requirements.txt 'pyinstaller==6.20.0'
if ($LASTEXITCODE -ne 0) { throw 'Engine dependency installation failed.' }
& .venv/Scripts/python.exe scripts/collect-licenses.py
if ($LASTEXITCODE -ne 0) { throw 'License collection failed.' }
& .venv/Scripts/python.exe -m PyInstaller --noconfirm --clean --onefile --console --collect-all gallery_dl --name bunkr-engine --distpath build/engine --workpath build/pyinstaller --specpath build worker.py
if ($LASTEXITCODE -ne 0) { throw 'Engine packaging failed.' }
New-Item -ItemType Directory -Force src-tauri/binaries | Out-Null
$targetTriple = ((rustc -vV | Select-String '^host:').ToString() -replace '^host:\s*', '').Trim()
Copy-Item -LiteralPath 'build/engine/bunkr-engine.exe' -Destination "src-tauri/binaries/bunkr-engine-$targetTriple.exe"
