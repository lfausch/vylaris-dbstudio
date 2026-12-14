using System.ComponentModel;
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using Microsoft.Win32;
using VylarisDB.Shared;

namespace VylarisDB.Setup;

public partial class SetupWindow : Window
{
    private static readonly string[] StepNames = { "Willkommen", "Installationsort", "Optionen", "Installation", "Fertig" };

    private readonly FrameworkElement[] _pages;
    private readonly List<(Border Dot, TextBlock Num, System.Windows.Shapes.Path Tick, TextBlock Label)> _steps = new();
    private int _page;
    private bool _busy;
    private bool _success;
    private string _installDir = "";
    private long _payloadSize;

    public SetupWindow()
    {
        InitializeComponent();
        _pages = new FrameworkElement[] { Page0, Page1, Page2, Page3, Page4 };
        foreach (var p in _pages) p.RenderTransform = new TranslateTransform();

        VersionText.Text = "Version " + AppInfo.Version;
        BuildSteps();

        var existing = Registrar.InstalledDir();
        TxtDir.Text = existing ?? AppInfo.DefaultInstallDir;
        if (existing != null)
        {
            var v = Registrar.InstalledVersion();
            InfoUpdateText.Text = "VylarisDB Studio" + (v != null ? " " + v : "") + " ist bereits installiert. Das Setup aktualisiert auf Version " +
                                  AppInfo.Version + ". Deine Dateien und gespeicherten Daten bleiben erhalten.";
            InfoUpdate.Visibility = Visibility.Visible;
        }
        if (!Registrar.HasWebView2()) InfoRuntime.Visibility = Visibility.Visible;

        Loaded += async (_, _) =>
        {
            _payloadSize = await Task.Run(() => { try { return Installer.PayloadSize(); } catch { return 0L; } });
            UpdateSpace();
            Animate(_pages[0], true);
        };
        SetPage(0, true, false);
    }

    private void BuildSteps()
    {
        for (var i = 0; i < StepNames.Length; i++)
        {
            var num = new TextBlock { Text = (i + 1).ToString(), FontSize = 12.5, FontWeight = FontWeights.Bold, Foreground = Brushes.White, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
            var tick = new System.Windows.Shapes.Path
            {
                Data = Geometry.Parse("M0,4 L3.6,7.6 L9.5,0"), Stroke = (Brush)FindResource("AccentBrush"), StrokeThickness = 2.2,
                StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round,
                Width = 9.5, Height = 7.6, Visibility = Visibility.Collapsed, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center,
            };
            var inner = new Grid();
            inner.Children.Add(num);
            inner.Children.Add(tick);
            var dot = new Border { Width = 28, Height = 28, CornerRadius = new CornerRadius(14), Background = new SolidColorBrush(Color.FromArgb(0x40, 255, 255, 255)), Child = inner };
            var label = new TextBlock { Text = StepNames[i], FontSize = 14, Margin = new Thickness(14, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center, Foreground = new SolidColorBrush(Color.FromArgb(0xB0, 255, 255, 255)) };
            var row = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 18) };
            row.Children.Add(dot);
            row.Children.Add(label);
            StepsHost.Children.Add(row);
            _steps.Add((dot, num, tick, label));
        }
    }

    private void UpdateSteps()
    {
        for (var i = 0; i < _steps.Count; i++)
        {
            var (dot, num, tick, label) = _steps[i];
            var active = i == _page;
            var done = i < _page;
            dot.Background = active || done ? Brushes.White : new SolidColorBrush(Color.FromArgb(0x40, 255, 255, 255));
            num.Foreground = active ? (Brush)FindResource("AccentBrush") : Brushes.White;
            num.Visibility = done ? Visibility.Collapsed : Visibility.Visible;
            tick.Visibility = done ? Visibility.Visible : Visibility.Collapsed;
            label.Foreground = active ? Brushes.White : new SolidColorBrush(Color.FromArgb(active || done ? (byte)0xE0 : (byte)0x90, 255, 255, 255));
            label.FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal;
        }
    }

    private void SetPage(int index, bool forward, bool animate = true)
    {
        var old = _pages[_page];
        _page = index;
        foreach (var p in _pages) p.Visibility = Visibility.Collapsed;
        var now = _pages[_page];
        now.Visibility = Visibility.Visible;
        if (animate && old != now) Animate(now, forward);
        UpdateSteps();

        BtnBack.Visibility = _page is 1 or 2 ? Visibility.Visible : Visibility.Hidden;
        BtnCancel.Visibility = _page == 4 ? Visibility.Collapsed : Visibility.Visible;
        Buttons.Visibility = _page == 3 ? Visibility.Hidden : Visibility.Visible;
        BtnClose.IsEnabled = _page != 3;
        BtnNext.Content = _page switch { 2 => "Installieren", 4 => "Beenden", _ => "Weiter" };
        if (_page == 1) ValidateDir();
        else BtnNext.IsEnabled = true;
    }

    private static void Animate(FrameworkElement page, bool forward)
    {
        var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
        page.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(320)) { EasingFunction = ease });
        if (page.RenderTransform is TranslateTransform t)
            t.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(forward ? 36 : -36, 0, TimeSpan.FromMilliseconds(360)) { EasingFunction = ease });
    }

    private void Drag(object sender, MouseButtonEventArgs e)
    {
        if (e.ButtonState == MouseButtonState.Pressed) DragMove();
    }

    private void Close_Click(object sender, RoutedEventArgs e) => Close();

    protected override void OnClosing(CancelEventArgs e)
    {
        if (_busy) e.Cancel = true;     // während der Installation nicht schliessen
        base.OnClosing(e);
    }

    private void Back_Click(object sender, RoutedEventArgs e)
    {
        if (_page > 0) SetPage(_page - 1, false);
    }

    private async void Next_Click(object sender, RoutedEventArgs e)
    {
        switch (_page)
        {
            case 0:
            case 1:
                SetPage(_page + 1, true);
                break;
            case 2:
                await RunInstallAsync();
                break;
            case 4:
                if (_success && ChkLaunch.IsChecked == true) Launch();
                Close();
                break;
        }
    }

    private void Browse_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new OpenFolderDialog { Title = "Installationsordner wählen" };
        try
        {
            var cur = TxtDir.Text.Trim();
            if (cur.Length > 0 && Directory.Exists(System.IO.Path.GetDirectoryName(cur) ?? "")) dlg.InitialDirectory = System.IO.Path.GetDirectoryName(cur);
        }
        catch { /* ungültiger Pfad: ignorieren */ }
        if (dlg.ShowDialog(this) == true)
        {
            var picked = dlg.FolderName;
            // Wird ein bestehender Ordner gewählt, kommt ein eigener Unterordner hinein
            var name = System.IO.Path.GetFileName(picked.TrimEnd(System.IO.Path.DirectorySeparatorChar));
            TxtDir.Text = name.Equals(AppInfo.Name, StringComparison.OrdinalIgnoreCase) ? picked : System.IO.Path.Combine(picked, AppInfo.Name);
        }
    }

    private void TxtDir_TextChanged(object sender, TextChangedEventArgs e)
    {
        if (_pages == null) return;
        ValidateDir();
        UpdateSpace();
    }

    private void ValidateDir()
    {
        var problem = Installer.Validate(TxtDir.Text.Trim());
        DirError.Text = problem ?? "";
        DirError.Visibility = problem == null ? Visibility.Collapsed : Visibility.Visible;
        if (_page == 1) BtnNext.IsEnabled = problem == null;
    }

    private static string Size(long bytes) =>
        bytes >= 1L << 30 ? (bytes / (double)(1L << 30)).ToString("0.0") + " GB" : Math.Max(1, bytes / (1L << 20)) + " MB";

    private void UpdateSpace()
    {
        NeedText.Text = _payloadSize > 0 ? "ca. " + Size(_payloadSize) : "unbekannt";
        var free = Installer.FreeSpace(TxtDir.Text.Trim());
        FreeText.Text = free == long.MaxValue ? "unbekannt" : Size(free);
        FreeText.Foreground = _payloadSize > 0 && free < _payloadSize * 12 / 10 ? (Brush)FindResource("DangerBrush") : (Brush)FindResource("TextBrush");
    }

    private async Task RunInstallAsync()
    {
        var o = new InstallOptions
        {
            Dir = System.IO.Path.GetFullPath(TxtDir.Text.Trim()),
            StartMenu = ChkStart.IsChecked == true,
            Desktop = ChkDesk.IsChecked == true,
            FileTypes = ChkTypes.IsChecked == true,
        };
        _installDir = o.Dir;
        _busy = true;
        SetPage(3, true);
        Bar.Value = 0;

        string? error = null;
        try
        {
            await Task.Run(() => Installer.Run(o, (p, t) => Dispatcher.Invoke(() => Report(p, t))));
        }
        catch (Exception ex)
        {
            error = ex.Message;
        }
        _busy = false;
        await Task.Delay(350);
        ShowResult(error);
    }

    private void Report(double percent, string text)
    {
        PercentText.Text = Math.Round(percent) + " %";
        StatusText.Text = text;
        Bar.BeginAnimation(System.Windows.Controls.Primitives.RangeBase.ValueProperty, new DoubleAnimation(percent, TimeSpan.FromMilliseconds(260)) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } });
    }

    private void ShowResult(string? error)
    {
        _success = error == null;
        SetPage(4, true);
        if (_success)
        {
            ResultTitle.Text = "Fertig installiert";
            ResultText.Text = "VylarisDB Studio wurde installiert. Öffne eine .vylarisdb- oder .vylarisworkflow-Datei mit Doppelklick, oder starte das Programm über das Startmenü.";
        }
        else
        {
            ResultTitle.Text = "Installation fehlgeschlagen";
            ResultText.Text = error ?? "";
            ResultCircle.Background = new SolidColorBrush(Color.FromRgb(0xFD, 0xE8, 0xE8));
            ResultOk.Visibility = Visibility.Collapsed;
            ResultErr.Visibility = Visibility.Visible;
            ChkLaunch.Visibility = Visibility.Collapsed;
        }
        var pop = new DoubleAnimation(0.5, 1, TimeSpan.FromMilliseconds(520)) { EasingFunction = new BackEase { EasingMode = EasingMode.EaseOut, Amplitude = 0.6 } };
        ResultScale.BeginAnimation(ScaleTransform.ScaleXProperty, pop);
        ResultScale.BeginAnimation(ScaleTransform.ScaleYProperty, pop);
    }

    private void Launch()
    {
        try
        {
            var exe = System.IO.Path.Combine(_installDir, AppInfo.ExeName);
            Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true, WorkingDirectory = _installDir });
        }
        catch { /* ignorieren */ }
    }
}
