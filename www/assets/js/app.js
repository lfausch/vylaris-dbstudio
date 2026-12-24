// app.js – Oberfläche: Ansichten, Inspektor, Datenraster, SQL-Konsole, Import/Export.
import * as D from './db.js';
import { createDiagram, endGlyph, esc } from './diagram.js';
import { mountSqlHelper } from './sqlui.js';
import { pickThumb, svgToThumb, thumbHTML } from './thumb.js';
import { mountExplain, EDITOR_HELP } from './explain.js';
import { initLesson, allows, isFixed, lessonToast } from './lesson.js';
import { listTemplates, fetchTemplateBytes, templateGridHTML } from './tpl.js';

const { animate, stagger } = window.Motion;
const EASE = [0.22, 1, 0.36, 1];
const VYL = window.VYL;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const S = {
  SQL: null, db: null, model: null, id: null,
  view: 'diagram', sel: null, cur: null, counts: {},
  hist: [], hi: -1, saveTimer: null, persistOk: true, filter: '', search: '',
  sqlText: '', firstSidebar: true, thumb: null,
};
let diagram = null;

/* =====================================================================
   Hilfen: Toasts, Modals, Menüs
   ===================================================================== */

const ICON = { info: 'bx-info-circle', success: 'bx-check-circle', error: 'bx-error-circle', warn: 'bx-error' };

function toast(msg, type = 'info', ms = 3600) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<i class="bx ${ICON[type] || ICON.info}"></i><span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el);
  animate(el, { opacity: [0, 1], x: [48, 0] }, { duration: 0.4, ease: EASE });
  setTimeout(() => animate(el, { opacity: 0, x: 48 }, { duration: 0.25 }).then(() => el.remove()), ms);
}

function modal({ title, icon = 'bx-data', body = '', actions = null, wide = false, cls = '', onMount } = {}) {
  return new Promise((resolve) => {
    const overlay = $('#overlay');
    const back = document.createElement('div');
    back.className = 'backdrop';
    const acts = actions ?? [{ label: 'Schliessen', value: null }];
    back.innerHTML = `<div class="modal${wide ? ' wide' : ''} ${cls}" role="dialog" aria-modal="true">
      <div class="modal-head"><span class="modal-title"><i class="bx ${icon}"></i>${esc(title)}</span><button class="icon-btn small" data-close><i class="bx bx-x"></i></button></div>
      <div class="modal-body"></div>
      <div class="modal-foot"></div></div>`;
    const box = $('.modal', back);
    const bodyEl = $('.modal-body', back);
    if (typeof body === 'string') bodyEl.innerHTML = body; else bodyEl.appendChild(body);
    const foot = $('.modal-foot', back);
    acts.forEach((a, i) => {
      const b = document.createElement('button');
      b.className = `btn${a.primary ? ' primary' : ''}${a.danger ? ' danger' : ''}`;
      b.innerHTML = (a.icon ? `<i class="bx ${a.icon}"></i>` : '') + esc(a.label);
      b.addEventListener('click', async () => {
        if (a.run) {
          const r = await a.run(box);
          if (r === false) return;
          close(r === undefined ? (a.value ?? true) : r);
        } else close(a.value ?? null);
      });
      foot.appendChild(b);
      if (a.primary) box.dataset.primary = String(i);
    });
    if (!acts.length) foot.remove();
    overlay.appendChild(back);
    overlay.hidden = false;
    animate(back, { opacity: [0, 1] }, { duration: 0.2 });
    animate(box, { opacity: [0, 1], y: [24, 0], scale: [0.96, 1] }, { duration: 0.35, ease: EASE });
    let closed = false;
    function close(v) {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      animate(box, { opacity: 0, y: 12, scale: 0.98 }, { duration: 0.16 });
      animate(back, { opacity: 0 }, { duration: 0.18 }).then(() => {
        back.remove();
        overlay.hidden = !overlay.children.length;
        resolve(v);
      });
    }
    function onKey(e) {
      if (back !== overlay.lastElementChild) return;
      if (e.key === 'Escape') { e.stopPropagation(); close(null); }
      else if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON' && box.dataset.primary) {
        e.preventDefault();
        foot.children[Number(box.dataset.primary)].click();
      }
    }
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
    $('[data-close]', back).addEventListener('click', () => close(null));
    onMount?.(box, close);
    const first = $('input:not([type=hidden]), select, textarea', bodyEl);
    if (first && !wide) setTimeout(() => { first.focus(); if (first.select) first.select(); }, 60);
  });
}

const confirmBox = (title, text, okLabel = 'Löschen', danger = true) => modal({
  title, icon: danger ? 'bx-error' : 'bx-help-circle', body: `<p class="plain">${text}</p>`,
  actions: [{ label: 'Abbrechen', value: false }, { label: okLabel, primary: !danger, danger, value: true, icon: danger ? 'bx-trash' : 'bx-check' }],
});

const promptBox = (title, label, value = '', icon = 'bx-edit') => modal({
  title, icon, body: `<label class="fld"><span>${esc(label)}</span><input id="pbVal" value="${esc(value)}"></label>`,
  actions: [{ label: 'Abbrechen', value: null }, { label: 'OK', primary: true, run: (b) => $('#pbVal', b).value.trim() || false }],
});

let openMenu = null;
function menu(anchor, items, { align = 'right' } = {}) {
  openMenu?.();
  const el = document.createElement('div');
  el.className = 'popmenu';
  el.innerHTML = items.map((it, i) => it === '-' ? '<div class="pm-sep"></div>' : `<button data-i="${i}"><i class="bx ${it.icon}"></i><span><b>${esc(it.label)}</b>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</span></button>`).join('');
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth;
  el.style.top = r.bottom + 8 + 'px';
  el.style.left = Math.max(8, align === 'right' ? r.right - w : r.left) + 'px';
  animate(el, { opacity: [0, 1], y: [-8, 0], scale: [0.97, 1] }, { duration: 0.2, ease: EASE });
  const off = () => { document.removeEventListener('mousedown', away, true); el.remove(); openMenu = null; };
  const away = (e) => { if (!el.contains(e.target)) off(); };
  setTimeout(() => document.addEventListener('mousedown', away, true), 0);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    off();
    items[Number(b.dataset.i)].onClick();
  });
  openMenu = off;
}

function download(name, parts, mime = 'application/octet-stream') {
  if (!allows('export')) { toast('Der Export ist in dieser Lektion gesperrt.', 'warn'); return; }
  const url = URL.createObjectURL(new Blob(parts, { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const slug = (s) => String(s || 'datenbank').toLowerCase().replace(/[äöü]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue' }[c])).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'datenbank';

function explainError(msg) {
  const m = String(msg);
  let hint = '';
  if (/FOREIGN KEY constraint failed/i.test(m)) hint = 'Fremdschlüssel-Verletzung: Der referenzierte Datensatz fehlt, oder es existieren noch verknüpfte Datensätze.';
  else if (/UNIQUE constraint failed: (.+)/i.test(m)) hint = `Eindeutigkeit verletzt: Dieser Wert existiert in ${m.match(/failed: (.+)/i)[1]} bereits.`;
  else if (/NOT NULL constraint failed: (.+)/i.test(m)) hint = `Pflichtfeld: ${m.match(/failed: (.+)/i)[1]} darf nicht leer sein.`;
  else if (/no such table/i.test(m)) hint = 'Diese Tabelle gibt es nicht.';
  else if (/no such column/i.test(m)) hint = 'Diese Spalte gibt es nicht.';
  else if (/syntax error/i.test(m)) hint = 'Syntaxfehler im SQL.';
  else if (/foreign key mismatch/i.test(m)) hint = 'Die referenzierte Spalte ist weder Primärschlüssel noch UNIQUE.';
  return hint ? `${hint}\n(${m})` : m;
}

/* =====================================================================
   Zustand, Verlauf, Speichern
   ===================================================================== */

const snap = () => ({ m: JSON.stringify(S.model), b: D.exportBytes(S.db) });

function pushHist() {
  if (S.hist.length) S.pristine = false;     // erste Momentaufnahme = Ausgangszustand, jede weitere ist eine Änderung
  const s = snap();
  S.hist = S.hist.slice(0, S.hi + 1);
  S.hist.push(s);
  if (S.hist.length > 60) S.hist.shift();
  S.hi = S.hist.length - 1;
  updateUndo();
  scheduleSave();
}

function updateUndo() {
  $('#btnUndo').disabled = S.hi <= 0;
  $('#btnRedo').disabled = S.hi >= S.hist.length - 1;
}

function restore(i) {
  if (i < 0 || i >= S.hist.length) return;
  const s = S.hist[i];
  const view = S.model.view;
  S.model = JSON.parse(s.m);
  S.model.view = view;
  S.db.close();
  S.db = D.openFromBytes(S.SQL, s.b);
  S.hi = i;
  if (S.sel && !(S.sel.type === 'table' ? D.tableById(S.model, S.sel.id) : S.model.rels.find((r) => r.id === S.sel.id))) { S.sel = null; diagram.setSelection(null, { silent: true }); }
  refreshCounts();
  renderAll();
  updateUndo();
  scheduleSave();
}

const undo = () => restore(S.hi - 1);
const redo = () => restore(S.hi + 1);

function refreshCounts() { S.counts = D.countRows(S.db, S.model); }

function setSaveState(txt, ok = true) {
  const el = $('#saveState');
  if (el) { el.innerHTML = `<i class="bx ${ok ? 'bx-check' : 'bx-error'}"></i>${esc(txt)}`; el.classList.toggle('bad', !ok); }
}

function scheduleSave(ms = 600) {
  setSaveState('Speichert …');
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(persist, ms);
}

async function persist() {
  clearTimeout(S.saveTimer);
  if (!S.id || !S.db) return;
  if (S.pristine) { setSaveState('Beispiel, noch nicht gespeichert'); return; }   // unveränderte Demo-Modelle werden nicht abgelegt
  try {
    await D.saveRecord({ id: S.id, name: S.model.name, updatedAt: Date.now(), thumb: S.thumb || null, model: JSON.parse(JSON.stringify(S.model)), bytes: D.exportBytes(S.db) });
    localStorage.setItem('vyl.last', S.id);
    setSaveState('Im Browser gespeichert');
  } catch (e) {
    setSaveState('Speichern nicht möglich', false);
    if (S.persistOk) { S.persistOk = false; toast('Der Browser-Speicher ist nicht verfügbar. Exportiere deine Datenbank regelmässig als Datei.', 'warn', 7000); }
  }
}

/** Zentrale Änderungsfunktion: wendet fn auf das Modell an, baut bei Schemaänderung die Datenbank um und speichert. */
function mutate(fn, opts = {}) {
  const before = structuredClone(S.model);
  try {
    fn(S.model);
    if (opts.schema !== false) {
      D.validateModel(S.model);
      if (D.fullDDL(S.model) !== D.fullDDL(before)) {
        const vBefore = D.countViolations(S.db);
        const r = D.migrate(S.SQL, S.db, before, S.model);
        if (r.lost) {
          r.db.close();
          throw new Error(`Diese Änderung ist nicht möglich: ${r.lost} vorhandene Datensätze würden die neuen Regeln (z. B. NOT NULL, UNIQUE) verletzen. Passe zuerst die Daten an oder lockere die Regel.`);
        }
        S.db.close();
        S.db = r.db;
        if (r.violations > vBefore) toast(`Achtung: ${r.violations} Datensatz/Datensätze verletzen jetzt einen Fremdschlüssel.`, 'warn', 7000);
      }
    }
  } catch (e) {
    S.model = before;
    toast(e.message, 'error', 5000);
    renderAll();
    return false;
  }
  refreshCounts();
  pushHist();
  renderAll(opts);
  return true;
}

const uniqueName = (base, taken) => {
  const t = new Set(taken.map((s) => s.toLowerCase()));
  if (!t.has(base)) return base;
  let i = 2;
  while (t.has(base + i)) i++;
  return base + i;
};

/* =====================================================================
   Rendering: Gesamt
   ===================================================================== */

function renderAll(opts = {}) {
  if (S.cur && !D.tableById(S.model, S.cur)) S.cur = S.model.tables[0]?.id ?? null;
  if (!S.cur) S.cur = S.model.tables[0]?.id ?? null;
  $('#dbName').textContent = S.model.name;
  document.title = `${S.model.name} – ${VYL.appName}`;
  renderSidebar();
  diagram.render({ animateIn: !!opts.animateIn });
  if (!opts.noInspector) renderInspector();
  if (S.view === 'data') renderData();
  if (S.view === 'sql') sqlHelper?.refresh();
}

/* =====================================================================
   Sidebar
   ===================================================================== */

function renderSidebar() {
  const list = $('#tableList');
  const q = S.search.trim().toLowerCase();
  const ts = S.model.tables.filter((t) => !q || t.name.toLowerCase().includes(q));
  list.innerHTML = ts.map((t) => `
    <button class="titem${S.cur === t.id ? ' active' : ''}" data-id="${t.id}">
      <span class="dot" style="background:${t.color}"></span>
      <span class="tn">${esc(t.name)}</span>
      <span class="tc" title="Datensätze">${S.counts[t.id] ?? 0}</span>
    </button>`).join('') || `<p class="side-empty">${q ? 'Keine Treffer.' : 'Noch keine Tabellen.'}</p>`;
  if (S.firstSidebar && ts.length) {
    S.firstSidebar = false;
    animate($$('.titem', list), { opacity: [0, 1], x: [-14, 0] }, { duration: 0.35, delay: stagger(0.04), ease: EASE });
  }
  $('#sideFoot').innerHTML = `<span><b>${S.model.tables.length}</b> Tabellen</span><span><b>${S.model.rels.length}</b> Beziehungen</span><span id="saveState" class="save"></span>`;
  if (S.pristine) setSaveState('Beispiel, noch nicht gespeichert');
  else setSaveState(S.persistOk ? 'Im Browser gespeichert' : 'Speichern nicht möglich', S.persistOk);
}

/* =====================================================================
   Inspektor
   ===================================================================== */

function renderInspector() {
  const el = $('#inspector');
  const sel = diagram.getSelection();
  S.sel = sel;
  let html;
  if (sel?.type === 'table' && D.tableById(S.model, sel.id)) html = tableInspector(D.tableById(S.model, sel.id));
  else if (sel?.type === 'rel' && S.model.rels.find((r) => r.id === sel.id)) html = relInspector(S.model.rels.find((r) => r.id === sel.id));
  else html = overviewInspector();
  el.innerHTML = html;
  const key = sel ? sel.type + sel.id : 'none';
  if (el.dataset.key !== key) {
    el.dataset.key = key;
    animate($$('.insp-head, .fld, .insp-sec, .col-card, .rel-box, .legend li, .stat', el), { opacity: [0, 1], y: [8, 0] }, { duration: 0.3, delay: stagger(0.025), ease: EASE });
  }
}

function overviewInspector() {
  const rows = Object.values(S.counts).reduce((a, b) => a + b, 0);
  const legend = Object.entries(D.ENDS).map(([k, v]) => `<li>${endGlyph(k, 64)}<span><b>${v.label}</b><small>${v.short}</small></span></li>`).join('');
  return `
    <div class="insp-head"><span class="insp-title"><i class="bx bx-info-circle"></i>Übersicht</span></div>
    <label class="fld"><span>Name der Datenbank</span><input id="dbNameInput" value="${esc(S.model.name)}"></label>
    <div class="thumb-edit" data-ex="thumb">${thumbHTML(S.thumb, 'bx-data', esc)}
      <div class="te-btns">
        <button class="btn xs" data-act="thumb-pick" title="Eigenes Bild als Vorschau der Datei"><i class="bx bx-image-add"></i>Bild wählen</button>
        <button class="btn xs" data-act="thumb-gen" title="Vorschau aus dem aktuellen Diagramm erzeugen"><i class="bx bx-sitemap"></i>Aus Diagramm</button>
        ${S.thumb ? '<button class="btn xs danger" data-act="thumb-clear" title="Vorschaubild entfernen"><i class="bx bx-trash"></i></button>' : ''}
      </div>
    </div>
    <div class="stats">
      <div class="stat"><b>${S.model.tables.length}</b><span>Tabellen</span></div>
      <div class="stat"><b>${S.model.rels.length}</b><span>Beziehungen</span></div>
      <div class="stat"><b>${rows}</b><span>Datensätze</span></div>
    </div>
    <div class="insp-sec"><span>Martin-Notation</span></div>
    <ul class="legend">${legend}</ul>
    <div class="insp-sec"><span>Bedienung</span></div>
    <ul class="tips">
      <li><i class="bx bx-move"></i>Tabellen am Kopf verschieben, Hintergrund ziehen zum Navigieren, Mausrad zum Zoomen.</li>
      <li><i class="bx bx-link-alt"></i>Beziehung: Am Punkt am Rand einer Spalte ziehen und auf eine andere Tabelle loslassen.</li>
      <li><i class="bx bx-pointer"></i>Beziehung anklicken, um Kardinalität und Löschverhalten zu ändern.</li>
    </ul>`;
}

function tableInspector(t) {
  const cols = t.cols.map((c, i) => `
    <div class="col-card" data-col="${c.id}">
      <div class="col-main">
        <input class="c-name" value="${esc(c.name)}" placeholder="Spaltenname" spellcheck="false">
        <input class="c-type" value="${esc(c.type)}" list="typeList" placeholder="Typ" spellcheck="false">
      </div>
      <div class="col-sub">
        ${['pk', 'nn', 'uq', 'ai'].map((f) => `<button class="chip${c[f] ? ' on' : ''}" data-act="flag" data-flag="${f}" title="${{ pk: 'Primärschlüssel', nn: 'NOT NULL – Pflichtfeld', uq: 'UNIQUE – eindeutig', ai: 'AUTOINCREMENT' }[f]}">${f.toUpperCase()}</button>`).join('')}
        <input class="c-def" value="${esc(c.def)}" placeholder="Standard" spellcheck="false">
        <span class="col-btns">
          <button class="icon-btn xs" data-act="col-up" ${i === 0 ? 'disabled' : ''} title="Nach oben"><i class="bx bx-chevron-up"></i></button>
          <button class="icon-btn xs" data-act="col-down" ${i === t.cols.length - 1 ? 'disabled' : ''} title="Nach unten"><i class="bx bx-chevron-down"></i></button>
          <button class="icon-btn xs danger" data-act="col-del" title="Spalte löschen"><i class="bx bx-trash"></i></button>
        </span>
      </div>
    </div>`).join('');
  const rels = S.model.rels.filter((r) => r.child.t === t.id || r.parent.t === t.id).map((r) => relLine(r)).join('') || '<p class="muted small">Keine Beziehungen.</p>';
  return `
    <div class="insp-head"><span class="insp-title"><i class="bx bx-table"></i>Tabelle</span><button class="icon-btn small" data-act="deselect" title="Schliessen"><i class="bx bx-x"></i></button></div>
    <label class="fld"><span>Name</span><input id="tName" value="${esc(t.name)}" spellcheck="false"></label>
    <div class="fld"><span>Farbe</span><div class="swatches">${D.COLORS.map((c) => `<button class="swatch${c === t.color ? ' on' : ''}" data-act="color" data-color="${c}" style="--c:${c}"></button>`).join('')}</div></div>
    <div class="insp-sec"><span>Spalten</span><button class="btn xs" data-act="add-col"><i class="bx bx-plus"></i>Spalte</button></div>
    <div class="cols">${cols}</div>
    <div class="insp-sec"><span>Beziehungen</span></div>
    <div class="rel-list">${rels}</div>
    <div class="insp-foot">
      <button class="btn small" data-act="dup-table"><i class="bx bx-duplicate"></i>Duplizieren</button>
      <button class="btn small danger" data-act="del-table"><i class="bx bx-trash"></i>Tabelle löschen</button>
    </div>`;
}

function relLine(r) {
  const p = D.tableById(S.model, r.parent.t), c = D.tableById(S.model, r.child.t);
  const pc = D.colById(p, r.parent.c), cc = D.colById(c, r.child.c);
  if (!p || !c || !pc || !cc) return '';
  return `<button class="rel-line" data-act="sel-rel" data-id="${r.id}"><b>${esc(p.name)}</b><span class="kc">${D.ENDS[r.pEnd].short}</span><i class="bx bx-link-alt"></i><span class="kc">${D.ENDS[r.cEnd].short}</span><b>${esc(c.name)}</b><small>${esc(cc.name)}</small></button>`;
}

function relInspector(r) {
  const p = D.tableById(S.model, r.parent.t), c = D.tableById(S.model, r.child.t);
  const pc = D.colById(p, r.parent.c), cc = D.colById(c, r.child.c);
  const picks = (side, kinds, cur) => kinds.map((k) => `<button class="end-opt${cur === k ? ' on' : ''}" data-act="end" data-side="${side}" data-end="${k}" title="${D.ENDS[k].label}">${endGlyph(k, 58)}<span>${D.ENDS[k].short}</span></button>`).join('');
  const opts = (cols, cur) => cols.map((x) => `<option value="${x.id}"${x.id === cur ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
  const acts = (cur) => D.ACTIONS.map((a) => `<option${a === cur ? ' selected' : ''}>${a}</option>`).join('');
  return `
    <div class="insp-head"><span class="insp-title"><i class="bx bx-link-alt"></i>Beziehung</span><button class="icon-btn small" data-act="deselect" title="Schliessen"><i class="bx bx-x"></i></button></div>
    <div class="rel-box sum"><b>${esc(p.name)}</b><span class="kc">${D.ENDS[r.pEnd].short}</span><span class="line"></span><span class="kc">${D.ENDS[r.cEnd].short}</span><b>${esc(c.name)}</b></div>
    <div class="rel-box">
      <label class="fld"><span>Schlüssel in <b>${esc(p.name)}</b> (Eltern)</span><select data-rel="parentCol">${opts(p.cols, r.parent.c)}</select></label>
      <label class="fld"><span>Fremdschlüssel in <b>${esc(c.name)}</b> (Kind)</span><select data-rel="childCol">${opts(c.cols, r.child.c)}</select></label>
    </div>
    <div class="insp-sec"><span>Kardinalität an ${esc(p.name)}</span></div>
    <div class="end-grid">${picks('pEnd', ['one', 'zeroOne'], r.pEnd)}</div>
    <p class="muted small">Jeder Datensatz in <b>${esc(c.name)}</b> verweist auf <b>${D.endAkk(r.pEnd)}</b> in ${esc(p.name)}.</p>
    <div class="insp-sec"><span>Kardinalität an ${esc(c.name)}</span></div>
    <div class="end-grid">${picks('cEnd', ['one', 'zeroOne', 'oneMany', 'zeroMany'], r.cEnd)}</div>
    <p class="muted small">Jeder Datensatz in <b>${esc(p.name)}</b> wird von <b>${D.endDat(r.cEnd)}</b> in ${esc(c.name)} referenziert.</p>
    <div class="insp-sec"><span>Referentielle Aktionen</span></div>
    <div class="grid2">
      <label class="fld"><span>ON DELETE</span><select data-rel="onDelete">${acts(r.onDelete)}</select></label>
      <label class="fld"><span>ON UPDATE</span><select data-rel="onUpdate">${acts(r.onUpdate)}</select></label>
    </div>
    <div class="insp-foot"><button class="btn small danger" data-act="del-rel"><i class="bx bx-trash"></i>Beziehung löschen</button></div>`;
}

async function setThumb(t) {
  S.thumb = t || null;
  S.pristine = false;
  scheduleSave();
  renderInspector();
}
async function thumbAction(act) {
  try {
    if (act === 'thumb-clear') await setThumb(null);
    else if (act === 'thumb-pick') { const t = await pickThumb(); if (t) { await setThumb(t); toast('Vorschaubild gesetzt. Es wird beim Export in die Datei geschrieben.', 'success', 3200); } }
    else if (act === 'thumb-gen') {
      const r = diagram.toSVG();
      if (!r) { toast('Es gibt noch keine Tabellen für ein Vorschaubild.', 'warn'); return; }
      await setThumb(await svgToThumb(r.svg, r.width, r.height));
    }
  } catch (e) { toast(e.message, 'error', 5000); }
}

function bindInspector() {
  const el = $('#inspector');

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const sel = diagram.getSelection();
    const act = b.dataset.act;
    const colId = b.closest('.col-card')?.dataset.col;
    if (act.startsWith('thumb-')) { thumbAction(act); return; }
    if (act === 'deselect') diagram.setSelection(null);
    else if (act === 'add-col') addColumn(sel.id);
    else if (act === 'del-table') deleteTable(sel.id);
    else if (act === 'dup-table') duplicateTable(sel.id);
    else if (act === 'sel-rel') diagram.setSelection({ type: 'rel', id: b.dataset.id });
    else if (act === 'del-rel') deleteRel(sel.id);
    else if (act === 'color') mutate((m) => { D.tableById(m, sel.id).color = b.dataset.color; }, { schema: false });
    else if (act === 'flag') toggleFlag(sel.id, colId, b.dataset.flag);
    else if (act === 'col-up' || act === 'col-down') {
      mutate((m) => {
        const t = D.tableById(m, sel.id);
        const i = t.cols.findIndex((c) => c.id === colId);
        const j = act === 'col-up' ? i - 1 : i + 1;
        if (j >= 0 && j < t.cols.length) [t.cols[i], t.cols[j]] = [t.cols[j], t.cols[i]];
      });
    } else if (act === 'col-del') {
      mutate((m) => {
        const t = D.tableById(m, sel.id);
        t.cols = t.cols.filter((c) => c.id !== colId);
        m.rels = m.rels.filter((r) => r.child.c !== colId && r.parent.c !== colId);
      });
    } else if (act === 'end') {
      mutate((m) => { m.rels.find((r) => r.id === sel.id)[b.dataset.side] = b.dataset.end; });
    }
  });

  el.addEventListener('change', (e) => {
    const t = e.target;
    const sel = diagram.getSelection();
    if (t.id === 'dbNameInput') {
      const v = t.value.trim() || 'Datenbank';
      mutate((m) => { m.name = v; }, { schema: false, noInspector: true });
    } else if (t.id === 'tName') {
      mutate((m) => { D.tableById(m, sel.id).name = t.value.trim(); }, { noInspector: true });
    } else if (t.classList.contains('c-name') || t.classList.contains('c-type') || t.classList.contains('c-def')) {
      const colId = t.closest('.col-card').dataset.col;
      const field = t.classList.contains('c-name') ? 'name' : t.classList.contains('c-type') ? 'type' : 'def';
      mutate((m) => { D.colById(D.tableById(m, sel.id), colId)[field] = t.value.trim(); }, { noInspector: true });
    } else if (t.dataset.rel) {
      mutate((m) => {
        const r = m.rels.find((x) => x.id === sel.id);
        const f = t.dataset.rel;
        if (f === 'parentCol') r.parent.c = t.value;
        else if (f === 'childCol') r.child.c = t.value;
        else r[f] = t.value;
      });
    }
  });

  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.blur();
  });
}

function toggleFlag(tid, cid, flag) {
  mutate((m) => {
    const c = D.colById(D.tableById(m, tid), cid);
    c[flag] = !c[flag];
    if (flag === 'ai' && c.ai) { c.pk = true; c.nn = true; if (!/^int/i.test(c.type)) c.type = 'INTEGER'; }
    if (flag === 'pk' && !c.pk) c.ai = false;
    if (flag === 'pk' && c.pk) c.nn = true;
  });
}

/* =====================================================================
   Tabellen- und Beziehungsaktionen
   ===================================================================== */

function freeSpot() {
  const r = $('#dgHost').getBoundingClientRect();
  const v = diagram.getView();
  let x = (r.width / 2 - v.x) / v.z - D.GEO.W / 2, y = (r.height / 2 - v.y) / v.z - 80;
  x = Math.round(x / 10) * 10; y = Math.round(y / 10) * 10;
  const hit = (a, b) => S.model.tables.some((t) => x + D.GEO.W + 24 > t.x && x < t.x + D.GEO.W + 24 && y + 150 > t.y && y < t.y + D.tableH(t) + 24);
  for (let i = 0; i < 40 && hit(); i++) { x += 40; if (i % 5 === 4) { x -= 200; y += 60; } }
  return { x, y };
}

function addTable() {
  const name = uniqueName('tabelle', S.model.tables.map((t) => t.name));
  const pos = freeSpot();
  let id;
  const ok = mutate((m) => {
    const t = D.newTable(name, pos.x, pos.y, D.COLORS[m.tables.length % D.COLORS.length]);
    id = t.id;
    m.tables.push(t);
  });
  if (!ok) return;
  S.cur = id;
  setView('diagram');
  diagram.setSelection({ type: 'table', id });
  setTimeout(() => { const i = $('#tName'); i?.focus(); i?.select(); }, 120);
}

function addColumn(tid) {
  if (diagram.getSelection()?.id !== tid) diagram.setSelection({ type: 'table', id: tid });
  mutate((m) => {
    const t = D.tableById(m, tid);
    t.cols.push(D.newCol(uniqueName('spalte', t.cols.map((c) => c.name)), 'VARCHAR(255)'));
  });
  setTimeout(() => { const all = $$('.c-name'); const i = all[all.length - 1]; i?.focus(); i?.select(); i?.closest('.col-card')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 80);
}

async function deleteTable(tid) {
  const t = D.tableById(S.model, tid);
  const n = S.counts[tid] || 0;
  const ok = await confirmBox('Tabelle löschen', `Die Tabelle <b>${esc(t.name)}</b> wird samt ${n} Datensätzen und ihren Beziehungen gelöscht. Du kannst das mit Strg+Z rückgängig machen.`);
  if (!ok) return;
  diagram.setSelection(null, { silent: true });
  mutate((m) => {
    m.tables = m.tables.filter((x) => x.id !== tid);
    m.rels = m.rels.filter((r) => r.child.t !== tid && r.parent.t !== tid);
  });
}

function duplicateTable(tid) {
  let id;
  mutate((m) => {
    const t = structuredClone(D.tableById(m, tid));
    t.id = D.uid(); t.name = uniqueName(t.name + '_kopie', m.tables.map((x) => x.name));
    t.x += 40; t.y += 40;
    t.cols.forEach((c) => { c.id = D.uid(); });
    id = t.id;
    m.tables.push(t);
  });
  if (id) diagram.setSelection({ type: 'table', id });
}

async function deleteRel(rid) {
  diagram.setSelection(null, { silent: true });
  mutate((m) => { m.rels = m.rels.filter((r) => r.id !== rid); });
}

/* ----- Neue Beziehung (Dialog) ----- */

async function openRelDialog(from, to) {
  const m = S.model;
  const tf = D.tableById(m, from.t), tt = D.tableById(m, to.t);
  const isKey = (t, cid) => { const c = D.colById(t, cid); return !!c && (c.pk || c.uq); };
  const pkOf = (t) => (t.cols.find((c) => c.pk) || t.cols[0]).id;
  let A = { t: tf.id, c: from.c }, B = { t: tt.id, c: to.c };
  if (to.c && !isKey(tf, from.c) && isKey(tt, to.c)) [A, B] = [B, A];
  const st = {
    pt: A.t, pc: isKey(D.tableById(m, A.t), A.c) ? A.c : pkOf(D.tableById(m, A.t)),
    ct: B.t, cc: B.c || '__new', pEnd: 'one', cEnd: 'zeroMany', newName: '',
  };
  const autoName = () => {
    const p = D.tableById(m, st.pt), pc = D.colById(p, st.pc);
    return `${p.name}_${pc.name}`.toLowerCase().replace(/[^a-z0-9_äöü]+/g, '_');
  };
  st.newName = autoName();

  const body = document.createElement('div');
  body.className = 'rel-dlg';
  const picks = (side, kinds, cur, lock = []) => kinds.map((k) => `<button class="end-opt${cur === k ? ' on' : ''}" data-side="${side}" data-end="${k}"${lock.includes(k) ? ' disabled title="Nicht möglich: Die Tabelle enthält schon Datensätze ohne Wert für die neue Spalte."' : ''}>${endGlyph(k, 58)}<span>${D.ENDS[k].short}</span></button>`).join('');
  const tOpts = (cur) => m.tables.map((t) => `<option value="${t.id}"${t.id === cur ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
  const cOpts = (t, cur, extra) => t.cols.map((c) => `<option value="${c.id}"${c.id === cur ? ' selected' : ''}>${esc(c.name)}${c.pk ? ' (PK)' : ''}</option>`).join('') + (extra ? `<option value="__new"${cur === '__new' ? ' selected' : ''}>+ Neue Spalte anlegen …</option>` : '');

  const draw = () => {
    const p = D.tableById(m, st.pt), c = D.tableById(m, st.ct);
    const pcol = D.colById(p, st.pc);
    const lockOne = st.cc === '__new' && (S.counts[st.ct] || 0) > 0;
    if (lockOne && st.pEnd === 'one') st.pEnd = 'zeroOne';
    const warn = pcol && !pcol.pk && !pcol.uq ? '<p class="rel-warn"><i class="bx bx-error"></i>Die Eltern-Spalte ist weder Primärschlüssel noch UNIQUE. SQLite kann darauf keinen funktionierenden Fremdschlüssel prüfen.</p>' : '';
    body.innerHTML = `
      <div class="rel-cols">
        <section class="rel-side">
          <h4><i class="bx bxs-key"></i>Eltern-Tabelle <small>(Seite „1“)</small></h4>
          <select data-k="pt">${tOpts(st.pt)}</select>
          <select data-k="pc">${cOpts(p, st.pc)}</select>
        </section>
        <button class="icon-btn swap" data-swap title="Rollen tauschen"><i class="bx bx-shuffle"></i></button>
        <section class="rel-side">
          <h4><i class="bx bx-link-alt"></i>Kind-Tabelle <small>(Fremdschlüssel)</small></h4>
          <select data-k="ct">${tOpts(st.ct)}</select>
          <select data-k="cc">${cOpts(c, st.cc, true)}</select>
          ${st.cc === '__new' ? `<input data-k="newName" value="${esc(st.newName)}" placeholder="Name der neuen Spalte" spellcheck="false">` : ''}
        </section>
      </div>
      <div class="rel-ends">
        <div><h4>Kardinalität an ${esc(p.name)}</h4><div class="end-grid">${picks('pEnd', ['one', 'zeroOne'], st.pEnd, lockOne ? ['one'] : [])}</div></div>
        <div><h4>Kardinalität an ${esc(c.name)}</h4><div class="end-grid">${picks('cEnd', ['one', 'zeroOne', 'oneMany', 'zeroMany'], st.cEnd)}</div></div>
      </div>
      <p class="rel-sentence">Jeder Datensatz in <b>${esc(c.name)}</b> gehört zu <b>${D.endDat(st.pEnd)}</b> in ${esc(p.name)}; ein Datensatz in <b>${esc(p.name)}</b> hat <b>${D.endAkk(st.cEnd)}</b> in ${esc(c.name)}.</p>${lockOne ? `<p class="rel-note"><i class="bx bx-info-circle"></i>${esc(c.name)} enthält bereits Datensätze, deshalb ist die neue Spalte optional (0..1).</p>` : ''}${warn}`;
  };
  draw();
  body.addEventListener('change', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    if (k === 'newName') { st.newName = e.target.value; return; }
    st[k] = e.target.value;
    if (k === 'pt') st.pc = pkOf(D.tableById(m, st.pt));
    if (k === 'ct') st.cc = '__new';
    if (k === 'pt' || k === 'pc') st.newName = autoName();
    draw();
  });
  body.addEventListener('click', (e) => {
    const sw = e.target.closest('[data-swap]');
    if (sw) {
      const old = { pt: st.pt, pc: st.pc, ct: st.ct, cc: st.cc };
      st.pt = old.ct; st.ct = old.pt;
      st.pc = old.cc !== '__new' && isKey(D.tableById(m, old.ct), old.cc) ? old.cc : pkOf(D.tableById(m, old.ct));
      st.cc = '__new'; st.newName = autoName();
      draw();
      return;
    }
    const o = e.target.closest('.end-opt');
    if (o) { st[o.dataset.side] = o.dataset.end; draw(); }
  });

  const res = await modal({
    title: 'Neue Beziehung', icon: 'bx-link-alt', body, wide: true,
    actions: [{ label: 'Abbrechen', value: null }, {
      label: 'Beziehung erstellen', primary: true, icon: 'bx-check',
      run: () => {
        const c = D.tableById(m, st.ct);
        if (st.cc === '__new' && !st.newName.trim()) { toast('Bitte einen Spaltennamen angeben.', 'error'); return false; }
        if (st.cc === '__new' && c.cols.some((x) => x.name.toLowerCase() === st.newName.trim().toLowerCase())) { toast(`In ${c.name} gibt es bereits eine Spalte "${st.newName.trim()}".`, 'error'); return false; }
        if (st.cc !== '__new') {
          const cc = D.colById(c, st.cc);
          const one = (sql) => S.db.exec(sql)[0]?.values[0][0] || 0;
          if (st.pEnd === 'one' && one(`SELECT COUNT(*) FROM ${D.q(c.name)} WHERE ${D.q(cc.name)} IS NULL`)) { toast(`In ${c.name}.${cc.name} gibt es Datensätze ohne Wert. Wähle „Null oder eins“ oder trage zuerst Werte ein.`, 'error', 6000); return false; }
          if ((st.cEnd === 'one' || st.cEnd === 'zeroOne') && one(`SELECT COUNT(*) FROM (SELECT ${D.q(cc.name)} FROM ${D.q(c.name)} WHERE ${D.q(cc.name)} IS NOT NULL GROUP BY ${D.q(cc.name)} HAVING COUNT(*) > 1)`)) { toast(`In ${c.name}.${cc.name} kommen Werte mehrfach vor, daher ist keine 1:1-Beziehung möglich. Wähle „Null oder mehrere“.`, 'error', 6000); return false; }
        }
        if (S.model.rels.some((r) => r.parent.t === st.pt && r.parent.c === st.pc && r.child.t === st.ct && r.child.c === st.cc)) { toast('Diese Beziehung existiert bereits.', 'error'); return false; }
        return { ...st };
      },
    }],
  });
  if (!res) return;
  let rid;
  const ok = mutate((mm) => {
    const ct = D.tableById(mm, res.ct), pt = D.tableById(mm, res.pt);
    let ccid = res.cc;
    if (ccid === '__new') {
      const pcol = D.colById(pt, res.pc);
      const col = D.newCol(res.newName.trim(), /^int/i.test(pcol.type) || pcol.ai ? 'INTEGER' : pcol.type);
      ct.cols.push(col);
      ccid = col.id;
    }
    const r = D.newRel(res.pt, res.pc, res.ct, ccid, { pEnd: res.pEnd, cEnd: res.cEnd });
    rid = r.id;
    mm.rels.push(r);
  });
  if (ok) {
    diagram.setSelection({ type: 'rel', id: rid });
    requestAnimationFrame(() => diagram.pulseRel(rid));
  }
}

/* ----- n:m-Beziehung über Zwischentabelle ----- */

async function openManyToMany() {
  const m = S.model;
  if (m.tables.length < 2) { toast('Für eine n:m-Beziehung brauchst du mindestens zwei Tabellen.', 'warn'); return; }
  const opts = (cur) => m.tables.map((t) => `<option value="${t.id}"${t.id === cur ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
  const body = `<p class="plain">Eine n:m-Beziehung wird in relationalen Datenbanken über eine <b>Zwischentabelle</b> abgebildet. Sie enthält je einen Fremdschlüssel auf beide Tabellen.</p>
    <div class="grid2"><label class="fld"><span>Tabelle A</span><select id="mnA">${opts(m.tables[0].id)}</select></label>
    <label class="fld"><span>Tabelle B</span><select id="mnB">${opts(m.tables[1].id)}</select></label></div>
    <label class="fld"><span>Name der Zwischentabelle</span><input id="mnName" value="${esc(m.tables[0].name + '_' + m.tables[1].name)}" spellcheck="false"></label>`;
  const res = await modal({
    title: 'n:m-Beziehung', icon: 'bx-network-chart', body,
    onMount: (box) => {
      const upd = () => { $('#mnName', box).value = `${D.tableById(m, $('#mnA', box).value).name}_${D.tableById(m, $('#mnB', box).value).name}`; };
      $('#mnA', box).addEventListener('change', upd);
      $('#mnB', box).addEventListener('change', upd);
    },
    actions: [{ label: 'Abbrechen', value: null }, {
      label: 'Zwischentabelle erstellen', primary: true, icon: 'bx-check',
      run: (box) => {
        const a = $('#mnA', box).value, b = $('#mnB', box).value, name = $('#mnName', box).value.trim();
        if (a === b) { toast('Bitte zwei verschiedene Tabellen wählen.', 'error'); return false; }
        if (!name) { toast('Bitte einen Namen angeben.', 'error'); return false; }
        return { a, b, name };
      },
    }],
  });
  if (!res) return;
  let id;
  const ok = mutate((mm) => {
    const A = D.tableById(mm, res.a), B = D.tableById(mm, res.b);
    const pkA = A.cols.find((c) => c.pk) || A.cols[0], pkB = B.cols.find((c) => c.pk) || B.cols[0];
    const j = D.newTable(res.name, Math.round((A.x + B.x) / 20) * 10, Math.round((Math.max(A.y + D.tableH(A), B.y + D.tableH(B)) + 80) / 10) * 10, '#64748b');
    const fkType = (c) => (c.ai || /^int/i.test(c.type) ? 'INTEGER' : c.type);
    const ca = D.newCol(`${A.name}_${pkA.name}`, fkType(pkA), { pk: true, nn: true });
    const cb = D.newCol(`${B.name}_${pkB.name}`, fkType(pkB), { pk: true, nn: true });
    j.cols = [ca, cb];
    id = j.id;
    mm.tables.push(j);
    mm.rels.push(D.newRel(A.id, pkA.id, j.id, ca.id, { pEnd: 'one', cEnd: 'zeroMany', onDelete: 'CASCADE' }));
    mm.rels.push(D.newRel(B.id, pkB.id, j.id, cb.id, { pEnd: 'one', cEnd: 'zeroMany', onDelete: 'CASCADE' }));
  });
  if (ok) { diagram.setSelection({ type: 'table', id }); diagram.centerOn(id); }
}

function autoLayout() {
  if (!S.model.tables.length) return;
  const pos = D.computeLayout(S.model);
  diagram.animateLayout(pos, () => { pushHist(); diagram.fit(true); });
}

/* =====================================================================
   Ansichten
   ===================================================================== */

function movePill(animated = true) {
  const b = $('#tabs button.active');
  const pill = $('#tabPill');
  if (!b) return;
  if (animated) animate(pill, { left: b.offsetLeft + 'px', width: b.offsetWidth + 'px' }, { duration: 0.4, ease: EASE });
  else { pill.style.left = b.offsetLeft + 'px'; pill.style.width = b.offsetWidth + 'px'; }
}

async function setView(name) {
  if (name === S.view) return;
  if (name === 'sql' && !allows('sql')) { toast('Der SQL-Bereich ist in dieser Lektion gesperrt.', 'warn'); return; }
  const prev = $(`#view-${S.view}`), next = $(`#view-${name}`);
  S.view = name;
  $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  movePill();
  document.body.dataset.view = name;
  await animate(prev, { opacity: 0, y: -6 }, { duration: 0.12 });
  prev.hidden = true;
  next.hidden = false;
  if (name === 'data') renderData();
  if (name === 'sql') initSql();
  animate(next, { opacity: [0, 1], y: [10, 0] }, { duration: 0.3, ease: EASE });
}

/* =====================================================================
   Datenraster
   ===================================================================== */

const fmt = (v) => (v === null || v === undefined ? '' : v instanceof Uint8Array ? `[BLOB ${v.length} B]` : String(v));

function fkDatalist(t, c) {
  const rel = S.model.rels.find((r) => r.child.t === t.id && r.child.c === c.id);
  if (!rel) return '';
  const p = D.tableById(S.model, rel.parent.t), pc = D.colById(p, rel.parent.c);
  if (!p || !pc) return '';
  const label = p.cols.find((x) => x.id !== pc.id && !x.pk && /char|text/i.test(x.type)) || p.cols.find((x) => x.id !== pc.id);
  try {
    const res = S.db.exec(`SELECT ${D.q(pc.name)}${label ? ', ' + D.q(label.name) : ''} FROM ${D.q(p.name)} LIMIT 300`);
    const opts = (res[0]?.values || []).map((r) => `<option value="${esc(r[0])}">${esc(label ? r[1] : '')}</option>`).join('');
    return `<datalist id="dl-${c.id}">${opts}</datalist>`;
  } catch (e) { return ''; }
}

let gridRows = [];

function renderData(animateRows = true) {
  const host = $('#view-data');
  const t = D.tableById(S.model, S.cur);
  if (!t) {
    host.innerHTML = `<div class="empty-state"><i class="bx bx-grid-alt"></i><h3>Keine Tabelle ausgewählt</h3><p>Lege im Diagramm eine Tabelle an.</p></div>`;
    return;
  }
  const fkCols = new Set(S.model.rels.filter((r) => r.child.t === t.id).map((r) => r.child.c));
  gridRows = [];
  try {
    const res = S.db.exec(`SELECT rowid, ${t.cols.map((c) => D.q(c.name)).join(', ')} FROM ${D.q(t.name)} ORDER BY rowid LIMIT 1000`);
    gridRows = res[0]?.values || [];
  } catch (e) { toast(explainError(e.message), 'error'); }
  const total = S.counts[t.id] ?? gridRows.length;
  const f = S.filter.trim().toLowerCase();
  const shown = f ? gridRows.filter((r) => r.slice(1).some((v) => fmt(v).toLowerCase().includes(f))) : gridRows;

  const head = t.cols.map((c) => `<th><span class="th-in">${c.pk ? '<i class="bx bxs-key pk"></i>' : fkCols.has(c.id) ? '<i class="bx bx-link-alt fk"></i>' : ''}<b>${esc(c.name)}</b><small>${esc(c.type)}</small></span></th>`).join('');
  const newRow = t.cols.map((c) => `<td><input class="cell new" data-col="${c.id}" ${fkCols.has(c.id) ? `list="dl-${c.id}"` : ''} placeholder="${c.ai ? 'auto' : c.def ? esc(c.def) : 'NULL'}" spellcheck="false"></td>`).join('');
  const body = shown.map((r) => `<tr data-rid="${r[0]}"><td class="rowtools"><button class="icon-btn xs danger" data-act="row-del" title="Datensatz löschen"><i class="bx bx-trash"></i></button></td>${t.cols.map((c, i) => {
    const v = r[i + 1];
    const blob = v instanceof Uint8Array;
    return `<td><input class="cell" data-col="${c.id}" data-old="${esc(fmt(v))}" value="${esc(fmt(v))}" ${v === null ? 'data-null="1" placeholder="NULL"' : ''} ${blob ? 'readonly' : ''} ${fkCols.has(c.id) ? `list="dl-${c.id}"` : ''} spellcheck="false"></td>`;
  }).join('')}</tr>`).join('');

  host.innerHTML = `
    <div class="data-head">
      <div class="dh-title"><span class="dot lg" style="background:${t.color}"></span><h2>${esc(t.name)}</h2><span class="muted">${total} Datensätze${gridRows.length < total ? ' (erste 1000 angezeigt)' : ''}</span></div>
      <div class="dh-actions">
        <div class="search inline"><i class="bx bx-search"></i><input id="gridFilter" placeholder="Filtern …" value="${esc(S.filter)}"></div>
        <button class="btn small" id="btnTableSql"><i class="bx bx-code-alt"></i>SELECT</button>
      </div>
    </div>
    <div class="grid-wrap"><table class="grid">
      <thead><tr><th class="rowtools"></th>${head}</tr></thead>
      <tbody>
        <tr class="newrow"><td class="rowtools"><button class="icon-btn xs ok" data-act="row-add" title="Datensatz einfügen (Enter)"><i class="bx bx-plus"></i></button></td>${newRow}</tr>
        ${body}
      </tbody></table>
      ${shown.length ? '' : `<div class="grid-empty">${f ? 'Keine Treffer.' : 'Diese Tabelle ist noch leer. Trage oben in der ersten Zeile Werte ein und bestätige mit Enter.'}</div>`}
    </div>
    ${t.cols.map((c) => (fkCols.has(c.id) ? fkDatalist(t, c) : '')).join('')}`;
  if (animateRows) animate($$('tbody tr', host).slice(0, 30), { opacity: [0, 1], y: [6, 0] }, { duration: 0.3, delay: stagger(0.018), ease: EASE });
}

function bindData() {
  const host = $('#view-data');

  host.addEventListener('input', (e) => {
    if (e.target.id === 'gridFilter') {
      S.filter = e.target.value;
      const pos = e.target.selectionStart;
      renderData(false);
      const i = $('#gridFilter'); i.focus(); i.setSelectionRange(pos, pos);
    }
  });

  host.addEventListener('keydown', (e) => {
    const c = e.target.closest?.('.cell');
    if (!c) return;
    if (e.key === 'Enter') {
      if (c.classList.contains('new')) insertRow();
      else c.blur();
    } else if (e.key === 'Escape' && !c.classList.contains('new')) { c.value = c.dataset.old; c.blur(); }
  });

  host.addEventListener('change', (e) => {
    const c = e.target;
    if (!c.classList.contains('cell') || c.classList.contains('new')) return;
    const t = D.tableById(S.model, S.cur);
    const col = D.colById(t, c.dataset.col);
    const rid = Number(c.closest('tr').dataset.rid);
    const val = c.value === '' ? null : c.value;
    try {
      S.db.run(`UPDATE ${D.q(t.name)} SET ${D.q(col.name)} = ? WHERE rowid = ?`, [val, rid]);
      c.dataset.old = c.value;
      if (val === null) { c.dataset.null = '1'; c.placeholder = 'NULL'; } else delete c.dataset.null;
      pushHist();
      flash(c, 'ok');
    } catch (err) {
      toast(explainError(err.message), 'error', 6000);
      c.value = c.dataset.old;
      flash(c, 'err');
    }
  });

  host.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b?.dataset.act === 'row-add') insertRow();
    if (b?.dataset.act === 'row-del') deleteRow(Number(b.closest('tr').dataset.rid));
    if (e.target.closest('#btnTableSql')) {
      const t = D.tableById(S.model, S.cur);
      S.sqlText = `SELECT * FROM ${D.q(t.name)};`;
      setView('sql');
    }
  });
}

function flash(el, kind) { animate(el, { backgroundColor: [kind === 'ok' ? 'rgba(47,165,107,.28)' : 'rgba(229,72,77,.28)', 'rgba(0,0,0,0)'] }, { duration: 0.9 }); }

function insertRow() {
  const t = D.tableById(S.model, S.cur);
  const cells = $$('.newrow .cell.new');
  const cols = [], vals = [];
  for (const c of cells) if (c.value !== '') { cols.push(D.q(D.colById(t, c.dataset.col).name)); vals.push(c.value); }
  try {
    if (cols.length) S.db.run(`INSERT INTO ${D.q(t.name)} (${cols.join(', ')}) VALUES (${vals.map(() => '?').join(', ')})`, vals);
    else S.db.run(`INSERT INTO ${D.q(t.name)} DEFAULT VALUES`);
  } catch (err) { toast(explainError(err.message), 'error', 6000); return; }
  refreshCounts();
  pushHist();
  renderSidebar();
  diagram.render();
  renderData(false);
  const first = $('.newrow .cell.new');
  first?.focus();
  const row = $('tbody tr:nth-child(2)');
  if (row) animate(row, { opacity: [0, 1], backgroundColor: ['rgba(91,91,240,.2)', 'rgba(0,0,0,0)'] }, { duration: 0.8 });
}

async function deleteRow(rid) {
  const t = D.tableById(S.model, S.cur);
  try { S.db.run(`DELETE FROM ${D.q(t.name)} WHERE rowid = ?`, [rid]); } catch (err) { toast(explainError(err.message), 'error', 6000); return; }
  const tr = $(`tr[data-rid="${rid}"]`);
  if (tr) await animate(tr, { opacity: 0, x: -20 }, { duration: 0.18 });
  refreshCounts();
  pushHist();
  renderSidebar();
  diagram.render();
  renderData(false);
}

/* =====================================================================
   SQL-Konsole
   ===================================================================== */

const SQL_KW = new Set(('select from where insert into values update set delete create table alter drop add column primary key foreign references not null unique default autoincrement integer int text real blob varchar char boolean date datetime time numeric decimal and or in is like glob between order by group having limit offset join inner left right outer cross on as distinct union all intersect except case when then else end count sum avg min max exists pragma begin commit rollback transaction index view trigger if check constraint cascade restrict action no asc desc using natural with replace rename to current_date current_timestamp current_time true false returning').split(' '));

function highlightSql(src) {
  const re = /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*'?)|("(?:[^"]|"")*"?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g;
  let out = '', last = 0, m;
  while ((m = re.exec(src))) {
    out += esc(src.slice(last, m.index));
    const [tok, com, str, ident, num, word] = m;
    if (com) out += `<span class="s-com">${esc(tok)}</span>`;
    else if (str) out += `<span class="s-str">${esc(tok)}</span>`;
    else if (ident) out += `<span class="s-id">${esc(tok)}</span>`;
    else if (num) out += `<span class="s-num">${esc(tok)}</span>`;
    else if (SQL_KW.has(word.toLowerCase())) out += `<span class="s-kw">${esc(tok)}</span>`;
    else out += esc(tok);
    last = m.index + tok.length;
  }
  return out + esc(src.slice(last)) + '\n';
}

let sqlHelper = null;
function initSql() {
  const host = $('#view-sql');
  if (!sqlHelper) {
    sqlHelper = mountSqlHelper({
      root: host, esc, getModel: () => S.model, highlight: highlightSql, toast,
      onText: (t) => { S.sqlText = t; },
      run: () => runSql(),
      runText: (t) => runSql(t),
      setText: (t) => sqlHelper.setText(t),
      appendText: (t) => appendSql(t),
      templates: (anchor) => menu(anchor, sqlTemplates(), { align: 'left' }),
      history: (anchor) => {
        const h = JSON.parse(localStorage.getItem('vyl.sqlhist') || '[]');
        if (!h.length) { toast('Noch kein Verlauf vorhanden.', 'info'); return; }
        menu(anchor, h.map((q) => ({ icon: 'bx-code-alt', label: q.replace(/\s+/g, ' ').slice(0, 70), onClick: () => setSqlText(q) })), { align: 'left' });
      },
    });
  }
  sqlHelper.setText(S.sqlText || '');
  sqlHelper.refresh();
  setTimeout(() => sqlHelper.focus(), 50);
}

function setSqlText(t) {
  sqlHelper.showTab('free', false);
  sqlHelper.setText(t);
  sqlHelper.focus();
}

function appendSql(snippet) {
  const cur = sqlHelper.getText().trim();
  sqlHelper.setText(cur ? `${cur}\n\n${snippet}` : snippet);
}

function sqlTemplates() {
  const items = [];
  const t = D.tableById(S.model, S.cur) || S.model.tables[0];
  if (t) {
    const cols = t.cols.map((c) => D.q(c.name));
    items.push({ icon: 'bx-search', label: 'SELECT', hint: t.name, onClick: () => appendSql(`SELECT *\nFROM ${D.q(t.name)};`) });
    items.push({ icon: 'bx-plus', label: 'INSERT', hint: t.name, onClick: () => appendSql(`INSERT INTO ${D.q(t.name)} (${cols.join(', ')})\nVALUES (${cols.map(() => '?').join(', ')});`.replace(/\?/g, 'NULL')) });
    items.push({ icon: 'bx-edit', label: 'UPDATE', hint: t.name, onClick: () => appendSql(`UPDATE ${D.q(t.name)}\nSET ${cols[Math.min(1, cols.length - 1)]} = 'neuer Wert'\nWHERE ${cols[0]} = 1;`) });
    items.push({ icon: 'bx-trash', label: 'DELETE', hint: t.name, onClick: () => appendSql(`DELETE FROM ${D.q(t.name)}\nWHERE ${cols[0]} = 1;`) });
  }
  const rels = S.model.rels.slice(0, 8);
  if (rels.length) items.push('-');
  for (const r of rels) {
    const p = D.tableById(S.model, r.parent.t), c = D.tableById(S.model, r.child.t);
    const pc = D.colById(p, r.parent.c), cc = D.colById(c, r.child.c);
    if (!p || !c || !pc || !cc) continue;
    items.push({
      icon: 'bx-git-merge', label: `JOIN ${c.name} – ${p.name}`, hint: `${c.name}.${cc.name} = ${p.name}.${pc.name}`,
      onClick: () => appendSql(`SELECT *\nFROM ${D.q(c.name)}\nJOIN ${D.q(p.name)} ON ${D.q(c.name)}.${D.q(cc.name)} = ${D.q(p.name)}.${D.q(pc.name)};`),
    });
  }
  items.push('-');
  items.push({ icon: 'bx-table', label: 'CREATE TABLE', hint: 'Neue Tabelle anlegen', onClick: () => appendSql('CREATE TABLE beispiel (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  name VARCHAR(100) NOT NULL\n);') });
  items.push({ icon: 'bx-list-ul', label: 'Schema anzeigen', hint: 'sqlite_master', onClick: () => appendSql("SELECT name, sql FROM sqlite_master WHERE type = 'table';") });
  return items;
}

function runSql(override) {
  const text = override ?? (sqlHelper.selection().trim() || sqlHelper.getText());
  if (!text.trim()) return;
  const out = [];
  let mutated = false, ddl = false;
  const t0 = performance.now();
  try {
    for (const st of S.db.iterateStatements(text)) {
      const sql = st.getSQL().trim();
      const cols = st.getColumnNames();
      const isMut = /^(?:--[^\n]*\n|\s)*(insert|update|delete|replace|create|alter|drop|pragma|begin|commit|end|vacuum|reindex)/i.test(sql);
      if (cols.length) {
        const rows = [];
        while (st.step()) rows.push(st.get());
        out.push({ type: 'rows', sql, cols, rows });
      } else {
        st.step();
        out.push({ type: 'ok', sql, n: S.db.getRowsModified() });
      }
      if (isMut) mutated = true;
      if (/^(?:--[^\n]*\n|\s)*(create|alter|drop)/i.test(sql)) ddl = true;
    }
  } catch (e) {
    out.push({ type: 'error', msg: explainError(e.message) });
  }
  const ms = Math.round(performance.now() - t0);
  renderSqlResults(out, ms);

  if (!out.some((o) => o.type === 'error') || mutated) {
    const h = JSON.parse(localStorage.getItem('vyl.sqlhist') || '[]').filter((x) => x !== text.trim());
    if (!out.some((o) => o.type === 'error')) { h.unshift(text.trim()); localStorage.setItem('vyl.sqlhist', JSON.stringify(h.slice(0, 20))); }
  }
  if (mutated) {
    if (ddl) {
      try {
        // einfache Umbenennungen erkennen, damit Position und Farbe erhalten bleiben
        for (const m of text.matchAll(/alter\s+table\s+["`[]?(\w+)["`\]]?\s+rename\s+to\s+["`[]?(\w+)/gi)) {
          const t = S.model.tables.find((x) => x.name.toLowerCase() === m[1].toLowerCase());
          if (t) t.name = m[2];
        }
        for (const m of text.matchAll(/alter\s+table\s+["`[]?(\w+)["`\]]?\s+rename\s+(?:column\s+)?["`[]?(\w+)["`\]]?\s+to\s+["`[]?(\w+)/gi)) {
          const t = S.model.tables.find((x) => x.name.toLowerCase() === m[1].toLowerCase());
          const c = t?.cols.find((x) => x.name.toLowerCase() === m[2].toLowerCase());
          if (c) c.name = m[3];
        }
        D.syncModel(S.model, D.introspect(S.db));
      } catch (e) { toast('Schema konnte nicht gelesen werden: ' + e.message, 'error'); }
    }
    refreshCounts();
    pushHist();
    renderSidebar();
    diagram.render();
    if (diagram.getSelection()) renderInspector();
    sqlHelper?.refresh();
  }
}

function renderSqlResults(out, ms) {
  const host = $('#sqlOut');
  host.innerHTML = out.map((o, i) => {
    if (o.type === 'error') return `<div class="res err"><div class="res-head"><i class="bx bx-error-circle"></i><b>Fehler</b></div><pre class="err-msg">${esc(o.msg)}</pre></div>`;
    const sql = `<code class="res-sql">${esc(o.sql.replace(/\s+/g, ' ').slice(0, 140))}</code>`;
    if (o.type === 'ok') return `<div class="res ok"><div class="res-head"><i class="bx bx-check-circle"></i><b>Erfolgreich</b>${sql}<span class="muted">${o.n} Zeile(n) betroffen</span></div></div>`;
    const shown = o.rows.slice(0, 500);
    return `<div class="res"><div class="res-head"><i class="bx bx-grid-alt"></i><b>${o.rows.length} Zeile(n)</b>${sql}${i === out.length - 1 ? `<span class="muted">${ms} ms</span>` : ''}</div>
      <div class="grid-wrap small"><table class="grid res-grid"><thead><tr>${o.cols.map((c) => `<th><span class="th-in"><b>${esc(c)}</b></span></th>`).join('')}</tr></thead>
      <tbody>${shown.map((r) => `<tr>${r.map((v) => `<td>${v === null ? '<span class="nul">NULL</span>' : esc(fmt(v))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${o.rows.length > 500 ? '<p class="muted small pad">Es werden nur die ersten 500 Zeilen angezeigt.</p>' : ''}</div>`;
  }).join('');
  animate($$('.res', host), { opacity: [0, 1], y: [10, 0] }, { duration: 0.3, delay: stagger(0.05), ease: EASE });
}

/* =====================================================================
   Export / Import
   ===================================================================== */

const sqlLit = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  if (v instanceof Uint8Array) return "X'" + [...v].map((b) => b.toString(16).padStart(2, '0')).join('') + "'";
  return "'" + String(v).replace(/'/g, "''") + "'";
};

function sqlScript() {
  let s = `-- ${S.model.name}\n-- Exportiert mit ${VYL.appName} am ${new Date().toLocaleString('de-CH')}\n\nPRAGMA foreign_keys = OFF;\nBEGIN TRANSACTION;\n\n${D.fullDDL(S.model)}\n\n`;
  const data = D.dumpData(S.db, S.model);
  for (const t of S.model.tables) {
    const rows = data[t.id].rows;
    if (!rows.length) continue;
    const cols = t.cols.map((c) => D.q(c.name)).join(', ');
    s += rows.map((r) => `INSERT INTO ${D.q(t.name)} (${cols}) VALUES (${r.map(sqlLit).join(', ')});`).join('\n') + '\n\n';
  }
  return s + 'COMMIT;\nPRAGMA foreign_keys = ON;\n';
}

async function exportImage(kind) {
  const r = diagram.toSVG();
  if (!r) { toast('Es gibt noch keine Tabellen zum Exportieren.', 'warn'); return; }
  const base = slug(S.model.name);
  if (kind === 'svg') { download(base + '.svg', [r.svg], 'image/svg+xml'); return; }
  const url = URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml' }));
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    const k = 2;
    c.width = r.width * k; c.height = r.height * k;
    const x = c.getContext('2d');
    x.scale(k, k);
    x.drawImage(img, 0, 0, r.width, r.height);
    c.toBlob((b) => { download(base + '.png', [b], 'image/png'); URL.revokeObjectURL(url); });
  };
  img.onerror = () => toast('Bild konnte nicht erzeugt werden.', 'error');
  img.src = url;
}

function openExportMenu(anchor) {
  const base = slug(S.model.name);
  menu(anchor, [
    { icon: 'bx-data', label: `Datenbank (.${VYL.extension})`, hint: 'Schema, Daten und Diagramm-Layout', onClick: async () => {
      try { download(`${base}.${VYL.extension}`, [await D.exportVylaris(S.model, S.db, VYL.appName, S.thumb)]); toast(`Als ${base}.${VYL.extension} exportiert.`, 'success'); } catch (e) { toast(e.message, 'error'); }
    } },
    '-',
    { icon: 'bx-code-alt', label: 'SQL-Skript (.sql)', hint: 'CREATE TABLE und INSERT', onClick: () => download(`${base}.sql`, [sqlScript()], 'text/plain') },
    { icon: 'bx-file', label: 'SQLite-Datei (.sqlite)', hint: 'Direkt in anderen Tools öffnen', onClick: () => download(`${base}.sqlite`, [D.exportBytes(S.db)]) },
    '-',
    { icon: 'bx-image', label: 'Diagramm als PNG', onClick: () => exportImage('png') },
    { icon: 'bx-image', label: 'Diagramm als SVG', onClick: () => exportImage('svg') },
  ]);
}

async function importBytes(bytes, fileName, opts = {}) {
  if (!opts.internal && (!allows('import') || isFixed())) { toast(isFixed() ? 'In dieser Lektion arbeitest du nur in der vorgegebenen Datei.' : 'Der Import ist in dieser Lektion gesperrt.', 'warn'); return; }
  const head = new TextDecoder().decode(bytes.subarray(0, 16));
  const baseName = fileName.replace(/\.[^.]+$/, '');
  let model, db, note = '', thumb = null;
  if (head.startsWith('VYLARISDB')) {
    const payload = await D.parseVylaris(bytes);
    const r = D.buildFromPayload(S.SQL, payload);
    ({ model, db, thumb } = r);
    if (r.lost) note = `${r.lost} Datensätze konnten nicht übernommen werden.`;
    else if (r.violations) note = `${r.violations} Datensätze verletzen Fremdschlüssel.`;
  } else {
    if (head.startsWith('SQLite format 3')) db = D.openFromBytes(S.SQL, bytes);
    else {
      db = new S.SQL.Database();
      db.run(new TextDecoder().decode(bytes));
      db.run('PRAGMA foreign_keys = ON');
    }
    model = D.emptyModel(baseName);
    model.view = null;
    D.syncModel(model, D.introspect(db));
    if (!model.tables.length) throw new Error('In der Datei wurden keine Tabellen gefunden.');
  }
  model.name = model.name || baseName;
  await switchTo(model, db, D.uid(), false, thumb);
  toast(`„${model.name}“ importiert${note ? ' – ' + note : '.'}`, note ? 'warn' : 'success', note ? 7000 : 3600);
}

// Import mit Wartezustand am Knopf; ein zweiter Import wird bis zum Ende abgewiesen (kein Doppelstart).
async function runImport(f) {
  const btn = $('#btnImport');
  if (btn?.dataset.busy === '1') { toast('Ein Import läuft bereits.', 'warn'); return; }
  try {
    await window.UI.busy(btn, async () => importBytes(new Uint8Array(await f.arrayBuffer()), f.name), { label: 'Importiere …' });
  } catch (err) { toast('Import fehlgeschlagen: ' + err.message, 'error', 6000); }
}

function pickImportFile() {
  const fi = $('#fileInput');
  fi.accept = `.${VYL.extension},.vylarisdb,.sql,.sqlite,.db`;
  fi.value = '';
  fi.click();
}

/* =====================================================================
   Datenbanken verwalten
   ===================================================================== */

async function switchTo(model, db, id, pristine = false, thumb = null) {
  if (S.db && S.id) await persist();          // aktuellen Stand sichern, solange seine Datenbank noch offen ist
  const old = S.db;
  S.model = model; S.db = db; S.id = id; S.thumb = thumb;
  if (old && old !== db) old.close();
  S.sel = null; S.cur = model.tables[0]?.id ?? null; S.filter = '';
  S.hist = []; S.hi = -1; S.pristine = !!pristine;
  diagram.setSelection(null, { silent: true });
  refreshCounts();
  const needFit = !model.view;
  if (needFit) model.view = { x: 80, y: 80, z: 1 };
  diagram.setView(model.view);
  pushHist();
  renderAll({ animateIn: true });
  if (needFit) requestAnimationFrame(() => diagram.fit(false));
  await persist();
}

async function openRecord(rec) {
  await switchTo(JSON.parse(JSON.stringify(rec.model)), D.openFromBytes(S.SQL, rec.bytes), rec.id, false, rec.thumb || null);
}

async function newDatabase(kind) {
  let model, db;
  if (kind === 'sample') {
    ({ model, db } = D.sampleSchool(S.SQL));
    model.view = null;
  } else {
    model = D.emptyModel('Neue Datenbank');
    db = D.createDatabase(S.SQL, model);
  }
  await switchTo(model, db, D.uid(), kind === 'sample');
}

/** Vorlagen: mitgeliefertes Beispiel und Vorlagen aus der Verwaltung. */
async function templatePicker() {
  let list = [], err = null;
  try { list = await listTemplates('', 'database'); } catch (e) { err = e.message; }
  const body = document.createElement('div');
  body.innerHTML = `${err ? `<p class="muted"><i class="bx bx-error"></i> ${esc(err)}</p>` : ''}${templateGridHTML(list, '', esc, [{ key: 'sample', name: 'Schulverwaltung', description: 'Lehrer, Klassen, Schüler, Fächer und Noten mit Beispieldaten.', icon: 'bx-book-open' }])}
    <p class="muted small pad"><i class="bx bx-info-circle"></i> Weitere Vorlagen legt die Verwaltung im Admin-Bereich an. Beim Öffnen entsteht immer eine eigene Kopie.</p>`;
  let closeFn;
  body.addEventListener('click', async (e) => {
    const c = e.target.closest('.tpl-card'); if (!c) return;
    closeFn(null);
    if (c.dataset.builtin) { newDatabase('sample'); return; }
    try {
      const t = list.find((x) => x.id === c.dataset.tpl);
      const payload = await D.parseVylaris(await fetchTemplateBytes('', t.id));
      const r = D.buildFromPayload(S.SQL, payload);
      r.model.name = t.name || r.model.name;
      await switchTo(r.model, r.db, D.uid(), false, r.thumb || null);
      toast(`Vorlage „${r.model.name}“ geöffnet. Du arbeitest an einer eigenen Kopie.`, 'success', 4000);
    } catch (err2) { toast(err2.message || 'Die Vorlage konnte nicht geöffnet werden.', 'error', 5000); }
  });
  await modal({ title: 'Vorlagen', icon: 'bx-layout', body, wide: true, onMount: (box, close) => { closeFn = close; }, actions: [{ label: 'Schliessen', value: null }] });
}

async function dbManager() {
  if (isFixed()) { toast('In dieser Lektion arbeitest du nur in der vorgegebenen Datei.', 'info'); return; }
  await persist();
  let recs = [];
  try { recs = await D.listRecords(); } catch (e) { /* ignorieren */ }
  recs.sort((a, b) => b.updatedAt - a.updatedAt);
  const ago = (ts) => {
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 60) return 'gerade eben';
    if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
    if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
    return new Date(ts).toLocaleDateString('de-CH');
  };
  const wrap = document.createElement('div');
  const draw = () => {
    wrap.innerHTML = `
      <div class="db-tools">
        <button class="btn primary" data-n="empty"><i class="bx bx-plus"></i>Neue leere Datenbank</button>
        <button class="btn" data-n="templates"><i class="bx bx-layout"></i>Vorlagen</button>
        <button class="btn" data-n="import"><i class="bx bx-import"></i>Datei importieren</button>
      </div>
      <div class="db-grid">${recs.map((r) => `
        <div class="db-card${r.id === S.id ? ' current' : ''}" data-id="${r.id}">
          <button class="db-open" data-a="open">${thumbHTML(r.thumb, 'bx-cylinder', esc)}
            <span><b>${esc(r.name)}</b><small>${r.model.tables.length} Tabellen · ${r.model.rels.length} Beziehungen · ${ago(r.updatedAt)}</small></span></button>
          <div class="db-btns">
            <button class="icon-btn xs" data-a="thumb" title="Vorschaubild"><i class="bx bx-image-alt"></i></button>
            <button class="icon-btn xs" data-a="rename" title="Umbenennen"><i class="bx bx-edit"></i></button>
            <button class="icon-btn xs" data-a="dup" title="Duplizieren"><i class="bx bx-duplicate"></i></button>
            <button class="icon-btn xs danger" data-a="del" title="Löschen"><i class="bx bx-trash"></i></button>
          </div>
        </div>`).join('') || '<p class="muted">Noch keine gespeicherten Datenbanken.</p>'}</div>
      <p class="muted small pad"><i class="bx bx-info-circle"></i> Alle Datenbanken liegen ausschliesslich in diesem Browser. Für Sicherung oder Weitergabe: Exportieren als .${esc(VYL.extension)}.</p>`;
  };
  draw();
  let closeFn;
  wrap.addEventListener('click', async (e) => {
    const n = e.target.closest('[data-n]');
    if (n) {
      closeFn(null);
      if (n.dataset.n === 'import') pickImportFile(); else if (n.dataset.n === 'templates') templatePicker(); else newDatabase(n.dataset.n);
      return;
    }
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const id = a.closest('.db-card').dataset.id;
    const rec = recs.find((r) => r.id === id);
    if (a.dataset.a === 'open') { closeFn(null); if (id !== S.id) openRecord(rec); }
    else if (a.dataset.a === 'thumb') {
      menu(a, [
        { icon: 'bx-image-add', label: 'Bild wählen …', onClick: async () => { try { const t = await pickThumb(); if (t) { rec.thumb = t; await D.saveRecord(rec); if (id === S.id) S.thumb = t; draw(); } } catch (err) { toast(err.message, 'error'); } } },
        ...(rec.thumb ? [{ icon: 'bx-trash', label: 'Bild entfernen', onClick: async () => { rec.thumb = null; await D.saveRecord(rec); if (id === S.id) S.thumb = null; draw(); } }] : []),
      ]);
    } else if (a.dataset.a === 'rename') {
      const v = await promptBox('Datenbank umbenennen', 'Name', rec.name);
      if (!v) return;
      rec.name = v; rec.model.name = v;
      await D.saveRecord(rec);
      if (id === S.id) { S.model.name = v; renderAll(); }
      draw();
    } else if (a.dataset.a === 'dup') {
      const copy = { ...rec, id: D.uid(), name: rec.name + ' (Kopie)', updatedAt: Date.now(), model: { ...JSON.parse(JSON.stringify(rec.model)), name: rec.name + ' (Kopie)' } };
      await D.saveRecord(copy);
      recs.unshift(copy);
      draw();
    } else if (a.dataset.a === 'del') {
      if (!(await confirmBox('Datenbank löschen', `<b>${esc(rec.name)}</b> wird unwiderruflich aus diesem Browser gelöscht. Exportiere sie vorher, falls du sie noch brauchst.`))) return;
      await D.deleteRecord(id);
      recs = recs.filter((r) => r.id !== id);
      if (id === S.id) {
        closeFn(null);
        S.id = null;
        if (recs[0]) openRecord(recs[0]); else newDatabase('empty');
        return;
      }
      draw();
    }
  });
  await modal({ title: 'Meine Datenbanken', icon: 'bx-cylinder', body: wrap, wide: true, onMount: (box, close) => { closeFn = close; }, actions: [{ label: 'Schliessen', value: null }] });
}

/* =====================================================================
   Start
   ===================================================================== */

function bindShell() {
  const typeList = document.createElement('datalist');
  typeList.id = 'typeList';
  typeList.innerHTML = D.TYPES.map((t) => `<option value="${t}">`).join('');
  document.body.appendChild(typeList);

  $('#view-diagram').innerHTML = `
    <div id="dgHost" class="dg-host"></div>
    <div class="dg-tools" id="dgTools">
      <button data-t="table" title="Neue Tabelle"><i class="bx bx-plus"></i><span>Tabelle</span></button>
      <button data-t="nm" title="n:m-Beziehung über Zwischentabelle"><i class="bx bx-network-chart"></i><span>n:m</span></button>
      <button data-t="layout" title="Automatisch anordnen"><i class="bx bx-layout"></i><span>Anordnen</span></button>
      <span class="sep"></span>
      <button data-t="zoomout" title="Verkleinern"><i class="bx bx-zoom-out"></i></button>
      <span class="zoom-pct" id="zoomPct">100%</span>
      <button data-t="zoomin" title="Vergrössern"><i class="bx bx-zoom-in"></i></button>
      <button data-t="fit" title="Alles einpassen"><i class="bx bx-fullscreen"></i></button>
    </div>`;

  diagram = createDiagram($('#dgHost'), {
    model: () => S.model,
    counts: () => S.counts,
    onSelect: (s) => {
      S.sel = s;
      if (s?.type === 'table') S.cur = s.id;
      renderInspector();
      renderSidebar();
    },
    onMoveEnd: () => pushHist(),
    onConnect: (from, to) => openRelDialog(from, to),
    onAddColumn: (tid) => addColumn(tid),
    onAddTable: () => addTable(),
    onRename: (tid) => { diagram.setSelection({ type: 'table', id: tid }); setTimeout(() => $('#tName')?.select(), 60); },
    onViewChange: (v) => {
      const p = $('#zoomPct');
      if (p) p.textContent = Math.round(v.z * 100) + '%';
      if (S.model) { S.model.view = { ...v }; scheduleSave(1500); }
    },
  });

  $('#dgTools').addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    ({ table: addTable, nm: openManyToMany, layout: autoLayout, fit: () => diagram.fit(true), zoomin: () => diagram.zoomBy(1.25), zoomout: () => diagram.zoomBy(0.8) })[b.dataset.t]();
  });

  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b) setView(b.dataset.view); });
  $('#btnAddTable').addEventListener('click', addTable);
  $('#btnUndo').addEventListener('click', undo);
  $('#btnRedo').addEventListener('click', redo);
  $('#btnDbs').addEventListener('click', dbManager);
  $('#btnImport').addEventListener('click', pickImportFile);
  $('#btnExport').addEventListener('click', (e) => openExportMenu(e.currentTarget));
  mountExplain({ entries: EDITOR_HELP, toggle: $('#btnExplain'), ctx: { model: () => S.model, dat: D.endDat, akk: D.endAkk } });
  $('#btnTheme').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('vyl.theme', next); } catch (_) { /* ok */ }
    updateThemeIcon();
  });
  $('#tableSearch').addEventListener('input', (e) => { S.search = e.target.value; renderSidebar(); });
  $('#tableList').addEventListener('click', (e) => {
    const b = e.target.closest('.titem');
    if (!b) return;
    S.cur = b.dataset.id;
    if (S.view === 'diagram') { diagram.setSelection({ type: 'table', id: S.cur }); diagram.centerOn(S.cur); diagram.pulseTable(S.cur); }
    else if (S.view === 'data') { renderSidebar(); renderData(); }
    else if (S.view === 'sql') {
      sqlHelper?.insertAtCaret(D.q(D.tableById(S.model, S.cur).name));
      renderSidebar();
    }
  });

  // Befehlspalette: Kürzel-Übersicht (nur Kürzel, die tatsächlich belegt sind)
  window.UI.commands.push({ label: 'Tastenkürzel anzeigen', icon: 'bx-keyboard', run: () => window.UI.info(
    'Strg+K: Befehlspalette\nStrg+Z / Strg+Y: Rückgängig / Wiederholen\nEntf: Auswahl im Diagramm löschen\nEsc: Auswahl aufheben, Dialog schliessen\nStrg+Enter: SQL ausführen (Reiter SQL)\nStrg+Leertaste: Vorschläge im SQL-Feld',
    { title: 'Tastenkürzel' }) });

  $('#fileInput').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    await runImport(f);
  });

  // Drag & Drop einer Datei auf die Seite
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); document.body.classList.add('dropping'); } });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  window.addEventListener('drop', async (e) => {
    document.body.classList.remove('dropping');
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    await runImport(f);
  });

  document.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); persist().then(() => toast('Gespeichert.', 'success', 1500)); return; }
    if (typing || $('#overlay').children.length) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.view === 'diagram') {
      const s = diagram.getSelection();
      if (s?.type === 'table') deleteTable(s.id);
      else if (s?.type === 'rel') deleteRel(s.id);
    } else if (e.key === 'Escape') diagram.setSelection(null);
  });

  bindInspector();
  bindData();
  window.addEventListener('resize', () => movePill(false));
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
  window.addEventListener('pagehide', persist);
  updateThemeIcon();
}

function updateThemeIcon() {
  $('#btnTheme i').className = 'bx ' + (document.documentElement.dataset.theme === 'dark' ? 'bx-sun' : 'bx-moon');
}

async function boot() {
  S.SQL = await window.initSqlJs({ locateFile: (f) => `assets/vendor/sqljs/${f}` });
  bindShell();
  document.body.dataset.view = 'diagram';
  $('#app').hidden = false;
  movePill(false);

  let rec = null;
  try {
    const last = localStorage.getItem('vyl.last');
    if (last) rec = await D.getRecord(last);
    if (!rec) {
      const all = await D.listRecords();
      rec = all.sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
    }
  } catch (e) {
    S.persistOk = false;
  }
  if (rec) await openRecord(rec);
  else {
    await newDatabase('sample');
    if (!document.getElementById('lessonData')) toast('Willkommen! Das Beispiel „Schulverwaltung“ zeigt die Martin-Notation. Eigene Datenbanken legst du oben links an.', 'info', 7000);
  }
  if (!S.persistOk) toast('Der Browser-Speicher ist nicht verfügbar. Exportiere deine Datenbank regelmässig als Datei.', 'warn', 8000);

  await initLesson({
    kind: 'db',
    open: (bytes, name) => importBytes(bytes, name, { internal: true }),
    exportBytes: async () => { await persist(); return D.exportVylaris(S.model, S.db, VYL.appName, S.thumb); },
    current: () => S.id,
    openById: async (id) => { const rec = await D.getRecord(id); if (!rec) return false; await openRecord(rec); return true; },
    toast,
  });

  const bootEl = $('#boot');
  animate(bootEl, { opacity: 0 }, { duration: 0.35 }).then(() => bootEl.remove());
  animate('.topbar', { opacity: [0, 1], y: [-18, 0] }, { duration: 0.5, ease: EASE });
  animate('.sidebar', { opacity: [0, 1], x: [-24, 0] }, { duration: 0.5, delay: 0.08, ease: EASE });
  animate('.inspector', { opacity: [0, 1], x: [24, 0] }, { duration: 0.5, delay: 0.12, ease: EASE });
  animate('.dg-tools', { opacity: [0, 1], y: [20, 0] }, { duration: 0.5, delay: 0.3, ease: EASE });
}

boot().catch((e) => {
  console.error(e);
  const b = $('#boot');
  if (b) b.innerHTML = `<div class="boot-card err"><i class="bx bx-error-circle"></i><p>Der Editor konnte nicht gestartet werden.</p><small>${esc(e.message)}</small></div>`;
});
