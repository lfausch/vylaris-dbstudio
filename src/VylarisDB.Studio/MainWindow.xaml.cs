using System.Diagnostics;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using VylarisDB.Shared;

namespace VylarisDB.Studio;

public partial class MainWindow : Window
{
    private readonly Settings _settings = Settings.Load();
    private readonly bool _devTools = Environment.GetCommandLineArgs().Any(a => a == "--devtools");
    private AppHost? _host;
    private string? _pending;       // Datei, die nach dem Start geöffnet wird
    private string _page = "";      // «editor» oder «workflow», sobald die Seite bereit ist
    private bool _splashGone;
    private bool _full;
    private WindowState _prevState;
    private WindowStyle _prevStyle;

    public MainWindow(string? openPath)
    {
        InitializeComponent();
        StateChanged += OnWindowStateChanged;
        _pending = IsOpenable(openPath) ? openPath : null;
        _settings.Apply(this);
        Loaded += async (_, _) => await InitWebAsync();
        Closing += (_, _) => _settings.Capture(this).Save();
    }

    private static bool IsOpenable(string? path)
    {
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path)) return false;
        var ext = Path.GetExtension(path).ToLowerInvariant();
        return ext is ".vylarisdb" or ".vylarisworkflow" or ".vylariswf";
    }

    private static string PageFor(string path) =>
        Path.GetExtension(path).ToLowerInvariant() is ".vylarisworkflow" or ".vylariswf" ? "workflow" : "editor";

    private static string UrlFor(string page) => AppHost.Origin + (page == "workflow" ? "workflow/index.html" : "index.html");

    private async Task InitWebAsync()
    {
        var www = Path.Combine(AppContext.BaseDirectory, "www");
        var roaming = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), AppInfo.Name, "Vorlagen");
        try { Directory.CreateDirectory(roaming); } catch { /* nicht kritisch */ }
        _host = new AppHost(www, new TemplateStore(Path.Combine(AppContext.BaseDirectory, "Vorlagen"), roaming));
        if (!_host.Exists)
        {
            MessageBox.Show(this, "Die Dateien der Oberfläche fehlen (Ordner «www»). Bitte installiere VylarisDB Studio neu.",
                AppInfo.Name, MessageBoxButton.OK, MessageBoxImage.Error);
            Close();
            return;
        }

        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(AppInfo.UserDataDir, "WebView2"));
            await Web.EnsureCoreWebView2Async(env);
        }
        catch (Exception ex)
        {
            ShowRuntimeMissing(ex);
            return;
        }

        var core = Web.CoreWebView2;
        core.Settings.AreDevToolsEnabled = _devTools;
        core.Settings.AreBrowserAcceleratorKeysEnabled = _devTools;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = true;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsSwipeNavigationEnabled = false;
        Web.DefaultBackgroundColor = System.Drawing.Color.FromArgb(0xF5, 0xF6, 0xFB);

        core.AddWebResourceRequestedFilter(AppHost.Origin + "*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += (_, e) =>
        {
            var uri = new Uri(e.Request.Uri);
            if (uri.Host.Equals(AppHost.HostName, StringComparison.OrdinalIgnoreCase))
                e.Response = _host!.Handle(core.Environment, uri);
        };
        core.WebMessageReceived += OnMessage;
        core.DownloadStarting += OnDownload;
        core.NewWindowRequested += (_, e) => { e.Handled = true; OpenExternal(e.Uri); };
        core.NavigationStarting += (_, e) =>
        {
            if (e.Uri.StartsWith(AppHost.Origin, StringComparison.OrdinalIgnoreCase) || e.Uri.StartsWith("about:", StringComparison.OrdinalIgnoreCase))
            {
                _page = "";
                return;
            }
            e.Cancel = true;
            OpenExternal(e.Uri);
        };
        core.DocumentTitleChanged += (_, _) =>
            Title = string.IsNullOrWhiteSpace(core.DocumentTitle) ? AppInfo.Name : core.DocumentTitle;

        // Falls die Oberfläche nie «bereit» meldet, den Ladebildschirm trotzdem ausblenden
        var guard = new DispatcherTimer { Interval = TimeSpan.FromSeconds(20) };
        guard.Tick += (_, _) => { guard.Stop(); HideSplash(); };
        guard.Start();

        core.Navigate(UrlFor(_pending != null ? PageFor(_pending) : "editor"));
    }

    private void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var root = doc.RootElement;
            switch (root.GetProperty("type").GetString())
            {
                case "ready":
                    _page = root.TryGetProperty("page", out var p) ? p.GetString() ?? "" : "";
                    HideSplash();
                    DeliverPending();
                    break;
                case "fullscreen":
                    ToggleFullscreen();
                    break;
                case "win":
                    switch (root.GetProperty("cmd").GetString())
                    {
                        case "min": WindowState = WindowState.Minimized; break;
                        case "max": WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized; break;
                        case "close": Close(); break;
                        case "drag":
                            if (WindowState == WindowState.Normal && Mouse.LeftButton == MouseButtonState.Pressed) DragMove();
                            break;
                    }
                    break;
                case "external":
                    OpenExternal(root.GetProperty("url").GetString());
                    break;
            }
        }
        catch { /* unbekannte Nachricht ignorieren */ }
    }

    /// <summary>Öffnet die wartende Datei in der passenden Oberfläche (Editor oder Workflow).</summary>
    private void DeliverPending()
    {
        if (_pending == null || Web.CoreWebView2 == null || _page == "") return;
        var want = PageFor(_pending);
        if (want != _page)
        {
            Web.CoreWebView2.Navigate(UrlFor(want));
            return;
        }
        try
        {
            var bytes = File.ReadAllBytes(_pending);
            var json = JsonSerializer.Serialize(new { type = "open", name = Path.GetFileName(_pending), data = Convert.ToBase64String(bytes) });
            Web.CoreWebView2.PostWebMessageAsJson(json);
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "Die Datei konnte nicht geöffnet werden:\n" + ex.Message, AppInfo.Name, MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        _pending = null;
    }

    /// <summary>Wird von einer zweiten gestarteten Instanz aufgerufen (Doppelklick auf eine Datei).</summary>
    public void BringToFront(string path)
    {
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        Activate();
        Topmost = true;
        Topmost = false;
        Focus();
        if (IsOpenable(path))
        {
            _pending = path;
            DeliverPending();
        }
    }

    private void OnDownload(object? sender, CoreWebView2DownloadStartingEventArgs e)
    {
        var deferral = e.GetDeferral();
        try
        {
            var suggested = Path.GetFileName(e.ResultFilePath);
            var ext = Path.GetExtension(suggested).ToLowerInvariant();
            var dlg = new SaveFileDialog
            {
                Title = "Speichern unter",
                FileName = suggested,
                Filter = FilterFor(ext),
                OverwritePrompt = true,
                AddExtension = true,
            };
            if (!string.IsNullOrEmpty(_settings.LastDir) && Directory.Exists(_settings.LastDir)) dlg.InitialDirectory = _settings.LastDir;
            else dlg.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);

            if (dlg.ShowDialog(this) == true)
            {
                e.ResultFilePath = dlg.FileName;
                e.Handled = true;       // keine Standard-Download-Anzeige
                _settings.LastDir = Path.GetDirectoryName(dlg.FileName);
            }
            else
            {
                e.Cancel = true;
            }
        }
        finally
        {
            deferral.Complete();
        }
    }

    private static string FilterFor(string ext) => ext switch
    {
        ".vylarisdb" => "VylarisDB-Datenbank (*.vylarisdb)|*.vylarisdb|Alle Dateien (*.*)|*.*",
        ".vylarisworkflow" => "VylarisDB-Workflow (*.vylarisworkflow)|*.vylarisworkflow|Alle Dateien (*.*)|*.*",
        ".sql" => "SQL-Skript (*.sql)|*.sql|Alle Dateien (*.*)|*.*",
        ".sqlite" or ".db" => "SQLite-Datenbank (*.sqlite;*.db)|*.sqlite;*.db|Alle Dateien (*.*)|*.*",
        ".png" => "PNG-Bild (*.png)|*.png|Alle Dateien (*.*)|*.*",
        ".svg" => "SVG-Grafik (*.svg)|*.svg|Alle Dateien (*.*)|*.*",
        ".csv" => "CSV-Tabelle (*.csv)|*.csv|Alle Dateien (*.*)|*.*",
        ".json" => "JSON-Datei (*.json)|*.json|Alle Dateien (*.*)|*.*",
        _ => "Alle Dateien (*.*)|*.*",
    };

    private void HideSplash()
    {
        if (_splashGone) return;
        _splashGone = true;
        var fade = new DoubleAnimation(0, TimeSpan.FromMilliseconds(320)) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } };
        fade.Completed += (_, _) => Splash.Visibility = Visibility.Collapsed;
        Splash.BeginAnimation(OpacityProperty, fade);
    }

    /// <summary>Gibt dem maximierten Fenster den Rand zurück, den WindowChrome über den Bildschirm hinaus legt, und meldet den Zustand an die Oberfläche.</summary>
    private void OnWindowStateChanged(object? sender, EventArgs e)
    {
        Root.Margin = WindowState == WindowState.Maximized && !_full
            ? new Thickness(SystemParameters.WindowResizeBorderThickness.Left)
            : new Thickness(0);
        try
        {
            Web.CoreWebView2?.PostWebMessageAsJson("{\"type\":\"state\",\"maximized\":" + (WindowState == WindowState.Maximized ? "true" : "false") + ",\"full\":" + (_full ? "true" : "false") + "}");
        }
        catch { /* Oberfläche noch nicht bereit */ }
    }

    private void ToggleFullscreen()
    {
        if (!_full)
        {
            _prevState = WindowState;
            _prevStyle = WindowStyle;
            WindowStyle = WindowStyle.None;
            WindowState = WindowState.Maximized;
            _full = true;
        }
        else
        {
            WindowStyle = _prevStyle;
            WindowState = _prevState;
            _full = false;
        }
    }

    private static void OpenExternal(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return;
        if (!url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return;
        try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { /* ignorieren */ }
    }

    private void ShowRuntimeMissing(Exception ex)
    {
        var r = MessageBox.Show(this,
            "VylarisDB Studio benötigt die Microsoft-Edge-WebView2-Runtime, die auf diesem Computer fehlt oder nicht startet.\n\n" +
            "Möchtest du die Download-Seite öffnen?\n\n(" + ex.Message + ")",
            AppInfo.Name, MessageBoxButton.YesNo, MessageBoxImage.Warning);
        if (r == MessageBoxResult.Yes) OpenExternal(AppInfo.WebView2Url);
        Close();
    }
}
