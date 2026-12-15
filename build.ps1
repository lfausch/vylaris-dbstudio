<#
  Baut VylarisDB Studio für Windows und erzeugt den Installer.

  Voraussetzungen (nur zum Bauen, nicht für die Benutzer):
    - Windows 10/11 mit dem .NET 8 SDK (https://dotnet.microsoft.com/download/dotnet/8.0)
    - Internetzugang beim ersten Lauf (NuGet lädt WebView2 und die .NET-Laufzeit)

  Aufruf (PowerShell):   .\build.ps1
  Ergebnis:              dist\VylarisDB-Studio-Setup-<Version>.exe   (eine einzelne Datei)
#>
param(
    [string]$Version = '1.6.0'
)
$ErrorActionPreference = 'Stop'
$root  = $PSScriptRoot
$build = Join-Path $root 'build'
$dist  = Join-Path $root 'dist'

if (-not (Test-Path (Join-Path $root 'www\index.html'))) {
    throw "Der Ordner 'www' fehlt. Erzeuge ihn mit: python tools/build_www.py <vylarisdb-editor> <boxicons> <tailwind> (siehe README)."
}
if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw '.NET SDK nicht gefunden. Installiere das .NET 8 SDK und starte PowerShell neu.'
}

Remove-Item $build -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $build, $dist | Out-Null

Write-Host '1/4  App wird gebaut ...' -ForegroundColor Cyan
dotnet publish (Join-Path $root 'src\VylarisDB.Studio\VylarisDB.Studio.csproj') -c Release -o (Join-Path $build 'app') -p:Version=$Version
if ($LASTEXITCODE -ne 0) { throw 'Build der App fehlgeschlagen.' }

Get-ChildItem (Join-Path $build 'app') -Include *.xml,*.pdb -Recurse | Remove-Item -Force

Write-Host '2/4  Programmpaket wird gepackt ...' -ForegroundColor Cyan
Add-Type -AssemblyName System.IO.Compression.FileSystem
$payload = Join-Path $build 'payload.zip'
[System.IO.Compression.ZipFile]::CreateFromDirectory((Join-Path $build 'app'), $payload, [System.IO.Compression.CompressionLevel]::Optimal, $false)

Write-Host '3/4  Installer wird gebaut ...' -ForegroundColor Cyan
dotnet publish (Join-Path $root 'src\VylarisDB.Setup\VylarisDB.Setup.csproj') -c Release -o (Join-Path $build 'setup') -p:PayloadZip=$payload -p:Version=$Version
if ($LASTEXITCODE -ne 0) { throw 'Build des Installers fehlgeschlagen.' }

Write-Host '4/4  Ergebnis wird abgelegt ...' -ForegroundColor Cyan
$out = Join-Path $dist "VylarisDB-Studio-Setup-$Version.exe"
Copy-Item (Join-Path $build 'setup\VylarisDBStudio-Setup.exe') $out -Force
$mb = [math]::Round((Get-Item $out).Length / 1MB, 1)
Write-Host "Fertig: $out ($mb MB)" -ForegroundColor Green
