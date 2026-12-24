$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$manifest = Get-Content -Raw -LiteralPath (Join-Path $projectRoot "manifest.json") | ConvertFrom-Json
$version = $manifest.version
$stage = Join-Path $projectRoot ".release-stage"
$archive = Join-Path $projectRoot "sahayak-v$version-chrome.zip"

if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot "manifest.json") -Destination $stage
Copy-Item -LiteralPath (Join-Path $projectRoot "dist") -Destination $stage -Recurse
Copy-Item -LiteralPath (Join-Path $projectRoot "src") -Destination $stage -Recurse
if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $archive -CompressionLevel Optimal
Remove-Item -LiteralPath $stage -Recurse -Force
Write-Output "Created $archive"
