[CmdletBinding()]
param([string]$Destination)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
if (-not (Test-Path .env)) { throw "VisualBliss .env is missing. Run INSTALL-VISUALBLISS.ps1 first." }
if (-not $Destination) { $Destination = Join-Path $env:USERPROFILE "VisualBliss-Backups" }
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
$destinationPath = (Resolve-Path $Destination).Path
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$volumes = @(
    'visualbliss-postgres',
    'visualbliss-redis',
    'visualbliss-wordpress-db',
    'visualbliss-wordpress',
    'visualbliss-assets'
)
$archives = @()

$services = @('studio', 'postgres', 'redis', 'wordpress', 'wordpress-db')
& docker compose --env-file .env stop @services
if ($LASTEXITCODE -ne 0) { throw "Could not stop VisualBliss services for a consistent volume snapshot." }
try {
    foreach ($name in $volumes) {
        $volume = "visualbliss-enterprise_$name"
        & docker volume inspect $volume *> $null
        if ($LASTEXITCODE -ne 0) { throw "Required Docker volume '$volume' does not exist." }

        $archiveName = "$name-$stamp.tar.gz"
        & docker run --rm `
            --mount "type=volume,source=$volume,target=/data,readonly" `
            --mount "type=bind,source=$destinationPath,target=/backup" `
            alpine:3.21 sh -c "tar -czf '/backup/$archiveName' -C /data ."
        if ($LASTEXITCODE -ne 0) { throw "Backup failed for Docker volume '$volume'." }
        $archives += [pscustomobject]@{ volume = $name; archive = $archiveName }
    }

    $manifest = [pscustomobject]@{
        formatVersion = 1
        createdAt = (Get-Date).ToUniversalTime().ToString('o')
        archives = $archives
        credentialsIncluded = $false
    }
    $manifest | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 (Join-Path $destinationPath "manifest-$stamp.json")
    Write-Host "Backed up $($archives.Count) VisualBliss volumes to $destinationPath"
    Write-Warning "Secrets from .env are intentionally excluded; preserve them using your approved secret-management process."
}
finally {
    & docker compose --env-file .env start @services
    if ($LASTEXITCODE -ne 0) { throw "Backup completed or failed, but VisualBliss services could not be restarted." }
}
