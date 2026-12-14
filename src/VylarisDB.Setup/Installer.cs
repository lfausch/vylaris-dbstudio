using System.IO.Compression;
using System.Net.Http;
using System.Reflection;
using VylarisDB.Shared;

namespace VylarisDB.Setup;

internal sealed class InstallOptions
{
    public string Dir { get; set; } = AppInfo.DefaultInstallDir;
    public bool StartMenu { get; set; } = true;
    public bool Desktop { get; set; } = true;
    public bool FileTypes { get; set; } = true;
}

/// <summary>Die eigentliche Installation (ohne Oberfläche), damit sie auch still laufen kann.</summary>
internal static class Installer
{
    public static Stream? OpenPayload() =>
        Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip");

    /// <summary>Entpackte Grösse des Pakets in Bytes (0, wenn kein Paket eingebettet ist).</summary>
    public static long PayloadSize()
    {
        using var s = OpenPayload();
        if (s == null) return 0;
        using var zip = new ZipArchive(s, ZipArchiveMode.Read);
        return zip.Entries.Sum(e => e.Length);
    }

    public static string? Validate(string dir)
    {
        if (string.IsNullOrWhiteSpace(dir)) return "Bitte gib einen Installationsordner an.";
        try
        {
            var full = Path.GetFullPath(dir);
            if (!Path.IsPathRooted(full)) return "Bitte gib einen vollständigen Pfad an.";
            var root = Path.GetPathRoot(full);
            if (string.Equals(full.TrimEnd(Path.DirectorySeparatorChar), root?.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase))
                return "Bitte wähle einen Unterordner, nicht das Laufwerk selbst.";
            var pf = new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86) };
            if (pf.Any(p => !string.IsNullOrEmpty(p) && full.StartsWith(p, StringComparison.OrdinalIgnoreCase)))
                return "In «Programme» darf nur mit Administratorrechten installiert werden. Wähle einen Ordner in deinem Benutzerprofil.";
        }
        catch
        {
            return "Der Pfad ist ungültig.";
        }
        return null;
    }

    public static long FreeSpace(string dir)
    {
        try
        {
            var root = Path.GetPathRoot(Path.GetFullPath(dir));
            return root == null ? long.MaxValue : new DriveInfo(root).AvailableFreeSpace;
        }
        catch
        {
            return long.MaxValue;
        }
    }

    /// <summary>Führt die Installation aus. progress: (Prozent 0–100, Text).</summary>
    public static void Run(InstallOptions o, Action<double, string> progress)
    {
        var dir = Path.GetFullPath(o.Dir);
        using var payload = OpenPayload() ?? throw new InvalidOperationException("Dieses Setup enthält kein Programmpaket. Bitte baue es mit build.ps1.");
        using var zip = new ZipArchive(payload, ZipArchiveMode.Read);
        var total = Math.Max(1L, zip.Entries.Sum(e => e.Length));

        progress(2, "Systemvoraussetzungen werden geprüft …");
        if (!Registrar.HasWebView2())
        {
            progress(4, "Microsoft Edge WebView2 wird geladen …");
            EnsureWebView2(progress);
        }

        progress(30, "Laufende Programme werden beendet …");
        Registrar.CloseRunningApp();

        progress(32, "Ordner wird vorbereitet …");
        Directory.CreateDirectory(dir);
        var oldWww = Path.Combine(dir, "www");
        if (Directory.Exists(oldWww)) Directory.Delete(oldWww, true);   // keine Reste alter Versionen

        long done = 0;
        foreach (var entry in zip.Entries)
        {
            var target = Path.GetFullPath(Path.Combine(dir, entry.FullName));
            if (!target.StartsWith(dir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;   // Schutz vor ../
            if (string.IsNullOrEmpty(entry.Name))
            {
                Directory.CreateDirectory(target);
                continue;
            }
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            entry.ExtractToFile(target, true);
            done += entry.Length;
            progress(35 + 55.0 * done / total, "Dateien werden kopiert: " + entry.Name);
        }

        progress(92, "Verknüpfungen und Dateitypen werden eingerichtet …");
        Registrar.Register(dir, o.StartMenu, o.Desktop, o.FileTypes, total);
        progress(100, "Fertig");
    }

    private static void EnsureWebView2(Action<double, string> progress)
    {
        var tmp = Path.Combine(Path.GetTempPath(), "MicrosoftEdgeWebview2Setup.exe");
        using (var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) })
        using (var resp = http.GetAsync(AppInfo.WebView2Url, HttpCompletionOption.ResponseHeadersRead).GetAwaiter().GetResult())
        {
            resp.EnsureSuccessStatusCode();
            using var src = resp.Content.ReadAsStream();
            using var dst = File.Create(tmp);
            src.CopyTo(dst);
        }
        progress(14, "Microsoft Edge WebView2 wird eingerichtet …");
        var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(tmp, "/silent /install") { UseShellExecute = true })
                ?? throw new InvalidOperationException("Das WebView2-Setup konnte nicht gestartet werden.");
        p.WaitForExit(5 * 60 * 1000);
        try { File.Delete(tmp); } catch { /* ignorieren */ }
        if (!Registrar.HasWebView2())
            throw new InvalidOperationException("Die Microsoft-Edge-WebView2-Runtime konnte nicht installiert werden. Installiere sie bitte manuell (aka.ms/webview2) und starte das Setup erneut.");
    }
}
