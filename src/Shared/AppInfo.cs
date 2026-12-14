namespace VylarisDB.Shared;

/// <summary>Gemeinsame Angaben von App, Installer und Deinstallation.</summary>
internal static class AppInfo
{
    public const string Name = "VylarisDB Studio";
    public const string Version = "1.5.0";
    public const string Publisher = "VylarisGroup";
    public const string ExeName = "VylarisDBStudio.exe";
    public const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\VylarisDBStudio";
    public const string ProgIdDb = "VylarisDBStudio.Database";
    public const string ProgIdWf = "VylarisDBStudio.Workflow";
    public const string ExtDb = ".vylarisdb";
    public const string ExtWf = ".vylarisworkflow";
    public const string WebView2Url = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

    public static string DefaultInstallDir =>
        System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name);

    public static string UserDataDir =>
        System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Name);
}
