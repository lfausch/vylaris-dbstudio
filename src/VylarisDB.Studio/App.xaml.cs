using System.IO.Pipes;
using System.Windows;
using VylarisDB.Shared;

namespace VylarisDB.Studio;

public partial class App : Application
{
    private const string MutexName = "Local\\VylarisDBStudio.SingleInstance";
    private const string PipeName = "VylarisDBStudio.Open";
    private Mutex? _mutex;
    private MainWindow? _main;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        // Deinstallation: «VylarisDBStudio.exe --uninstall»
        if (e.Args.Any(a => a.Equals("--uninstall", StringComparison.OrdinalIgnoreCase)))
        {
            ShutdownMode = ShutdownMode.OnMainWindowClose;
            var quiet = e.Args.Any(a => a.Equals("--quiet", StringComparison.OrdinalIgnoreCase));
            var w = new UninstallWindow(quiet);
            MainWindow = w;
            w.Show();
            return;
        }

        var path = e.Args.FirstOrDefault(a => !a.StartsWith("--", StringComparison.Ordinal));
        _mutex = new Mutex(true, MutexName, out var first);
        if (!first)
        {
            SendToRunningInstance(path ?? "");
            Shutdown();
            return;
        }

        _main = new MainWindow(path);
        MainWindow = _main;
        _main.Show();
        _ = Task.Run(ServePipeAsync);
    }

    protected override void OnExit(ExitEventArgs e)
    {
        try { _mutex?.ReleaseMutex(); } catch { /* ignorieren */ }
        base.OnExit(e);
    }

    private static void SendToRunningInstance(string path)
    {
        try
        {
            using var client = new NamedPipeClientStream(".", PipeName, PipeDirection.Out);
            client.Connect(3000);
            using var w = new StreamWriter(client) { AutoFlush = true };
            w.WriteLine(path);
        }
        catch { /* die laufende Instanz ist nicht erreichbar */ }
    }

    private async Task ServePipeAsync()
    {
        while (true)
        {
            try
            {
                using var server = new NamedPipeServerStream(PipeName, PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
                await server.WaitForConnectionAsync();
                using var reader = new StreamReader(server);
                var line = (await reader.ReadLineAsync()) ?? "";
                await Dispatcher.InvokeAsync(() => _main?.BringToFront(line));
            }
            catch
            {
                await Task.Delay(500);
            }
        }
    }
}
