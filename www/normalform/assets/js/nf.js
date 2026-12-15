/* nf.js – Normalformen-Trainer: Oberfläche. Logik steht in nf-core.js, Aufgaben in nf-data.js. */
(function () {
  'use strict';
  const C = window.NFCore, EX = window.NF_EXERCISES;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get() { try { return JSON.parse(localStorage.getItem('vyl.nf') || '{}'); } catch (_) { return {}; } },
    set(v) { try { localStorage.setItem('vyl.nf', JSON.stringify(v)); } catch (_) { /* ok */ } },
  };

  const RULES = [
    null,
    { t: 'Erste Normalform (NF1)', r: 'Jede Zelle enthält genau einen Wert (atomar). Es gibt keine Wiederholungsgruppen, und jede Zeile ist über einen Primärschlüssel eindeutig.' },
    { t: 'Zweite Normalform (NF2)', r: 'Die Tabelle ist in NF1, und jedes Nichtschlüsselattribut hängt vom ganzen Primärschlüssel ab – nicht nur von einem Teil davon. (Teilabhängigkeiten gibt es nur bei zusammengesetzten Schlüsseln.)' },
    { t: 'Dritte Normalform (NF3)', r: 'Die Tabelle ist in NF2, und kein Nichtschlüsselattribut hängt von einem anderen Nichtschlüsselattribut ab. Alles hängt „direkt“ vom Schlüssel ab. (Keine transitiven Abhängigkeiten.)' },
  ];

  let S;       // Zustand der aktuellen Aufgabe
  let ex;      // aktuelle Aufgabe
  let NAME;    // id -> Spaltenname

  /* ---------- Zustand ---------- */
  function start(id) {
    ex = EX.find((e) => e.id === id) || EX[0];
    NAME = Object.fromEntries(ex.cols.map((c) => [c[0], c[1]]));
    S = {
      stage: 0, max: 0, hints: 0, solUsed: false,
      n1: { bad: new Set(), fix: '', okA: false, key: new Set(), okKey: false, msgA: [], msgK: '', tries: 0 },
      n2: { ans: {}, res: {}, tries: {}, okQ: false, auto: ex.key.length === 1, b: newBuilder() },
      n3: { ans: {}, res: {}, tries: {}, okQ: false, b: newBuilder() },
    };
    try { localStorage.setItem('vyl.nf.last', ex.id); } catch (_) { /* ok */ }
    render();
  }
  const newBuilder = () => ({ tables: [{ id: 1, name: '', pk: [], attrs: [] }], seq: 1, res: null, tip: false, sol: false, ok: false });

  const passed = (n) => (n === 1 ? S.n1.okKey : n === 2 ? (S.n2.auto || (S.n2.okQ && S.n2.b.ok)) : S.n3.okQ && S.n3.b.ok);
  function go(n) {
    if (n > S.max) return;
    S.stage = n;
    render();
  }
  function advance(from) {
    S.max = Math.max(S.max, from + 1);
    if (from + 1 === 4) { const d = store.get(); d[ex.id] = true; store.set(d); }
    S.stage = from + 1;
    render();
    $('#nfMain').scrollTop = 0;
  }

  /* ---------- Tabellen-Darstellung ---------- */
  const cell = (v) => (Array.isArray(v) ? '<ul class="nf-multi">' + v.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : esc(v));
  function dataTable(cols, rows, o = {}) {
    const key = o.key || [];
    return `<div class="nf-tw"><table class="nf-t">
      <thead><tr>${cols.map((c, i) => `<th class="${key.includes(c[0]) ? 'k' : ''}">${key.includes(c[0]) ? '<i class="bx bx-key"></i>' : ''}${esc(c[1])}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((v, i) => `<td class="${key.includes(cols[i][0]) ? 'k' : ''}">${cell(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  const rawTable = () => dataTable(ex.raw.cols.map((c) => [c, c]), ex.raw.rows);
  const nf1Table = (key) => dataTable(ex.cols, ex.rows, { key });

  function schemaCard(t, tables, o = {}) {
    const fks = C.foreignKeys(tables);
    const mine = fks.filter((f) => f.table === t.name);
    return `<div class="nf-sc ${o.cls || ''}">
      <div class="nf-sc-h"><i class="bx bx-table"></i><b>${esc(t.name)}</b></div>
      <ul>${t.attrs.map((a) => {
        const pk = t.pk.includes(a), fk = mine.find((f) => f.cols.includes(a));
        return `<li class="${pk ? 'pk' : ''}"><span class="ic">${pk ? '<i class="bx bx-key"></i>' : fk ? '<i class="bx bx-link"></i>' : ''}</span>${esc(NAME[a])}${fk ? `<em>→ ${esc(fk.ref)}</em>` : ''}</li>`;
      }).join('')}</ul></div>`;
  }
  const schemaGrid = (tables, cls = '') => `<div class="nf-sg">${tables.map((t) => schemaCard(t, tables, { cls })).join('')}</div>`;

  /* ---------- Baukasten ---------- */
  function builderHTML(b, stage) {
    const used = {};
    b.tables.forEach((t) => t.attrs.forEach((a) => { used[a] = (used[a] || 0) + 1; }));
    const res = b.res;
    const sol = stage === 2 ? ex.t2 : ex.t3;
    const cards = b.tables.map((t, ti) => {
      const item = res && res.map ? res.map[t.id] : null;
      const free = ex.cols.filter((c) => !t.attrs.includes(c[0]));
      let note = '';
      if (item) {
        if (item.status === 'ok') note = '<div class="nf-note ok"><i class="bx bx-check-circle"></i><span>Richtig</span></div>';
        else if (item.status === 'key') note = '<div class="nf-note bad"><i class="bx bx-error-circle"></i><span>Die Spalten passen, aber der Primärschlüssel stimmt nicht.</span></div>';
        else if (item.status === 'extra') note = '<div class="nf-note bad"><i class="bx bx-error-circle"></i><span>Diese Tabelle wird nicht gebraucht oder ist doppelt.</span></div>';
        else {
          let m = 'Noch nicht ganz richtig.';
          if (b.tip) {
            const parts = [];
            if (item.missing.length) parts.push('Es fehlt: ' + item.missing.map((a) => `<b>${esc(NAME[a])}</b>`).join(', '));
            if (item.extra.length) parts.push('Zu viel: ' + item.extra.map((a) => `<b>${esc(NAME[a])}</b>`).join(', '));
            m = parts.join('. ') + '.';
          }
          note = `<div class="nf-note bad"><i class="bx bx-error-circle"></i><span>${m}</span></div>`;
        }
      }
      return `<div class="nf-bt ${item ? item.status : ''}" data-t="${t.id}">
        <div class="nf-bt-h"><i class="bx bx-table"></i><input class="nf-tname" data-act="tname" data-t="${t.id}" value="${esc(t.name)}" placeholder="Tabelle ${ti + 1}" maxlength="40" spellcheck="false">
          <button class="icon-btn small" data-act="deltable" data-t="${t.id}" title="Tabelle entfernen"><i class="bx bx-trash"></i></button></div>
        <div class="nf-chips">${t.attrs.length ? t.attrs.map((a) => `<span class="nf-chip ${t.pk.includes(a) ? 'pk' : ''}"><button data-act="pk" data-t="${t.id}" data-a="${a}" title="Als Primärschlüssel ${t.pk.includes(a) ? 'entfernen' : 'markieren'}"><i class="bx bx-key"></i></button>${esc(NAME[a])}<button data-act="rm" data-t="${t.id}" data-a="${a}" title="Spalte entfernen"><i class="bx bx-x"></i></button></span>`).join('') : '<span class="muted small">Noch keine Spalten</span>'}</div>
        <select data-act="add" data-t="${t.id}"><option value="">+ Spalte hinzufügen …</option>${free.map((c) => `<option value="${c[0]}">${esc(c[1])}</option>`).join('')}</select>
        ${note}</div>`;
    }).join('');
    const pool = ex.cols.map((c) => `<span class="nf-pool ${used[c[0]] ? 'used' : ''}">${esc(c[1])}${used[c[0]] > 1 ? `<i>${used[c[0]]}×</i>` : ''}</span>`).join('');
    let summary = '';
    if (res) {
      const missingCols = ex.cols.filter((c) => !res.covered.has(c[0])).map((c) => esc(c[1]));
      if (res.ok) summary = '<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Das stimmt!</b> Alle Tabellen sind richtig aufgeteilt.</div></div>';
      else summary = `<div class="nf-sum bad"><i class="bx bx-error-circle"></i><div><b>${res.solved} von ${res.expected} Tabellen stimmen.</b>${missingCols.length ? ` Noch in keiner Tabelle: ${missingCols.join(', ')}.` : ''}</div></div>`;
    }
    const solBlock = b.sol ? `<div class="nf-solbox"><h4><i class="bx bx-show"></i>Lösung</h4>${schemaGrid(sol)}</div>` : '';
    const next = b.ok ? `<div class="nf-next"><button class="btn primary" data-act="next" data-n="${stage}">${stage === 2 ? 'Weiter zu NF3' : 'Zum Ergebnis'}<i class="bx bx-right-arrow-alt"></i></button></div>` : '';
    return `<section class="nf-card" id="nfBuild">
      <h3><i class="bx bx-wrench"></i>Baue die Tabellen</h3>
      <p class="muted">Lege Tabellen an, füge Spalten hinzu und markiere pro Tabelle den Primärschlüssel (Schlüssel-Symbol). Eine Spalte darf in mehreren Tabellen vorkommen, wenn sie in der einen der Schlüssel ist und in der anderen als Verweis dient.</p>
      <div class="nf-poolbox">${pool}</div>
      <div class="nf-bgrid">${cards}</div>
      ${summary}
      <div class="nf-actions">
        <button class="btn" data-act="newtable"><i class="bx bx-plus"></i>Neue Tabelle</button>
        <span class="grow"></span>
        <button class="btn" data-act="tip" ${b.ok ? 'disabled' : ''}><i class="bx bx-bulb"></i>Tipp</button>
        <button class="btn" data-act="solution" ${b.ok || b.sol ? 'disabled' : ''}><i class="bx bx-show"></i>Lösung zeigen</button>
        <button class="btn primary" data-act="check" ${b.ok ? 'disabled' : ''}><i class="bx bx-check"></i>Prüfen</button>
      </div>
      ${solBlock}${next}</section>`;
  }
  function rebuild(stage) {
    const b = stage === 2 ? S.n2.b : S.n3.b;
    const el = $('#nfBuild');
    if (el) el.outerHTML = builderHTML(b, stage);
    renderSide();
  }
  function checkBuild(stage) {
    const b = stage === 2 ? S.n2.b : S.n3.b, sol = stage === 2 ? ex.t2 : ex.t3;
    const stu = b.tables.filter((t) => t.attrs.length);
    if (!stu.length) { toast('Lege zuerst eine Tabelle mit Spalten an.', 'warn'); return; }
    const g = C.gradeTables(stu, sol);
    const map = {};
    stu.forEach((t, i) => { map[t.id] = g.items[i]; });
    b.res = { ...g, map };
    if (g.ok) b.ok = true;
    rebuild(stage);
    if (g.ok) { updateTabs(); renderSide(); }
  }
  function builderEvent(e, stage) {
    const b = stage === 2 ? S.n2.b : S.n3.b;
    const t = b.tables.find((x) => x.id === +e.target.closest('[data-t]')?.dataset.t);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (b.ok && act !== 'next') return false;
    if (act === 'newtable') { b.tables.push({ id: ++b.seq, name: '', pk: [], attrs: [] }); b.res = null; }
    else if (act === 'deltable' && t) { b.tables = b.tables.filter((x) => x !== t); if (!b.tables.length) b.tables.push({ id: ++b.seq, name: '', pk: [], attrs: [] }); b.res = null; }
    else if (act === 'rm' && t) { const a = e.target.closest('[data-a]').dataset.a; t.attrs = t.attrs.filter((x) => x !== a); t.pk = t.pk.filter((x) => x !== a); b.res = null; }
    else if (act === 'pk' && t) { const a = e.target.closest('[data-a]').dataset.a; t.pk = t.pk.includes(a) ? t.pk.filter((x) => x !== a) : [...t.pk, a]; b.res = null; }
    else if (act === 'tip') { if (!b.tip) S.hints++; b.tip = true; if (!b.res) return checkBuild(stage), true; }
    else if (act === 'solution') { b.sol = true; b.ok = true; S.solUsed = true; S.hints++; }
    else if (act === 'check') { checkBuild(stage); return true; }
    else if (act === 'next') { advance(stage); return true; }
    else return false;
    rebuild(stage);
    if (act === 'solution') updateTabs();
    return true;
  }
  function builderChange(e, stage) {
    const b = stage === 2 ? S.n2.b : S.n3.b;
    const el = e.target;
    const t = b.tables.find((x) => x.id === +el.dataset.t);
    if (!t) return false;
    if (el.dataset.act === 'add' && el.value) { t.attrs.push(el.value); b.res = null; rebuild(stage); return true; }
    if (el.dataset.act === 'tname') { t.name = el.value; return true; }
    return false;
  }

  /* ---------- Stufe 0: Ausgangslage ---------- */
  function stage0() {
    return `<div class="nf-col">
      <section class="nf-card">
        <div class="nf-lvl"><span class="lv l${ex.level}">${['', 'Leicht', 'Mittel', 'Schwer'][ex.level]}</span><span class="muted">${esc(ex.tag)}</span></div>
        <h2>${esc(ex.title)}</h2>
        <p class="plain">${esc(ex.story)}</p>
        ${rawTable()}
        <p class="plain" style="margin-top:14px">Diese Tabelle ist <b>nicht normalisiert</b>. Du bringst sie in drei Schritten in Ordnung: erst in die <b>NF1</b>, dann in die <b>NF2</b> und zuletzt in die <b>NF3</b>. In jedem Schritt analysierst du zuerst, was nicht stimmt, und baust danach die neuen Tabellen.</p>
        <div class="nf-next"><button class="btn primary" data-act="begin">NF1 starten<i class="bx bx-right-arrow-alt"></i></button></div>
      </section></div>`;
  }

  /* ---------- Stufe 1: NF1 ---------- */
  function stage1() {
    const n = S.n1;
    const dis = n.okA ? 'disabled' : '';
    const rows = ex.raw.cols.map((c) => `<label class="nf-opt ${n.okA ? (ex.nf1.bad.includes(c) ? 'ok' : '') : ''}"><input type="checkbox" data-act="bad" value="${esc(c)}" ${n.bad.has(c) ? 'checked' : ''} ${dis}><span>${esc(c)}</span></label>`).join('');
    const fixes = [['rows', 'Für jeden Wert eine eigene Zeile anlegen (die übrigen Spalten wiederholen sich)'], ['cols', 'Die Zelle in einzelne Spalten aufteilen (z. B. Vorname und Nachname)'], ['drop', 'Die betroffenen Spalten weglassen']]
      .map(([v, t]) => `<label class="nf-opt ${n.okA && n.fix === v ? 'ok' : ''}"><input type="radio" name="fix" data-act="fix" value="${v}" ${n.fix === v ? 'checked' : ''} ${dis}><span>${t}</span></label>`).join('');
    let b = `<div class="nf-col">
      <section class="nf-card">
        <div class="nf-steph"><span class="nf-badge">1</span><h3>Atomare Werte</h3></div>
        ${rawTable()}
        <div class="nf-q"><h4>Welche Spalten enthalten mehrere Werte in einer Zelle?</h4><div class="nf-opts">${rows}</div></div>
        <div class="nf-q"><h4>Wie behebst du das?</h4><div class="nf-opts col">${fixes}</div></div>
        ${n.msgA.map((m) => `<div class="nf-note bad"><i class="bx bx-error-circle"></i><span>${m}</span></div>`).join('')}
        ${n.okA ? '<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Richtig.</b> Alle Zellen enthalten jetzt genau einen Wert.</div></div>'
          : `<div class="nf-actions"><span class="grow"></span><button class="btn primary" data-act="checkA"><i class="bx bx-check"></i>Prüfen</button></div>`}
      </section>`;
    if (n.okA) {
      const kd = n.okKey ? 'disabled' : '';
      b += `<section class="nf-card">
        <div class="nf-steph"><span class="nf-badge">1</span><h3>Primärschlüssel bestimmen</h3></div>
        ${nf1Table(n.okKey ? ex.key : [...n.key])}
        <div class="nf-q"><h4>Welche Spalte(n) bilden den Primärschlüssel?</h4>
          <p class="muted small" style="margin:0 0 8px">Der Schlüssel muss jede Zeile eindeutig machen und so klein wie möglich sein.</p>
          <div class="nf-opts">${ex.cols.map((c) => `<label class="nf-opt ${n.okKey && ex.key.includes(c[0]) ? 'ok' : ''}"><input type="checkbox" data-act="key" value="${c[0]}" ${n.key.has(c[0]) ? 'checked' : ''} ${kd}><span>${esc(c[1])}</span></label>`).join('')}</div></div>
        ${n.msgK ? `<div class="nf-note bad"><i class="bx bx-error-circle"></i><span>${n.msgK}</span></div>` : ''}
        ${n.okKey ? `<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Die Tabelle ist in der ersten Normalform.</b> Schlüssel: ${ex.key.map((k) => `<b>${esc(NAME[k])}</b>`).join(' + ')}.</div></div>
          <div class="nf-next"><button class="btn primary" data-act="next" data-n="1">Weiter zu NF2<i class="bx bx-right-arrow-alt"></i></button></div>`
          : `<div class="nf-actions"><span class="grow"></span><button class="btn primary" data-act="checkK"><i class="bx bx-check"></i>Prüfen</button></div>`}
      </section>`;
    }
    return b + '</div>';
  }
  function checkA() {
    const n = S.n1; n.msgA = []; n.tries++;
    const want = new Set(ex.nf1.bad), got = n.bad;
    [...got].filter((c) => !want.has(c)).forEach((c) => n.msgA.push(`In <b>${esc(c)}</b> steht in jeder Zelle nur ein Wert.`));
    [...want].filter((c) => !got.has(c)).forEach((c) => n.msgA.push(`In <b>${esc(c)}</b> stehen in einer Zelle mehrere Werte oder ein zusammengesetzter Wert.`));
    if (!n.fix) n.msgA.push('Wähle noch aus, wie du das behebst.');
    else if (n.fix !== ex.nf1.fix && !n.msgA.length) n.msgA.push(ex.nf1.fix === 'rows' ? 'Hier stehen mehrere gleichartige Einträge in einer Zelle (z. B. mehrere Artikel). Jeder Eintrag braucht eine eigene Zeile; die übrigen Spalten wiederholen sich.' : 'Hier stecken mehrere <i>verschiedene</i> Angaben (z. B. Vorname und Nachname) in einer Zelle. Jede Angabe bekommt eine eigene Spalte.');
    else if (n.fix !== ex.nf1.fix) n.msgA.push('Die Auswahl der Spalten stimmt, aber die Art der Behebung noch nicht. Die Daten dürfen nicht verloren gehen.');
    if (!n.msgA.length) n.okA = true;
    render(); updateTabs();
  }
  function checkK() {
    const n = S.n1; n.tries++;
    const sel = [...n.key];
    if (!sel.length) { n.msgK = 'Wähle mindestens eine Spalte.'; return render(); }
    const idx = (a) => ex.cols.findIndex((c) => c[0] === a);
    const seen = new Map(); let dup = null;
    ex.rows.forEach((r, i) => { const k = sel.map((a) => r[idx(a)]).join('¦'); if (seen.has(k) && !dup) dup = [seen.get(k) + 1, i + 1]; seen.set(k, i); });
    const eq = C.setEq(new Set(sel), new Set(ex.key));
    if (eq) { n.msgK = ''; n.okKey = true; }
    else if (dup) n.msgK = `Mit diesen Spalten ist noch nicht jede Zeile eindeutig: Zeile ${dup[0]} und Zeile ${dup[1]} haben dieselben Werte.`;
    else if (ex.key.every((k) => sel.includes(k))) n.msgK = 'Das ist eindeutig, aber nicht minimal. Es geht mit weniger Spalten.';
    else n.msgK = 'In den Beispieldaten ist das zwar eindeutig, aber ein guter Schlüssel muss es auch in der Praxis bleiben. Denke an Nummern statt Namen oder Zufallswerte.';
    render(); updateTabs();
  }

  /* ---------- Stufe 2: NF2 ---------- */
  const keyLabel = (arr) => arr.map((k) => NAME[k]).join(' + ');
  function stage2() {
    const n = S.n2, nonkey = ex.cols.filter((c) => !ex.key.includes(c[0]));
    let b = `<div class="nf-col"><section class="nf-card">
      <div class="nf-steph"><span class="nf-badge">2</span><h3>Teilabhängigkeiten finden</h3></div>
      ${nf1Table(ex.key)}`;
    if (n.auto) {
      b += `<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Der Schlüssel besteht nur aus einer Spalte (${esc(NAME[ex.key[0]])}).</b> Dann kann ein Nichtschlüsselattribut gar nicht von „einem Teil“ des Schlüssels abhängen. Die Tabelle ist damit automatisch in der zweiten Normalform.</div></div>
        <div class="nf-next"><button class="btn primary" data-act="next" data-n="2">Weiter zu NF3<i class="bx bx-right-arrow-alt"></i></button></div></section></div>`;
      return b;
    }
    const opts = [];
    for (let m = 1; m < (1 << ex.key.length); m++) opts.push(ex.key.filter((_, i) => m & (1 << i)));
    opts.sort((a, c) => a.length - c.length);
    const lab = (o) => (o.length === ex.key.length ? `${keyLabel(o)} (ganzer Schlüssel)` : `nur ${keyLabel(o)}`);
    b += `<div class="nf-q"><h4>Wovon hängt jede Spalte ab?</h4>
      <p class="muted small" style="margin:0 0 8px">Der Schlüssel ist <b>${esc(keyLabel(ex.key))}</b>. Wähle zu jeder Spalte, welcher Teil davon reicht, um ihren Wert eindeutig festzulegen.</p>
      <div class="nf-dep">${nonkey.map(([id, name]) => {
        const r = n.res[id], val = n.ans[id] || '';
        const msg = r === 'ok' ? `<span class="why ok"><i class="bx bx-check"></i>${esc(ex.why[id] || '')}</span>`
          : r === 'bad' ? `<span class="why bad"><i class="bx bx-x"></i>${(n.tries[id] || 0) >= 2 ? esc(ex.why[id] || '') : 'Überlege: Wenn du nur einen Teil des Schlüssels kennst, kannst du den Wert dann schon eindeutig sagen?'}</span>` : '';
        return `<div class="nf-dep-r ${r || ''}"><span class="nm">${esc(name)}</span><select data-act="dep" data-a="${id}" ${n.okQ ? 'disabled' : ''}><option value="">wählen …</option>${opts.map((o) => `<option value="${o.join(',')}" ${val === o.join(',') ? 'selected' : ''}>${esc(lab(o))}</option>`).join('')}</select>${msg}</div>`;
      }).join('')}</div></div>
      ${n.okQ ? `<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Alles erkannt.</b> Spalten, die nur von einem Teil des Schlüssels abhängen, gehören in eine eigene Tabelle.</div></div>`
        : `<div class="nf-actions"><span class="grow"></span><button class="btn primary" data-act="checkDep"><i class="bx bx-check"></i>Prüfen</button></div>`}
    </section>${n.okQ ? builderHTML(n.b, 2) : ''}</div>`;
    return b;
  }
  function checkDep() {
    const n = S.n2, nonkey = ex.cols.filter((c) => !ex.key.includes(c[0]));
    let all = true;
    nonkey.forEach(([id]) => {
      const want = ex.dep2[id].slice().sort().join(','), got = (n.ans[id] || '').split(',').filter(Boolean).sort().join(',');
      if (want === got) n.res[id] = 'ok'; else { n.res[id] = 'bad'; n.tries[id] = (n.tries[id] || 0) + 1; all = false; }
    });
    if (all) n.okQ = true;
    render();
  }

  /* ---------- Stufe 3: NF3 ---------- */
  function stage3() {
    const n = S.n3;
    const t2 = ex.t2;
    let b = `<div class="nf-col"><section class="nf-card">
      <div class="nf-steph"><span class="nf-badge">3</span><h3>Transitive Abhängigkeiten finden</h3></div>
      <p class="plain">So sieht das Ergebnis der NF2 aus. Prüfe in jeder Tabelle, ob eine Spalte nicht direkt vom Schlüssel abhängt, sondern von einer <i>anderen</i> Nichtschlüsselspalte.</p>
      ${schemaGrid(t2)}
      <div class="nf-q"><h4>Wovon hängt jede Spalte unmittelbar ab?</h4>
      ${t2.map((t) => {
        const nonkey = t.attrs.filter((a) => !t.pk.includes(a));
        if (!nonkey.length) return '';
        return `<div class="nf-dep-group"><div class="nf-dep-h"><i class="bx bx-table"></i>${esc(t.name)} <span class="muted small">Schlüssel: ${esc(keyLabel(t.pk))}</span></div><div class="nf-dep">${nonkey.map((a) => {
          const r = n.res[a], val = n.ans[a] || '';
          const others = nonkey.filter((x) => x !== a);
          let msg = '';
          if (r === 'ok') msg = `<span class="why ok"><i class="bx bx-check"></i>${esc(ex.why3[a] || (ex.det3[a] === 'key' ? 'Hängt direkt vom Schlüssel ab.' : ''))}</span>`;
          else if (r === 'near') msg = '<span class="why bad"><i class="bx bx-x"></i>Das stimmt zwar, aber es gibt einen näheren Zwischenschritt: Von welcher Spalte hängt der Wert <i>unmittelbar</i> ab?</span>';
          else if (r === 'bad') msg = `<span class="why bad"><i class="bx bx-x"></i>${(n.tries[a] || 0) >= 2 ? esc(ex.why3[a] || 'Hier hängt der Wert direkt vom Schlüssel ab.') : 'Überlege: Legt diese Spalte den Wert wirklich eindeutig fest, und gibt es keine nähere Spalte?'}</span>`;
          return `<div class="nf-dep-r ${r === 'ok' ? 'ok' : r ? 'bad' : ''}"><span class="nm">${esc(NAME[a])}</span><select data-act="det" data-a="${a}" ${n.okQ ? 'disabled' : ''}><option value="">wählen …</option><option value="key" ${val === 'key' ? 'selected' : ''}>direkt vom Schlüssel (${esc(keyLabel(t.pk))})</option>${others.map((o) => `<option value="${o}" ${val === o ? 'selected' : ''}>von ${esc(NAME[o])}</option>`).join('')}</select>${msg}</div>`;
        }).join('')}</div></div>`;
      }).join('')}</div>
      ${n.okQ ? '<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Alles erkannt.</b> Spalten, die von einer anderen Nichtschlüsselspalte abhängen, gehören mit dieser zusammen in eine eigene Tabelle. Die bestimmende Spalte bleibt in der alten Tabelle als Verweis (Fremdschlüssel).</div></div>'
        : `<div class="nf-actions"><span class="grow"></span><button class="btn primary" data-act="checkDet"><i class="bx bx-check"></i>Prüfen</button></div>`}
    </section>${n.okQ ? builderHTML(n.b, 3) : ''}</div>`;
    return b;
  }
  function checkDet() {
    const n = S.n3; let all = true;
    ex.t2.forEach((t) => t.attrs.filter((a) => !t.pk.includes(a)).forEach((a) => {
      const want = ex.det3[a], got = n.ans[a] || '';
      if (got === want) n.res[a] = 'ok';
      else {
        all = false; n.tries[a] = (n.tries[a] || 0) + 1;
        n.res[a] = got && got !== 'key' && C.closure([got], ex.fds).has(a) ? 'near' : 'bad';
      }
    }));
    if (all) n.okQ = true;
    render();
  }

  /* ---------- Stufe 4: Ergebnis ---------- */
  function stage4() {
    const sql = C.toSQL(ex, ex.t3), fks = C.foreignKeys(ex.t3);
    const idx = EX.findIndex((e) => e.id === ex.id), nextEx = EX[(idx + 1) % EX.length];
    return `<div class="nf-col">
      <section class="nf-card">
        <div class="nf-steph"><span class="nf-badge ok"><i class="bx bx-check"></i></span><h3>Geschafft: ${esc(ex.title)} in der dritten Normalform</h3></div>
        <p class="plain">Aus einer einzigen Tabelle sind <b>${ex.t3.length} Tabellen</b> geworden. Jede Tatsache steht jetzt genau an einer Stelle, deshalb gibt es keine Widersprüche und keine unnötigen Wiederholungen mehr.</p>
        ${schemaGrid(ex.t3)}
        <div class="nf-rel">${fks.map((f) => `<span><b>${esc(f.table)}</b><i class="bx bx-right-arrow-alt"></i><b>${esc(f.ref)}</b> <em>über ${esc(keyLabel(f.cols))}</em></span>`).join('')}</div>
        <div class="nf-stats"><span><i class="bx bx-bulb"></i>${S.hints} ${S.hints === 1 ? 'Hilfe' : 'Hilfen'} genutzt</span>${S.solUsed ? '<span><i class="bx bx-show"></i>Lösung angesehen</span>' : '<span class="okc"><i class="bx bx-star"></i>Ohne Lösung geschafft</span>'}</div>
      </section>
      <section class="nf-card">
        <div class="nf-steph"><h3><i class="bx bx-code-alt"></i>So sieht das in SQL aus</h3>
          <button class="btn small" data-act="copysql"><i class="bx bx-copy"></i>Kopieren</button></div>
        <pre class="nf-sql" id="nfSql">${esc(sql)}</pre>
        <p class="muted small" style="margin:8px 0 0">Zum Ausprobieren: im Editor eine neue Datenbank anlegen und diese Anweisungen im Reiter «SQL» ausführen.</p>
        <div class="nf-next"><button class="btn" data-act="again"><i class="bx bx-refresh"></i>Nochmal versuchen</button>
          <button class="btn primary" data-act="nextex" data-id="${nextEx.id}">Nächste Aufgabe: ${esc(nextEx.title)}<i class="bx bx-right-arrow-alt"></i></button></div>
      </section></div>`;
  }

  /* ---------- Seitenleiste ---------- */
  function renderSide() {
    const st = S.stage, tick = (n) => (passed(n) ? '<i class="bx bx-check-circle ok"></i>' : '<i class="bx bx-circle"></i>');
    const cur = st >= 1 && st <= 3 ? st : (st === 4 ? 3 : 1);
    const r = RULES[cur];
    $('#nfSide').innerHTML = `
      <div class="nf-aside-h">Merkhilfe</div>
      <div class="nf-rule"><b>${r.t}</b><p>${r.r}</p></div>
      <div class="nf-aside-h">Fortschritt</div>
      <ul class="nf-prog">
        <li class="${st === 1 ? 'cur' : ''}">${tick(1)}<span>NF1 – atomare Werte, Schlüssel</span></li>
        <li class="${st === 2 ? 'cur' : ''}">${tick(2)}<span>NF2 – keine Teilabhängigkeiten</span></li>
        <li class="${st === 3 ? 'cur' : ''}">${tick(3)}<span>NF3 – keine transitiven Abhängigkeiten</span></li>
      </ul>
      <div class="nf-aside-h">Begriffe</div>
      <dl class="nf-gl">
        <dt>Primärschlüssel</dt><dd>Spalte(n), die jede Zeile eindeutig festlegen.</dd>
        <dt>Teilabhängigkeit</dt><dd>Ein Wert hängt nur von einem Teil eines zusammengesetzten Schlüssels ab.</dd>
        <dt>Transitive Abhängigkeit</dt><dd>Schlüssel → A → B: B hängt über A am Schlüssel.</dd>
        <dt>Fremdschlüssel</dt><dd>Spalte, die auf den Primärschlüssel einer anderen Tabelle verweist.</dd>
      </dl>
      <div class="nf-aside-f"><i class="bx bx-bulb"></i> Hilfen genutzt: <b>${S.hints}</b></div>`;
  }

  /* ---------- Gerüst ---------- */
  function updateTabs() {
    $$('#stages button').forEach((b) => {
      const n = +b.dataset.stage;
      b.classList.toggle('active', n === S.stage);
      b.classList.toggle('done', n >= 1 && n <= 3 && passed(n) && n !== S.stage);
      b.disabled = n > S.max;
    });
    movePill();
  }
  function movePill() {
    const b = $(`#stages button[data-stage="${S.stage}"]`), pill = $('#tabPill');
    if (b && pill) { pill.style.left = b.offsetLeft + 'px'; pill.style.width = b.offsetWidth + 'px'; }
  }
  function render() {
    $('#exName').textContent = ex.title;
    const main = $('#nfMain'), top = main.scrollTop;
    main.innerHTML = [stage0, stage1, stage2, stage3, stage4][S.stage]();
    main.scrollTop = top;
    updateTabs(); renderSide();
  }

  function toast(msg, kind) {
    const box = $('#toasts'), el = document.createElement('div');
    el.className = 'toast'; el.innerHTML = `<i class="bx ${kind === 'warn' ? 'bx-error' : 'bx-info-circle'}"></i><span>${esc(msg)}</span>`;
    box.appendChild(el); setTimeout(() => el.remove(), 3200);
  }

  function exMenu(btn) {
    const old = $('.nf-menu'); if (old) { old.remove(); return; }
    const d = store.get(), m = document.createElement('div');
    m.className = 'nf-menu';
    m.innerHTML = EX.map((e) => `<button data-id="${e.id}" class="${e.id === ex.id ? 'cur' : ''}"><span class="lv l${e.level}">${['', 'Leicht', 'Mittel', 'Schwer'][e.level]}</span><span class="t"><b>${esc(e.title)}</b><small>${esc(e.tag)}</small></span>${d[e.id] ? '<i class="bx bx-check-circle ok"></i>' : ''}</button>`).join('');
    btn.parentElement.appendChild(m);
    const close = (ev) => { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('mousedown', close, true); } };
    setTimeout(() => document.addEventListener('mousedown', close, true), 0);
    m.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-id]'); if (b) { m.remove(); document.removeEventListener('mousedown', close, true); start(b.dataset.id); } });
  }

  function init() {
    $('#stages').addEventListener('click', (e) => { const b = e.target.closest('button[data-stage]'); if (b && !b.disabled) go(+b.dataset.stage); });
    $('#exPick').onclick = (e) => exMenu(e.currentTarget);
    $('#btnTheme').onclick = () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next; try { localStorage.setItem('vyl.theme', next); } catch (_) { /* ok */ }
      $('#btnTheme i').className = 'bx ' + (next === 'dark' ? 'bx-sun' : 'bx-moon');
    };
    $('#btnTheme i').className = 'bx ' + (document.documentElement.dataset.theme === 'dark' ? 'bx-sun' : 'bx-moon');

    const main = $('#nfMain');
    main.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]'); if (!a) return;
      const act = a.dataset.act;
      if (S.stage === 2 || S.stage === 3) { if (builderEvent(e, S.stage)) return; }
      if (act === 'begin') advance(0);
      else if (act === 'checkA') checkA();
      else if (act === 'checkK') checkK();
      else if (act === 'checkDep') checkDep();
      else if (act === 'checkDet') checkDet();
      else if (act === 'next') advance(+a.dataset.n);
      else if (act === 'again') start(ex.id);
      else if (act === 'nextex') start(a.dataset.id);
      else if (act === 'copysql') { navigator.clipboard?.writeText($('#nfSql').textContent).then(() => toast('SQL kopiert.')).catch(() => toast('Kopieren nicht möglich.', 'warn')); }
    });
    main.addEventListener('change', (e) => {
      const el = e.target, act = el.dataset.act;
      if ((S.stage === 2 || S.stage === 3) && builderChange(e, S.stage)) return;
      if (act === 'bad') { el.checked ? S.n1.bad.add(el.value) : S.n1.bad.delete(el.value); }
      else if (act === 'fix') S.n1.fix = el.value;
      else if (act === 'key') { el.checked ? S.n1.key.add(el.value) : S.n1.key.delete(el.value); }
      else if (act === 'dep') { S.n2.ans[el.dataset.a] = el.value; S.n2.res[el.dataset.a] = null; }
      else if (act === 'det') { S.n3.ans[el.dataset.a] = el.value; S.n3.res[el.dataset.a] = null; }
    });
    main.addEventListener('input', (e) => { if (e.target.dataset.act === 'tname' && (S.stage === 2 || S.stage === 3)) builderChange(e, S.stage); });
    window.addEventListener('resize', movePill);

    let last = null; try { last = localStorage.getItem('vyl.nf.last'); } catch (_) { /* ok */ }
    start(last && EX.some((e) => e.id === last) ? last : EX[0].id);
    $('#app').hidden = false; $('#boot')?.remove();
    movePill();
    window.__nf = { get S() { return S; }, get ex() { return ex; }, start, render };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
