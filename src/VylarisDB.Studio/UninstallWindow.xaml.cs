using System.Diagnostics;
using System.Windows;
using System.Windows.Input;
using VylarisDB.Shared;

namespace VylarisDB.Studio;

public partial class UninstallWindow : Window
{
    private readonly string _dir = AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
    private readonly bool _quiet;
    private bool _done;

    public UninstallWindow(bool quiet)
    {
        InitializeComponent();
        _quiet = quiet;
        Sub1.Text = "Version " + (Registrar.InstalledVersion() ?? AppInfo.Version);
        DirText.Text = _dir;
        Loaded += async (_, _) =>
        {
            if (_quiet) await RunAsync(false);
        };
    }

    private void Header_MouseLeftButtonDown(object sender, MouseButtonEventArgs e)
    {
        if (e.ButtonState == MouseButtonState.Pressed) DragMove();
    }

    private void Close_Click(object sender, RoutedEventArgs e) => Close();

    private async void Go_Click(object sender, RoutedEventArgs e)
    {
        if (_done) { Close(); return; }
        await RunAsync(ChkData.IsChecked == true);
    }

    private async Task RunAsync(bool removeData)
    {
        PageAsk.Visibility = Visibility.Collapsed;
        PageBusy.Visibility = Visibility.Visible;
        BtnCancel.Visibility = Visibility.Collapsed;
        BtnGo.IsEnabled = false;

        string? error = null;
        try
        {
            await Task.Run(() =>
            {
                Report("Programm wird beendet …", 10);
                Registrar.CloseRunningApp();
                Report("Verknüpfungen werden entfernt …", 30);
                Registrar.Unregister();
                Report("Dateien werden gelöscht …", 55);
                DeleteFilesExceptSelf(_dir);
                if (removeData)
                {
                    Report("Gespeicherte Daten werden gelöscht …", 80);
                    try { if (Directory.Exists(AppInfo.UserDataDir)) Directory.Delete(AppInfo.UserDataDir, true); } catch { /* Teile evtl. gesperrt */ }
                }
                Report("Abschluss …", 100);
            });
        }
        catch (Exception ex)
        {
            error = ex.Message;
        }

        // Den Installationsordner (mit dieser laufenden EXE) löscht ein kurzer Hilfsprozess nach dem Beenden
        try
        {
            Process.Start(new ProcessStartInfo("cmd.exe", "/c ping 127.0.0.1 -n 4 >nul & rmdir /s /q \"" + _dir + "\"")
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden,
            });
        }
        catch { /* nicht kritisch */ }

        _done = true;
        if (_quiet) { Application.Current.Shutdown(); return; }

        PageBusy.Visibility = Visibility.Collapsed;
        PageDone.Visibility = Visibility.Visible;
        Title1.Text = "Deinstallation abgeschlossen";
        DoneNote.Text = error == null
            ? (removeData ? "Programm und gespeicherte Daten wurden entfernt." : "Deine gespeicherten Daten sind erhalten geblieben. Bei einer Neuinstallation sind sie wieder da.")
            : "Es gab ein Problem: " + error;
        BtnGo.Content = "Schliessen";
        BtnGo.IsEnabled = true;
        Buttons.Visibility = Visibility.Visible;
    }

    private void Report(string text, double percent) => Dispatcher.Invoke(() =>
    {
        BusyText.Text = text;
        Bar.Value = percent;
    });

    private static void DeleteFilesExceptSelf(string dir)
    {
        var self = Environment.ProcessPath ?? "";
        foreach (var f in Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories))
        {
            if (string.Equals(f, self, StringComparison.OrdinalIgnoreCase)) continue;
            try { File.SetAttributes(f, FileAttributes.Normal); File.Delete(f); } catch { /* wird vom Hilfsprozess erledigt */ }
        }
    }
}
