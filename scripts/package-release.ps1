$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$releaseDir = Join-Path $PWD 'build/release'
$portableDir = Join-Path $releaseDir 'Bunkr-Harbor-portable'
New-Item -ItemType Directory -Force $portableDir | Out-Null
Copy-Item -LiteralPath 'src-tauri/target/release/bunkr-harbor.exe' -Destination $portableDir
Copy-Item -LiteralPath 'src-tauri/binaries/bunkr-engine-x86_64-pc-windows-msvc.exe' -Destination (Join-Path $portableDir 'bunkr-engine.exe')
Copy-Item -LiteralPath 'LICENSE','THIRD_PARTY_NOTICES.md','README.md' -Destination $portableDir
Copy-Item -LiteralPath 'licenses' -Destination $portableDir -Recurse -Force
$installer = Get-ChildItem 'src-tauri/target/release/bundle/nsis/*-setup.exe' | Select-Object -First 1
if (-not $installer) { throw 'Installer not found. Run npm run tauri build.' }
Copy-Item -LiteralPath $installer.FullName -Destination (Join-Path $releaseDir 'Bunkr-Harbor-0.2.0-windows-x64-setup.exe')
$zipPath = Join-Path $releaseDir 'Bunkr-Harbor-0.2.0-windows-x64-portable.zip'
Compress-Archive -LiteralPath $portableDir -DestinationPath $zipPath -Force
$hashes = Get-ChildItem -LiteralPath $releaseDir -File | Where-Object { $_.Extension -in '.exe','.zip' } | ForEach-Object {
    $hash = Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256
    "$($hash.Hash.ToLower())  $($_.Name)"
}
[IO.File]::WriteAllLines((Join-Path $releaseDir 'SHA256SUMS.txt'),$hashes,(New-Object Text.UTF8Encoding $false))
Write-Output "Release files: $releaseDir"
