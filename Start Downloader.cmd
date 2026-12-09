@echo off
cd /d "%~dp0"
if exist "build\release\Bunkr-Harbor-portable\bunkr-harbor.exe" (
  start "" "build\release\Bunkr-Harbor-portable\bunkr-harbor.exe"
  exit /b
)
echo Download Bunkr Harbor from GitHub Releases, or build it:
echo npm ci
echo npm run engine
echo npm run tauri build
echo powershell -File scripts/package-release.ps1
pause
