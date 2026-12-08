[CmdletBinding()]
param([switch]$SkipPull)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root

function Fail([string]$Message) { Write-Error "VisualBliss install failed: $Message"; exit 1 }
function New-Secret([int]$Bytes = 32) { return [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes($Bytes)).ToLowerInvariant() }
function Test-Port([int]$Port) {
    $listener = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
    return $null -ne $listener
}
$reservedPorts = [System.Collections.Generic.HashSet[int]]::new()
function Resolve-Port([int]$Preferred) {
    for ($port = $Preferred; $port -le $Preferred + 100; $port++) {
        if (-not (Test-Port $port) -and -not $reservedPorts.Contains($port)) {
            [void]$reservedPorts.Add($port)
            return $port
        }
    }
    Fail "No free port found near $Preferred"
}
function Test-VisualBlissPort([int]$Port) {
    $publishedPorts = docker ps --filter "label=com.docker.compose.project=visualbliss-enterprise" --format '{{.Ports}}' 2>$null
    if ($LASTEXITCODE -ne 0) { return $false }
    return [bool]($publishedPorts | Where-Object { $_ -match "(?:127\.0\.0\.1|0\.0\.0\.0|\[::\]):$Port->" })
}
function Select-Port([string]$Configured, [int]$Preferred) {
    $existingPort = 0
    if ([int]::TryParse($Configured, [ref]$existingPort) -and $existingPort -gt 0 -and $existingPort -le 65535 -and -not $reservedPorts.Contains($existingPort)) {
        if (-not (Test-Port $existingPort) -or (Test-VisualBlissPort $existingPort)) {
            [void]$reservedPorts.Add($existingPort)
            return $existingPort
        }
    }
    return Resolve-Port $Preferred
}

if ($PSVersionTable.PSVersion.Major -lt 7) { Fail "PowerShell 7 or newer is required." }
& docker version *> $null
if ($LASTEXITCODE -ne 0) { Fail "Docker Desktop or Docker engine is unavailable." }
& docker compose version *> $null
if ($LASTEXITCODE -ne 0) { Fail "Docker Compose is unavailable." }
& docker info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) { Fail "Docker engine is not running." }

Write-Host "Inventorying Docker resources..."
docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}'
docker ps -a --format '{{.Names}} {{.Image}} {{.Ports}}'
docker volume ls --format '{{.Name}}'
docker network ls --format '{{.Name}}'

$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) { Copy-Item (Join-Path $root '.env.example') $envFile }
$envValues = @{}
Get-Content $envFile | Where-Object { $_ -and $_ -notmatch '^\s*#' } | ForEach-Object {
    $parts = $_ -split '=', 2
    if ($parts.Count -eq 2) { $envValues[$parts[0].Trim()] = $parts[1].Trim() }
}
$keys = @('POSTGRES_PASSWORD','WORDPRESS_DB_PASSWORD','WORDPRESS_DB_ROOT_PASSWORD','WORDPRESS_ADMIN_PASSWORD','AUTH_SECRET','WORDPRESS_SERVICE_TOKEN','SCRAPER_WORKER_TOKEN','VISUALBLISS_ADMIN_PASSWORD')
foreach ($key in $keys) {
    if (-not $envValues[$key] -or $envValues[$key] -match 'replace-with|^$') { $envValues[$key] = New-Secret }
}
$envValues['POSTGRES_DB'] = 'visualbliss'
$envValues['POSTGRES_USER'] = 'visualbliss'
$envValues['WORDPRESS_ADMIN_USER'] = 'visualbliss-admin'
$envValues['WORDPRESS_ADMIN_EMAIL'] = 'admin@visualbliss.local'
$envValues['VISUALBLISS_ADMIN_EMAIL'] = 'admin@visualbliss.local'
foreach ($key in @('WORDPRESS_PORT','VISUALBLISS_STUDIO_PORT','VISUALBLISS_API_PORT','VISUALBLISS_POSTGRES_PORT')) {
    $preferred = switch ($key) {
        'WORDPRESS_PORT' {2050}
        'VISUALBLISS_STUDIO_PORT' {2051}
        'VISUALBLISS_API_PORT' {2052}
        'VISUALBLISS_POSTGRES_PORT' {2054}
    }
    $envValues[$key] = [string](Select-Port $envValues[$key] $preferred)
}
$envValues['VISUALBLISS_APP_ORIGIN'] = "http://localhost:$($envValues['VISUALBLISS_STUDIO_PORT'])"
$envValues.GetEnumerator() | ForEach-Object { '{0}={1}' -f $_.Key,$_.Value } | Set-Content -Encoding ascii $envFile

Write-Host "Reusing compatible local images and pulling only missing images..."
foreach ($image in @('postgres:17-alpine', 'redis:8-alpine', 'mariadb:11', 'wordpress:6.8-apache', 'wordpress:cli-php8.3')) {
    & docker image inspect $image *> $null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "Reusing $image"
        continue
    }
    if ($SkipPull) { Fail "Required image '$image' is missing and -SkipPull was specified." }
    & docker pull $image
    if ($LASTEXITCODE -ne 0) { Fail "Could not pull required image '$image'." }
}

docker compose --env-file $envFile up -d --build
if ($LASTEXITCODE -ne 0) { Fail "Docker Compose startup failed." }

docker compose --env-file $envFile exec -T postgres sh -c 'until pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"; do sleep 2; done'
if ($LASTEXITCODE -ne 0) { Fail "PostgreSQL did not become ready." }

Write-Host "Deploying migrations..."
npm install
if ($LASTEXITCODE -ne 0) { Fail "Dependency installation failed." }
npm run db:generate
if ($LASTEXITCODE -ne 0) { Fail "Prisma client generation failed." }
$env:DATABASE_URL = "postgresql://visualbliss:$($envValues['POSTGRES_PASSWORD'])@localhost:$($envValues['VISUALBLISS_POSTGRES_PORT'])/visualbliss"
npm run db:migrate
if ($LASTEXITCODE -ne 0) { Fail "Database migrations failed." }
npm run db:seed
if ($LASTEXITCODE -ne 0) { Fail "VisualBliss administrator and tenant seed failed." }

Write-Host "Verifying HTTP endpoints..."
$studio = "http://localhost:$($envValues['VISUALBLISS_STUDIO_PORT'])"
$wordpress = "http://localhost:$($envValues['WORDPRESS_PORT'])"
for ($attempt=0; $attempt -lt 60; $attempt++) {
    try { if ((Invoke-WebRequest -Uri "$studio/api/health" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { break } } catch {}
    Start-Sleep -Seconds 2
}
Write-Host "VisualBliss Studio: $studio"
Write-Host "VisualBliss API: http://localhost:$($envValues['VISUALBLISS_API_PORT'])"
Write-Host "WordPress: $wordpress"
Start-Process $studio
Start-Process $wordpress
Start-Process "$studio"
