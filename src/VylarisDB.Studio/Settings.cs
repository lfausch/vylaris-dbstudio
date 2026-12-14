using System.Text.Json;
using System.Windows;
using VylarisDB.Shared;

namespace VylarisDB.Studio;

/// <summary>Merkt sich Fenstergrösse, -position und den zuletzt benutzten Speicherordner.</summary>
internal sealed class Settings
{
    public double? Left { get; set; }
    public double? Top { get; set; }
    public double? Width { get; set; }
    public double? Height { get; set; }
    public bool Maximized { get; set; }
    public string? LastDir { get; set; }

    private static string FilePath => Path.Combine(AppInfo.UserDataDir, "settings.json");

    public static Settings Load()
    {
        try { return JsonSerializer.Deserialize<Settings>(File.ReadAllText(FilePath)) ?? new Settings(); }
        catch { return new Settings(); }
    }

    public void Save()
    {
        try
        {
            Directory.CreateDirectory(AppInfo.UserDataDir);
            File.WriteAllText(FilePath, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch { /* nicht kritisch */ }
    }

    public void Apply(Window w)
    {
        if (Width is > 600 && Height is > 400 && Left.HasValue && Top.HasValue)
        {
            var vl = SystemParameters.VirtualScreenLeft;
            var vt = SystemParameters.VirtualScreenTop;
            var vw = SystemParameters.VirtualScreenWidth;
            var vh = SystemParameters.VirtualScreenHeight;
            var onScreen = Left.Value < vl + vw - 120 && Left.Value + Width.Value > vl + 120
                        && Top.Value < vt + vh - 80 && Top.Value > vt - 20;
            if (onScreen)
            {
                w.WindowStartupLocation = WindowStartupLocation.Manual;
                w.Left = Left.Value;
                w.Top = Top.Value;
                w.Width = Width.Value;
                w.Height = Height.Value;
            }
        }
        if (Maximized) w.WindowState = WindowState.Maximized;
    }

    public Settings Capture(Window w)
    {
        var b = w.WindowState == WindowState.Normal ? new Rect(w.Left, w.Top, w.Width, w.Height) : w.RestoreBounds;
        Left = b.Left; Top = b.Top; Width = b.Width; Height = b.Height;
        Maximized = w.WindowState == WindowState.Maximized;
        return this;
    }
}
