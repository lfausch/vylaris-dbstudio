// sqlui.js – Oberfläche des SQL-Helpers: Tab-Switcher (Builder / Freitext), Autocomplete, verbale Vorschau.
import { explainSQL, suggest, buildSQL, TYPES, qname } from './sqlhelp.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Text mit **fett** in sicheres HTML umwandeln. */
export function rich(esc, s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'); }

export function explainHTML(esc, list) {
  if (!list.length) return '<p class="ex-empty"><i class="bx bx-bulb"></i>Sobald du SQL schreibst, erscheint hier in einfachen Worten, was passieren wird.</p>';
  return list.map((e, i) => `<div class="ex-card ex-${e.kind}">
    <span class="ex-ic"><i class="bx ${e.icon || 'bx-code-alt'}"></i></span>
    <div class="ex-body">
      ${list.length > 1 ? `<small class="ex-n">Schritt ${i + 1}</small>` : ''}
      <p class="ex-main">${rich(esc, e.text)}</p>
      ${e.details.length ? `<ul class="ex-list">${e.details.map((d) => `<li>${rich(esc, d)}</li>`).join('')}</ul>` : ''}
      ${e.warn.map((w) => `<p class="ex-warn"><i class="bx bx-error"></i><span>${rich(esc, w)}</span></p>`).join('')}
    </div></div>`).join('');
}

/* ---------- Autocomplete am Textfeld ---------- */

const MIRROR_PROPS = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'wordSpacing', 'textIndent', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'tabSize', 'boxSizing'];
function caretXY(ta, pos) {
  const m = document.createElement('div');
  const cs = getComputedStyle(ta);
  for (const p of MIRROR_PROPS) m.style[p] = cs[p];
  Object.assign(m.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', wordWrap: 'break-word', top: '0', left: '-9999px', width: ta.clientWidth + 'px', overflow: 'hidden' });
  m.textContent = ta.value.slice(0, pos);
  const span = document.createElement('span');
  span.textContent = '​';
  m.appendChild(span);
  document.body.appendChild(m);
  const r = { x: span.offsetLeft - ta.scrollLeft, y: span.offsetTop - ta.scrollTop, h: parseFloat(cs.lineHeight) || 20 };
  m.remove();
  return r;
}

const KIND_ICON = { keyword: 'bx-key', table: 'bx-table', column: 'bx-columns', type: 'bx-category', func: 'bx-math', snippet: 'bx-bolt-circle' };
const KIND_LABEL = { keyword: 'Schlüsselwort', table: 'Tabelle', column: 'Spalte', type: 'Datentyp', func: 'Funktion', snippet: 'Vorschlag' };

export function attachAutocomplete(ta, getModel, esc, onApply) {
  const box = document.createElement('div');
  box.className = 'ac-pop';
  box.hidden = true;
  const hostEl = ta.closest('.sql-top');
  hostEl.appendChild(box);
  let cur = null, sel = 0;

  const hide = () => { box.hidden = true; cur = null; };
  const draw = () => {
    box.innerHTML = cur.items.map((it, i) => `<button type="button" class="ac-it${i === sel ? ' on' : ''}" data-i="${i}"><i class="bx ${KIND_ICON[it.kind] || 'bx-code'}"></i><span class="ac-l">${esc(it.label)}</span><small>${esc(it.detail || KIND_LABEL[it.kind] || '')}</small></button>`).join('');
    box.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const show = (force = false) => {
    const model = getModel();
    if (!model || document.documentElement.classList.contains('lr-nosqlhelp')) return hide();
    const r = suggest(ta.value, ta.selectionStart, model, { force });
    if (!r.items.length) return hide();
    cur = r; sel = 0; draw();
    const xy = caretXY(ta, r.start);
    box.hidden = false;
    const hr = hostEl.getBoundingClientRect(), er = ta.getBoundingClientRect();
    const ox = er.left - hr.left, oy = er.top - hr.top;
    const left = ox + xy.x, top = oy + xy.y + xy.h + 2;
    box.style.left = Math.max(4, Math.min(left, hr.width - box.offsetWidth - 8)) + 'px';
    box.style.top = (xy.y + xy.h + box.offsetHeight > er.height ? Math.max(4, oy + xy.y - box.offsetHeight - 2) : top) + 'px';
  };
  const accept = (i = sel) => {
    if (!cur) return;
    const it = cur.items[i];
    let ins = it.insert;
    if (!/[(.]$/.test(ins)) ins += ' ';
    ta.setRangeText(ins, cur.start, cur.end, 'end');
    hide();
    onApply();
    ta.focus();
    setTimeout(() => show(false), 0); // Folgevorschläge (z. B. nach Tabellenname)
  };
  box.addEventListener('mousedown', (e) => { e.preventDefault(); const b = e.target.closest('.ac-it'); if (b) accept(+b.dataset.i); });

  ta.addEventListener('input', () => show(false));
  ta.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.code === 'Space') { e.preventDefault(); show(true); return; }
    if (box.hidden || !cur) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % cur.items.length; draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + cur.items.length) % cur.items.length; draw(); }
    else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopImmediatePropagation(); accept(); }
    else if (e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); accept(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); }
  }, true);
  ta.addEventListener('blur', () => setTimeout(hide, 120));
  ta.addEventListener('click', hide);
  return { hide, show };
}

/* ---------- Builder ---------- */

const KINDS = [
  ['select', 'bx-search-alt', 'Daten abfragen', 'SELECT'],
  ['insert', 'bx-plus-circle', 'Daten einfügen', 'INSERT'],
  ['update', 'bx-edit', 'Daten ändern', 'UPDATE'],
  ['delete', 'bx-trash', 'Daten löschen', 'DELETE'],
  ['createTable', 'bx-table', 'Tabelle erstellen', 'CREATE TABLE'],
  ['alterTable', 'bx-wrench', 'Tabelle ändern', 'ALTER TABLE'],
  ['dropTable', 'bx-x-circle', 'Tabelle löschen', 'DROP TABLE'],
  ['createIndex', 'bx-fast-forward', 'Index anlegen', 'CREATE INDEX'],
];
const OPS = [['=', 'ist gleich'], ['<>', 'ist ungleich'], ['>', 'ist grösser als'], ['>=', 'ist mindestens'], ['<', 'ist kleiner als'], ['<=', 'ist höchstens'], ['like', 'enthält Muster (LIKE)'], ['not like', 'enthält Muster nicht'], ['in', 'ist einer von (a, b, c)'], ['between', 'liegt zwischen (a, b)'], ['is null', 'ist leer'], ['is not null', 'ist nicht leer']];
const AGGS = [['', 'Spalte'], ['COUNT', 'Anzahl'], ['SUM', 'Summe'], ['AVG', 'Durchschnitt'], ['MIN', 'Minimum'], ['MAX', 'Maximum']];

function defaults(type, model) {
  const t0 = model.tables[0]?.name || '';
  switch (type) {
    case 'createTable': return { type, name: '', ifNotExists: false, cols: [{ name: 'id', type: 'INTEGER', pk: true, ai: true }, { name: '', type: 'TEXT' }], fks: [] };
    case 'alterTable': return { type, name: t0, op: 'addColumn', col: { name: '', type: 'TEXT' }, from: '', to: '' };
    case 'dropTable': return { type, name: t0, ifExists: false };
    case 'insert': return { type, table: t0, values: null };
    case 'update': return { type, table: t0, sets: [{ col: '', value: '' }], where: [{ col: '', op: '=', value: '', join: 'AND' }] };
    case 'delete': return { type, table: t0, where: [{ col: '', op: '=', value: '', join: 'AND' }] };
    case 'select': return { type, table: t0, distinct: false, cols: [{ col: '*' }], joins: [], where: [], groupBy: [], orderBy: [], limit: '' };
    case 'createIndex': return { type, name: '', table: t0, cols: [], unique: false };
    default: return { type };
  }
}

export function mountSqlHelper(ctx) {
  const { root, esc, getModel, highlight } = ctx;
  let tab = localStorage.getItem('vyl.sqltab') === 'builder' ? 'builder' : 'free';
  let B = null;
  const model = () => getModel() || { tables: [], rels: [] };

  root.innerHTML = `
    <div class="sql-head">
      <div class="seg" id="sqlTabs" role="tablist">
        <button data-t="builder" role="tab"><i class="bx bx-customize"></i>Visueller Builder</button>
        <button data-t="free" role="tab"><i class="bx bx-code-alt"></i>Freitext mit Autocomplete</button>
      </div>
      <span class="sql-note"><i class="bx bx-info-circle"></i><span id="sqlHintTxt"></span></span>
    </div>
    <div class="sql-pane" id="paneFree">
      <div class="sql-top">
        <div class="sql-editor"><pre class="hl" aria-hidden="true"></pre><textarea id="sqlIn" spellcheck="false" placeholder="SQL eingeben, z. B. SELECT * FROM … (Vorschläge erscheinen beim Tippen, Strg+Leertaste öffnet sie immer, Strg+Enter führt aus)"></textarea></div>
        <div class="sql-bar">
          <button class="btn primary" id="sqlRun"><i class="bx bx-play"></i>Ausführen<kbd>Strg ↵</kbd></button>
          <button class="btn" id="sqlTpl"><i class="bx bx-book-open"></i>Vorlagen<i class="bx bx-chevron-down"></i></button>
          <button class="btn" id="sqlHist"><i class="bx bx-history"></i>Verlauf<i class="bx bx-chevron-down"></i></button>
          <label class="switch-l" title="Zeigt in einfachen Worten, was dein SQL tun wird"><input type="checkbox" id="exToggle"><span>Was passiert?</span></label>
        </div>
      </div>
      <div class="ex-panel" id="exPanel"></div>
    </div>
    <div class="sql-pane" id="paneBuilder" hidden>
      <div class="bd-kinds" id="bdKinds">${KINDS.map(([k, ic, l, s]) => `<button data-k="${k}"><i class="bx ${ic}"></i><span>${l}</span><small>${s}</small></button>`).join('')}</div>
      <div class="bd-grid">
        <div class="bd-form" id="bdForm"></div>
        <div class="bd-prev">
          <div class="bd-sec"><h4><i class="bx bx-code-block"></i>Dein SQL</h4><pre class="bd-sql" id="bdSql"></pre></div>
          <div class="bd-sec"><h4><i class="bx bx-bulb"></i>Was passiert?</h4><div id="bdEx" class="ex-panel flat"></div></div>
          <div class="bd-act">
            <button class="btn primary" id="bdRun"><i class="bx bx-play"></i>Ausführen</button>
            <button class="btn" id="bdAdopt"><i class="bx bx-edit-alt"></i>In Freitext übernehmen</button>
            <button class="btn" id="bdAdd"><i class="bx bx-list-plus"></i>Zum Skript hinzufügen</button>
          </div>
        </div>
      </div>
    </div>
    <div class="sql-results" id="sqlOut"><div class="empty-state small"><i class="bx bx-code-alt"></i><p>Ergebnisse erscheinen hier.</p></div></div>`;

  const ta = $('#sqlIn', root), pre = $('.hl', root), exPanel = $('#exPanel', root), exToggle = $('#exToggle', root);
  const sync = () => { pre.innerHTML = highlight(ta.value); ctx.onText(ta.value); updateExplain(); };
  ta.addEventListener('input', sync);
  ta.addEventListener('scroll', () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; });
  ta.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); ctx.run(); }
    else if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); sync(); }
  });
  const ac = attachAutocomplete(ta, getModel, esc, sync);

  let exTimer = null;
  function updateExplain() {
    if (!exToggle.checked) return;
    clearTimeout(exTimer);
    exTimer = setTimeout(() => { exPanel.innerHTML = explainHTML(esc, explainSQL(ta.value, model())); }, 160);
  }
  exToggle.checked = localStorage.getItem('vyl.sqlexplain') !== '0';
  exPanel.hidden = !exToggle.checked;
  exToggle.addEventListener('change', () => { localStorage.setItem('vyl.sqlexplain', exToggle.checked ? '1' : '0'); exPanel.hidden = !exToggle.checked; updateExplain(); });

  $('#sqlRun', root).addEventListener('click', () => ctx.run());
  $('#sqlTpl', root).addEventListener('click', (e) => ctx.templates(e.currentTarget));
  $('#sqlHist', root).addEventListener('click', (e) => ctx.history(e.currentTarget));

  /* ----- Tabs ----- */
  function showTab(name, focus = true) {
    if (document.documentElement.classList.contains('lr-nosqlhelp')) name = 'free';
    tab = name;
    localStorage.setItem('vyl.sqltab', name);
    $$('#sqlTabs button', root).forEach((b) => b.classList.toggle('on', b.dataset.t === name));
    $('#paneFree', root).hidden = name !== 'free';
    $('#paneBuilder', root).hidden = name !== 'builder';
    $('#sqlHintTxt', root).textContent = name === 'free' ? 'Änderungen am Schema (CREATE, ALTER, DROP) erscheinen automatisch im Diagramm.' : 'Klicke dir eine Anweisung zusammen. Du siehst sofort das SQL und eine Erklärung in Worten.';
    if (name === 'builder') { if (!B) B = defaults('select', model()); renderBuilder(); } else { updateExplain(); if (focus) setTimeout(() => ta.focus(), 30); }
  }
  $('#sqlTabs', root).addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) showTab(b.dataset.t); });

  /* ----- Builder-Formular ----- */
  const opt = (list, cur) => list.map((x) => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`; }).join('');
  const tableOpts = (cur, withEmpty = false) => (withEmpty ? '<option value="">– wählen –</option>' : '') + opt(model().tables.map((t) => t.name), cur);
  const colsOfT = (name) => model().tables.find((t) => t.name === name)?.cols || [];
  const colOpts = (tname, cur, extra = []) => `<option value="">– Spalte –</option>${extra.map((x) => `<option value="${esc(x)}"${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join('')}${opt(colsOfT(tname).map((c) => c.name), cur)}`;
  const scopeCols = () => { // alle Spalten der Haupt- und verknüpften Tabellen als table.col
    const names = [B.table, ...(B.joins || []).map((j) => j.table)].filter(Boolean);
    return [...new Set(names)].flatMap((n) => colsOfT(n).map((c) => `${n}.${c.name}`));
  };
  const field = (label, html, cls = '') => `<label class="fld ${cls}"><span>${esc(label)}</span>${html}</label>`;
  const chk = (path, label, val) => `<label class="chk"><input type="checkbox" data-p="${path}"${val ? ' checked' : ''}><span>${esc(label)}</span></label>`;

  function whereBlock(path, rows, tname) {
    return `<div class="bd-rows">${(rows || []).map((w, i) => `<div class="bd-row w">
      ${i ? `<select data-p="${path}.${i}.join" class="s-join">${opt([['AND', 'und'], ['OR', 'oder']], w.join)}</select>` : '<span class="lead">Wenn</span>'}
      <select data-p="${path}.${i}.col">${colOpts(tname, w.col, B.type === 'select' ? scopeCols() : [])}</select>
      <select data-p="${path}.${i}.op">${opt(OPS, w.op)}</select>
      ${/null$/.test(w.op) ? '<span class="grow"></span>' : `<input data-p="${path}.${i}.value" value="${esc(w.value)}" placeholder="${w.op === 'in' ? 'a, b, c' : w.op === 'between' ? 'von, bis' : 'Wert'}">`}
      <button class="icon-btn small" data-del="${path}.${i}" title="Bedingung entfernen"><i class="bx bx-x"></i></button></div>`).join('')}
      <button class="btn xs" data-add="${path}"><i class="bx bx-plus"></i>Bedingung</button></div>`;
  }

  function formHTML() {
    const m = model();
    if (!m.tables.length && !['createTable'].includes(B.type)) return '<div class="empty-state small"><i class="bx bx-table"></i><p>Lege zuerst eine Tabelle an. Wähle oben «Tabelle erstellen».</p></div>';
    switch (B.type) {
      case 'createTable': return `
        ${field('Name der neuen Tabelle', `<input data-p="name" value="${esc(B.name)}" placeholder="zum Beispiel buch">`)}
        ${chk('ifNotExists', 'Nur erstellen, falls es sie noch nicht gibt', B.ifNotExists)}
        <h5>Spalten</h5>
        <div class="bd-rows">${B.cols.map((c, i) => `<div class="bd-row c">
          <input data-p="cols.${i}.name" value="${esc(c.name)}" placeholder="Spaltenname">
          <select data-p="cols.${i}.type">${opt(['INTEGER', 'TEXT', 'REAL', 'NUMERIC', 'BLOB', 'VARCHAR', 'CHAR', 'BOOLEAN', 'DATE', 'DATETIME', 'TIME', 'DECIMAL(10,2)'], c.type)}</select>
          ${['VARCHAR', 'CHAR'].includes(c.type) ? `<input class="len" data-p="cols.${i}.len" value="${esc(c.len ?? '')}" placeholder="Länge">` : ''}
          <label class="chk s" title="Primärschlüssel: identifiziert jede Zeile eindeutig"><input type="checkbox" data-p="cols.${i}.pk"${c.pk ? ' checked' : ''}><span>PK</span></label>
          <label class="chk s" title="Wird bei neuen Zeilen automatisch hochgezählt"><input type="checkbox" data-p="cols.${i}.ai"${c.ai ? ' checked' : ''}><span>Auto</span></label>
          <label class="chk s" title="Pflichtfeld: darf nicht leer sein"><input type="checkbox" data-p="cols.${i}.nn"${c.nn ? ' checked' : ''}><span>Pflicht</span></label>
          <label class="chk s" title="Jeder Wert darf nur einmal vorkommen"><input type="checkbox" data-p="cols.${i}.uq"${c.uq ? ' checked' : ''}><span>Einmalig</span></label>
          <input class="def" data-p="cols.${i}.def" value="${esc(c.def ?? '')}" placeholder="Standardwert">
          <button class="icon-btn small" data-del="cols.${i}" title="Spalte entfernen"><i class="bx bx-x"></i></button></div>`).join('')}
          <button class="btn xs" data-add="cols"><i class="bx bx-plus"></i>Spalte</button></div>
        <h5>Fremdschlüssel (Beziehung zu einer anderen Tabelle)</h5>
        <div class="bd-rows">${B.fks.map((f, i) => `<div class="bd-row f">
          <select data-p="fks.${i}.col"><option value="">– eigene Spalte –</option>${opt(B.cols.map((c) => c.name).filter(Boolean), f.col)}</select>
          <span class="lead">verweist auf</span>
          <select data-p="fks.${i}.refTable">${tableOpts(f.refTable, true)}</select>
          <select data-p="fks.${i}.refCol">${colOpts(f.refTable, f.refCol)}</select>
          <select data-p="fks.${i}.onDelete" title="Was passiert beim Löschen der Elternzeile?">${opt([['NO ACTION', 'Löschen verhindern'], ['CASCADE', 'Mitlöschen (CASCADE)'], ['SET NULL', 'Auf leer setzen']], f.onDelete || 'NO ACTION')}</select>
          <button class="icon-btn small" data-del="fks.${i}"><i class="bx bx-x"></i></button></div>`).join('')}
          <button class="btn xs" data-add="fks"><i class="bx bx-plus"></i>Fremdschlüssel</button></div>`;
      case 'dropTable': return `${field('Welche Tabelle soll gelöscht werden?', `<select data-p="name">${tableOpts(B.name)}</select>`)}${chk('ifExists', 'Nur löschen, falls sie existiert', B.ifExists)}`;
      case 'alterTable': return `
        ${field('Tabelle', `<select data-p="name">${tableOpts(B.name)}</select>`)}
        ${field('Was möchtest du tun?', `<select data-p="op">${opt([['addColumn', 'Spalte hinzufügen'], ['renameColumn', 'Spalte umbenennen'], ['dropColumn', 'Spalte löschen'], ['renameTable', 'Tabelle umbenennen']], B.op)}</select>`)}
        ${B.op === 'addColumn' ? `<div class="bd-row c">
          <input data-p="col.name" value="${esc(B.col.name)}" placeholder="Name der neuen Spalte">
          <select data-p="col.type">${opt(['INTEGER', 'TEXT', 'REAL', 'NUMERIC', 'BLOB', 'VARCHAR', 'CHAR', 'BOOLEAN', 'DATE', 'DATETIME', 'TIME'], B.col.type)}</select>
          <label class="chk s"><input type="checkbox" data-p="col.nn"${B.col.nn ? ' checked' : ''}><span>Pflicht</span></label>
          <label class="chk s"><input type="checkbox" data-p="col.uq"${B.col.uq ? ' checked' : ''}><span>Einmalig</span></label>
          <input class="def" data-p="col.def" value="${esc(B.col.def ?? '')}" placeholder="Standardwert"></div>` : ''}
        ${B.op === 'renameColumn' ? `<div class="grid2">${field('Spalte', `<select data-p="from">${colOpts(B.name, B.from)}</select>`)}${field('Neuer Name', `<input data-p="to" value="${esc(B.to)}">`)}</div>` : ''}
        ${B.op === 'dropColumn' ? field('Spalte', `<select data-p="from">${colOpts(B.name, B.from)}</select>`) : ''}
        ${B.op === 'renameTable' ? field('Neuer Name der Tabelle', `<input data-p="to" value="${esc(B.to)}">`) : ''}`;
      case 'insert': {
        const cs = colsOfT(B.table);
        if (!B.values || B.values.length !== cs.length || B.values.some((v, i) => v.col !== cs[i].name)) B.values = cs.map((c) => ({ col: c.name, value: '', skip: !!(c.ai || (c.pk && /int/i.test(c.type))) }));
        return `${field('In welche Tabelle?', `<select data-p="table">${tableOpts(B.table)}</select>`)}
        <h5>Werte für den neuen Datensatz</h5>
        <div class="bd-rows">${B.values.map((v, i) => { const c = cs[i]; return `<div class="bd-row v${v.skip ? ' off' : ''}">
          <label class="chk s" title="Haken entfernen, wenn die Spalte automatisch befüllt werden soll"><input type="checkbox" data-p="values.${i}.use"${v.skip ? '' : ' checked'}><span>${esc(c.name)}</span></label>
          <small class="ty">${esc(c.type || '')}${c.pk ? ' · PK' : ''}${c.nn ? ' · Pflicht' : ''}</small>
          <input data-p="values.${i}.value" value="${esc(v.value)}" placeholder="${v.skip ? 'automatisch' : 'Wert (NULL für leer)'}"${v.skip ? ' disabled' : ''}></div>`; }).join('')}</div>`;
      }
      case 'update': return `${field('In welcher Tabelle?', `<select data-p="table">${tableOpts(B.table)}</select>`)}
        <h5>Neue Werte</h5>
        <div class="bd-rows">${B.sets.map((s, i) => `<div class="bd-row w"><span class="lead">Setze</span><select data-p="sets.${i}.col">${colOpts(B.table, s.col)}</select><span class="lead">auf</span><input data-p="sets.${i}.value" value="${esc(s.value)}" placeholder="neuer Wert"><button class="icon-btn small" data-del="sets.${i}"><i class="bx bx-x"></i></button></div>`).join('')}<button class="btn xs" data-add="sets"><i class="bx bx-plus"></i>Spalte</button></div>
        <h5>Für welche Datensätze?</h5>${whereBlock('where', B.where, B.table)}`;
      case 'delete': return `${field('Aus welcher Tabelle?', `<select data-p="table">${tableOpts(B.table)}</select>`)}<h5>Welche Datensätze löschen?</h5>${whereBlock('where', B.where, B.table)}`;
      case 'createIndex': return `${field('Tabelle', `<select data-p="table">${tableOpts(B.table)}</select>`)}
        <h5>Spalten im Index</h5><div class="bd-checks">${colsOfT(B.table).map((c) => `<label class="chk"><input type="checkbox" data-pick="cols" value="${esc(c.name)}"${B.cols.includes(c.name) ? ' checked' : ''}><span>${esc(c.name)}</span></label>`).join('')}</div>
        ${field('Name des Index (optional)', `<input data-p="name" value="${esc(B.name)}" placeholder="idx_${esc(B.table)}_…">`)}${chk('unique', 'Eindeutig (jeder Wert nur einmal)', B.unique)}`;
      case 'select': {
        const scope = scopeCols();
        return `<div class="grid2">${field('Aus welcher Tabelle?', `<select data-p="table">${tableOpts(B.table)}</select>`)}<div class="fld"><span>&nbsp;</span>${chk('distinct', 'Doppelte Zeilen weglassen (DISTINCT)', B.distinct)}</div></div>
        <h5>Was soll angezeigt werden?</h5>
        <div class="bd-rows">${B.cols.map((c, i) => `<div class="bd-row s">
          <select data-p="cols.${i}.agg">${opt(AGGS.concat([['COUNT*', 'Anzahl aller Zeilen']]), c.agg || '')}</select>
          ${c.agg === 'COUNT*' ? '<span class="grow"></span>' : `<select data-p="cols.${i}.col">${colOpts(B.table, c.col, ['*', ...scope])}</select>`}
          ${c.agg ? `<input class="al" data-p="cols.${i}.alias" value="${esc(c.alias ?? '')}" placeholder="Name im Ergebnis">` : ''}
          <button class="icon-btn small" data-del="cols.${i}"><i class="bx bx-x"></i></button></div>`).join('')}<button class="btn xs" data-add="cols"><i class="bx bx-plus"></i>Spalte / Berechnung</button></div>
        <h5>Tabellen verknüpfen (JOIN)</h5>
        <div class="bd-rows">${B.joins.map((j, i) => `<div class="bd-row j">
          <select data-p="joins.${i}.type">${opt([['INNER', 'nur mit Gegenstück'], ['LEFT', 'auch ohne Gegenstück']], j.type)}</select>
          <select data-p="joins.${i}.table">${tableOpts(j.table, true)}</select>
          <span class="lead">wenn</span>
          <select data-p="joins.${i}.left">${`<option value="">– Spalte –</option>` + opt(scope, j.left)}</select><span class="lead">=</span>
          <select data-p="joins.${i}.right">${`<option value="">– Spalte –</option>` + opt(scope, j.right)}</select>
          <button class="icon-btn small" data-del="joins.${i}"><i class="bx bx-x"></i></button></div>`).join('')}<button class="btn xs" data-add="joins"><i class="bx bx-plus"></i>Tabelle verknüpfen</button></div>
        <h5>Filter (WHERE)</h5>${whereBlock('where', B.where, B.table)}
        <h5>Gruppieren, sortieren, begrenzen</h5>
        <div class="bd-rows">${B.groupBy.map((g, i) => `<div class="bd-row g"><span class="lead">Gruppieren nach</span><select data-p="groupBy.${i}">${`<option value="">– Spalte –</option>` + opt(scope, g)}</select><button class="icon-btn small" data-del="groupBy.${i}"><i class="bx bx-x"></i></button></div>`).join('')}<button class="btn xs" data-add="groupBy"><i class="bx bx-plus"></i>Gruppieren</button></div>
        <div class="bd-rows">${B.orderBy.map((o, i) => `<div class="bd-row g"><span class="lead">Sortieren nach</span><select data-p="orderBy.${i}.col">${`<option value="">– Spalte –</option>` + opt([...scope, ...B.cols.map((c) => c.alias).filter(Boolean)], o.col)}</select><select data-p="orderBy.${i}.dir">${opt([['ASC', 'aufsteigend'], ['DESC', 'absteigend']], o.dir || 'ASC')}</select><button class="icon-btn small" data-del="orderBy.${i}"><i class="bx bx-x"></i></button></div>`).join('')}<button class="btn xs" data-add="orderBy"><i class="bx bx-plus"></i>Sortierung</button></div>
        <div class="grid2">${field('Höchstens so viele Zeilen (LIMIT)', `<input type="number" min="1" data-p="limit" value="${esc(B.limit)}" placeholder="alle">`)}<span></span></div>`;
      }
      default: return '';
    }
  }

  const getAt = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  const setAt = (o, path, v) => { const ks = path.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => a[k], o); t[last] = v; };
  const NEW_ROW = {
    cols: () => (B.type === 'select' ? { col: '' } : { name: '', type: 'TEXT' }),
    fks: () => ({ col: '', refTable: '', refCol: '', onDelete: 'NO ACTION' }),
    where: () => ({ col: '', op: '=', value: '', join: 'AND' }),
    sets: () => ({ col: '', value: '' }),
    joins: () => {
      const r = autoJoin();
      return r;
    },
    groupBy: () => '',
    orderBy: () => ({ col: '', dir: 'ASC' }),
  };
  /** Verknüpfung anhand der Beziehungen im Modell vorschlagen. */
  function autoJoin() {
    const m = model();
    const have = new Set([B.table, ...B.joins.map((j) => j.table)]);
    for (const r of m.rels || []) {
      const p = m.tables.find((t) => t.id === r.parent.t), c = m.tables.find((t) => t.id === r.child.t);
      if (!p || !c) continue;
      const pc = p.cols.find((x) => x.id === r.parent.c), cc = c.cols.find((x) => x.id === r.child.c);
      if (!pc || !cc) continue;
      if (have.has(c.name) && !have.has(p.name)) return { type: 'INNER', table: p.name, left: `${c.name}.${cc.name}`, right: `${p.name}.${pc.name}` };
      if (have.has(p.name) && !have.has(c.name)) return { type: 'INNER', table: c.name, left: `${c.name}.${cc.name}`, right: `${p.name}.${pc.name}` };
    }
    return { type: 'INNER', table: '', left: '', right: '' };
  }

  function currentSQL() {
    const spec = JSON.parse(JSON.stringify(B));
    if (spec.type === 'insert') spec.values = (spec.values || []).map((v) => ({ ...v, skip: v.skip }));
    if (spec.type === 'createIndex' && !spec.name && spec.cols.length) spec.name = `idx_${spec.table}_${spec.cols.join('_')}`;
    return buildSQL(spec, model());
  }
  function updatePreview() {
    const sql = currentSQL();
    $('#bdSql', root).innerHTML = highlight(sql);
    $('#bdEx', root).innerHTML = explainHTML(esc, explainSQL(sql, model()));
  }
  function renderBuilder() {
    $$('#bdKinds button', root).forEach((b) => b.classList.toggle('on', b.dataset.k === B.type));
    const form = $('#bdForm', root);
    const sc = form.scrollTop;
    form.innerHTML = formHTML();
    form.scrollTop = sc;
    updatePreview();
  }

  $('#bdKinds', root).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    B = defaults(b.dataset.k, model());
    renderBuilder();
  });
  const form = $('#bdForm', root);
  form.addEventListener('input', (e) => {
    const el = e.target;
    if (el.matches('input[type=checkbox]')) return;
    if (el.dataset.p && (el.tagName === 'INPUT')) { setAt(B, el.dataset.p, el.value); updatePreview(); }
  });
  form.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.pick) {
      const arr = B[el.dataset.pick]; const i = arr.indexOf(el.value);
      if (el.checked && i < 0) arr.push(el.value); else if (!el.checked && i >= 0) arr.splice(i, 1);
      updatePreview(); return;
    }
    if (!el.dataset.p) return;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.p.endsWith('.use')) { setAt(B, el.dataset.p.replace(/\.use$/, '.skip'), !v); renderBuilder(); return; }
    setAt(B, el.dataset.p, v);
    // abhängige Felder zurücksetzen
    if (el.dataset.p === 'table') { if (B.type === 'select') { B.cols = [{ col: '*' }]; B.joins = []; B.where = []; B.groupBy = []; B.orderBy = []; } else if (B.type === 'update' || B.type === 'delete') { B.where = [{ col: '', op: '=', value: '', join: 'AND' }]; if (B.sets) B.sets = [{ col: '', value: '' }]; } else if (B.type === 'createIndex') B.cols = []; else if (B.type === 'insert') B.values = null; }
    if (el.dataset.p === 'name' && B.type === 'alterTable') B.from = '';
    if (/^cols\.\d+\.agg$/.test(el.dataset.p) && v === 'COUNT*') { /* keine Spalte nötig */ }
    renderBuilder();
  });
  form.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    const del = e.target.closest('[data-del]');
    if (add) {
      const key = add.dataset.add;
      const arr = getAt(B, key);
      arr.push((NEW_ROW[key.split('.').pop()] || (() => ''))());
      renderBuilder();
    } else if (del) {
      const parts = del.dataset.del.split('.'); const idx = +parts.pop();
      const arr = getAt(B, parts.join('.'));
      arr.splice(idx, 1);
      renderBuilder();
    }
  });
  $('#bdRun', root).addEventListener('click', () => ctx.runText(currentSQL()));
  $('#bdAdopt', root).addEventListener('click', () => { ctx.setText(currentSQL()); showTab('free'); });
  $('#bdAdd', root).addEventListener('click', () => { ctx.appendText(currentSQL()); ctx.toast('Zum Skript im Freitext-Editor hinzugefügt.', 'success', 2200); });

  showTab(tab, false);

  return {
    showTab,
    getTab: () => tab,
    setText(t) { ta.value = t; pre.innerHTML = highlight(t); ctx.onText(t); updateExplain(); },
    getText: () => ta.value,
    selection: () => ta.value.slice(ta.selectionStart, ta.selectionEnd),
    focus: () => { if (tab === 'free') ta.focus(); },
    insertAtCaret(t) { if (tab !== 'free') return; ta.focus(); ta.setRangeText(t, ta.selectionStart, ta.selectionEnd, 'end'); sync(); },
    refresh() { updateExplain(); if (tab === 'builder' && B) { renderBuilder(); } },
  };
}
