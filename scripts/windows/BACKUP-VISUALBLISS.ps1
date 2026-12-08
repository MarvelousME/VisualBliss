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

        $archiveFullPath = Join-Path $destinationPath $archiveName
        $hash = (Get-FileHash -LiteralPath $archiveFullPath -Algorithm SHA256).Hash.ToLowerInvariant()
        $bytes = (Get-Item -LiteralPath $archiveFullPath).Length
        $archives += [pscustomobject]@{
            volume = $name
            archive = $archiveName
            sha256 = $hash
            bytes = $bytes
        }
    }

    $manifest = [pscustomobject]@{
        formatVersion = 2
        createdAt = (Get-Date).ToUniversalTime().ToString('o')
        archives = $archives
        credentialsIncluded = $false
    }
    $manifestPath = Join-Path $destinationPath "manifest-$stamp.json"
    $manifest | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 $manifestPath
    Write-Host "Backed up $($archives.Count) VisualBliss volumes to $destinationPath (manifest: $manifestPath)"
    Write-Warning "Secrets from .env are intentionally excluded; preserve them using your approved secret-management process."
}
finally {
    & docker compose --env-file .env start @services
    if ($LASTEXITCODE -ne 0) { throw "Backup completed or failed, but VisualBliss services could not be restarted." }
}
