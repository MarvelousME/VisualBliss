[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
docker compose --env-file .env up -d --build
if ($LASTEXITCODE -ne 0) { throw "Repair could not recreate unavailable services." }
docker compose --env-file .env ps
if ($LASTEXITCODE -ne 0) { throw "Could not read VisualBliss service status after repair." }
