using System.Windows;
using VylarisDB.Shared;

namespace VylarisDB.Setup;

public partial class App : Application
{
    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        var args = e.Args;
        bool Has(string a) => args.Any(x => x.Equals(a, StringComparison.OrdinalIgnoreCase));

        // Stille Installation, z. B. für Schulzimmer-Rollouts:  Setup.exe --silent [--dir=C:\Pfad] [--no-desktop] [--no-startmenu] [--no-filetypes]
        if (Has("--silent") || Has("/S"))
        {
            var o = new InstallOptions
            {
                StartMenu = !Has("--no-startmenu"),
                Desktop = !Has("--no-desktop"),
                FileTypes = !Has("--no-filetypes"),
            };
            var dirArg = args.FirstOrDefault(a => a.StartsWith("--dir=", StringComparison.OrdinalIgnoreCase));
            if (dirArg != null) o.Dir = dirArg.Substring(6).Trim('"');
            var code = 0;
            try
            {
                var problem = Installer.Validate(o.Dir);
                if (problem != null) throw new InvalidOperationException(problem);
                Installer.Run(o, (_, _) => { });
            }
            catch (Exception ex)
            {
                code = 1;
                try { File.WriteAllText(Path.Combine(Path.GetTempPath(), "VylarisDBStudio-Setup-Fehler.txt"), ex.ToString()); } catch { /* ignorieren */ }
            }
            Shutdown(code);
            return;
        }

        var w = new SetupWindow();
        MainWindow = w;
        w.Show();
    }
}
