// desktop.js – Brücke zwischen der Windows-App (C#, WebView2) und der Weboberfläche.
// Wird nur in der App geladen. Ohne WebView2 (z. B. im Browser) passiert nichts.
(function () {
  'use strict';
  var wv = window.chrome && window.chrome.webview;
  if (!wv) return;
  document.documentElement.dataset.desktop = '1';
  var queue = null;

  function b64ToBytes(b64) {
    var bin = atob(b64), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return u;
  }

  // Datei, die die App öffnet (Doppelklick im Explorer oder «Öffnen mit»).
  function openFile(name, b64) {
    var input = document.getElementById('fileInput');
    if (!input) { queue = [name, b64]; return; }
    var dt = new DataTransfer();
    dt.items.add(new File([b64ToBytes(b64)], name, { type: 'application/octet-stream' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  window.vylDesktop = { openFile: openFile, version: window.VYL && window.VYL.version };

  wv.addEventListener('message', function (e) {
    var m = e.data;
    if (m && m.type === 'open') openFile(m.name, m.data);
    else if (m && m.type === 'state') {
      document.documentElement.classList.toggle('win-max', !!m.maximized);
      document.documentElement.classList.toggle('win-full', !!m.full);
      var mb = document.getElementById('winMax');
      if (mb) { mb.title = m.maximized ? 'Verkleinern' : 'Maximieren'; mb.firstChild.className = 'bx ' + (m.maximized ? 'bx-windows' : 'bx-checkbox'); }
    }
  });
  // «ready» erst senden, wenn die Oberfläche gestartet ist (Ladebildschirm weg), damit eine geöffnete Datei sicher ankommt.
  function announce() {
    var page = location.pathname.indexOf('/workflow/') === 0 ? 'workflow' : location.pathname.indexOf('/normalform/') === 0 ? 'normalform' : 'editor';
    var tries = 0;
    (function wait() {
      var app = document.getElementById('app');
      if ((app && !app.hidden) || ++tries > 120) wv.postMessage({ type: 'ready', page: page });
      else setTimeout(wait, 125);
    })();
  }
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', announce); else announce();

  // Tastenkürzel der App: F11 = Vollbild, Strg+O = Datei öffnen
  window.addEventListener('keydown', function (e) {
    if (e.key === 'F11') { e.preventDefault(); wv.postMessage({ type: 'fullscreen' }); }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'o' || e.key === 'O')) {
      var b = document.getElementById('btnImport') || document.getElementById('fileInput');
      if (b) { e.preventDefault(); b.click(); }
    }
  });
  // Links nach aussen öffnen im Standardbrowser
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="http"]');
    if (a) { e.preventDefault(); wv.postMessage({ type: 'external', url: a.href }); }
  });

  // Eigene Titelleiste: Die Kopfleiste der Seite ersetzt die Windows-Titelleiste.
  var css = document.createElement('style');
  css.textContent =
    'html[data-desktop] .topbar{-webkit-user-select:none;user-select:none;padding-right:0}' +
    'html[data-desktop] .topbar .win-ctl{display:flex;align-self:stretch;margin-left:6px;flex:none}' +
    'html[data-desktop] .topbar .win-ctl button{width:46px;border:0;background:transparent;color:var(--text,#1f2340);display:grid;place-items:center;font-size:17px;cursor:default;padding:0;border-radius:0;transition:background .12s}' +
    'html[data-desktop] .topbar .win-ctl button:hover{background:rgba(120,125,160,.18)}' +
    'html[data-desktop] .topbar .win-ctl button.close:hover{background:#e5384f;color:#fff}' +
    'html.win-full .topbar .win-ctl{display:none}' +
    'html[data-desktop] .topbar .brand{cursor:default}';
  document.head.appendChild(css);

  function addControls() {
    var bar = document.querySelector('.topbar');
    if (!bar || bar.querySelector('.win-ctl')) return;
    var box = document.createElement('div');
    box.className = 'win-ctl';
    box.innerHTML =
      '<button type="button" id="winMin" title="Minimieren" data-c="min"><i class="bx bx-minus"></i></button>' +
      '<button type="button" id="winMax" title="Maximieren" data-c="max"><i class="bx bx-checkbox"></i></button>' +
      '<button type="button" class="close" id="winClose" title="Schließen" data-c="close"><i class="bx bx-x"></i></button>';
    bar.appendChild(box);
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (b) wv.postMessage({ type: 'win', cmd: b.dataset.c });
    });
    var free = function (t) { return !t.closest('button,a,input,select,textarea,.dbpick,.tabs,.menu-wrap,.win-ctl'); };
    bar.addEventListener('mousedown', function (e) {
      if (e.button === 0 && e.detail === 1 && free(e.target)) wv.postMessage({ type: 'win', cmd: 'drag' });
    });
    bar.addEventListener('dblclick', function (e) { if (free(e.target)) wv.postMessage({ type: 'win', cmd: 'max' }); });
  }
  (function waitBar() {
    if (document.querySelector('.topbar')) addControls(); else setTimeout(waitBar, 100);
  })();
})();
