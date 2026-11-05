# Sobe o Kommex no Windows e garante o QZ Tray, que lista as impressoras deste computador.
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
& (Join-Path $PSScriptRoot 'install-qz-tray.ps1')
Push-Location $root
try {
  docker compose up -d
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  Pop-Location
}
