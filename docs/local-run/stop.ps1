$ErrorActionPreference = 'Stop'
& 'C:\msys64\ucrt64\bin\python.exe' -X utf8 (Join-Path $PSScriptRoot 'site.py') stop
if ($LASTEXITCODE -ne 0) { throw 'Dormly stop failed. See Dormly-local-runtime logs.' }
