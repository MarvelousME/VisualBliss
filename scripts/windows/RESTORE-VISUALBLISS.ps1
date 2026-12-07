[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
    [Parameter(Mandatory)][string]$Archive,
    [Parameter(Mandatory)][ValidateSet('visualbliss-postgres', 'visualbliss-redis', 'visualbliss-wordpress-db', 'visualbliss-wordpress', 'visualbliss-assets')][string]$Volume,
    [ValidatePattern('^visualbliss-enterprise_restore-drill-[a-f0-9]{32}$')][string]$IsolatedTargetVolume
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Archive -PathType Leaf)) { throw "Backup archive not found." }
$archivePath = (Resolve-Path -LiteralPath $Archive).Path
$archiveDirectory = Split-Path -Parent $archivePath
$archiveName = Split-Path -Leaf $archivePath
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root

$isIsolated = -not [string]::IsNullOrWhiteSpace($IsolatedTargetVolume)
$dockerVolume = if ($isIsolated) { $IsolatedTargetVolume } else { "visualbliss-enterprise_$Volume" }
$services = if ($isIsolated) { @() } else {
    switch ($Volume) {
        'visualbliss-postgres' { @('studio', 'postgres') }
        'visualbliss-redis' { @('studio', 'redis') }
        'visualbliss-wordpress-db' { @('wordpress', 'wordpress-db') }
        'visualbliss-wordpress' { @('wpcli', 'wordpress') }
        'visualbliss-assets' { @('studio') }
    }
}

if ($PSCmdlet.ShouldProcess("$dockerVolume (target contents will be replaced)", "Restore from $archiveName")) {
    & docker volume inspect $dockerVolume *> $null
    if ($LASTEXITCODE -ne 0) { throw "Required Docker volume '$dockerVolume' does not exist." }

    if (-not $isIsolated) {
        & docker compose --env-file .env stop @services
        if ($LASTEXITCODE -ne 0) { throw "Could not stop services that use '$dockerVolume'." }
    }

    try {
        & docker run --rm `
            --mount "type=volume,source=$dockerVolume,target=/data" `
            --mount "type=bind,source=$archiveDirectory,target=/backup,readonly" `
            alpine:3.21 sh -c "tar -tzf '/backup/$archiveName' >/dev/null && find /data -mindepth 1 -maxdepth 1 -exec rm -rf {} + && tar -xzf '/backup/$archiveName' -C /data"
        if ($LASTEXITCODE -ne 0) { throw "Restore failed for Docker volume '$dockerVolume'." }
    }
    finally {
        if (-not $isIsolated) {
            & docker compose --env-file .env start @services
            if ($LASTEXITCODE -ne 0) { throw "Restore ran, but dependent services could not be restarted." }
        }
    }
    Write-Host "Restored '$Volume' from $archivePath"
}
