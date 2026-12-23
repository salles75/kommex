$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$work = Join-Path $PSScriptRoot "output"
$cache = Join-Path $work "cache"
$stage = Join-Path $work "stage"
New-Item -ItemType Directory -Force -Path $cache, $stage | Out-Null

function Get-File($url, $destination) {
  if (Test-Path $destination) { return }
  Write-Host "Baixando $url"
  & curl.exe -L --fail --retry 3 -o $destination $url
  if ($LASTEXITCODE -ne 0) { throw "Não foi possível baixar $url" }
}

Add-Type -AssemblyName System.Drawing
function New-RoundPath($x, $y, $width, $height, $radius) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diameter = [Math]::Max(1, $radius * 2)
  $path.AddArc($x, $y, $diameter, $diameter, 180, 90)
  $path.AddArc(($x + $width - $diameter), $y, $diameter, $diameter, 270, 90)
  $path.AddArc(($x + $width - $diameter), ($y + $height - $diameter), $diameter, $diameter, 0, 90)
  $path.AddArc($x, ($y + $height - $diameter), $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-KommexIcon($path) {
  $sizes = @(16, 32, 48, 256)
  foreach ($size in $sizes) {
    $bitmap = New-Object System.Drawing.Bitmap $size, $size
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $scale = $size / 32.0
    $bg = New-RoundPath 0 0 ($size - 1) ($size - 1) (10 * $scale)
    $graphics.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 27, 62, 71))), $bg)
    $bar = New-RoundPath (6 * $scale) (7 * $scale) (7 * $scale) (18 * $scale) (2.5 * $scale)
    $graphics.FillPath([System.Drawing.Brushes]::White, $bar)
    $gold = New-RoundPath (16 * $scale) (7 * $scale) (10 * $scale) (7 * $scale) (2.5 * $scale)
    $graphics.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 244, 180, 60))), $gold)
    $mint = New-RoundPath (16 * $scale) (18 * $scale) (10 * $scale) (7 * $scale) (2.5 * $scale)
    $graphics.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 108, 221, 197))), $mint)
    $graphics.Dispose()
    $bitmap.Save((Join-Path $cache "icon-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
  }
  $stream = [System.IO.File]::Create($path)
  $writer = New-Object System.IO.BinaryWriter $stream
  $writer.Write([UInt16]0)
  $writer.Write([UInt16]1)
  $writer.Write([UInt16]$sizes.Count)
  $offset = 6 + (16 * $sizes.Count)
  $entries = @()
  foreach ($size in $sizes) {
    $bytes = [System.IO.File]::ReadAllBytes((Join-Path $cache "icon-$size.png"))
    $stored = if ($size -ge 256) { 0 } else { $size }
    $entries += @{ Size = $stored; Bytes = $bytes; Offset = $offset }
    $offset += $bytes.Length
  }
  foreach ($entry in $entries) {
    $writer.Write([byte]$entry.Size)
    $writer.Write([byte]$entry.Size)
    $writer.Write([byte]0)
    $writer.Write([byte]0)
    $writer.Write([UInt16]1)
    $writer.Write([UInt16]32)
    $writer.Write([UInt32]$entry.Bytes.Length)
    $writer.Write([UInt32]$entry.Offset)
  }
  foreach ($entry in $entries) { $writer.Write($entry.Bytes) }
  $writer.Dispose()
}

$icon = Join-Path $work "kommex.ico"
New-KommexIcon $icon

$webview = Join-Path $cache "webview2"
New-Item -ItemType Directory -Force -Path $webview | Out-Null
$webviewPackage = Join-Path $cache "webview2.nupkg"
Get-File "https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.2903.40" $webviewPackage
if (-not (Test-Path (Join-Path $webview "WebView2Loader.dll"))) {
  $webviewExtract = Join-Path $cache "webview2-pkg"
  if (Test-Path $webviewExtract) { Remove-Item $webviewExtract -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $webviewExtract | Out-Null
  & tar.exe -xf $webviewPackage -C $webviewExtract
  if ($LASTEXITCODE -ne 0) { throw "Não foi possível preparar a janela do Kommex." }
  Copy-Item (Join-Path $webviewExtract "lib\net462\Microsoft.Web.WebView2.Core.dll") $webview
  Copy-Item (Join-Path $webviewExtract "lib\net462\Microsoft.Web.WebView2.WinForms.dll") $webview
  Copy-Item (Join-Path $webviewExtract "runtimes\win-x64\native\WebView2Loader.dll") $webview
  Remove-Item $webviewExtract -Recurse -Force
}
Copy-Item (Join-Path $webview "*.dll") $work -Force

$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /optimize /target:winexe "/win32icon:$icon" /out:"$work\Kommex.exe" `
  /reference:System.dll /reference:System.Core.dll /reference:System.ServiceProcess.dll `
  /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll `
  /reference:System.Runtime.Serialization.dll /reference:System.Security.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll `
  /reference:"$webview\Microsoft.Web.WebView2.Core.dll" /reference:"$webview\Microsoft.Web.WebView2.WinForms.dll" `
  (Join-Path $PSScriptRoot "Program.cs")
if ($LASTEXITCODE -ne 0) { throw "Não foi possível compilar o Kommex.exe" }

$nodeZip = Join-Path $cache "node.zip"
Get-File "https://nodejs.org/dist/v22.19.0/node-v22.19.0-win-x64.zip" $nodeZip
$postgresZip = Join-Path $cache "postgres.zip"
Get-File "https://get.enterprisedb.com/postgresql/postgresql-16.10-2-windows-x64-binaries.zip" $postgresZip
Get-File "https://aka.ms/vs/17/release/vc_redist.x64.exe" (Join-Path $work "vc_redist.x64.exe")

$nodeHome = Join-Path $cache "node"
if (-not (Test-Path (Join-Path $nodeHome "node.exe"))) {
  Expand-Archive $nodeZip $cache -Force
  Get-ChildItem $cache -Directory | Where-Object { $_.Name -like "node-v22*" } | ForEach-Object {
    if (Test-Path $nodeHome) { Remove-Item $nodeHome -Recurse -Force }
    Rename-Item $_.FullName $nodeHome
  }
}
$env:Path = "$nodeHome;" + $env:Path
$env:CI = "true"
& node (Join-Path $nodeHome "node_modules\corepack\dist\corepack.js") enable
& corepack prepare pnpm@10.15.1 --activate
Push-Location $root
& pnpm install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw "Não foi possível instalar as dependências." }
& pnpm --filter @kommex/contracts build
& pnpm --filter @kommex/api build
& pnpm --filter @kommex/web build
if ($LASTEXITCODE -ne 0) { throw "Não foi possível construir o Kommex." }
Pop-Location

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path "$stage\node", "$stage\postgres", "$stage\api", "$stage\web" | Out-Null
Copy-Item (Join-Path $nodeHome "node.exe") "$stage\node\node.exe"
$postgresHome = Join-Path $cache "postgres"
if (-not (Test-Path (Join-Path $postgresHome "bin\postgres.exe"))) {
  Expand-Archive $postgresZip $cache -Force
  $extracted = Get-ChildItem $cache -Directory | Where-Object { Test-Path (Join-Path $_.FullName "bin\postgres.exe") } | Select-Object -First 1
  if (-not $extracted) { $extracted = Get-ChildItem $cache -Directory -Recurse | Where-Object { $_.Name -eq "pgsql" } | Select-Object -First 1 }
  if (Test-Path $postgresHome) { Remove-Item $postgresHome -Recurse -Force }
  Rename-Item $extracted.FullName $postgresHome
}
Copy-Item "$postgresHome\bin" "$stage\postgres\bin" -Recurse
Copy-Item "$postgresHome\lib" "$stage\postgres\lib" -Recurse
Copy-Item "$postgresHome\share" "$stage\postgres\share" -Recurse
& pnpm --dir $root --filter @kommex/api deploy --prod --legacy "$stage\api"
if ($LASTEXITCODE -ne 0) { throw "Não foi possível fechar o pacote da API." }
$mobile = Join-Path $stage "api\node_modules\.pnpm"
if (Test-Path $mobile) {
  Get-ChildItem -LiteralPath $mobile -Directory | Where-Object {
    $_.Name -like "react-native*" -or $_.Name -like "@react-native*" -or $_.Name -like "expo*" -or $_.Name -like "@expo*"
  } | Remove-Item -Recurse -Force
  $links = @(cmd /c "dir /al /s /b `"$mobile`"")
  foreach ($link in $links) {
    if (-not $link) { continue }
    $item = Get-Item -LiteralPath $link -Force -ErrorAction SilentlyContinue
    if (-not $item -or -not $item.Target) { continue }
    $missing = $false
    foreach ($target in @($item.Target)) {
      if ($target -and -not (Test-Path -LiteralPath $target)) { $missing = $true }
    }
    if ($missing) { cmd /c "rmdir `"$link`"" | Out-Null }
  }
}
$standalone = Join-Path $root "apps\web\.next\standalone"
Copy-Item "$standalone\*" "$stage\web" -Recurse
Copy-Item (Join-Path $root "apps\web\.next\static") "$stage\web\apps\web\.next\static" -Recurse
Copy-Item (Join-Path $root "apps\web\public") "$stage\web\apps\web\public" -Recurse
$version = "1.0.1"
Set-Content -Path "$stage\version.txt" -Value $version -Encoding ascii
Get-ChildItem $stage -Recurse -File -Force -ErrorAction SilentlyContinue |
  Where-Object { $_.Extension -in ".map", ".ts", ".tsx", ".md", ".markdown" -or $_.Name -like ".ignored*" -or $_.Name -like "LICENSE*" -or $_.Name -like "CHANGELOG*" } |
  Remove-Item -Force -ErrorAction SilentlyContinue
foreach ($extra in @("postgres\share\doc", "postgres\share\man", "postgres\include", "postgres\pgAdmin 4", "postgres\StackBuilder")) {
  $path = Join-Path $stage $extra
  if (Test-Path $path) { Remove-Item $path -Recurse -Force }
}

$key = Join-Path $PSScriptRoot ".build-key"
if (-not (Test-Path $key)) {
  $bytes = New-Object byte[] 64
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  [System.IO.File]::WriteAllBytes($key, $bytes)
}
Copy-Item $key (Join-Path $work "key.bin") -Force

$qzVersion = "2.3.0"
$qzFile = "qz-tray-$qzVersion+1-x86_64.exe"
$qzHash = "01A8AE33DA31C78F386EF8335024723F2DD2CB7D8BC44CE33079BF6BC0360011"
$qzCache = Join-Path $cache $qzFile
$qzOut = Join-Path $work "qz-tray.exe"
if ((Test-Path $qzCache) -and (Get-FileHash -LiteralPath $qzCache -Algorithm SHA256).Hash -ne $qzHash) {
  Remove-Item $qzCache -Force
}
Get-File "https://github.com/qzind/tray/releases/download/v$qzVersion/qz-tray-$qzVersion%2B1-x86_64.exe" $qzCache
if ((Get-FileHash -LiteralPath $qzCache -Algorithm SHA256).Hash -ne $qzHash) {
  throw "O instalador da impressão não confere com o arquivo oficial."
}
Copy-Item $qzCache $qzOut -Force
& node (Join-Path $root "node_modules\vite\bin\vite.js") build --config (Join-Path $PSScriptRoot "vite.config.ts")
if ($LASTEXITCODE -ne 0) { throw "Não foi possível preparar o empacotador." }
& node (Join-Path $PSScriptRoot "dist\pack.mjs") --input $stage --output (Join-Path $work "payload.bin") --key (Join-Path $work "key.bin")
if ($LASTEXITCODE -ne 0) { throw "Não foi possível proteger o pacote." }

function Read-DotEnv([string]$path) {
  $map = @{}
  if (-not (Test-Path $path)) { return $map }
  foreach ($line in Get-Content -LiteralPath $path) {
    if ($line -match '^\s*#' -or $line -notmatch '^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$') { continue }
    $map[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'")
  }
  return $map
}
$envFile = Read-DotEnv (Join-Path $root ".env")
if (-not $envFile["SYNC_DATABASE_URL"]) { $envFile = Read-DotEnv (Join-Path $root "env") }
$cloud = @{
  syncDatabaseUrl = [string]$envFile["SYNC_DATABASE_URL"]
  jwtSecret = [string]$envFile["APP_JWT_SECRET"]
  secretsKey = [string]$envFile["APP_SECRETS_KEY"]
}
$cloud | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $work "cloud.json") -Encoding ascii
if (-not $cloud.syncDatabaseUrl) {
  throw "Defina SYNC_DATABASE_URL no .env antes de empacotar. O instalador não pede esse endereço ao cliente."
}

$iscc = @(
  "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
  "$env:ProgramFiles(x86)\Inno Setup 6\ISCC.exe",
  "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "O compilador do instalador não está instalado." }
& $iscc "/DVersion=$version" (Join-Path $PSScriptRoot "kommex.iss")
if ($LASTEXITCODE -ne 0) { throw "Não foi possível gerar o instalador." }
Write-Host "Instalador pronto: $work\Kommex-Setup.exe"
