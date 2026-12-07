[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
docker compose --env-file .env up -d
if ($LASTEXITCODE -ne 0) { throw "VisualBliss could not be started." }
