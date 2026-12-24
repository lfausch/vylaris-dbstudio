<#
  Erzeugt die drei winget-Manifestdateien (Schema 1.6.0) für VylarisDB Studio.

  Aufruf:
    ./winget/New-Manifest.ps1 -Version 1.8.0 -Url https://github.com/lfausch/vylaris-dbstudio/releases/download/v1.8.0/VylarisDB-Studio-Setup-1.8.0.exe -Sha256 <HASH> -Out winget/out

  Die Dateien landen in <Out>\manifests\v\Vylaris\VylarisDBStudio\<Version>\ – genau so, wie sie im
  Repository microsoft/winget-pkgs liegen müssen.
#>
param(
    [Parameter(Mandatory)][string]$Version,
    [Parameter(Mandatory)][string]$Url,
    [Parameter(Mandatory)][string]$Sha256,
    [string]$Out = 'winget/out',
    [string]$License = 'Proprietary',
    [string]$ReleaseDate = (Get-Date -Format 'yyyy-MM-dd')
)
$ErrorActionPreference = 'Stop'
$id  = 'Vylaris.VylarisDBStudio'
$dir = Join-Path $Out "manifests/v/Vylaris/VylarisDBStudio/$Version"
New-Item -ItemType Directory -Force $dir | Out-Null
$schema = 'https://aka.ms/winget-manifest'

$utf8 = New-Object System.Text.UTF8Encoding($false)
function Save($name, $text) { [IO.File]::WriteAllText((Join-Path $dir "$id.$name"), $text.Replace("`r`n", "`n"), $utf8) }

Save 'yaml' @"
# yaml-language-server: `$schema=$schema.version.1.6.0.schema.json
PackageIdentifier: $id
PackageVersion: $Version
DefaultLocale: de-CH
ManifestType: version
ManifestVersion: 1.6.0
"@

Save 'installer.yaml' @"
# yaml-language-server: `$schema=$schema.installer.1.6.0.schema.json
PackageIdentifier: $id
PackageVersion: $Version
InstallerType: exe
Scope: user
InstallModes:
- silent
- silentWithProgress
InstallerSwitches:
  Silent: --silent
  SilentWithProgress: --silent
UpgradeBehavior: install
ReleaseDate: $ReleaseDate
Installers:
- Architecture: x64
  InstallerUrl: $Url
  InstallerSha256: $($Sha256.ToUpper())
ManifestType: installer
ManifestVersion: 1.6.0
"@

Save 'locale.de-CH.yaml' @"
# yaml-language-server: `$schema=$schema.defaultLocale.1.6.0.schema.json
PackageIdentifier: $id
PackageVersion: $Version
PackageLocale: de-CH
Publisher: VylarisGroup
PublisherUrl: https://github.com/lfausch
PackageName: VylarisDB Studio
PackageUrl: https://github.com/lfausch/vylaris-dbstudio
License: $License
ShortDescription: Lehrwerkzeug für Datenbanken – ER-Diagramme (Martin-Notation), SQLite und Workflow von der Aufgabe zum Modell.
Description: VylarisDB Studio ist ein Datenbank-Lehrwerkzeug für den Unterricht. Es zeigt Diagramme in Martin-Notation, führt SQL direkt im Programm aus (SQLite) und führt im Workflow von der Aufgabenstellung über das konzeptionelle und logische bis zum physischen Modell. Alle Daten bleiben lokal auf dem Rechner.
Moniker: vylarisdb
Tags:
- database
- datenbank
- er-diagram
- education
- sql
- sqlite
ManifestType: defaultLocale
ManifestVersion: 1.6.0
"@
Write-Host "Manifeste: $dir"
