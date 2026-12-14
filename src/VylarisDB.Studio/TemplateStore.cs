using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;

namespace VylarisDB.Studio;

/// <summary>
/// Liefert die Vorlagen-Schnittstelle (templates.php der Webversion) aus Ordnern:
/// «Vorlagen» neben der Anwendung und «%AppData%\VylarisDB Studio\Vorlagen».
/// </summary>
internal sealed class TemplateStore
{
    private sealed record Entry(string Id, string Path, string Kind, string Format, string Name, long Size, long Updated);

    private readonly string[] _dirs;

    public TemplateStore(params string[] dirs) => _dirs = dirs;

    private List<Entry> Scan()
    {
        var list = new List<Entry>();
        foreach (var dir in _dirs)
        {
            if (!Directory.Exists(dir)) continue;
            foreach (var path in Directory.EnumerateFiles(dir, "*.*", SearchOption.TopDirectoryOnly))
            {
                var ext = System.IO.Path.GetExtension(path).ToLowerInvariant();
                string kind, format;
                if (ext == ".vylarisdb") { kind = "database"; format = "vylarisdb"; }
                else if (ext == ".vylarisworkflow") { kind = "workflow"; format = "vylarisworkflow"; }
                else continue;
                try
                {
                    var fi = new FileInfo(path);
                    var id = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(path.ToLowerInvariant()))).ToLowerInvariant()[..12];
                    list.Add(new Entry(id, path, kind, format, System.IO.Path.GetFileNameWithoutExtension(path), fi.Length,
                        new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeSeconds()));
                }
                catch { /* Datei nicht lesbar: überspringen */ }
            }
        }
        return list.OrderBy(e => e.Name, StringComparer.CurrentCultureIgnoreCase).ToList();
    }

    public CoreWebView2WebResourceResponse Handle(CoreWebView2Environment env, Uri uri)
    {
        var q = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var part in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var kv = part.Split('=', 2);
            q[Uri.UnescapeDataString(kv[0])] = kv.Length > 1 ? Uri.UnescapeDataString(kv[1].Replace('+', ' ')) : "";
        }
        q.TryGetValue("a", out var action);
        action ??= "list";

        if (action == "list")
        {
            q.TryGetValue("kind", out var kind);
            // Workflow-Vorlagen dürfen auch .vylarisdb-Dateien sein, Datenbank-Vorlagen nur Datenbanken (wie im Webserver)
            var items = Scan()
                .Where(e => kind == "database" ? e.Kind == "database" : true)
                .Select(e => new
                {
                    id = e.Id, kind = e.Kind, format = e.Format, name = e.Name, description = "",
                    size = e.Size, thumb = false, updated = e.Updated,
                })
                .ToList();
            var json = JsonSerializer.Serialize(new { templates = items });
            return Respond(env, new MemoryStream(Encoding.UTF8.GetBytes(json)), "application/json; charset=utf-8");
        }

        if (action == "get" && q.TryGetValue("id", out var id))
        {
            var e = Scan().FirstOrDefault(x => x.Id == id);
            if (e != null)
                return Respond(env, new FileStream(e.Path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite), "application/octet-stream");
        }

        return env.CreateWebResourceResponse(new MemoryStream(Encoding.UTF8.GetBytes("Nicht gefunden.")), 404, "Not Found",
            "Content-Type: text/plain; charset=utf-8");
    }

    private static CoreWebView2WebResourceResponse Respond(CoreWebView2Environment env, Stream body, string mime) =>
        env.CreateWebResourceResponse(body, 200, "OK", "Content-Type: " + mime + "\r\nCache-Control: no-store");
}
