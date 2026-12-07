[CmdletBinding()]
param()
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$failed = $false
if (-not (Test-Path .env)) {
    Write-Error "VisualBliss .env is missing. Run INSTALL-VISUALBLISS.ps1 first."
    exit 1
}
$envMap = @{}
Get-Content .env -ErrorAction SilentlyContinue | ForEach-Object { $p=$_ -split '=',2; if($p.Count -eq 2){$envMap[$p[0]]=$p[1]} }
& docker info *> $null
if ($LASTEXITCODE -ne 0) { Write-Error "Docker engine is unavailable."; exit 1 }
& docker compose --env-file .env config --quiet
if ($LASTEXITCODE -ne 0) { Write-Error "Docker Compose configuration is invalid."; exit 1 }
& docker compose --env-file .env ps
if ($LASTEXITCODE -ne 0) { $failed=$true }
foreach ($service in @('postgres', 'redis', 'studio', 'wordpress-db', 'wordpress')) {
    $container = & docker compose --env-file .env ps -q $service
    if ($LASTEXITCODE -ne 0 -or -not $container) { Write-Host "FAIL container $service is not running"; $failed=$true; continue }
    $health = & docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' $container
    if ($LASTEXITCODE -ne 0 -or $health -ne 'healthy') { Write-Host "FAIL container $service health [$health]"; $failed=$true }
    else { Write-Host "PASS container $service [$health]" }
}
foreach ($url in @("http://localhost:$($envMap['VISUALBLISS_STUDIO_PORT'])/api/health","http://localhost:$($envMap['VISUALBLISS_API_PORT'])/api/health","http://localhost:$($envMap['WORDPRESS_PORT'])/","http://localhost:$($envMap['WORDPRESS_PORT'])/wp-admin/")) {
    try { $response=Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 15; Write-Host "PASS $url [$($response.StatusCode)]" } catch { Write-Host "FAIL $url [$($_.Exception.Message)]"; $failed=$true }
}
if ($failed) { exit 1 }
Write-Host "VisualBliss deployment verification passed."
