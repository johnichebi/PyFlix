$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$buildRoot = if ($env:PYFLIX_BUILD_ROOT) { Join-Path $env:PYFLIX_BUILD_ROOT 'backend-build' } else { Join-Path $repoRoot 'backend-build' }
$envFile = Join-Path $repoRoot 'app/.env'
if (-not (Test-Path -LiteralPath $envFile)) { throw "Missing app/.env required for the configured beta build." }

Push-Location $repoRoot
try {
    py -3.11 -m PyInstaller `
        --noconfirm `
        --clean `
        --onedir `
        --name pyflix-backend `
        --distpath (Join-Path $buildRoot 'dist') `
        --workpath (Join-Path $buildRoot 'work') `
        --specpath $buildRoot `
        --add-data "$envFile;app" `
        --collect-submodules app `
        --collect-submodules scripts `
        --collect-all uvicorn `
        --collect-all groq `
        --collect-all tmdbsimple `
        --collect-all guessit `
        --collect-all babelfish `
        --collect-all qbittorrentapi `
        --hidden-import uvicorn.logging `
        --hidden-import uvicorn.loops.auto `
        --hidden-import uvicorn.protocols.http.auto `
        --hidden-import uvicorn.lifespan.on `
        scripts/pyflix_runtime.py
    if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}
