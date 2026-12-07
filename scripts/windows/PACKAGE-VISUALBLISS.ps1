[CmdletBinding()]
param([string]$Destination = "$env:USERPROFILE\Downloads\VisualBliss-Release")
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
$enterprise = Join-Path $Destination 'VisualBliss-Enterprise-1.0.0.zip'
$connector = Join-Path $Destination 'VisualBliss-WordPress-Connector.zip'
$theme = Join-Path $Destination 'VisualBliss-WordPress-Theme.zip'
$staging = Join-Path ([IO.Path]::GetTempPath()) ("VisualBliss-Release-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $staging | Out-Null
try {
    foreach ($source in @('apps','packages','prisma','scripts','wordpress','docs','tests')) {
        if (Test-Path $source) {
            $destinationPath = Join-Path $staging $source
            & robocopy (Join-Path $root $source) $destinationPath /E /NFL /NDL /NJH /NJS /NP /XD node_modules .next dist coverage test-results playwright-report .turbo .cache out /XF .env '.env.*' '*.log'
            if ($LASTEXITCODE -ge 8) { throw "Failed to stage $source (robocopy exit code $LASTEXITCODE)" }
        }
    }
    foreach ($source in @('.dockerignore','docker-compose.yml','package.json','package-lock.json','tsconfig.json','.env.example','README.md','TASKTREE.md','tasktree.json','IMPLEMENTATION-STATUS.md','ACCEPTANCE-REPORT.md','KNOWN_UNKNOWNS.md','ARCHITECTURE.md','DECISION-LOG.md','RELEASE-MANIFEST.json','SWOT-GAP-REMEDIATION.md','eslint.config.mjs','vitest.config.ts','playwright.config.ts','.gitignore')) {
        if (Test-Path $source) { Copy-Item -Force $source $staging }
    }
    Compress-Archive -Force -Path (Join-Path $staging '*') -DestinationPath $enterprise
} finally {
    if (Test-Path $staging) { Remove-Item -Recurse -Force $staging }
}
Compress-Archive -Force -Path 'wordpress\plugins\visualbliss-connector' -DestinationPath $connector
Compress-Archive -Force -Path 'wordpress\themes\visualbliss' -DestinationPath $theme
$checksums = foreach ($zip in $enterprise,$connector,$theme) {
    $hash = Get-FileHash $zip -Algorithm SHA256
    '{0}  {1}' -f $hash.Hash,(Split-Path -Leaf $zip)
}
$checksums | Set-Content -Encoding ascii (Join-Path $Destination 'SHA256SUMS.txt')
foreach ($zip in $enterprise,$connector,$theme) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($zip)
    try {
        if ($archive.Entries.Count -eq 0) { throw "Release archive is empty: $zip" }
        foreach ($entry in $archive.Entries) {
            $stream = $entry.Open()
            try { $stream.CopyTo([System.IO.Stream]::Null) } finally { $stream.Dispose() }
        }
    } finally {
        $archive.Dispose()
    }
}
Write-Host "Release artifacts created in $Destination"
