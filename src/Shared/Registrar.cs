using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace VylarisDB.Shared;

/// <summary>Verknüpfungen, Dateitypen und Eintrag unter «Apps und Features» (alles pro Benutzer, ohne Administratorrechte).</summary>
internal static class Registrar
{
    [DllImport("shell32.dll")]
    private static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

    private static string StartMenuLink =>
        System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppInfo.Name + ".lnk");
    private static string DesktopLink =>
        System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppInfo.Name + ".lnk");

    public static string? InstalledDir()
    {
        using var k = Registry.CurrentUser.OpenSubKey(AppInfo.UninstallKey);
        var dir = k?.GetValue("InstallLocation") as string;
        return !string.IsNullOrWhiteSpace(dir) && System.IO.Directory.Exists(dir) ? dir : null;
    }

    public static string? InstalledVersion()
    {
        using var k = Registry.CurrentUser.OpenSubKey(AppInfo.UninstallKey);
        return k?.GetValue("DisplayVersion") as string;
    }

    public static void CreateShortcut(string linkPath, string target, string workDir, string description)
    {
        var type = Type.GetTypeFromProgID("WScript.Shell") ?? throw new InvalidOperationException("WScript.Shell fehlt.");
        dynamic shell = Activator.CreateInstance(type)!;
        try
        {
            dynamic lnk = shell.CreateShortcut(linkPath);
            lnk.TargetPath = target;
            lnk.WorkingDirectory = workDir;
            lnk.IconLocation = target + ",0";
            lnk.Description = description;
            lnk.Save();
        }
        finally
        {
            Marshal.FinalReleaseComObject(shell);
        }
    }

    public static void Register(string dir, bool startMenu, bool desktop, bool fileTypes, long sizeBytes)
    {
        var exe = System.IO.Path.Combine(dir, AppInfo.ExeName);
        if (startMenu) CreateShortcut(StartMenuLink, exe, dir, "Datenbanken modellieren und SQL lernen");
        if (desktop) CreateShortcut(DesktopLink, exe, dir, "Datenbanken modellieren und SQL lernen");

        if (fileTypes)
        {
            AssociateType(AppInfo.ExtDb, AppInfo.ProgIdDb, "VylarisDB-Datenbank", exe, System.IO.Path.Combine(dir, "Assets", "file-db.ico"));
            AssociateType(AppInfo.ExtWf, AppInfo.ProgIdWf, "VylarisDB-Workflow", exe, System.IO.Path.Combine(dir, "Assets", "file-wf.ico"));
            SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);   // SHCNE_ASSOCCHANGED
        }

        using var k = Registry.CurrentUser.CreateSubKey(AppInfo.UninstallKey);
        k.SetValue("DisplayName", AppInfo.Name);
        k.SetValue("DisplayVersion", AppInfo.Version);
        k.SetValue("Publisher", AppInfo.Publisher);
        k.SetValue("InstallLocation", dir);
        k.SetValue("DisplayIcon", exe + ",0");
        k.SetValue("UninstallString", "\"" + exe + "\" --uninstall");
        k.SetValue("QuietUninstallString", "\"" + exe + "\" --uninstall --quiet");
        k.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
        k.SetValue("EstimatedSize", (int)Math.Min(int.MaxValue, sizeBytes / 1024), RegistryValueKind.DWord);
        k.SetValue("NoModify", 1, RegistryValueKind.DWord);
        k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
    }

    private static void AssociateType(string ext, string progId, string description, string exe, string icon)
    {
        using (var e = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + ext))
        {
            e.SetValue("", progId);
            e.SetValue("Content Type", "application/octet-stream");
        }
        using (var p = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + progId))
        {
            p.SetValue("", description);
            using var ic = p.CreateSubKey("DefaultIcon");
            ic.SetValue("", System.IO.File.Exists(icon) ? icon : exe + ",0");
            using var cmd = p.CreateSubKey(@"shell\open\command");
            cmd.SetValue("", "\"" + exe + "\" \"%1\"");
        }
    }

    /// <summary>Entfernt Verknüpfungen und Registrierung (nicht die Dateien).</summary>
    public static void Unregister()
    {
        TryDelete(StartMenuLink);
        TryDelete(DesktopLink);
        foreach (var (ext, prog) in new[] { (AppInfo.ExtDb, AppInfo.ProgIdDb), (AppInfo.ExtWf, AppInfo.ProgIdWf) })
        {
            // Nur entfernen, wenn die Zuordnung noch auf uns zeigt
            using (var e = Registry.CurrentUser.OpenSubKey(@"Software\Classes\" + ext))
            {
                if ((e?.GetValue("") as string) == prog) Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\" + ext, false);
            }
            Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\" + prog, false);
        }
        SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
        Registry.CurrentUser.DeleteSubKeyTree(AppInfo.UninstallKey, false);
    }

    private static void TryDelete(string path)
    {
        try { if (System.IO.File.Exists(path)) System.IO.File.Delete(path); } catch { /* ignorieren */ }
    }

    /// <summary>Ist die Microsoft-Edge-WebView2-Runtime installiert?</summary>
    public static bool HasWebView2()
    {
        const string guid = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        foreach (var (hive, path) in new[]
        {
            (Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\" + guid),
            (Registry.LocalMachine, @"SOFTWARE\Microsoft\EdgeUpdate\Clients\" + guid),
            (Registry.CurrentUser, @"Software\Microsoft\EdgeUpdate\Clients\" + guid),
        })
        {
            using var k = hive.OpenSubKey(path);
            var pv = k?.GetValue("pv") as string;
            if (!string.IsNullOrEmpty(pv) && pv != "0.0.0.0") return true;
        }
        return false;
    }

    /// <summary>Beendet laufende Instanzen der App (vor Update oder Deinstallation).</summary>
    public static void CloseRunningApp()
    {
        var self = Environment.ProcessId;
        foreach (var p in Process.GetProcessesByName(System.IO.Path.GetFileNameWithoutExtension(AppInfo.ExeName)))
        {
            if (p.Id == self) continue;
            try
            {
                if (!p.CloseMainWindow() || !p.WaitForExit(4000)) { p.Kill(); p.WaitForExit(4000); }
            }
            catch { /* ignorieren */ }
            finally { p.Dispose(); }
        }
    }
}
