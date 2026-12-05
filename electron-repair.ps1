$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot 'desktop')
$electron = Join-Path (Get-Location) 'node_modules/electron'
$version = (Get-Content "$electron/package.json" -Raw | ConvertFrom-Json).version
$arch = (node -p process.arch).Trim()
$name = "electron-v$version-win32-$arch.zip"
$zip = Get-ChildItem "$env:LOCALAPPDATA/electron/Cache" -Filter $name -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $zip) { throw 'Electron archive not found. Check internet and run setup again.' }
$expected = (Get-Content "$electron/checksums.json" -Raw | ConvertFrom-Json).$name
if (-not $expected -or (Get-FileHash $zip.FullName -Algorithm SHA256).Hash -ne $expected) { throw 'Electron archive checksum mismatch.' }
Expand-Archive -LiteralPath $zip.FullName -DestinationPath "$electron/dist" -Force
Set-Content "$electron/path.txt" -Value 'electron.exe' -NoNewline -Encoding ascii
