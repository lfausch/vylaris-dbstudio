/* ui.js – gemeinsame Bedienungsschicht (ohne Abhängigkeiten, auf jeder Seite einsetzbar).
   Bietet window.UI: confirm, toast, busy, palette; ergänzt automatisch Barrierefreiheit
   (Beschriftungen für Icon-Schaltflächen, Dialog-Fokus, Live-Regionen, Sprunglink) und Strg+K. */
(function () {
  'use strict';
  var d = document;
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var focusable = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

  /* ---------- Fokusfalle für eigene Dialoge ---------- */
  var traps = [];
  function trap(root, onEsc) {
    var prev = d.activeElement, me = {};
    traps.push(me);
    function key(e) {
      if (traps[traps.length - 1] !== me) return;   // nur die oberste Falle ist aktiv
      if (e.key === 'Escape') { if (onEsc) { e.stopPropagation(); onEsc(); } return; }
      if (e.key !== 'Tab') return;
      var f = [].filter.call(root.querySelectorAll(focusable), function (x) { return x.offsetParent !== null; });
      if (!f.length) return;
      var a = f[0], z = f[f.length - 1];
      if (e.shiftKey && (d.activeElement === a || !root.contains(d.activeElement))) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && (d.activeElement === z || !root.contains(d.activeElement))) { e.preventDefault(); a.focus(); }
    }
    d.addEventListener('keydown', key, true);
    return function release() { traps.splice(traps.indexOf(me) >>> 0, 1); d.removeEventListener('keydown', key, true); if (prev && prev.focus && d.contains(prev)) prev.focus(); };
  }

  /* ---------- Bestätigungsdialog ---------- */
  function confirmBox(text, o) {
    o = o || {};
    return new Promise(function (resolve) {
      var bg = d.createElement('div'); bg.className = 'ui-bg';
      var id = 'uiDlg' + Date.now();
      bg.innerHTML = '<div class="ui-dlg' + (o.danger === false ? '' : ' danger') + '" role="alertdialog" aria-modal="true" aria-labelledby="' + id + 't" aria-describedby="' + id + 'b">' +
        '<header><i class="bx ' + (o.danger === false ? 'bx-help-circle' : 'bx-error') + '"></i><span id="' + id + 't">' + esc(o.title || 'Bitte bestätigen') + '</span></header>' +
        '<div class="ui-body" id="' + id + 'b">' + esc(text) + '</div>' +
        '<footer>' + (o.cancel === false ? '' : '<button class="btn" data-v="0">' + esc(o.cancel || 'Abbrechen') + '</button>') + '<button class="btn ' + (o.danger === false ? 'primary' : 'danger') + '" data-v="1">' + esc(o.ok || 'Bestätigen') + '</button></footer></div>';
      d.body.appendChild(bg);
      var release = trap(bg, function () { done(false); });
      function done(v) { release(); bg.remove(); resolve(v); }
      bg.addEventListener('mousedown', function (e) { if (e.target === bg) done(false); });
      bg.addEventListener('click', function (e) { var b = e.target.closest('[data-v]'); if (b) done(b.dataset.v === '1'); });
      // Vorbelegung: bei Löschen der sichere Weg (Abbrechen), sonst Bestätigen
      bg.querySelector('[data-v="' + (o.danger === false || o.cancel === false ? '1' : '0') + '"]').focus();
    });
  }

  /* ---------- Toasts (eigene, falls die Seite keine hat) ---------- */
  var ICON = { info: 'bx-info-circle', success: 'bx-check-circle', error: 'bx-error-circle', warn: 'bx-error' };
  function toastHost() {
    var h = d.getElementById('toasts') || d.querySelector('.ui-toasts');
    if (!h) { h = d.createElement('div'); h.className = 'ui-toasts'; d.body.appendChild(h); }
    return h;
  }
  function toast(msg, type, ms, action) {
    type = type || 'info'; ms = ms || (type === 'error' ? 7000 : 3600);
    var el = d.createElement('div'); el.className = 'toast ' + type;
    el.innerHTML = '<i class="bx ' + (ICON[type] || ICON.info) + '"></i><span>' + esc(msg) + '</span>';
    if (action && action.run) {
      var a = d.createElement('button'); a.className = 't-act'; a.textContent = action.label || 'Rückgängig';
      a.onclick = function () { el.remove(); action.run(); }; el.appendChild(a);
    }
    toastHost().appendChild(el);
    setTimeout(function () { el.remove(); }, ms);
    return el;
  }

  /* ---------- Schaltfläche im Wartezustand ---------- */
  // UI.busy(button, promiseOrFn, { label: 'Importiere …' }) – sperrt gegen Doppelklick und stellt den Zustand sicher wieder her
  function busy(btn, work, o) {
    o = o || {};
    if (!btn || btn.dataset.busy === '1') return Promise.resolve();
    var html = btn.innerHTML; btn.dataset.busy = '1'; btn.classList.add('is-busy'); btn.setAttribute('aria-busy', 'true');
    btn.innerHTML = '<span class="ui-spin" aria-hidden="true"></span>' + (o.label ? ' ' + esc(o.label) : '');
    var restore = function () { btn.innerHTML = html; btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy'); delete btn.dataset.busy; };
    return Promise.resolve().then(function () { return typeof work === 'function' ? work() : work; }).then(function (r) { restore(); return r; }, function (e) { restore(); throw e; });
  }

  /* ---------- Befehlspalette (Strg+K) ---------- */
  var palOpen = false;
  function collect() {
    var out = [], seen = new Set();
    var nodes = d.querySelectorAll('.topbar .tabs button, .topbar .top-actions > :is(button,a), .topbar .top-actions .menu-wrap > button, #btnAddTable, .shell .side nav a, .cls-nav a');
    nodes.forEach(function (el) {
      if (el.id === 'btnPalette' || el.disabled || el.hidden || el.closest('[hidden]')) return;
      var lbl = (el.querySelector('.lbl') && el.querySelector('.lbl').textContent) || el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent;
      lbl = (lbl || '').replace(/\s*\(.*?\)\s*$/, '').replace(/\s+/g, ' ').trim();
      if (!lbl || seen.has(lbl)) return; seen.add(lbl);
      var ic = el.querySelector('i.bx'), sc = (el.getAttribute('title') || '').match(/\(([^)]*(?:Strg|Ctrl)[^)]*)\)/);
      out.push({ label: lbl, icon: ic ? ic.className.replace(/\bbx\b/, '').trim() : 'bx-right-arrow-alt', hint: sc ? sc[1] : '', run: function () { el.click(); } });
    });
    return out.concat(UI.commands.map(function (c) { return { label: c.label, icon: c.icon || 'bx-command', hint: c.hint || '', run: c.run }; }));
  }
  function palette() {
    if (palOpen) return; palOpen = true;
    var items = collect(), sel = 0, list = [];
    var bg = d.createElement('div'); bg.className = 'ui-pal-bg';
    bg.innerHTML = '<div class="ui-pal" role="dialog" aria-modal="true" aria-label="Befehle"><div class="in"><i class="bx bx-search" aria-hidden="true"></i>' +
      '<input type="text" role="combobox" aria-expanded="true" aria-controls="uiPalList" aria-autocomplete="list" placeholder="Befehl oder Seite suchen …" autocomplete="off" spellcheck="false"></div>' +
      '<ul id="uiPalList" role="listbox"></ul><div class="ft"><span><kbd>↑</kbd> <kbd>↓</kbd> wählen</span><span><kbd>Enter</kbd> ausführen</span><span><kbd>Esc</kbd> schliessen</span></div></div>';
    d.body.appendChild(bg);
    var inp = bg.querySelector('input'), ul = bg.querySelector('ul');
    var release = trap(bg, close);
    function close() { release(); bg.remove(); palOpen = false; }
    function draw() {
      var q = inp.value.trim().toLowerCase(), toks = q.split(/\s+/).filter(Boolean);
      list = items.filter(function (it) { var l = it.label.toLowerCase(); return toks.every(function (t) { return l.indexOf(t) >= 0; }); });
      if (sel >= list.length) sel = Math.max(0, list.length - 1);
      ul.innerHTML = list.length ? list.map(function (it, i) {
        var l = esc(it.label); toks.forEach(function (t) { l = l.replace(new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>'); });
        return '<li role="option" id="uiPal' + i + '" aria-selected="' + (i === sel) + '" data-i="' + i + '"><i class="bx ' + esc(it.icon) + '" aria-hidden="true"></i><span>' + l + '</span>' + (it.hint ? '<span class="sc">' + esc(it.hint) + '</span>' : '') + '</li>';
      }).join('') : '<li class="none" role="presentation">Keine passenden Befehle.</li>';
      inp.setAttribute('aria-activedescendant', list.length ? 'uiPal' + sel : '');
      var cur = ul.querySelector('[aria-selected="true"]'); if (cur) cur.scrollIntoView({ block: 'nearest' });
    }
    function run(i) { var it = list[i]; if (!it) return; close(); setTimeout(it.run, 0); }
    inp.addEventListener('input', function () { sel = 0; draw(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (list.length) { sel = (sel + 1) % list.length; draw(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (list.length) { sel = (sel - 1 + list.length) % list.length; draw(); } }
      else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    });
    ul.addEventListener('click', function (e) { var li = e.target.closest('li[data-i]'); if (li) run(+li.dataset.i); });
    ul.addEventListener('mousemove', function (e) { var li = e.target.closest('li[data-i]'); if (li && +li.dataset.i !== sel) { sel = +li.dataset.i; draw(); } });
    bg.addEventListener('mousedown', function (e) { if (e.target === bg) close(); });
    draw(); inp.focus();
  }

  /* ---------- Automatische Barrierefreiheit ---------- */
  function enhance(root) {
    function all(sel) { var l = [].slice.call(root.querySelectorAll(sel)); if (root.matches && root.matches(sel)) l.unshift(root); return l; }
    all('button:not([aria-label]), a.icon-btn:not([aria-label]), a.btn:not([aria-label])').forEach(function (el) {
      if ((el.textContent || '').trim()) return;
      var t = el.getAttribute('title'); if (t) el.setAttribute('aria-label', t.replace(/\s*\(.*?\)\s*$/, ''));
    });
    all('input:not([aria-label]):not([type=hidden]):not([type=checkbox]):not([type=radio])').forEach(function (el) {
      if (el.labels && el.labels.length) return;
      var l = el.getAttribute('placeholder') || el.getAttribute('title'); if (l) el.setAttribute('aria-label', l.replace(/\s*…$/, ''));
    });
    all('.modal:not([data-ui-a11y])').forEach(function (m) {
      m.dataset.uiA11y = '1';
      var t = m.querySelector('.modal-title'); if (t) { if (!t.id) t.id = 'uiMt' + Math.random().toString(36).slice(2, 7); m.setAttribute('aria-labelledby', t.id); }
      var x = m.querySelector('[data-close]'); if (x && !x.getAttribute('aria-label')) x.setAttribute('aria-label', 'Schliessen');
      setTimeout(function () { if (d.contains(m) && !m.contains(d.activeElement)) { var f = m.querySelector('.modal-body ' + focusable.split(',').join(',.modal-body ')) || m; if (f === m) m.setAttribute('tabindex', '-1'); f.focus(); } }, 120);
      var back = m.parentElement, release = trap(back);   // Esc behandelt das Modal selbst
      new MutationObserver(function (_, o) { if (!d.contains(m)) { o.disconnect(); release(); } }).observe(d.body, { childList: true, subtree: true });
    });
    all('.toast:not([data-ui-a11y])').forEach(function (t) {
      t.dataset.uiA11y = '1';
      var x = d.createElement('button'); x.type = 'button'; x.className = 't-x'; x.setAttribute('aria-label', 'Meldung schliessen'); x.innerHTML = '<i class="bx bx-x"></i>';
      x.onclick = function () { t.remove(); }; t.appendChild(x);
      var host = t.parentElement; while (host && host.children.length > 4) host.firstElementChild.remove();
    });
  }
  function boot() {
    var t = d.getElementById('toasts') || d.querySelector('.ui-toasts');
    if (t) { t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); t.setAttribute('aria-relevant', 'additions'); }
    var main = d.querySelector('main, [role=main]') || d.getElementById('nfMain') || d.getElementById('wfMain');
    if (main && !d.querySelector('.skip-link')) {
      if (!main.id) main.id = 'uiMain';
      main.setAttribute('tabindex', '-1');
      var a = d.createElement('a'); a.className = 'skip-link'; a.href = '#' + main.id; a.textContent = 'Zum Inhalt springen';
      a.addEventListener('click', function (e) { e.preventDefault(); main.focus(); });
      d.body.insertBefore(a, d.body.firstChild);
    }
    var acts = d.querySelector('.topbar .top-actions');
    if (acts && !d.getElementById('btnPalette')) {
      var b = d.createElement('button'); b.className = 'icon-btn'; b.id = 'btnPalette'; b.title = 'Befehle (Strg+K)'; b.innerHTML = '<i class="bx bx-command"></i>';
      b.addEventListener('click', palette); acts.insertBefore(b, acts.firstChild);
    }
    // Ladezeit-Überwachung: bleibt der Startschirm zu lange stehen, gibt es eine Erklärung und eine Aktion
    var bootEl = d.getElementById('boot');
    if (bootEl) setTimeout(function () {
      var b = d.getElementById('boot'); if (!b || b.dataset.slow) return; b.dataset.slow = '1';
      var card = b.querySelector('.boot-card'); if (!card) return;
      var p = d.createElement('p'); p.setAttribute('role', 'status');
      p.innerHTML = 'Das Laden dauert länger als üblich. Prüfe die Verbindung zum Server.<br><button class="btn small" style="margin-top:10px"><i class="bx bx-refresh"></i>Seite neu laden</button>';
      p.querySelector('button').onclick = function () { location.reload(); };
      card.appendChild(p);
    }, 10000);
    enhance(d);
    new MutationObserver(function (muts) {
      muts.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1) enhance(n); }); });
    }).observe(d.body, { childList: true, subtree: true });
  }

  // Formulare mit data-confirm: eigener Dialog statt Browser-Abfrage
  d.addEventListener('submit', function (e) {
    var f = e.target, sub = e.submitter;
    if (!f || !f.getAttribute || f.__uiOk) return;
    var msg = (sub && sub.getAttribute('data-confirm')) || f.getAttribute('data-confirm');   // Knopf hat Vorrang vor dem Formular
    if (!msg) return;
    e.preventDefault(); e.stopImmediatePropagation();
    var danger = /l(ö|oe)sch|entfern|zur(ü|ue)ck|ersetz|neues passwort|unwiderruflich|geht verloren|gehen verloren/i.test(msg);
    confirmBox(msg, { title: danger ? 'Achtung' : 'Bitte bestätigen', ok: (sub && sub.title) || (danger ? 'Ja, fortfahren' : 'Bestätigen'), danger: danger }).then(function (ok) {
      if (!ok) return; f.__uiOk = true;
      try { f.requestSubmit ? f.requestSubmit(sub || undefined) : f.submit(); } finally { setTimeout(function () { f.__uiOk = false; }, 0); }
    });
  }, true);

  d.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); }
  });

  function info(text, o) { o = o || {}; o.cancel = false; o.danger = false; o.ok = o.ok || 'Schliessen'; return confirmBox(text, o); }
  var UI = window.UI = { info: info, confirm: confirmBox, toast: toast, busy: busy, palette: palette, commands: [], trap: trap };
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', boot); else boot();
})();
