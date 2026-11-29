param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$workspace = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$site = Join-Path (Split-Path $workspace -Parent) 'Dormly-local'
$runtime = Join-Path (Split-Path $workspace -Parent) 'Dormly-local-runtime'
$patch = Join-Path $workspace 'changes\block-switch.patch'
$python = 'C:\msys64\ucrt64\bin\python.exe'
$launcher = Join-Path $PSScriptRoot 'site.py'
$expected = '76bf3aac62b65a81dee06ace84b56ae43cbc854e'

if (-not (Test-Path -LiteralPath $patch) -or -not (Test-Path -LiteralPath $site)) {
    throw 'Local application or feature patch is missing.'
}
$revision = & git -C $site rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $revision.Trim() -ne $expected) {
    throw 'Preview uses another base revision. Review the patch before applying it.'
}
$featureState = Join-Path $runtime 'block-switch-feature.json'
if (Test-Path -LiteralPath $featureState) {
    & git -C $site apply --reverse --check $patch
    if ($LASTEXITCODE -ne 0) { throw 'Installed feature differs from this patch. No source was replaced.' }
    Write-Output 'Block switching is already installed. Refresh the site.'
    exit 0
}
$sourceChanges = & git -C $site status --porcelain
if ($LASTEXITCODE -ne 0 -or $sourceChanges) {
    throw 'Preview has local source changes. They were not replaced.'
}
& git -C $site apply --check $patch
if ($LASTEXITCODE -ne 0) { throw 'Patch does not match the local application.' }
if ($CheckOnly) { Write-Output 'Patch compatibility check passed.'; exit 0 }

$backup = Join-Path $runtime ('source-before-block-switch-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backup | Out-Null
Copy-Item -LiteralPath (Join-Path $site 'client\live.js') -Destination (Join-Path $backup 'live.js')
Copy-Item -LiteralPath (Join-Path $site 'server\modules\groups.ts') -Destination (Join-Path $backup 'groups.ts')
& $python -X utf8 $launcher stop
if ($LASTEXITCODE -ne 0) { throw 'Preview could not stop; patch was not applied.' }
& git -C $site apply $patch
if ($LASTEXITCODE -ne 0) {
    & $python -X utf8 $launcher start
    throw 'Patch failed. Original source was retained; inspect the preview status.'
}
@{
    baseCommit = $expected
    patchSha256 = (Get-FileHash -LiteralPath $patch -Algorithm SHA256).Hash.ToLowerInvariant()
    appliedAt = (Get-Date).ToString('o')
    sourceBackup = $backup
} | ConvertTo-Json | Set-Content -LiteralPath $featureState -Encoding utf8
& $python -X utf8 $launcher start
if ($LASTEXITCODE -ne 0) { throw 'Feature is installed, but preview startup failed. Inspect runtime logs.' }
Write-Output 'Block switching is enabled. Refresh http://127.0.0.1:3000/app/block'
