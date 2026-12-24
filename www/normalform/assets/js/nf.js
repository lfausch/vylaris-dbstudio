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

  // Theorie: UN = Mehrfachwerte in Zellen | 1. NF = ohne Mehrfachwerte, zusammengesetzter PS |
  //          2. NF = alle Attribute nur vom Gesamtschlüssel abhängig | 3. NF = keine indirekt vom PS abhängigen Attribute
  const RULES = [
    { t: 'Unnormalisierte Tabelle (UN)', r: 'In den Zellen stehen <b>Mehrfachwerte</b>: mehrere Werte in einer Zelle. Das führt zu Redundanz und Anomalien (Einfüge-, Änderungs- und Löschanomalie).' },
    { t: '1. Normalform (1. NF)', r: '<b>Ohne Mehrfachwerte</b>, mit <b>zusammengesetztem Primärschlüssel (PS)</b>. Jede Zelle enthält genau einen atomaren Wert. Mehrfachwerte werden auf eigene Datensätze verteilt; der PS aus mehreren Attributen identifiziert jeden Datensatz eindeutig.' },
    { t: '2. Normalform (2. NF)', r: 'Die Tabelle ist in 1. NF, und <b>alle Attribute sind nur vom Gesamtschlüssel abhängig</b> (volle funktionale Abhängigkeit). Hängt ein Attribut nur von einem Teil des PS ab (<b>partielle Abhängigkeit</b>), kommt es mit diesem Teilschlüssel in eine eigene Tabelle.' },
    { t: '3. Normalform (3. NF)', r: 'Die Tabelle ist in 2. NF, und es gibt <b>keine Attribute, die indirekt vom PS abhängig sind</b>. Hängt ein Nichtschlüsselattribut von einem anderen Nichtschlüsselattribut ab (<b>transitive Abhängigkeit</b>), kommt es mit diesem in eine eigene Tabelle. Das bestimmende Attribut bleibt als Fremdschlüssel (FS).' },
  ];

  let S;       // Zustand der aktuellen Aufgabe
  let ex;      // aktuelle Aufgabe
  let NAME;    // id -> Attributname

  /* ---------- Zustand ---------- */
  let CUSTOM = null; // zuletzt geladene eigene Aufgabe (Vorlage, wird je Start geklont)
  function start(id) {
    if (id === 'custom' && CUSTOM) return startEx(CUSTOM);
    startEx(EX.find((e) => e.id === id) || EX[0]);
  }
  function startEx(src) {
    ex = src.custom ? JSON.parse(JSON.stringify(src)) : src;
    if (ex.custom) CUSTOM = src;
    NAME = Object.fromEntries(ex.cols.map((c) => [c[0], c[1]]));
    S = {
      stage: 0, max: 0, hints: 0, solUsed: false,
      n1: { bad: new Set(), fix: '', okA: false, key: new Set(), okKey: false, msgA: [], msgK: '', tries: 0 },
      n2: { ans: {}, res: {}, tries: {}, okQ: false, auto: !ex.custom && ex.key.length === 1, b: newBuilder() },
      n3: { ans: {}, res: {}, tries: {}, okQ: false, b: newBuilder() },
    };
    if (!ex.nf1.bad.length) S.n1.okA = true;
    if (!ex.custom) { try { localStorage.setItem('vyl.nf.last', ex.id); } catch (_) { /* ok */ } }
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
    if (from + 1 === 4 && !ex.custom) { const d = store.get(); d[ex.id] = true; store.set(d); }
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
        else if (item.status === 'key') note = '<div class="nf-note bad"><i class="bx bx-error-circle"></i><span>Die Attribute passen, aber der Primärschlüssel stimmt nicht.</span></div>';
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
        <div class="nf-chips">${t.attrs.length ? t.attrs.map((a) => `<span class="nf-chip ${t.pk.includes(a) ? 'pk' : ''}"><button data-act="pk" data-t="${t.id}" data-a="${a}" title="Als Primärschlüssel ${t.pk.includes(a) ? 'entfernen' : 'markieren'}"><i class="bx bx-key"></i></button>${esc(NAME[a])}<button data-act="rm" data-t="${t.id}" data-a="${a}" title="Attribut entfernen"><i class="bx bx-x"></i></button></span>`).join('') : '<span class="muted small">Noch keine Attribute</span>'}</div>
        <select data-act="add" data-t="${t.id}"><option value="">+ Attribut hinzufügen …</option>${free.map((c) => `<option value="${c[0]}">${esc(c[1])}</option>`).join('')}</select>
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
    const next = b.ok ? `<div class="nf-next"><button class="btn primary" data-act="next" data-n="${stage}">${stage === 2 ? 'Weiter zur 3. NF' : 'Zum Ergebnis'}<i class="bx bx-right-arrow-alt"></i></button></div>` : '';
    return `<section class="nf-card" id="nfBuild">
      <h3><i class="bx bx-wrench"></i>Baue die Tabellen</h3>
      <p class="muted">Lege Tabellen an, füge Attribute hinzu und markiere pro Tabelle den Primärschlüssel (PS, Schlüssel-Symbol). Ein Attribut darf in mehreren Tabellen vorkommen, wenn es in der einen PS ist und in der anderen als Verweis dient.</p>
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
    if (!stu.length) { toast('Lege zuerst eine Tabelle mit Attributen an.', 'warn'); return; }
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
    const bad = ex.nf1.bad;
    return `<div class="nf-col">
      <section class="nf-card">
        <div class="nf-lvl">${ex.level ? `<span class="lv l${ex.level}">${['', 'Leicht', 'Mittel', 'Schwer'][ex.level]}</span>` : '<span class="lv"><i class="bx bx-file"></i> Eigene Datei</span>'}<span class="muted">${esc(ex.tag)}</span></div>
        <h2>${esc(ex.title)}</h2>
        ${ex.story ? `<p class="plain">${esc(ex.story)}</p>` : ''}
        ${rawTable()}
        <p class="plain" style="margin-top:14px">Diese Tabelle ist <b>unnormalisiert (UN)</b>${bad.length ? `: Die Attribute ${bad.map((c) => `<b>${esc(c)}</b>`).join(', ')} enthalten Mehrfachwerte` : ' (sie enthält keine Mehrfachwerte, aber noch Redundanz)'}. Du bringst sie in drei Schritten in Ordnung: erst in die <b>1. NF</b>, dann in die <b>2. NF</b> und zuletzt in die <b>3. NF</b>. In jedem Schritt analysierst du zuerst die funktionalen Abhängigkeiten und baust danach die neuen Tabellen.</p>
        ${ex.custom ? `<p class="muted small" style="margin:6px 0 0"><i class="bx bx-file"></i> Aus der Datei <b>${esc(ex.fileName || '')}</b>. Die funktionalen Abhängigkeiten wurden aus den Daten berechnet und beim Laden von dir bestätigt.</p>` : ''}
        <div class="nf-next"><button class="btn primary" data-act="begin">1. NF starten<i class="bx bx-right-arrow-alt"></i></button></div>
      </section></div>`;
  }

  /* ---------- Stufe 1: 1. NF ---------- */
  function stage1() {
    const n = S.n1;
    const dis = n.okA ? 'disabled' : '', noMulti = !ex.nf1.bad.length;
    const rows = ex.raw.cols.map((c) => `<label class="nf-opt ${n.okA ? (ex.nf1.bad.includes(c) ? 'ok' : '') : ''}"><input type="checkbox" data-act="bad" value="${esc(c)}" ${n.bad.has(c) ? 'checked' : ''} ${dis}><span>${esc(c)}</span></label>`).join('');
    const fixes = [['rows', 'Jeden Wert in einen eigenen Datensatz auslagern (die übrigen Attribute werden wiederholt)'], ['cols', 'Die Zelle in einzelne Attribute aufteilen (atomare Werte, z. B. Vorname und Nachname)'], ['drop', 'Die betroffenen Attribute weglassen']]
      .map(([v, t]) => `<label class="nf-opt ${n.okA && n.fix === v ? 'ok' : ''}"><input type="radio" name="fix" data-act="fix" value="${v}" ${n.fix === v ? 'checked' : ''} ${dis}><span>${t}</span></label>`).join('');
    let b = `<div class="nf-col">
      <section class="nf-card">
        <div class="nf-steph"><span class="nf-badge">1</span><h3>Mehrfachwerte beseitigen</h3></div>
        ${rawTable()}
        ${noMulti ? '' : `<div class="nf-q"><h4>Welche Attribute enthalten Mehrfachwerte (mehrere Werte in einer Zelle)?</h4><div class="nf-opts">${rows}</div></div>
        <div class="nf-q"><h4>Wie behebst du das?</h4><div class="nf-opts col">${fixes}</div></div>`}
        ${n.msgA.map((m) => `<div class="nf-note bad"><i class="bx bx-error-circle"></i><span>${m}</span></div>`).join('')}
        ${noMulti ? '<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Keine Mehrfachwerte.</b> Jede Zelle enthält genau einen atomaren Wert.</div></div>' : n.okA ? '<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Richtig.</b> Alle Zellen enthalten jetzt genau einen atomaren Wert.</div></div>'
          : `<div class="nf-actions"><span class="grow"></span><button class="btn primary" data-act="checkA"><i class="bx bx-check"></i>Prüfen</button></div>`}
      </section>`;
    if (n.okA) {
      const kd = n.okKey ? 'disabled' : '';
      b += `<section class="nf-card">
        <div class="nf-steph"><span class="nf-badge">1</span><h3>Zusammengesetzten Primärschlüssel bestimmen</h3></div>
        ${nf1Table(n.okKey ? ex.key : [...n.key])}
        <div class="nf-q"><h4>Welche Attribute bilden den Primärschlüssel (PS)?</h4>
          <p class="muted small" style="margin:0 0 8px">Der PS identifiziert jeden Datensatz eindeutig und ist minimal (keine überflüssigen Attribute).</p>
          <div class="nf-opts">${ex.cols.map((c) => `<label class="nf-opt ${n.okKey && ex.key.includes(c[0]) ? 'ok' : ''}"><input type="checkbox" data-act="key" value="${c[0]}" ${n.key.has(c[0]) ? 'checked' : ''} ${kd}><span>${esc(c[1])}</span></label>`).join('')}</div></div>
        ${n.msgK ? `<div class="nf-note bad"><i class="bx bx-error-circle"></i><span>${n.msgK}</span></div>` : ''}
        ${n.okKey ? `<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Die Tabelle ist in der 1. Normalform.</b> Primärschlüssel: ${ex.key.map((k) => `<b>${esc(NAME[k])}</b>`).join(' + ')}${ex.key.length > 1 ? ' (zusammengesetzt)' : ''}.</div></div>
          <div class="nf-next"><button class="btn primary" data-act="next" data-n="1">Weiter zur 2. NF<i class="bx bx-right-arrow-alt"></i></button></div>`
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
    else if (n.fix !== ex.nf1.fix && !n.msgA.length) n.msgA.push(ex.nf1.fix === 'rows' ? 'Hier stehen Mehrfachwerte (mehrere gleichartige Werte in einer Zelle). Jeder Wert bekommt einen eigenen Datensatz, dadurch entsteht ein zusammengesetzter PS; die übrigen Attribute wiederholen sich.' : 'Hier stecken mehrere <i>verschiedene</i> Angaben (z. B. Vorname und Nachname) in einer Zelle. Jede Angabe bekommt eine eigene Attribut.');
    else if (n.fix !== ex.nf1.fix) n.msgA.push('Die Auswahl der Attribute stimmt, aber die Art der Behebung noch nicht. Die Daten dürfen nicht verloren gehen.');
    if (!n.msgA.length) n.okA = true;
    render(); updateTabs();
  }
  function checkK() {
    const n = S.n1; n.tries++;
    const sel = [...n.key];
    if (!sel.length) { n.msgK = 'Wähle mindestens ein Attribut.'; return render(); }
    const idx = (a) => ex.cols.findIndex((c) => c[0] === a);
    const seen = new Map(); let dup = null;
    ex.rows.forEach((r, i) => { const k = sel.map((a) => r[idx(a)]).join('¦'); if (seen.has(k) && !dup) dup = [seen.get(k) + 1, i + 1]; seen.set(k, i); });
    const hit = (ex.keys || [ex.key]).find((k) => C.setEq(new Set(sel), new Set(k)));
    if (hit) {
      n.msgK = ''; n.okKey = true;
      if (ex.custom) { C.applyKey(ex, hit); S.n2.auto = ex.key.length === 1; }
    }
    else if (dup) n.msgK = `Mit diesen Attributen ist noch nicht jeder Datensatz eindeutig: Datensatz ${dup[0]} und Datensatz ${dup[1]} stimmen überein.`;
    else if ((ex.keys || [ex.key]).some((k) => k.every((a) => sel.includes(a)))) n.msgK = 'Das identifiziert zwar eindeutig, ist aber nicht minimal. Es geht mit weniger Attributen.';
    else n.msgK = 'In den Beispieldaten ist das zwar eindeutig, aber ein guter Primärschlüssel muss es auch in der Praxis bleiben. Denke an Nummern statt Namen oder Zufallswerte.';
    render(); updateTabs();
  }

  /* ---------- Stufe 2: 2. NF ---------- */
  const keyLabel = (arr) => arr.map((k) => NAME[k]).join(' + ');
  function stage2() {
    const n = S.n2, nonkey = ex.cols.filter((c) => !ex.key.includes(c[0]));
    let b = `<div class="nf-col"><section class="nf-card">
      <div class="nf-steph"><span class="nf-badge">2</span><h3>Partielle Abhängigkeiten finden</h3></div>
      ${nf1Table(ex.key)}`;
    if (n.auto) {
      b += `<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Der Primärschlüssel besteht nur aus einem Attribut (${esc(NAME[ex.key[0]])}).</b> Dann kann ein Attribut gar nicht von einem Teilschlüssel abhängen: Alle Attribute sind vom Gesamtschlüssel abhängig. Die Tabelle ist damit automatisch in der 2. Normalform.</div></div>
        <div class="nf-next"><button class="btn primary" data-act="next" data-n="2">Weiter zur 3. NF<i class="bx bx-right-arrow-alt"></i></button></div></section></div>`;
      return b;
    }
    const opts = [];
    for (let m = 1; m < (1 << ex.key.length); m++) opts.push(ex.key.filter((_, i) => m & (1 << i)));
    opts.sort((a, c) => a.length - c.length);
    const lab = (o) => (o.length === ex.key.length ? `Gesamtschlüssel (${keyLabel(o)})` : `nur ${keyLabel(o)} (Teilschlüssel)`);
    b += `<div class="nf-q"><h4>Wovon ist jedes Attribut funktional abhängig?</h4>
      <p class="muted small" style="margin:0 0 8px">Der PS ist <b>${esc(keyLabel(ex.key))}</b>. Wähle zu jedem Attribut, welcher Teil davon ausreicht, um seinen Wert eindeutig festzulegen. Hängt es nur von einem Teilschlüssel ab, ist das eine partielle Abhängigkeit.</p>
      <div class="nf-dep">${nonkey.map(([id, name]) => {
        const r = n.res[id], val = n.ans[id] || '';
        const msg = r === 'ok' ? `<span class="why ok"><i class="bx bx-check"></i>${esc(ex.why[id] || '')}</span>`
          : r === 'bad' ? `<span class="why bad"><i class="bx bx-x"></i>${(n.tries[id] || 0) >= 2 ? esc(ex.why[id] || '') : 'Überlege: Wenn du nur einen Teil des Schlüssels kennst, kannst du den Wert dann schon eindeutig sagen?'}</span>` : '';
        return `<div class="nf-dep-r ${r || ''}"><span class="nm">${esc(name)}</span><select data-act="dep" data-a="${id}" ${n.okQ ? 'disabled' : ''}><option value="">wählen …</option>${opts.map((o) => `<option value="${o.join(',')}" ${val === o.join(',') ? 'selected' : ''}>${esc(lab(o))}</option>`).join('')}</select>${msg}</div>`;
      }).join('')}</div></div>
      ${n.okQ ? `<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Alles erkannt.</b> Attribute, die nur von einem Teilschlüssel abhängen (partielle Abhängigkeit), werden mit diesem Teilschlüssel in eine eigene Tabelle ausgelagert.</div></div>`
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

  /* ---------- Stufe 3: 3. NF ---------- */
  function stage3() {
    const n = S.n3;
    const t2 = ex.t2;
    let b = `<div class="nf-col"><section class="nf-card">
      <div class="nf-steph"><span class="nf-badge">3</span><h3>Transitive Abhängigkeiten finden</h3></div>
      <p class="plain">So sieht das Ergebnis der 2. NF aus. Prüfe in jeder Tabelle, ob ein Attribut nicht direkt vom PS abhängt, sondern indirekt über ein <i>anderes</i> Nichtschlüsselattribut (transitive Abhängigkeit).</p>
      ${schemaGrid(t2)}
      <div class="nf-q"><h4>Wovon hängt jedes Attribut unmittelbar ab?</h4>
      ${t2.map((t) => {
        const nonkey = t.attrs.filter((a) => !t.pk.includes(a));
        if (!nonkey.length) return '';
        return `<div class="nf-dep-group"><div class="nf-dep-h"><i class="bx bx-table"></i>${esc(t.name)} <span class="muted small">Schlüssel: ${esc(keyLabel(t.pk))}</span></div><div class="nf-dep">${nonkey.map((a) => {
          const r = n.res[a], val = n.ans[a] || '';
          const others = nonkey.filter((x) => x !== a);
          let msg = '';
          if (r === 'ok') msg = `<span class="why ok"><i class="bx bx-check"></i>${esc(ex.why3[a] || (ex.det3[a] === 'key' ? 'Hängt direkt vom Schlüssel ab.' : ''))}</span>`;
          else if (r === 'near') msg = '<span class="why bad"><i class="bx bx-x"></i>Das stimmt zwar, aber es gibt einen näheren Zwischenschritt: Von welchem Attribut hängt der Wert <i>unmittelbar</i> ab?</span>';
          else if (r === 'bad') msg = `<span class="why bad"><i class="bx bx-x"></i>${(n.tries[a] || 0) >= 2 ? esc(ex.why3[a] || 'Hier hängt der Wert direkt vom PS ab.') : 'Überlege: Legt diese Attribut den Wert wirklich eindeutig fest, und gibt es keine nähere Attribut?'}</span>`;
          return `<div class="nf-dep-r ${r === 'ok' ? 'ok' : r ? 'bad' : ''}"><span class="nm">${esc(NAME[a])}</span><select data-act="det" data-a="${a}" ${n.okQ ? 'disabled' : ''}><option value="">wählen …</option><option value="key" ${val === 'key' ? 'selected' : ''}>direkt vom Schlüssel (${esc(keyLabel(t.pk))})</option>${others.map((o) => `<option value="${o}" ${val === o ? 'selected' : ''}>von ${esc(NAME[o])}</option>`).join('')}</select>${msg}</div>`;
        }).join('')}</div></div>`;
      }).join('')}</div>
      ${n.okQ ? '<div class="nf-sum ok"><i class="bx bx-check-circle"></i><div><b>Alles erkannt.</b> Attribute, die indirekt (transitiv) vom PS abhängen, werden mit ihrem Bestimmer in eine eigene Tabelle ausgelagert. Die bestimmende Attribut bleibt in der alten Tabelle als Verweis (Fremdschlüssel).</div></div>'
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
    const idx = EX.findIndex((e) => e.id === ex.id), nextEx = EX[(idx + 1) % EX.length];  // bei eigener Datei: idx = -1 -> erste Beispielaufgabe
    return `<div class="nf-col">
      <section class="nf-card">
        <div class="nf-steph"><span class="nf-badge ok"><i class="bx bx-check"></i></span><h3>Geschafft: ${esc(ex.title)} in der 3. Normalform</h3></div>
        <p class="plain">Aus einer einzigen Tabelle sind <b>${ex.t3.length} Tabellen</b> geworden. Jede Tatsache steht jetzt genau an einer Stelle: Die Redundanz ist beseitigt, und Einfüge-, Änderungs- und Löschanomalien sind nicht mehr möglich. Die Tabellen sind über Fremdschlüssel (FS) verbunden.</p>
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
          <button class="btn primary" data-act="nextex" data-id="${nextEx.id}">${ex.custom ? 'Beispielaufgabe' : 'Nächste Aufgabe'}: ${esc(nextEx.title)}<i class="bx bx-right-arrow-alt"></i></button></div>
      </section></div>`;
  }

  /* ---------- Seitenleiste ---------- */
  function renderSide() {
    const st = S.stage, tick = (n) => (passed(n) ? '<i class="bx bx-check-circle ok"></i>' : '<i class="bx bx-circle"></i>');
    const r = RULES[st === 4 ? 3 : st];
    $('#nfSide').innerHTML = `
      <div class="nf-aside-h">Merkhilfe</div>
      <div class="nf-rule"><b>${r.t}</b><p>${r.r}</p></div>
      <div class="nf-aside-h">Fortschritt</div>
      <ul class="nf-prog">
        <li class="${st === 0 ? 'cur' : ''}"><i class="bx bx-table"></i><span>UN – Mehrfachwerte in Zellen</span></li>
        <li class="${st === 1 ? 'cur' : ''}">${tick(1)}<span>1. NF – ohne Mehrfachwerte, zusammengesetzter PS</span></li>
        <li class="${st === 2 ? 'cur' : ''}">${tick(2)}<span>2. NF – alle Attribute nur vom Gesamtschlüssel abhängig</span></li>
        <li class="${st === 3 ? 'cur' : ''}">${tick(3)}<span>3. NF – keine Attribute, die indirekt vom PS abhängig sind</span></li>
      </ul>
      <div class="nf-aside-h">Fachbegriffe</div>
      <dl class="nf-gl">
        <dt>Mehrfachwert</dt><dd>Mehrere Werte in einer Zelle. Verletzt die Atomarität.</dd>
        <dt>Primärschlüssel (PS)</dt><dd>Attribut(e), die jeden Datensatz eindeutig und minimal identifizieren. Mehrere Attribute: zusammengesetzter PS (Gesamtschlüssel).</dd>
        <dt>Funktionale Abhängigkeit</dt><dd>A → B: Zu jedem Wert von A gibt es genau einen Wert von B.</dd>
        <dt>Partielle Abhängigkeit</dt><dd>Ein Attribut hängt nur von einem Teilschlüssel ab (verletzt die 2. NF).</dd>
        <dt>Transitive Abhängigkeit</dt><dd>PS → A → B: B hängt indirekt über A am PS (verletzt die 3. NF).</dd>
        <dt>Fremdschlüssel (FS)</dt><dd>Attribut, das auf den PS einer anderen Tabelle verweist.</dd>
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
      b.title = b.disabled ? 'Schliesse zuerst die vorherigen Schritte ab.' : '';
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
    m.innerHTML = (CUSTOM ? `<button data-id="custom" class="${ex.custom ? 'cur' : ''}"><span class="lv"><i class="bx bx-file"></i></span><span class="t"><b>${esc(CUSTOM.title)}</b><small>${esc(CUSTOM.fileName || 'Eigene Datei')}</small></span></button>` : '') + EX.map((e) => `<button data-id="${e.id}" class="${e.id === ex.id ? 'cur' : ''}"><span class="lv l${e.level}">${['', 'Leicht', 'Mittel', 'Schwer'][e.level]}</span><span class="t"><b>${esc(e.title)}</b><small>${esc(e.tag)}</small></span>${d[e.id] ? '<i class="bx bx-check-circle ok"></i>' : ''}</button>`).join('');
    m.insertAdjacentHTML('beforeend', '<button data-load="1"><span class="lv"><i class="bx bx-upload"></i></span><span class="t"><b>Eigene Datei laden …</b><small>Unnormalisierte .vylarisdb-Datei</small></span></button>');
    btn.parentElement.appendChild(m);
    const close = (ev) => { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('mousedown', close, true); } };
    setTimeout(() => document.addEventListener('mousedown', close, true), 0);
    m.addEventListener('click', (ev) => { const l = ev.target.closest('button[data-load]'); if (l) { m.remove(); document.removeEventListener('mousedown', close, true); $('#nfFile').click(); return; }
      const b = ev.target.closest('button[data-id]'); if (b) { m.remove(); document.removeEventListener('mousedown', close, true); start(b.dataset.id); } });
  }

  /* ---------- Eigene Datei laden ---------- */
  let M = null; // Dialogzustand
  const mTable = () => M.tables[M.ti];
  function mRebuild(resetMulti) {
    const t = mTable();
    if (resetMulti) M.multi = new Set(C.detectMulti(t));
    M.res = C.buildCustom(t, [...M.multi], t.name || M.file);
  }
  function mClose() { const o = $('.nf-modal-bg'); if (o) o.remove(); M = null; }
  function mRender() {
    let o = $('.nf-modal-bg');
    if (!o) { o = document.createElement('div'); o.className = 'nf-modal-bg'; document.body.appendChild(o); }
    const t = mTable(), r = M.res, e2 = r.ex;
    const prev = t.rows.slice(0, 5);
    const fdGroups = e2 ? (() => {
      const nm = Object.fromEntries(e2.cols), g = new Map();
      e2.fdsFound.forEach((f, i) => { const k = f.from.map((a) => nm[a]).join(' + '); if (!g.has(k)) g.set(k, []); g.get(k).push([i, f]); });
      return [...g].map(([k, l]) => `<div class="nf-fdg"><b>${esc(k)}</b><i class="bx bx-right-arrow-alt"></i><span>${l.map(([i, f]) => `<label class="nf-opt s"><input type="checkbox" data-m="fd" value="${i}" ${f.on ? 'checked' : ''}><span>${f.to.map((a) => esc(nm[a])).join(', ')}</span></label>`).join('')}</span></div>`).join('');
    })() : '';
    o.innerHTML = `<div class="nf-modal" role="dialog" aria-label="Aufgabe aus Datei">
      <div class="nf-modal-h"><i class="bx bx-file"></i><b>Aufgabe aus Datei</b><span class="grow"></span><button class="icon-btn" data-m="close" title="Schließen"><i class="bx bx-x"></i></button></div>
      <div class="nf-modal-b">
        <p class="muted small" style="margin:0 0 10px">Datei: <b>${esc(M.file)}</b></p>
        ${M.tables.length > 1 ? `<div class="nf-q"><h4>Welche Tabelle soll normalisiert werden?</h4><select data-m="table">${M.tables.map((x, i) => `<option value="${i}" ${i === M.ti ? 'selected' : ''}>${esc(x.name)} (${x.rows.length} Datensätze, ${x.cols.length} Attribute)</option>`).join('')}</select></div>` : `<p class="plain" style="margin:0 0 8px">Tabelle <b>${esc(t.name)}</b>: ${t.rows.length} Datensätze, ${t.cols.length} Attribute.</p>`}
        <div class="nf-tw"><table class="nf-t"><thead><tr>${t.cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${prev.map((row) => `<tr>${row.map((v) => `<td>${esc(v === null || v === undefined ? '' : String(v))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        ${t.rows.length > prev.length ? `<p class="muted small" style="margin:4px 0 0">… und ${t.rows.length - prev.length} weitere Datensätze</p>` : ''}
        <div class="nf-q"><h4>Welche Attribute enthalten Mehrfachwerte?</h4>
          <p class="muted small" style="margin:0 0 8px">Mehrere Werte in einer Zelle, getrennt durch Strichpunkt, Komma, senkrechten Strich oder Zeilenumbruch. Erkannte Attribute sind vorgewählt.</p>
          <div class="nf-opts">${t.cols.map((c, i) => `<label class="nf-opt"><input type="checkbox" data-m="multi" value="${i}" ${M.multi.has(i) ? 'checked' : ''}><span>${esc(c)}</span></label>`).join('')}</div></div>
        ${r.errors.length ? r.errors.map((m) => `<div class="nf-note bad"><i class="bx bx-error-circle"></i><span>${esc(m)}</span></div>`).join('') : ''}
        ${r.warnings.map((m) => `<div class="nf-note"><i class="bx bx-info-circle"></i><span>${esc(m)}</span></div>`).join('')}
        ${e2 ? `<div class="nf-q"><h4>Funktionale Abhängigkeiten</h4>
          <p class="muted small" style="margin:0 0 8px">Aus den Daten berechnet (${r.rowsRaw} Datensätze${r.rowsExpanded !== r.rowsRaw ? `, nach der 1. NF ${r.rowsExpanded}` : ''}). In kleinen Stichproben entstehen auch Zufallstreffer: Entferne den Haken bei Abhängigkeiten, die fachlich nicht gelten. Bestimmender Teil links, abhängige Attribute rechts.</p>
          <div class="nf-fd">${fdGroups || '<span class="muted small">Keine Abhängigkeiten gefunden.</span>'}</div></div>` : ''}
      </div>
      <div class="nf-modal-f"><button class="btn" data-m="close">Abbrechen</button><button class="btn primary" data-m="go" ${e2 ? '' : 'disabled'}><i class="bx bx-play"></i>Aufgabe starten</button></div>
    </div>`;
  }
  async function loadFile(file) {
    if (!file) return;
    try {
      const data = await C.readVylaris(new Uint8Array(await file.arrayBuffer()));
      const tables = data.tables.filter((t) => t.cols.length);
      if (!tables.length) throw new Error('Die Datei enthält keine Tabelle.');
      M = { file: file.name, tables, ti: 0, multi: new Set(), res: null };
      mRebuild(true); mRender();
    } catch (err) { toast(err.message || 'Die Datei konnte nicht gelesen werden.', 'warn'); }
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-m]'); if (!a || !M) { if (e.target.classList?.contains('nf-modal-bg')) mClose(); return; }
    if (a.dataset.m === 'close') mClose();
    else if (a.dataset.m === 'go' && M.res.ex) {
      const x = M.res.ex; x.fileName = M.file; x.tag = M.file;
      mClose(); startEx(x);
    }
  });
  document.addEventListener('change', (e) => {
    const a = e.target.closest?.('[data-m]'); if (!a || !M) return;
    if (a.dataset.m === 'table') { M.ti = +a.value; mRebuild(true); mRender(); }
    else if (a.dataset.m === 'multi') { a.checked ? M.multi.add(+a.value) : M.multi.delete(+a.value); mRebuild(false); mRender(); }
    else if (a.dataset.m === 'fd') { M.res.ex.fdsFound[+a.value].on = a.checked; }
  });

  function init() {
    $('#btnLoad').onclick = () => $('#nfFile').click();
    $('#nfFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; loadFile(f); };
    ['dragover', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault();
      if (ev === 'drop') loadFile(e.dataTransfer.files[0]);
    }));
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
    window.__nf = { get S() { return S; }, get ex() { return ex; }, start, render, loadFile };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
