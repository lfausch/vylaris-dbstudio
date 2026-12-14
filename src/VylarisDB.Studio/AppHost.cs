using System.Text;
using Microsoft.Web.WebView2.Core;

namespace VylarisDB.Studio;

/// <summary>
/// Stellt die Weboberfläche (Ordner «www») unter https://app.vylarisdb/ bereit. Es gibt keinen echten Server:
/// WebView2 fragt die App, und die App antwortet direkt aus den Dateien.
/// </summary>
internal sealed class AppHost
{
    public const string HostName = "app.vylarisdb";
    public const string Origin = "https://app.vylarisdb/";

    private readonly string _root;
    private readonly TemplateStore _templates;

    public AppHost(string wwwRoot, TemplateStore templates)
    {
        _root = Path.GetFullPath(wwwRoot).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        _templates = templates;
    }

    public bool Exists => File.Exists(Path.Combine(_root, "index.html"));

    public CoreWebView2WebResourceResponse Handle(CoreWebView2Environment env, Uri uri)
    {
        var path = Uri.UnescapeDataString(uri.AbsolutePath);
        if (path.Equals("/templates.php", StringComparison.OrdinalIgnoreCase)) return _templates.Handle(env, uri);
        if (path.Length == 0 || path == "/") path = "/index.html";
        if (path.EndsWith('/')) path += "index.html";

        var full = Path.GetFullPath(Path.Combine(_root, path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar)));
        if (!full.StartsWith(_root, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
            return env.CreateWebResourceResponse(new MemoryStream(Encoding.UTF8.GetBytes("Nicht gefunden.")), 404, "Not Found",
                "Content-Type: text/plain; charset=utf-8");

        var stream = new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.Read);
        return env.CreateWebResourceResponse(stream, 200, "OK", "Content-Type: " + Mime(full) + "\r\nCache-Control: no-cache");
    }

    private static string Mime(string file) => Path.GetExtension(file).ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" or ".mjs" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".json" => "application/json; charset=utf-8",
        ".wasm" => "application/wasm",
        ".woff2" => "font/woff2",
        ".woff" => "font/woff",
        ".ttf" => "font/ttf",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".webp" => "image/webp",
        ".gif" => "image/gif",
        ".ico" => "image/x-icon",
        _ => "application/octet-stream",
    };
}
