# VylarisDB Studio für Windows

Windows-Version von VylarisDB Studio (C#, .NET 8, WPF mit WebView2) und ein eigener Installer.
Sie zeigt dieselbe Oberfläche wie die Webversion, läuft aber ohne PHP, ohne Server und ohne Internet.

## Was die App kann

- Editor (Diagramm in Martin-Notation, Daten, SQL mit SQL-Helfer) und Workflow, beide offline.
- Dateien `.vylarisdb` und `.vylarisworkflow` öffnen sich mit Doppelklick. Läuft die App schon, öffnet sich die Datei dort
  (eine Instanz). Die richtige Oberfläche (Editor oder Workflow) wird automatisch gewählt.
- «Exportieren» und «Sichern» zeigen den Windows-Dialog «Speichern unter». Der zuletzt benutzte Ordner wird gemerkt.
- «Importieren» und Drag and drop funktionieren wie im Browser.
- Fenstergrösse und -position werden gemerkt. F11 schaltet auf Vollbild, Strg+O öffnet eine Datei.
- Vorlagen: Dateien im Ordner `Vorlagen` neben dem Programm oder in `%AppData%\VylarisDB Studio\Vorlagen` erscheinen im
  Editor und im Workflow unter «Vorlagen».
- Links nach aussen öffnen im Standardbrowser.

Lektionen, Lehrpersonen und Verwaltung gibt es nur in der Webversion, weil sie einen Server brauchen.

## Wo liegen die Daten?

Datenbanken und Projekte liegen wie in der Webversion im Browserspeicher der App, hier in
`%LocalAppData%\VylarisDB Studio\WebView2`. Sie bleiben bei Updates erhalten und werden nur bei der Deinstallation
gelöscht, wenn du es ausdrücklich ankreuzt. Sichere wichtige Arbeiten zusätzlich als Datei.

## Bauen

Es gibt zwei Wege. Auf beiden entsteht eine einzelne Datei `VylarisDB-Studio-Setup-<Version>.exe`.

**Lokal (Windows, .NET 8 SDK):**

```powershell
.\build.ps1
```

**Ohne lokales .NET (GitHub):** Projekt in ein GitHub-Repository legen, Reiter «Actions», «Windows-Installer bauen»,
«Run workflow». Das fertige Setup liegt danach als Artefakt zum Herunterladen bereit (`.github/workflows/build.yml`).

Beim ersten Lauf lädt NuGet das Paket `Microsoft.Web.WebView2` und die .NET-Laufzeit. Die gebaute App braucht kein
installiertes .NET, nur die Microsoft-Edge-WebView2-Runtime (bei Windows 11 und aktuellen Windows 10 schon vorhanden,
sonst lädt das Setup sie nach).

## Installer

Mehrseitiger Installer mit eigenem Aussehen: Willkommen, Ort, Optionen, Installation mit Fortschritt, Fertig.

- Installiert pro Benutzer nach `%LocalAppData%\Programs\VylarisDB Studio`, ohne Administratorrechte.
- Optionen: Startmenü, Desktop-Verknüpfung, Dateitypen verknüpfen (mit eigenen Dateiicons).
- Erkennt eine vorhandene Installation und aktualisiert sie. Gespeicherte Daten bleiben erhalten.
- Trägt die App unter «Apps und Features» ein. Die Deinstallation startet `VylarisDBStudio.exe --uninstall` mit
  eigenem Fenster und fragt, ob die gespeicherten Daten ebenfalls gelöscht werden sollen (Standard: nein).
- Stille Installation für Rollouts: `VylarisDB-Studio-Setup-1.8.0.exe --silent [--dir=C:\Pfad] [--no-desktop] [--no-startmenu] [--no-filetypes]`.
  Stille Deinstallation: `VylarisDBStudio.exe --uninstall --quiet`.

## Aufbau

```
src/VylarisDB.Studio   die App (WPF, WebView2), enthält auch das Deinstallationsfenster
src/VylarisDB.Setup    der Installer (nimmt das Paket der App als eingebettete Ressource auf)
src/Shared             Farben und Knopfstile, Installationslogik, Icons
www/                   statische Weboberfläche (aus dem PHP-Projekt erzeugt)
www_src/desktop.js     Brücke zwischen App und Oberfläche (Datei öffnen, Vollbild, externe Links)
tools/build_www.py     erzeugt www aus dem PHP-Projekt
tools/verify_cs.py     Typprüfung des C#-Codes ohne Windows
```

Die App liefert `www` über die Adresse `https://app.vylarisdb/` direkt aus den Dateien aus (kein Webserver). Die
Vorlagen-Schnittstelle `templates.php` wird in `TemplateStore.cs` nachgebildet.

## Weboberfläche aktualisieren

Ändert sich die PHP-Version, erzeugt `tools/build_www.py` den Ordner `www` neu (braucht PHP und Python; Bibliotheken
`boxicons` und `@tailwindcss/browser` per `npm pack` holen):

```
python3 tools/build_www.py <vylarisdb-editor> <boxicons-paket> <tailwind-paket>
```

Danach `build.ps1` erneut ausführen und die Versionsnummer in `src/Shared/AppInfo.cs`, in den beiden `.csproj`-Dateien
und in `build.ps1` anpassen.

## Entwicklung

`VylarisDBStudio.exe --devtools` schaltet F12 (Entwicklerwerkzeuge) und die Browser-Tastenkürzel ein.

## Installation per winget

```powershell
winget install Vylaris.VylarisDBStudio
winget upgrade Vylaris.VylarisDBStudio
winget uninstall Vylaris.VylarisDBStudio
```

Der Installer läuft dabei still (`--silent`, pro Benutzer, ohne Administratorrechte).

### Neue Version veröffentlichen

```bash
git tag v1.8.0
git push origin v1.8.0
```

Der Workflow `Release` baut den Installer, legt ein GitHub-Release an und hängt dort `SHA256SUMS.txt` sowie
`winget-manifests-<Version>.zip` an. Die Versionsnummer im Programm wird dabei automatisch auf die Tag-Nummer gesetzt.

### Erste Einreichung bei winget (einmalig)

1. Nach dem ersten Release das Manifest-ZIP herunterladen und auf Windows entpacken.
2. Prüfen: `winget validate --manifest <Ordner>` und lokal testen: `winget install --manifest <Ordner>`
   (einmalig vorher `winget settings --enable LocalManifestFiles`).
3. Bei Microsoft einreichen, entweder mit `wingetcreate submit <Ordner>` (braucht einen GitHub-Token mit `public_repo`)
   oder per Pull Request auf `microsoft/winget-pkgs` (Ordner `manifests/v/Vylaris/VylarisDBStudio/<Version>`).
4. Der Pull Request wird automatisch geprüft (Sandbox-Installation, Virenscan) und danach meist innert Tagen freigegeben.

Das Feld `License` im Manifest steht auf `Proprietary`. Hat das Projekt eine Lizenz, in `winget/New-Manifest.ps1` anpassen.

### Danach automatisch

Existiert das Paket in winget-pkgs, kann der Workflow neue Versionen selbst einreichen: Repository-Variable
`WINGET_AUTOSUBMIT` = `true` setzen und das Secret `WINGET_TOKEN` (klassischer Token, Scope `public_repo`) hinterlegen.
