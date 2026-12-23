$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'

# Bun compiles the server that ships to users, so the download is pinned to one
# version and checked against the hash published in that release's SHASUMS256.txt.
# To upgrade: change both values together.
$bunVersion = "1.3.14"
$expectedSha256 = "0a0620930b6675d7ba440e81f4e0e00d3cfbe096c4b140d3fff02205e9e18922"

$out = "src-tauri\sidecars\bun-windows-x64.zip"
$url = "https://github.com/oven-sh/bun/releases/download/bun-v$bunVersion/bun-windows-x64.zip"
Write-Host "Downloading bun v$bunVersion..."
Invoke-WebRequest -Uri $url -OutFile $out
$size = (Get-Item $out).Length
Write-Host "Downloaded $size bytes to $out"

$actualSha256 = (Get-FileHash -Path $out -Algorithm SHA256).Hash.ToLower()
if ($actualSha256 -ne $expectedSha256.ToLower()) {
  Remove-Item -Force $out
  throw "bun download failed its SHA-256 check (expected $expectedSha256, got $actualSha256). Nothing was installed."
}
Write-Host "SHA-256 verified."

Write-Host "Extracting..."
Expand-Archive -Force $out "src-tauri\sidecars\bun-tmp"
$bunSrc = "src-tauri\sidecars\bun-tmp\bun-windows-x64\bun.exe"
$bunDst = "src-tauri\sidecars\bun.exe"
Move-Item -Force $bunSrc $bunDst
Remove-Item -Recurse -Force "src-tauri\sidecars\bun-tmp"
Remove-Item -Force $out
$sz = (Get-Item $bunDst).Length
Write-Host "bun.exe ready: $sz bytes"
