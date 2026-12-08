[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ManifestPath
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) {
    throw "Backup manifest not found: $ManifestPath"
}

$manifestFile = (Resolve-Path -LiteralPath $ManifestPath).Path
$backupDir = Split-Path -Parent $manifestFile
$manifest = Get-Content -LiteralPath $manifestFile -Raw | ConvertFrom-Json
$requiredVolumes = @(
    'visualbliss-postgres',
    'visualbliss-redis',
    'visualbliss-wordpress-db',
    'visualbliss-wordpress',
    'visualbliss-assets'
)

$foundVolumes = @($manifest.archives | ForEach-Object { $_.volume })
foreach ($req in $requiredVolumes) {
    if ($foundVolumes -notcontains $req) {
        throw "Manifest is missing required volume '$req'."
    }
}

$restoreScript = Join-Path $PSScriptRoot 'RESTORE-VISUALBLISS.ps1'
$results = @()

foreach ($entry in $manifest.archives) {
    $archivePath = Join-Path $backupDir $entry.archive
    if (-not (Test-Path -LiteralPath $archivePath -PathType Leaf)) {
        throw "Archive missing for volume '$($entry.volume)': $archivePath"
    }

    if ($entry.sha256) {
        $actualHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actualHash -ne $entry.sha256.ToLowerInvariant()) {
            throw "SHA-256 checksum mismatch for '$($entry.archive)'."
        }
    }

    $drillId = ([guid]::NewGuid().ToString('N')).ToLowerInvariant()
    $drillVolume = "visualbliss-enterprise_restore-drill-$drillId"
    & docker volume create $drillVolume | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not create isolated drill volume '$drillVolume'." }

    try {
        & $restoreScript -Archive $archivePath -Volume $entry.volume -IsolatedTargetVolume $drillVolume -Confirm:$false
        $fileCount = & docker run --rm --mount "type=volume,source=$drillVolume,target=/data,readonly" alpine:3.21 sh -c "find /data -mindepth 1 | wc -l"
        if ($LASTEXITCODE -ne 0) { throw "Could not verify restored contents in '$drillVolume'." }
        $results += [pscustomobject]@{
            volume = $entry.volume
            archive = $entry.archive
            verifiedSha256 = [bool]$entry.sha256
            restoredEntries = [int]($fileCount.Trim())
            status = 'passed'
        }
    }
    finally {
        & docker volume rm -f $drillVolume *> $null
    }
}

Write-Host "Completed isolated restore drill across all $($results.Count) VisualBliss volumes:"
$results | Format-Table -AutoSize
