# Instala o QZ Tray 2.3.0 junto com o Kommex e deixa o programa aberto.
# O navegador so enxerga impressoras com esse programa escutando em localhost.
$ErrorActionPreference = 'Stop'

$Version = '2.3.0'
$Hashes = @{
  x86_64 = '7A44A50F679F0A1DAB6679E6C22158DD335511074F5FCC1B208B6F9CAF711BA7'
  arm64  = '10E308B91D84B637520EB36096CB6814B33A66F3CABC317CE776253E759BABC8'
}

function Test-Admin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-QzArch {
  if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { return 'arm64' }
  return 'x86_64'
}

function Get-QzTrayPath {
  $candidates = @(
    (Join-Path ${env:ProgramFiles} 'QZ Tray\qz-tray.exe'),
    (Join-Path ${env:ProgramW6432} 'QZ Tray\qz-tray.exe')
  )
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
  }
  return $null
}

function Install-QzTray {
  $arch = Get-QzArch
  $fileName = "qz-tray-$Version-$arch.exe"
  $url = "https://github.com/qzind/tray/releases/download/v$Version/$fileName"
  $cache = Join-Path $env:LOCALAPPDATA 'Kommex\installers'
  New-Item -ItemType Directory -Force -Path $cache | Out-Null
  $installer = Join-Path $cache $fileName

  $expected = $Hashes[$arch]
  $valid = $false
  if (Test-Path -LiteralPath $installer) {
    $actual = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash
    $valid = $actual -eq $expected
  }
  if (-not $valid) {
    Write-Output "Baixando QZ Tray $Version ($arch)..."
    & curl.exe -L --fail --retry 3 --output $installer $url
    if ($LASTEXITCODE -ne 0) { throw "Nao foi possivel baixar o QZ Tray." }
    $actual = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash
    if ($actual -ne $expected) { throw "O instalador do QZ Tray nao confere com o arquivo oficial." }
  }

  Write-Output "Instalando QZ Tray..."
  $process = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru
  if ($process.ExitCode -ne 0) { throw "O instalador do QZ Tray terminou com o codigo $($process.ExitCode)." }
}

function Test-QzPort {
  param([int]$Port)
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $client.Connect('127.0.0.1', $Port)
    return $true
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

function Start-QzTray {
  $tray = Get-QzTrayPath
  if (-not $tray) { throw "O QZ Tray nao foi encontrado depois da instalacao." }
  if (-not (Test-QzPort 8182) -and -not (Test-QzPort 8181)) {
    Start-Process -FilePath $tray | Out-Null
  }
  $deadline = (Get-Date).AddSeconds(40)
  do {
    $open = @(8182, 8181) | Where-Object {
      $client = New-Object System.Net.Sockets.TcpClient
      try { $client.Connect('127.0.0.1', $_); $true } catch { $false } finally { $client.Dispose() }
    }
    if ($open.Count -gt 0) {
      Write-Output "QZ Tray aberto."
      return
    }
    Start-Sleep -Milliseconds 500
  } while ((Get-Date) -lt $deadline)
  throw "O QZ Tray foi iniciado, mas ainda nao abriu a porta local."
}

$tray = Get-QzTrayPath
if (-not $tray) {
  if (-not (Test-Admin)) {
    $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    $elevated = Start-Process -FilePath 'powershell.exe' -ArgumentList $arguments -Verb RunAs -Wait -PassThru
    if ($elevated.ExitCode -ne 0) { throw "A instalacao do QZ Tray foi cancelada." }
    $tray = Get-QzTrayPath
    if (-not $tray) { throw "O QZ Tray nao ficou instalado." }
  } else {
    Install-QzTray
  }
}

Start-QzTray
