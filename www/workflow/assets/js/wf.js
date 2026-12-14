// wf.js – Workflow-Oberfläche: Aufgabe -> Konzeptionell -> Logisch -> Physisch.
import * as W from './core.js';
import { createConcept } from './cdiagram.js';
import { createDiagram, esc, endGlyph, endSymbols } from '../../../assets/js/diagram.js';
import { pickThumb, thumbHTML } from '../../../assets/js/thumb.js';
import { mountExplain, WF_HELP } from '../../../assets/js/explain.js';
import { initLesson, allows, isFixed, stageGate, stageChanged, lockText, prepareText } from '../../../assets/js/lesson.js';
import { listTemplates, fetchTemplateBytes, templateGridHTML } from '../../../assets/js/tpl.js';

const D = W.D;
const { animate, stagger } = window.Motion;
const EASE = [0.22, 1, 0.36, 1];
const VYL = window.VYL;
const WFEXT = VYL.wfExtension || W.WF_DEFAULT_EXT;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const STAGES = [
  { id: 'task', label: 'Aufgabe', icon: 'bx-detail' },
  { id: 'concept', label: 'Konzeptionell', icon: 'bx-shape-square' },
  { id: 'logical', label: 'Logisch', icon: 'bx-table' },
  { id: 'physical', label: 'Physisch', icon: 'bx-data' },
];
const ENDS = D.ENDS;
const S = { SQL: null, P: null, stage: 'task', tmode: 'mark', lsub: 'rules', sel: null, lsel: null, saveTimer: null, cd: null, ld: null, pd: null, persistOk: true };

/* ---------- Hilfen ---------- */

const ICON = { info: 'bx-info-circle', success: 'bx-check-circle', error: 'bx-error-circle', warn: 'bx-error' };
function toast(msg, type = 'info', ms = 3600) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<i class="bx ${ICON[type] || ICON.info}"></i><span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el);
  animate(el, { opacity: [0, 1], x: [48, 0] }, { duration: 0.4, ease: EASE });
  setTimeout(() => animate(el, { opacity: 0, x: 48 }, { duration: 0.25 }).then(() => el.remove()), ms);
}

function modal({ title, icon = 'bx-detail', body = '', actions = null, wide = false, onMount } = {}) {
  return new Promise((resolve) => {
    const overlay = $('#overlay');
    const back = document.createElement('div');
    back.className = 'backdrop';
    const acts = actions ?? [{ label: 'Schliessen', value: null }];
    back.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">
      <div class="modal-head"><span class="modal-title"><i class="bx ${icon}"></i>${esc(title)}</span><button class="icon-btn small" data-close><i class="bx bx-x"></i></button></div>
      <div class="modal-body"></div><div class="modal-foot"></div></div>`;
    if (body instanceof Node) $('.modal-body', back).appendChild(body); else $('.modal-body', back).innerHTML = body;
    const box = $('.modal', back), foot = $('.modal-foot', back);
    let closed = false;
    const close = (v) => {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', key, true);
      animate(box, { opacity: 0, y: 12 }, { duration: 0.15 });
      animate(back, { opacity: 0 }, { duration: 0.18 }).then(() => { back.remove(); if (!overlay.children.length) overlay.hidden = true; resolve(v); });
    };
    acts.forEach((a) => {
      const b = document.createElement('button');
      b.className = `btn${a.primary ? ' primary' : ''}${a.danger ? ' danger' : ''}`;
      b.innerHTML = (a.icon ? `<i class="bx ${a.icon}"></i>` : '') + esc(a.label);
      b.addEventListener('click', async () => {
        if (a.run) { const r = await a.run(box); if (r === false) return; close(r === undefined ? (a.value ?? true) : r); } else close(a.value ?? null);
      });
      foot.appendChild(b);
    });
    if (!acts.length) foot.remove();
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
    document.addEventListener('keydown', key, true);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(null); });
    $('[data-close]', back).addEventListener('click', () => close(null));
    overlay.appendChild(back); overlay.hidden = false;
    animate(back, { opacity: [0, 1] }, { duration: 0.2 });
    animate(box, { opacity: [0, 1], y: [24, 0], scale: [0.96, 1] }, { duration: 0.35, ease: EASE });
    onMount?.(box, close);
    (box.querySelector('input,select,textarea') || box).focus?.();
  });
}
const confirmBox = (title, text, label = 'Fortfahren', danger = false) => modal({ title, icon: 'bx-help-circle', body: `<p style="margin:0">${text}</p>`, actions: [{ label: 'Abbrechen', value: false }, { label, primary: !danger, danger, value: true }] }).then((v) => v === true);

function download(name, parts, mime = 'application/octet-stream') {
  if (!allows('export')) { toast('Das Sichern ist in dieser Lektion gesperrt.', 'warn'); return; }
  const url = URL.createObjectURL(new Blob(parts, { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const slug = (s) => W.ident(s).replace(/_/g, '-') || 'modell';
const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
const endOpts = (cur) => opts(Object.entries(ENDS).map(([k, v]) => [k, `${v.short}  ${v.label}`]), cur);

/* ---------- Speichern ---------- */

function setSaveState(txt, ok = true) { const el = $('#saveState'); if (el) { el.innerHTML = `<i class="bx ${ok ? 'bx-check' : 'bx-error'}"></i>${esc(txt)}`; el.classList.toggle('bad', !ok); } }
function touch() { setSaveState('Speichert …'); clearTimeout(S.saveTimer); S.saveTimer = setTimeout(persist, 500); }
const sig = (P) => JSON.stringify({ ...P, stage: 0, updatedAt: 0 });
async function persist() {
  clearTimeout(S.saveTimer);
  if (!S.P) return;
  if (S.pristineSig) {
    // unveränderte Beispielprojekte werden nicht abgelegt
    if (sig(S.P) === S.pristineSig) { setSaveState('Beispiel, noch nicht gespeichert'); return; }
    S.pristineSig = null;
  }
  try {
    S.P.stage = S.stage;
    await W.saveProject(S.P);
    localStorage.setItem('vylwf.last', S.P.id);
    setSaveState('Im Browser gespeichert');
  } catch (e) {
    setSaveState('Speichern nicht möglich', false);
    if (S.persistOk) { S.persistOk = false; toast('Der Browser-Speicher ist nicht verfügbar. Exportiere das Projekt regelmässig als Datei.', 'warn', 7000); }
  }
}
function conceptChanged() { if (S.P.logical) S.P.logicalStale = true; touch(); updateStageBadges(); }
function logicalChanged() { S.P.logicalEdited = true; touch(); }

/* ---------- Stufen-Navigation ---------- */

function movePill(animated = true) {
  const tabs = $('#stages'), b = $(`button[data-stage="${S.stage}"]`, tabs), pill = $('#tabPill');
  if (!b) return;
  const to = { left: b.offsetLeft + 'px', width: b.offsetWidth + 'px' };
  if (animated) animate(pill, to, { duration: 0.35, ease: EASE }); else Object.assign(pill.style, to);
}
function updateStageBadges() {
  const P = S.P;
  const done = { task: P.cand.entities.length > 0, concept: P.concept.entities.length > 0, logical: !!P.logical, physical: !!P.logical };
  $$('#stages button').forEach((b) => {
    b.classList.toggle('done', !!done[b.dataset.stage] && b.dataset.stage !== S.stage);
    b.querySelector('.stale')?.remove();
    if (b.dataset.stage === 'logical' && P.logical && P.logicalStale) b.insertAdjacentHTML('beforeend', '<span class="stale" title="Das konzeptionelle Modell wurde nach der Umwandlung geändert"></span>');
  });
}

async function goStage(id, { force = false } = {}) {
  if (!force && id === S.stage && $('#wfMain').firstChild) return;
  if (!stageGate(id, S.P, S.stage)) return;
  if (S.P.logical === null && (id === 'physical')) { toast('Wandle zuerst das konzeptionelle Modell in ein logisches um.', 'warn'); id = 'logical'; }
  S.stage = id; S.sel = null; S.lsel = null;
  $$('#stages button').forEach((b) => b.classList.toggle('active', b.dataset.stage === id));
  movePill();
  const main = $('#wfMain'), side = $('#wfSide');
  S.cd = S.ld = S.pd = null;
  main.innerHTML = ''; side.innerHTML = ''; side.onclick = null; side.onchange = null;
  $('.wf-body').dataset.stage = id;
  ({ task: renderTask, concept: renderConcept, logical: renderLogical, physical: renderPhysical })[id]();
  animate(main, { opacity: [0, 1] }, { duration: 0.3 });
  animate(side, { opacity: [0, 1], x: [16, 0] }, { duration: 0.35, ease: EASE });
  updateStageBadges();
  stageChanged(id, S.P);
  touch();
}

/* =====================================================================
   Phase 1: Aufgabe
   ===================================================================== */

const STOP = new Set('Der Die Das Ein Eine Einer Einem Einen Jeder Jede Jedes Jedem Jeden Bei Wenn Und Oder Es Er Sie Wir Man Zu Von Im In Auf Für Mit Nach Aus Dann Dabei Dazu Auch Alle Aller Alles Wird Werden Kann Können Muss Müssen Hat Haben Ist Sind Zum Zur Nur Als Wie Wo Was Wer Welche Welcher Welches Diese Dieser Dieses Beliebig Viele Vielen Mehrere Genau Mindestens Höchstens Jahr Zeit Lauf'.split(' '));

function suggestWords(text) {
  const have = new Set(S.P.cand.entities.map((e) => e.name.toLowerCase()));
  const count = new Map();
  const re = /(^|[.!?]\s+|\n\s*)?([A-ZÄÖÜ][A-Za-zÄÖÜäöüß]{3,})/g;
  let m;
  while ((m = re.exec(text))) {
    const w = m[2];
    if (STOP.has(w) || have.has(w.toLowerCase())) continue;
    const inner = !m[1];
    const o = count.get(w) || { n: 0, inner: 0 };
    o.n++; if (inner) o.inner++;
    count.set(w, o);
  }
  return [...count.entries()].filter(([, o]) => o.inner > 0).sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(([w]) => w);
}

function renderTask() {
  const P = S.P;
  $('#wfMain').innerHTML = `<div class="wf-task">
    <div class="wf-task-bar">
      <div class="seg" id="tmode">
        <button data-m="mark" class="${S.tmode === 'mark' ? 'on' : ''}"><i class="bx bx-highlight"></i>Markieren</button>
        <button data-m="edit" class="${S.tmode === 'edit' ? 'on' : ''}"><i class="bx bx-edit-alt"></i>Text bearbeiten</button>
      </div>
      <div class="wf-legend"><span class="mk e">Entität</span><span class="mk a">Attribut</span><span class="mk r">Beziehung</span></div>
    </div>
    <div class="wf-task-body" id="taskBody"></div>
    <p class="wf-hint"><i class="bx bx-info-circle"></i><span>Beschreibe die Aufgabe in eigenen Worten. Wechsle dann in den Markiermodus, markiere Wörter mit der Maus und weise sie als Entität, Attribut oder Beziehung zu. Substantive sind oft Entitäten oder Attribute, Verben oft Beziehungen.</span></p>
  </div>`;
  $('#wfSide').innerHTML = `<div class="wf-pad" id="candSide"></div>`;
  renderTaskText();
  renderCands();
  $('#tmode').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.dataset.m === S.tmode) return;
    S.tmode = b.dataset.m; $$('#tmode button').forEach((x) => x.classList.toggle('on', x === b)); renderTaskText();
  });
}

const OWNER_COLORS = ['#5b5bf0', '#0ea5e9', '#e11d74', '#7c3aed', '#14b8a6', '#ef6c00', '#4f46e5', '#65a30d'];
function colorOf(id) {
  const C = S.P.cand, i = C.entities.findIndex((e) => e.id === id);
  if (i >= 0) return OWNER_COLORS[i % OWNER_COLORS.length];
  return '#d97706';
}
function ownerOf(attrId) {
  const C = S.P.cand;
  for (const o of [...C.entities, ...C.rels]) if (o.attrs.some((a) => a.id === attrId)) return o;
  return null;
}
function marksHTML(text, marks) {
  const ms = [...marks].sort((a, b) => a.s - b.s);
  let out = '', pos = 0;
  for (const m of ms) {
    if (m.s < pos) continue;
    let own = '', oc = '', ownerId = m.ref;
    if (m.kind === 'a') {
      const o = ownerOf(m.ref);
      if (o) { ownerId = o.id; own = ` data-own="${esc(o.name || '…')}"`; oc = colorOf(o.id); }
    } else oc = m.kind === 'e' ? colorOf(m.ref) : colorOf(m.ref);
    out += esc(text.slice(pos, m.s)) + `<mark class="mk ${m.kind}${m.kind === 'a' && ownerOf(m.ref)?.attrs.find((x) => x.id === m.ref)?.key ? ' pk' : ''}" data-mk="${m.id}" data-owner="${ownerId}"${own} style="--oc:${oc}">${esc(text.slice(m.s, m.e))}</mark>`;
    pos = m.e;
  }
  return out + esc(text.slice(pos));
}

function renderTaskText() {
  const body = $('#taskBody'), P = S.P;
  if (lockText() && S.tmode === 'edit') S.tmode = 'mark';
  if (S.tmode === 'edit') {
    body.innerHTML = `<textarea id="taskText" spellcheck="true" placeholder="Beschreibe hier die Aufgabe, zum Beispiel: Eine Schulbibliothek verwaltet Bücher und Ausleihen. Jedes Buch hat einen Titel …">${esc(P.text)}</textarea>`;
    const ta = $('#taskText');
    ta.addEventListener('input', () => { P.text = ta.value; touch(); });
    ta.addEventListener('change', () => { if (P.marks.length) { P.marks = []; toast('Der Text wurde geändert: Die Markierungen wurden zurückgesetzt, die Vorschläge rechts bleiben erhalten.', 'info', 5000); } });
    return;
  }
  if (!P.text.trim()) {
    body.innerHTML = `<div class="wf-empty"><i class="bx bx-detail"></i><h3>Noch keine Aufgabenbeschreibung</h3><p>Schreibe die Aufgabe auf oder lade ein Beispiel.</p>
      <div class="row"><button class="btn primary" id="goEdit"><i class="bx bx-edit-alt"></i>Text schreiben</button><button class="btn" id="loadSample"><i class="bx bx-book-open"></i>Beispiel laden</button></div></div>`;
    $('#goEdit').onclick = () => { S.tmode = 'edit'; $$('#tmode button').forEach((x) => x.classList.toggle('on', x.dataset.m === 'edit')); renderTaskText(); };
    $('#loadSample').onclick = () => loadSample();
    return;
  }
  body.innerHTML = `<div class="wf-text" id="wfText">${marksHTML(P.text, P.marks)}</div>`;
  const box = $('#wfText');
  box.addEventListener('pointerup', () => setTimeout(() => onSelect(box), 0));
  box.addEventListener('click', (e) => {
    const mk = e.target.closest('mark[data-mk]');
    if (mk && window.getSelection().isCollapsed) markMenu(mk);
  });
}

function linkHL(on, ownerId, attrId) {
  document.querySelectorAll('#wfText mark.mk').forEach((m) => m.classList.toggle('hl', on && (attrId ? m.dataset.mk && S.P.marks.find((x) => x.id === m.dataset.mk)?.ref === attrId : m.dataset.owner === ownerId)));
  document.querySelectorAll('#candSide .cand').forEach((c) => c.classList.toggle('hl', on && (c.dataset.e === ownerId || c.dataset.r === ownerId)));
}
document.addEventListener('mouseover', (e) => {
  const mk = e.target.closest('#wfText mark.mk');
  if (mk) { linkHL(true, mk.dataset.owner); return; }
  const pill = e.target.closest('#candSide .pill[data-a]');
  if (pill) { const c = pill.closest('.cand'); linkHL(true, c.dataset.e || c.dataset.r, pill.dataset.a); return; }
  const cd = e.target.closest('#candSide .cand');
  if (cd) { linkHL(true, cd.dataset.e || cd.dataset.r); return; }
  linkHL(false);
});

function offsets(box) {
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return null;
  const r = sel.getRangeAt(0);
  if (!box.contains(r.startContainer) || !box.contains(r.endContainer)) return null;
  const pre = document.createRange(); pre.selectNodeContents(box); pre.setEnd(r.startContainer, r.startOffset);
  const s = pre.toString().length, txt = r.toString();
  return { s, e: s + txt.length, rect: r.getBoundingClientRect() };
}

function floatMenu(rect, html, onClick) {
  $('#floatMenu')?.remove();
  const el = document.createElement('div');
  el.id = 'floatMenu'; el.className = 'wf-float-menu'; el.innerHTML = html;
  document.body.appendChild(el);
  const w = el.offsetWidth;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, rect.left + rect.width / 2 - w / 2)) + 'px';
  el.style.top = Math.min(innerHeight - el.offsetHeight - 8, rect.bottom + 8) + 'px';
  animate(el, { opacity: [0, 1], y: [6, 0] }, { duration: 0.18 });
  el.addEventListener('pointerdown', (e) => e.preventDefault());
  el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) onClick(b, el); });
  return el;
}
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#floatMenu')) $('#floatMenu')?.remove(); });

function onSelect(box) {
  const o = offsets(box);
  if (!o) return;
  const P = S.P, full = P.text;
  let { s, e } = o;
  while (s < e && /[\s.,;:!?„“"()]/.test(full[s])) s++;
  while (e > s && /[\s.,;:!?„“"()]/.test(full[e - 1])) e--;
  if (e - s < 2) return;
  if (P.marks.some((m) => s < m.e && e > m.s)) { toast('Dieser Bereich ist schon markiert. Klicke auf die Markierung, um sie zu entfernen.', 'warn'); return; }
  const txt = full.slice(s, e);
  const base = `<button data-k="e"><i class="bx bx-shape-square"></i>Entität</button><button data-k="a"><i class="bx bx-label"></i>Attribut</button><button data-k="r"><i class="bx bx-git-compare"></i>Beziehung</button>`;
  floatMenu(o.rect, base, (b, el) => {
    const k = b.dataset.k;
    if (!k) return; // Zuordnungsmenü (data-t) behandelt sein eigener Handler
    if (k === 'a') {
      const C = P.cand;
      const owners = [...C.entities.map((x) => ({ kind: 'e', o: x })), ...C.rels.map((x) => ({ kind: 'r', o: x }))];
      if (!owners.length) { toast('Markiere zuerst eine Entität oder Beziehung, zu der das Attribut gehört.', 'warn'); el.remove(); return; }
      // Nächstliegende markierte Entität vor (sonst nach) dem Wort als Vorschlag nach oben
      const em = P.marks.filter((m) => m.kind === 'e');
      const near = em.filter((m) => m.e <= s).sort((a, b) => b.e - a.e)[0] || em.filter((m) => m.s >= e).sort((a, b) => a.s - b.s)[0];
      if (near) owners.sort((a, b) => (b.o.id === near.ref) - (a.o.id === near.ref));
      const items = owners.map(({ kind, o }, i) => `<button data-t="${kind}:${o.id}" style="--oc:${colorOf(o.id)}"><span class="fm-dot"></span><span class="fm-name">${esc(o.name || '…')}</span>${kind === 'r' ? '<em>Beziehung</em>' : ''}${near && o.id === near.ref ? '<em class="sug">nah am Text</em>' : ''}</button>`);
      el.innerHTML = `<span class="fm-title">Das Wort <b>${esc(txt)}</b> ist ein Attribut von …</span>` + items.join('');
      el.classList.add('col');
      el.onclick = (ev) => {
        const t = ev.target.closest('button[data-t]'); if (!t) return;
        const [kind, id] = t.dataset.t.split(':');
        const owner = kind === 'e' ? C.entities.find((x) => x.id === id) : C.rels.find((x) => x.id === id);
        const a = { id: W.uid(), name: txt };
        owner.attrs.push(a);
        addMark(s, e, 'a', a.id, txt); el.remove();
      };
      return;
    }
    el.remove();
    if (k === 'e') {
      const key = txt.toLowerCase();
      let ent = P.cand.entities.find((x) => x.name.toLowerCase() === key);
      if (!ent) { ent = { id: W.uid(), name: txt, attrs: [] }; P.cand.entities.push(ent); }
      addMark(s, e, 'e', ent.id, txt);
    } else {
      const ents = P.marks.filter((m) => m.kind === 'e');
      const before = ents.filter((m) => m.e <= s).sort((a, b) => b.e - a.e)[0] || ents.filter((m) => m.s >= e).sort((a, b) => a.s - b.s)[0];
      const after = ents.filter((m) => m.s >= e && (!before || m.ref !== before.ref)).sort((a, b) => a.s - b.s)[0] || ents.filter((m) => m.e <= s && (!before || m.ref !== before.ref)).sort((a, b) => b.e - a.e)[0];
      if (!before || !after) toast('Beziehung angelegt. Wähle rechts die beiden beteiligten Entitäten aus.', 'info', 4500);
      const first = P.cand.entities[0];
      const r = { id: W.uid(), name: txt, a: (before || { ref: first?.id }).ref, b: (after || { ref: first?.id }).ref, endA: 'one', endB: 'zeroMany', attrs: [] };
      if (!r.a || !r.b) { toast('Markiere zuerst mindestens eine Entität.', 'warn'); return; }
      P.cand.rels.push(r);
      addMark(s, e, 'r', r.id, txt);
    }
  });
}

function addMark(s, e, kind, ref, txt) {
  S.P.marks.push({ id: W.uid(), s, e, kind, ref, txt });
  window.getSelection().removeAllRanges();
  renderTaskText(); renderCands(); touch(); updateStageBadges();
}

function markMenu(mk) {
  const m = S.P.marks.find((x) => x.id === mk.dataset.mk);
  if (!m) return;
  floatMenu(mk.getBoundingClientRect(), `<button data-k="del"><i class="bx bx-eraser"></i>Markierung entfernen</button>`, (b, el) => {
    S.P.marks = S.P.marks.filter((x) => x.id !== m.id);
    el.remove(); renderTaskText(); touch();
  });
}

function removeCandEntity(id) {
  const C = S.P.cand;
  C.entities = C.entities.filter((e) => e.id !== id);
  const gone = new Set(C.rels.filter((r) => r.a === id || r.b === id).map((r) => r.id));
  C.rels = C.rels.filter((r) => !gone.has(r.id));
  S.P.marks = S.P.marks.filter((m) => m.ref !== id && !gone.has(m.ref));
}

const pillHTML = (a, canKey) => `<span class="pill${a.key ? ' is-pk' : ''}" data-a="${a.id}">${canKey ? `<button class="pk-btn${a.key ? ' on' : ''}" data-act="pk" title="${a.key ? 'Ist Primärschlüssel (zum Entfernen klicken)' : 'Als Primärschlüssel festlegen'}" aria-pressed="${!!a.key}"><i class="bx ${a.key ? 'bxs-key' : 'bx-key'}"></i></button>` : '<i class="bx bx-label"></i>'}${esc(a.name)}<button data-act="del-a" title="Entfernen"><i class="bx bx-x"></i></button></span>`;
const pkLine = (e) => { const k = e.attrs.filter((a) => a.key); return k.length ? `<p class="pk-line"><i class="bx bxs-key"></i>Primärschlüssel: <b>${k.map((a) => esc(a.name)).join(', ')}</b>${k.length > 1 ? ' (zusammengesetzt)' : ''}</p>` : `<p class="pk-line none"><i class="bx bx-key"></i>Noch kein Primärschlüssel gewählt. Tippe auf das Schlüssel-Symbol bei einem Attribut.</p>`; };
const short = (t, n = 11) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
/** Martin-Vorschau einer Beziehung: zwei Entitäten, Linie, Krähenfuss/Striche an den Enden */
function relPreview(r) {
  const C = S.P.cand, A = C.entities.find((x) => x.id === r.a), B = C.entities.find((x) => x.id === r.b);
  const an = A ? A.name : '?', bn = B ? B.name : '?';
  return `<svg class="rp" viewBox="0 0 300 62" role="img" aria-label="Vorschau der Beziehung ${esc(an)} ${esc(r.name || '')} ${esc(bn)}">
    <g class="rp-box"><rect x="3" y="14" width="84" height="34" rx="7" style="--c:${colorOf(r.a)}"/><text x="45" y="35" text-anchor="middle">${esc(short(an))}</text></g>
    <g class="rp-box"><rect x="213" y="14" width="84" height="34" rx="7" style="--c:${colorOf(r.b)}"/><text x="255" y="35" text-anchor="middle">${esc(short(bn))}</text></g>
    <path class="rp-ln" d="M87 31H213"/>
    <g class="rp-end" transform="translate(87 31)">${endSymbols(r.endA, 1)}</g>
    <g class="rp-end" transform="translate(213 31)">${endSymbols(r.endB, -1)}</g>
    <text class="rp-verb" x="150" y="24" text-anchor="middle">${esc(short(r.name || 'Beziehung', 18))}</text></svg>`;
}
function endPick(r, f, who, per) {
  return `<div class="ep"><span class="ep-q">Pro <b>${esc(per)}</b> gibt es …</span><div class="ep-btns" role="radiogroup">${['one', 'zeroOne', 'oneMany', 'zeroMany'].map((k) => `<button type="button" class="ep-b ${r[f] === k ? 'on' : ''}" data-endbtn="${f}:${k}" role="radio" aria-checked="${r[f] === k}" title="${esc(ENDS[k].label)}">${endGlyph(k, 46)}<small>${esc(ENDS[k].label)}</small></button>`).join('')}</div>
    <span class="ep-sent">${esc(CTXT_L[r[f]] || '')} <b>${esc(who)}</b></span></div>`;
}
const CTXT_L = W.CTXT;
function renderCands() {
  const C = S.P.cand, side = $('#candSide');
  if (!side) return;
  const names = C.entities.map((e) => [e.id, e.name]);
  const sug = suggestWords(S.P.text);
  side.innerHTML = `
    <div class="insp-head"><span class="insp-title"><i class="bx bx-list-check"></i>Erkannte Elemente</span></div>
    <div class="insp-sec"><span>Entitäten (${C.entities.length})</span><button class="btn xs" id="addCE"><i class="bx bx-plus"></i>Neu</button></div>
    ${C.entities.map((e) => `<div class="cand" data-e="${e.id}" style="--oc:${colorOf(e.id)}">
      <div class="cand-head"><i class="bx bx-shape-square"></i><input class="ce-name" value="${esc(e.name)}" placeholder="Name"><button class="icon-btn xs danger" data-act="del-e" title="Entfernen"><i class="bx bx-trash"></i></button></div>
      <div class="chips">${e.attrs.map((a) => pillHTML(a, true)).join('')}
        <input class="pill-in" data-act="add-a" placeholder="+ Attribut" size="9"></div>${e.attrs.length ? pkLine(e) : ''}</div>`).join('') || '<p class="muted small">Noch keine. Markiere im Text ein Substantiv als Entität.</p>'}
    <div class="insp-sec"><span>Beziehungen (${C.rels.length})</span><button class="btn xs" id="addCR" ${C.entities.length < 1 ? 'disabled' : ''}><i class="bx bx-plus"></i>Neu</button></div>
    ${C.rels.map((r) => `<div class="cand" data-r="${r.id}" style="--oc:${colorOf(r.id)}">
      <div class="cand-head"><i class="bx bx-git-compare"></i><input class="cr-name" value="${esc(r.name)}" placeholder="Verb, z. B. schreibt"><button class="icon-btn xs danger" data-act="del-r" title="Entfernen"><i class="bx bx-trash"></i></button></div>
      <div class="rel-prev" data-prev>${relPreview(r)}</div>
      <div class="rel-ents"><select data-f="a" title="Erste Entität">${opts(names, r.a)}</select><button type="button" class="icon-btn xs" data-act="swap" title="Entitäten tauschen"><i class="bx bx-transfer-alt"></i></button><select data-f="b" title="Zweite Entität">${opts(names, r.b)}</select></div>
      ${endPick(r, 'endA', (C.entities.find((x) => x.id === r.a) || {}).name || '?', (C.entities.find((x) => x.id === r.b) || {}).name || '?')}
      ${endPick(r, 'endB', (C.entities.find((x) => x.id === r.b) || {}).name || '?', (C.entities.find((x) => x.id === r.a) || {}).name || '?')}
      <div class="chips">${r.attrs.map((a) => pillHTML(a, false)).join('')}<input class="pill-in" data-act="add-a" placeholder="+ Attribut" size="9"></div>
    </div>`).join('') || '<p class="muted small">Noch keine. Markiere im Text ein Verb als Beziehung.</p>'}
    ${sug.length ? `<div class="insp-sec"><span>Vorschläge aus dem Text</span></div><div class="chips">${sug.map((w) => `<button class="pill sug" data-sug="${esc(w)}"><i class="bx bx-plus"></i>${esc(w)}</button>`).join('')}</div>` : ''}
    <div class="insp-foot"><button class="btn primary" id="toConcept" ${C.entities.length ? '' : 'disabled'}><i class="bx bx-right-arrow-alt"></i>Konzeptionelles Modell erstellen</button></div>`;
}

function bindTaskSide() {
  const side = $('#wfSide');
  side.addEventListener('click', (e) => {
    const C = S.P.cand;
    if (!$('#candSide')) return;
    const t = e.target;
    if (t.closest('#addCE')) { C.entities.push({ id: W.uid(), name: 'Neue Entität', attrs: [] }); renderCands(); touch(); return; }
    if (t.closest('#addCR')) { const [a, b] = [C.entities[0], C.entities[1] || C.entities[0]]; C.rels.push({ id: W.uid(), name: '', a: a.id, b: b.id, endA: 'one', endB: 'zeroMany', attrs: [] }); renderCands(); touch(); return; }
    const sug = t.closest('[data-sug]');
    if (sug) { C.entities.push({ id: W.uid(), name: sug.dataset.sug, attrs: [] }); renderCands(); touch(); updateStageBadges(); return; }
    if (t.closest('#toConcept')) { toConcept(); return; }
    const pkb = t.closest('[data-act=pk]');
    if (pkb) {
      const aid = pkb.closest('[data-a]').dataset.a, ent = C.entities.find((x) => x.attrs.some((a) => a.id === aid)), a = ent?.attrs.find((x) => x.id === aid);
      if (a) { a.key = !a.key; renderCands(); renderTaskText(); touch(); }
      return;
    }
    const eb = t.closest('[data-endbtn]');
    if (eb) { const r = C.rels.find((x) => x.id === eb.closest('[data-r]').dataset.r); const [f, v] = eb.dataset.endbtn.split(':'); if (r) { r[f] = v; renderCands(); touch(); } return; }
    const act = t.closest('[data-act]')?.dataset.act;
    if (act === 'swap') { const r = C.rels.find((x) => x.id === t.closest('[data-r]').dataset.r); if (r) { [r.a, r.b] = [r.b, r.a]; [r.endA, r.endB] = [r.endB, r.endA]; renderCands(); touch(); } return; }
    if (act === 'del-e') { removeCandEntity(t.closest('[data-e]').dataset.e); renderCands(); renderTaskText(); touch(); return; }
    if (act === 'del-r') { const id = t.closest('[data-r]').dataset.r; C.rels = C.rels.filter((r) => r.id !== id); S.P.marks = S.P.marks.filter((m) => m.ref !== id); renderCands(); renderTaskText(); touch(); return; }
    if (act === 'del-a') {
      const aid = t.closest('[data-a]').dataset.a;
      [...C.entities, ...C.rels].forEach((o) => { o.attrs = o.attrs.filter((a) => a.id !== aid); });
      S.P.marks = S.P.marks.filter((m) => m.ref !== aid); renderCands(); renderTaskText(); touch();
    }
  });
  side.addEventListener('input', (e) => {
    if (!e.target.classList.contains('cr-name')) return;
    const card = e.target.closest('[data-r]'), r = S.P.cand.rels.find((x) => x.id === card?.dataset.r);
    if (r) { r.name = e.target.value; card.querySelector('[data-prev]').innerHTML = relPreview(r); }
  });
  side.addEventListener('change', (e) => {
    if (!$('#candSide')) return;
    const C = S.P.cand, t = e.target;
    const ent = t.closest('[data-e]') && C.entities.find((x) => x.id === t.closest('[data-e]').dataset.e);
    const rel = t.closest('[data-r]') && C.rels.find((x) => x.id === t.closest('[data-r]').dataset.r);
    if (t.classList.contains('ce-name') && ent) { ent.name = t.value.trim() || ent.name; renderCands(); touch(); return; }
    if (t.classList.contains('cr-name') && rel) { rel.name = t.value.trim(); touch(); return; }
    if (t.dataset.f && rel) { rel[t.dataset.f] = t.value; renderCands(); touch(); return; }
    if (t.dataset.act === 'add-a') {
      const v = t.value.trim(); if (!v) return;
      const o = ent || rel; if (!o) return;
      if (o.attrs.some((a) => a.name.toLowerCase() === v.toLowerCase())) { toast('Dieses Attribut gibt es schon.', 'warn'); return; }
      o.attrs.push({ id: W.uid(), name: v }); renderCands(); touch();
      $(`[data-${ent ? 'e' : 'r'}="${o.id}"] .pill-in`)?.focus();
    }
  });
  side.addEventListener('keydown', (e) => { if ($('#candSide') && e.key === 'Enter' && e.target.matches('.pill-in, .ce-name, .cr-name')) e.target.blur(); });
}

async function toConcept() {
  const P = S.P;
  if (P.concept.entities.length) {
    const ok = await confirmBox('Konzeptionelles Modell ersetzen', 'Es gibt bereits ein konzeptionelles Modell. Es wird durch die Elemente aus der Aufgabenbeschreibung ersetzt. Deine Änderungen dort gehen verloren.', 'Ersetzen', true);
    if (!ok) return;
  }
  P.concept = W.candidatesToConcept(P.cand);
  conceptChanged();
  await goStage('concept', { force: true });
  S.cd.fit(false);
  toast(`${P.concept.entities.length} Entitäten und ${P.concept.rels.length} Beziehungen übernommen. Ergänze Schlüssel und prüfe die Kardinalitäten.`, 'success', 5000);
}

async function loadSample() {
  if (lockText()) return;
  if (S.P.cand.entities.length || S.P.text.trim()) {
    if (!(await confirmBox('Beispiel laden', 'Das aktuelle Projekt wird durch die Beispielaufgabe „Schulbibliothek“ ersetzt.', 'Ersetzen', true))) return;
  }
  const smp = W.sampleProject();
  const keep = S.P.id;
  Object.assign(S.P, smp, { id: keep });
  S.tmode = 'mark';
  await goStage('task', { force: true });
  touch(); renderProjectName();
}

/* =====================================================================
   Phase 2: Konzeptionelles Modell
   ===================================================================== */

function uniqueName(base, list) { let n = base, i = 2; while (list.some((x) => x.name.toLowerCase() === n.toLowerCase())) n = `${base} ${i++}`; return n; }

function renderConcept() {
  $('#wfMain').innerHTML = `<div class="wf-canvas" id="cHost"></div>
    <div class="wf-float">
      <button class="btn small" id="cAdd"><i class="bx bx-plus"></i>Entität</button>
      <span class="sep"></span>
      <button class="icon-btn" id="cLayout" title="Automatisch anordnen"><i class="bx bx-network-chart"></i></button>
      <button class="icon-btn" id="cFit" title="Einpassen"><i class="bx bx-fullscreen"></i></button>
      <button class="icon-btn" id="cZoomOut" title="Verkleinern"><i class="bx bx-zoom-out"></i></button>
      <button class="icon-btn" id="cZoomIn" title="Vergrössern"><i class="bx bx-zoom-in"></i></button>
    </div>
    <div class="wf-legendbox"><b>Martin-Notation</b>${['one', 'zeroOne', 'oneMany', 'zeroMany'].map((k) => `<span>${endGlyph(k, 60)}${ENDS[k].short} ${ENDS[k].label}</span>`).join('')}</div>`;
  const c = S.P.concept;
  S.cd = createConcept($('#cHost'), {
    concept: () => S.P.concept,
    onSelect: (s) => { S.sel = s; renderConceptSide(); },
    onMoveEnd: () => conceptChanged(),
    onAddEntity: () => addEntity(),
    onConnect: (a, b) => {
      const A = c.entities.find((e) => e.id === a), B = c.entities.find((e) => e.id === b);
      if (!A || !B) return;
      const r = W.newCRel(a, b, '');
      S.P.concept.rels.push(r); conceptChanged();
      S.cd.render(); S.cd.setSelection({ type: 'rel', id: r.id });
      setTimeout(() => $('#relName')?.focus(), 50);
    },
    onEdit: () => setTimeout(() => $('#entName')?.select(), 30),
  });
  S.cd.render({ animateIn: true });
  setTimeout(() => S.cd.fit(false), 30);
  $('#cAdd').onclick = addEntity;
  $('#cFit').onclick = () => S.cd.fit();
  $('#cZoomIn').onclick = () => S.cd.zoomBy(1.2);
  $('#cZoomOut').onclick = () => S.cd.zoomBy(1 / 1.2);
  $('#cLayout').onclick = () => { if (!c.entities.length) return; S.cd.animateLayout(W.layoutConcept(c)); setTimeout(() => S.cd.fit(), 800); };
  renderConceptSide();
  $('#wfSide').onclick = onConceptSideClick;
  $('#wfSide').onchange = onConceptSideChange;
}

function addEntity() {
  const c = S.P.concept;
  const v = S.cd.getView(), host = $('#cHost').getBoundingClientRect();
  const x = Math.round((host.width / 2 - v.x) / v.z / 10) * 10 - 115 + (c.entities.length % 5) * 20, y = Math.round((host.height / 2 - v.y) / v.z / 10) * 10 - 60 + (c.entities.length % 5) * 20;
  const e = W.newEntity(uniqueName('Entität', c.entities), x, y, D.COLORS[c.entities.length % D.COLORS.length]);
  e.attrs.push(W.newAttr('Name'));
  c.entities.push(e); conceptChanged();
  S.cd.render(); S.cd.setSelection({ type: 'entity', id: e.id });
  setTimeout(() => $('#entName')?.select(), 60);
}

function renderConceptSide() {
  const side = $('#wfSide'), c = S.P.concept, s = S.sel;
  if (!side || S.stage !== 'concept') return;
  const ent = s?.type === 'entity' && c.entities.find((e) => e.id === s.id);
  const rel = s?.type === 'rel' && c.rels.find((r) => r.id === s.id);
  let h = '';
  if (ent) {
    const others = c.entities.filter((e) => e.id !== ent.id).map((e) => [e.id, e.name]);
    h = `<div class="insp-head"><span class="insp-title"><i class="bx bx-shape-square"></i>Entität</span><button class="icon-btn small danger" data-act="del" title="Entität löschen"><i class="bx bx-trash"></i></button></div>
      <label class="fld"><span>Name</span><input id="entName" value="${esc(ent.name)}"></label>
      <div class="insp-sec"><span>Farbe</span></div><div class="swatches">${D.COLORS.map((col) => `<button class="swatch${col === ent.color ? ' on' : ''}" data-color="${col}" style="--c:${col}"></button>`).join('')}</div>
      <div class="insp-sec"><span>Attribute</span><button class="btn xs" data-act="add-attr"><i class="bx bx-plus"></i>Attribut</button></div>
      <div class="attr-list">${ent.attrs.map((a) => `<div class="attr${a.key ? ' is-pk' : ''}" data-a="${a.id}"><button class="pk-btn${a.key ? ' on' : ''}" data-flag="key" title="${a.key ? 'Primärschlüssel (zum Entfernen klicken)' : 'Als Primärschlüssel festlegen'}" aria-pressed="${!!a.key}"><i class="bx ${a.key ? 'bxs-key' : 'bx-key'}"></i></button><input class="a-name" value="${esc(a.name)}">
        <button class="chip${a.req ? ' on' : ''}" data-flag="req" title="Pflichtfeld">NN</button><button class="chip${a.uniq ? ' on' : ''}" data-flag="uniq" title="Wert ist eindeutig">UQ</button><button class="chip${a.multi ? ' on' : ''}" data-flag="multi" title="Mehrwertig (mehrere Werte pro Datensatz)">N</button>
        <button class="icon-btn xs danger" data-act="del-attr"><i class="bx bx-x"></i></button></div>`).join('') || '<p class="muted small">Noch keine Attribute.</p>'}</div>
      ${pkLine(ent)}
      <p class="muted small">Schlüssel-Symbol = Primärschlüssel (mehrere ergeben einen zusammengesetzten Schlüssel), NN = Pflicht, UQ = eindeutig, N = mehrwertig.</p>
      <div class="insp-sec"><span>Sonderfälle</span></div>
      <label class="fld"><span>Schwache Entität von</span><select id="entWeak"><option value="">– keine –</option>${opts(others, ent.weakOf || '')}</select></label>
      <label class="fld"><span>Spezialisierung von</span><select id="entSuper"><option value="">– keine –</option>${opts(others, ent.superId || '')}</select></label>
      <p class="muted small">Eine schwache Entität ist ohne ihren Eigentümer nicht identifizierbar (zum Beispiel Rechnungsposition und Rechnung). Eine Spezialisierung erbt alle Attribute der Oberklasse.</p>`;
  } else if (rel) {
    const names = c.entities.map((e) => [e.id, e.name]);
    const A = c.entities.find((e) => e.id === rel.a), B = c.entities.find((e) => e.id === rel.b);
    h = `<div class="insp-head"><span class="insp-title"><i class="bx bx-git-compare"></i>Beziehung</span><button class="icon-btn small danger" data-act="del" title="Beziehung löschen"><i class="bx bx-trash"></i></button></div>
      <label class="fld"><span>Name (Verb)</span><input id="relName" value="${esc(rel.name)}" placeholder="z. B. schreibt, gehört zu"></label>
      <div class="grid2"><label class="fld"><span>Entität A</span><select data-rf="a">${opts(names, rel.a)}</select></label><label class="fld"><span>Entität B</span><select data-rf="b">${opts(names, rel.b)}</select></label></div>
      <div class="grid2"><label class="fld"><span>A je B</span><select data-rf="endA">${endOpts(rel.endA)}</select></label><label class="fld"><span>B je A</span><select data-rf="endB">${endOpts(rel.endB)}</select></label></div>
      <div class="rel-sum"><span class="badge">${W.relType(rel)}</span>
        <p>Zu jedem Datensatz aus „${esc(B?.name)}“ gehört ${W.CTXT[rel.endA]} „${esc(A?.name)}“.</p>
        <p>Zu jedem Datensatz aus „${esc(A?.name)}“ gehört ${W.CTXT[rel.endB]} „${esc(B?.name)}“.</p></div>
      <div class="insp-sec"><span>Beziehungsattribute</span><button class="btn xs" data-act="add-rattr"><i class="bx bx-plus"></i>Attribut</button></div>
      <div class="attr-list">${rel.attrs.map((a) => `<div class="attr" data-a="${a.id}"><input class="a-name" value="${esc(a.name)}"><button class="icon-btn xs danger" data-act="del-rattr"><i class="bx bx-x"></i></button></div>`).join('') || '<p class="muted small">Zum Beispiel „Datum“ bei einer Ausleihe.</p>'}</div>
      <div class="insp-foot"><button class="btn small" data-act="swap"><i class="bx bx-transfer"></i>A und B tauschen</button></div>`;
  } else {
    const chk = W.checkConcept(c);
    const icon = { error: 'bx-error-circle', warn: 'bx-error', info: 'bx-info-circle' };
    h = `<div class="insp-head"><span class="insp-title"><i class="bx bx-shape-square"></i>Konzeptionelles Modell</span></div>
      <p class="muted small" style="margin-top:0">Entitäten und Beziehungen ohne technische Details. Ziehe am Verbindungs-Symbol einer Entität, um eine Beziehung zu erstellen. Doppelklick bearbeitet den Namen.</p>
      <div class="insp-sec"><span>Prüfung</span></div>
      <div class="checks">${chk.map((x) => `<div class="chk ${x.lvl}"><i class="bx ${icon[x.lvl]}"></i><span>${esc(x.text)}</span></div>`).join('') || '<div class="chk ok"><i class="bx bx-check-circle"></i><span>Keine Auffälligkeiten.</span></div>'}</div>
      <div class="insp-foot"><button class="btn primary" data-act="to-logical" ${c.entities.length && !chk.some((x) => x.lvl === 'error') ? '' : 'disabled'}><i class="bx bx-right-arrow-alt"></i>In logisches Modell umwandeln</button></div>`;
  }
  side.innerHTML = `<div class="wf-pad">${h}</div>`;
}

async function onConceptSideClick(e) {
  const c = S.P.concept, s = S.sel, t = e.target;
  const ent = s?.type === 'entity' && c.entities.find((x) => x.id === s.id);
  const rel = s?.type === 'rel' && c.rels.find((x) => x.id === s.id);
  const act = t.closest('[data-act]')?.dataset.act;
  const done = (full = false) => { conceptChanged(); S.cd.render(); if (full) renderConceptSide(); };
  if (act === 'to-logical') return toLogical();
  if (act === 'del' && ent) {
    if (!(await confirmBox('Entität löschen', `„${esc(ent.name)}“ mit allen Beziehungen löschen?`, 'Löschen', true))) return;
    c.rels = c.rels.filter((r) => r.a !== ent.id && r.b !== ent.id);
    c.entities = c.entities.filter((x) => x.id !== ent.id);
    c.entities.forEach((x) => { if (x.weakOf === ent.id) x.weakOf = null; if (x.superId === ent.id) x.superId = null; });
    S.sel = null; S.cd.setSelection(null, { silent: true }); done(); renderConceptSide(); return;
  }
  if (act === 'del' && rel) { c.rels = c.rels.filter((r) => r.id !== rel.id); S.sel = null; S.cd.setSelection(null, { silent: true }); done(); renderConceptSide(); return; }
  if (act === 'swap' && rel) { [rel.a, rel.b] = [rel.b, rel.a]; [rel.endA, rel.endB] = [rel.endB, rel.endA]; done(true); return; }
  if (act === 'add-attr' && ent) { ent.attrs.push(W.newAttr(uniqueName('Attribut', ent.attrs))); done(true); const ins = $$('.a-name'); ins[ins.length - 1]?.select(); return; }
  if (act === 'del-attr' && ent) { const id = t.closest('[data-a]').dataset.a; ent.attrs = ent.attrs.filter((a) => a.id !== id); done(true); return; }
  if (act === 'add-rattr' && rel) { rel.attrs.push(W.newAttr(uniqueName('Attribut', rel.attrs))); done(true); const ins = $$('.a-name'); ins[ins.length - 1]?.select(); return; }
  if (act === 'del-rattr' && rel) { const id = t.closest('[data-a]').dataset.a; rel.attrs = rel.attrs.filter((a) => a.id !== id); done(true); return; }
  const flag = t.closest('[data-flag]');
  if (flag && ent) {
    const a = ent.attrs.find((x) => x.id === flag.closest('[data-a]').dataset.a), f = flag.dataset.flag;
    a[f] = !a[f];
    if (f === 'key' && a.key) { a.multi = false; a.req = true; }
    if (f === 'multi' && a.multi) { a.key = false; }
    done(true); return;
  }
  const sw = t.closest('[data-color]');
  if (sw && ent) { ent.color = sw.dataset.color; done(true); }
}

function onConceptSideChange(e) {
  const c = S.P.concept, s = S.sel, t = e.target;
  const ent = s?.type === 'entity' && c.entities.find((x) => x.id === s.id);
  const rel = s?.type === 'rel' && c.rels.find((x) => x.id === s.id);
  const done = (full = false) => { conceptChanged(); S.cd.render(); if (full) renderConceptSide(); };
  if (t.id === 'entName' && ent) { ent.name = t.value.trim() || ent.name; done(true); return; }
  if (t.id === 'entWeak' && ent) { ent.weakOf = t.value || null; if (ent.weakOf) ent.superId = null; done(true); return; }
  if (t.id === 'entSuper' && ent) { ent.superId = t.value || null; if (ent.superId) ent.weakOf = null; done(true); return; }
  if (t.id === 'relName' && rel) { rel.name = t.value.trim(); done(); return; }
  if (t.dataset.rf && rel) { rel[t.dataset.rf] = t.value; done(true); return; }
  if (t.classList.contains('a-name')) {
    const aid = t.closest('[data-a]').dataset.a, o = ent || rel;
    const a = o?.attrs.find((x) => x.id === aid);
    if (a) { a.name = t.value.trim() || a.name; done(); t.value = a.name; }
  }
}

async function toLogical() {
  const P = S.P;
  if (!stageGate('logical', P, S.stage)) return;
  if (P.logical && (P.logicalEdited || P.fds.length)) {
    if (!(await confirmBox('Logisches Modell neu erzeugen', 'Das logische Modell wurde bereits bearbeitet (Änderungen, Zerlegungen, funktionale Abhängigkeiten). Beim erneuten Umwandeln gehen diese Änderungen verloren.', 'Neu umwandeln', true))) return;
  }
  const { model, log } = W.transform(P.concept, P.name);
  P.logical = model; P.rulelog = log; P.fds = []; P.logicalEdited = false; P.logicalStale = false;
  S.lsub = 'rules';
  touch();
  await goStage('logical', { force: true });
  S.ld.fit(false);
  toast(`${model.tables.length} Tabellen erzeugt. Die angewendeten Regeln stehen rechts.`, 'success', 4500);
}

/* =====================================================================
   Phase 3: Logisches Modell
   ===================================================================== */

function lApi() {
  return {
    model: () => S.P.logical,
    onSelect: (s) => { S.lsel = s; if (s?.type === 'table') S.lsub = S.lsub === 'rules' ? 'table' : S.lsub; renderLogicalSide(); },
    onMoveEnd: () => logicalChanged(),
    onConnect: () => {}, onAddColumn: () => {}, onAddTable: () => {}, onRename: () => {},
  };
}

function renderLogical() {
  const P = S.P;
  if (!P.logical) {
    $('#wfMain').innerHTML = `<div class="wf-empty"><i class="bx bx-table"></i><h3>Noch kein logisches Modell</h3><p>Das logische Modell entsteht automatisch aus dem konzeptionellen Modell.</p>
      <button class="btn primary" id="doTransform" ${P.concept.entities.length ? '' : 'disabled'}><i class="bx bx-right-arrow-alt"></i>Jetzt umwandeln</button></div>`;
    $('#wfSide').innerHTML = '';
    $('#doTransform').onclick = toLogical;
    return;
  }
  $('#wfMain').innerHTML = `<div class="wf-canvas" id="lHost"></div>
    <div class="wf-float">
      <button class="btn small" id="lRe"><i class="bx bx-refresh"></i>Neu umwandeln</button><span class="sep"></span>
      <button class="icon-btn" id="lLayout" title="Automatisch anordnen"><i class="bx bx-network-chart"></i></button>
      <button class="icon-btn" id="lFit" title="Einpassen"><i class="bx bx-fullscreen"></i></button>
      <button class="icon-btn" id="lZoomOut"><i class="bx bx-zoom-out"></i></button><button class="icon-btn" id="lZoomIn"><i class="bx bx-zoom-in"></i></button>
    </div>
    ${P.logicalStale ? `<div class="wf-banner"><i class="bx bx-error"></i><span>Das konzeptionelle Modell wurde nach der Umwandlung geändert.</span><button class="btn xs" id="lStale">Neu umwandeln</button></div>` : ''}
    <div class="wf-legendbox"><b>Martin-Notation</b>${['one', 'zeroOne', 'oneMany', 'zeroMany'].map((k) => `<span>${endGlyph(k, 60)}${ENDS[k].short}</span>`).join('')}</div>`;
  S.ld = createDiagram($('#lHost'), lApi());
  S.ld.render({ animateIn: true });
  setTimeout(() => S.ld.fit(false), 30);
  $('#lFit').onclick = () => S.ld.fit();
  $('#lZoomIn').onclick = () => S.ld.zoomBy(1.2); $('#lZoomOut').onclick = () => S.ld.zoomBy(1 / 1.2);
  $('#lRe').onclick = toLogical; $('#lStale')?.addEventListener('click', toLogical);
  $('#lLayout').onclick = () => { if (!P.logical.tables.length) return; S.ld.animateLayout(D.computeLayout(P.logical), () => { logicalChanged(); S.ld.fit(true); }); };
  renderLogicalSide();
  const side = $('#wfSide');
  side.onclick = onLogicalClick; side.onchange = onLogicalChange;
}

const NF = (a) => `<span class="nf ${a.ok1 ? 'ok' : 'bad'}">1NF</span><span class="nf ${a.ok2 ? 'ok' : 'bad'}">2NF</span><span class="nf ${a.ok3 ? 'ok' : 'bad'}">3NF</span>`;

function renderLogicalSide() {
  const side = $('#wfSide'), P = S.P, m = P.logical;
  if (!side || S.stage !== 'logical' || !m) return;
  const subs = [['rules', 'Regeln', 'bx-list-ol'], ['norm', 'Normalisierung', 'bx-check-shield'], ['table', 'Tabelle', 'bx-table']];
  let body = '';
  if (S.lsub === 'rules') {
    body = `<p class="muted small" style="margin-top:0">So wurde das konzeptionelle Modell umgewandelt. Klicke einen Eintrag an, um die Tabelle zu zeigen.</p>
      <div class="rules">${P.rulelog.map((l, i) => `<div class="rule${l.table ? ' link' : ''}" data-t="${l.table || ''}" style="--i:${i}"><span class="rtag r-${l.rule}">${l.rule === 'HI' ? 'Hinweis' : l.rule}</span><span>${esc(l.text)}</span></div>`).join('')}</div>
      <details class="legend"><summary>Alle Regeln</summary>${Object.entries(W.RULES).filter(([k]) => k !== 'HI').map(([k, v]) => `<div class="rule"><span class="rtag r-${k}">${k}</span><span>${esc(v)}</span></div>`).join('')}</details>`;
  } else if (S.lsub === 'norm') {
    const an = W.analyze(m, P.fds);
    const sugg = W.suggestFDs(m, P.fds);
    const tn = (id) => D.tableById(m, id)?.name;
    const cn = (t, ids) => ids.map((id) => D.colById(t, id)?.name).filter(Boolean).join(', ');
    body = `<p class="muted small" style="margin-top:0">1NF und die Schlüsselregeln prüft das System selbst. Für 2NF und 3NF trägst du <b>funktionale Abhängigkeiten</b> ein (Spalte → Spalte), die in deiner Aufgabe gelten.</p>
      <div class="insp-sec"><span>Tabellen</span></div>
      ${m.tables.map((t) => { const a = an.get(t.id); const issues = [...a.f1.map((x) => ({ ...x, n: '1NF' })), ...a.f2.map((x) => ({ ...x, n: '2NF' })), ...a.f3.map((x) => ({ ...x, n: '3NF' }))];
        return `<div class="ncard" data-t="${t.id}"><div class="ncard-head"><b>${esc(t.name)}</b><span>${NF(a)}</span></div>
          ${issues.map((x) => `<div class="issue"><span class="nf bad">${x.n}</span><span>${esc(x.text)}</span>${x.fd ? `<button class="btn xs" data-act="decomp" data-fd="${x.fd}"><i class="bx bx-git-branch"></i>Zerlegen</button>` : ''}</div>`).join('')}
          ${!issues.length ? '<div class="issue ok"><i class="bx bx-check"></i><span>Keine Verstösse bekannt.</span></div>' : ''}</div>`; }).join('')}
      <div class="insp-sec"><span>Funktionale Abhängigkeiten</span></div>
      ${P.fds.map((f) => { const t = D.tableById(m, f.table); return t ? `<div class="fd"><span><b>${esc(t.name)}</b>: ${esc(cn(t, f.lhs))} <i class="bx bx-right-arrow-alt"></i> ${esc(cn(t, f.rhs))}</span><button class="icon-btn xs danger" data-act="del-fd" data-fd="${f.id}"><i class="bx bx-x"></i></button></div>` : ''; }).join('') || '<p class="muted small">Noch keine eingetragen.</p>'}
      ${sugg.length ? `<div class="chips" style="margin-top:8px">${sugg.map((s, i) => `<button class="pill sug" data-act="sug-fd" data-i="${i}"><i class="bx bx-plus"></i>${esc(s.text)}</button>`).join('')}</div>` : ''}
      <div class="fd-form"><label class="fld"><span>Neue Abhängigkeit</span><select id="fdTable">${opts(m.tables.map((t) => [t.id, t.name]), S.fdTable || m.tables[0]?.id)}</select></label>
        <div id="fdCols"></div><button class="btn small" data-act="add-fd"><i class="bx bx-plus"></i>Hinzufügen</button></div>`;
  } else {
    const t = S.lsel?.type === 'table' ? D.tableById(m, S.lsel.id) : null;
    const r = S.lsel?.type === 'rel' ? m.rels.find((x) => x.id === S.lsel.id) : null;
    if (t) {
      const typeList = [...new Set([...W.GENERIC, ...t.cols.map((c) => c.type)])];
      body = `<label class="fld"><span>Tabellenname</span><input id="tName" value="${esc(t.name)}"></label>
        <div class="insp-sec"><span>Spalten</span><button class="btn xs" data-act="add-col"><i class="bx bx-plus"></i>Spalte</button></div>
        <div class="attr-list">${t.cols.map((c) => `<div class="colrow" data-c="${c.id}"><input class="c-name" value="${esc(c.name)}"><select class="c-type">${opts(typeList.map((x) => [x, x]), c.type)}</select>
          <button class="chip${c.pk ? ' on' : ''}" data-flag="pk">PK</button><button class="chip${c.nn || c.pk ? ' on' : ''}" data-flag="nn">NN</button><button class="chip${c.uq ? ' on' : ''}" data-flag="uq">UQ</button>
          <button class="icon-btn xs danger" data-act="del-col"><i class="bx bx-x"></i></button></div>`).join('')}</div>
        <div class="insp-foot"><button class="btn small danger" data-act="del-table"><i class="bx bx-trash"></i>Tabelle löschen</button></div>`;
    } else if (r) {
      const pt = D.tableById(m, r.parent.t), ct = D.tableById(m, r.child.t);
      const names = (tt, ids) => ids.map((id) => D.colById(tt, id)?.name).join(', ');
      body = `<div class="rel-sum"><p><b>${esc(ct?.name)}</b> (${esc(names(ct, [r.child.c, ...(r.more || []).map((x) => x.c)]))}) verweist auf <b>${esc(pt?.name)}</b> (${esc(names(pt, [r.parent.c, ...(r.more || []).map((x) => x.p)]))}).</p>
        <p>Je Datensatz in „${esc(ct?.name)}“: ${ENDS[r.pEnd].sql} in „${esc(pt?.name)}“.</p><p>Je Datensatz in „${esc(pt?.name)}“: ${ENDS[r.cEnd].sql} in „${esc(ct?.name)}“.</p></div>
        <label class="fld"><span>Beim Löschen</span><select id="rDel">${opts(D.ACTIONS.map((a) => [a, a]), r.onDelete)}</select></label>
        <label class="fld"><span>Beim Ändern</span><select id="rUpd">${opts(D.ACTIONS.map((a) => [a, a]), r.onUpdate)}</select></label>`;
    } else body = `<div class="wf-empty small"><i class="bx bx-pointer"></i><p>Wähle eine Tabelle oder Beziehung im Diagramm.</p></div>`;
  }
  side.innerHTML = `<div class="wf-pad"><div class="subtabs">${subs.map(([id, l, ic]) => `<button data-sub="${id}" class="${S.lsub === id ? 'on' : ''}"><i class="bx ${ic}"></i>${l}</button>`).join('')}</div>${body}
    <div class="insp-foot"><button class="btn primary" data-act="to-physical"><i class="bx bx-right-arrow-alt"></i>Weiter zum physischen Modell</button></div></div>`;
  if (S.lsub === 'norm') renderFdCols();
  if (S.lsub === 'rules') animate($$('.rule', side), { opacity: [0, 1], x: [10, 0] }, { duration: 0.3, delay: stagger(0.025) });
}

function renderFdCols() {
  const m = S.P.logical, t = D.tableById(m, $('#fdTable')?.value);
  const box = $('#fdCols');
  if (!box || !t) return;
  S.fdTable = t.id;
  S.fdL = (S.fdL || []).filter((id) => t.cols.some((c) => c.id === id));
  S.fdR = (S.fdR || []).filter((id) => t.cols.some((c) => c.id === id));
  box.innerHTML = `<div class="fd-pick"><span class="muted small">Bestimmt (links)</span><div class="chips">${t.cols.map((c) => `<button class="pill pick${S.fdL.includes(c.id) ? ' on' : ''}" data-side="L" data-c="${c.id}">${esc(c.name)}</button>`).join('')}</div></div>
    <div class="fd-pick"><span class="muted small">Bestimmt (rechts)</span><div class="chips">${t.cols.map((c) => `<button class="pill pick${S.fdR.includes(c.id) ? ' on' : ''}" data-side="R" data-c="${c.id}">${esc(c.name)}</button>`).join('')}</div></div>`;
}

async function onLogicalClick(e) {
  const P = S.P, m = P.logical, t = e.target;
  const sub = t.closest('[data-sub]');
  if (sub) { S.lsub = sub.dataset.sub; renderLogicalSide(); return; }
  const rule = t.closest('.rule[data-t]');
  if (rule && rule.dataset.t) { const id = rule.dataset.t; S.ld.setSelection({ type: 'table', id }, { silent: true }); S.ld.centerOn?.(id); S.lsel = { type: 'table', id }; S.ld.pulseTable?.(id); return; }
  const nc = t.closest('.ncard[data-t]');
  if (nc && !t.closest('button')) { S.ld.setSelection({ type: 'table', id: nc.dataset.t }, { silent: true }); S.ld.centerOn?.(nc.dataset.t); S.lsel = { type: 'table', id: nc.dataset.t }; }
  const pick = t.closest('.pick');
  if (pick) { const k = pick.dataset.side === 'L' ? 'fdL' : 'fdR'; S[k] = S[k] || []; const i = S[k].indexOf(pick.dataset.c); i >= 0 ? S[k].splice(i, 1) : S[k].push(pick.dataset.c); renderFdCols(); return; }
  const act = t.closest('[data-act]')?.dataset.act;
  const fdId = t.closest('[data-fd]')?.dataset.fd;
  if (act === 'to-physical') return goStage('physical');
  if (act === 'add-fd') {
    if (!S.fdL?.length || !S.fdR?.length) { toast('Wähle links und rechts mindestens eine Spalte.', 'warn'); return; }
    if (S.fdR.some((id) => S.fdL.includes(id))) { toast('Eine Spalte darf nicht auf beiden Seiten stehen.', 'warn'); return; }
    P.fds.push({ id: W.uid(), table: S.fdTable, lhs: [...S.fdL], rhs: [...S.fdR] }); S.fdL = []; S.fdR = []; touch(); renderLogicalSide(); return;
  }
  if (act === 'sug-fd') { const s = W.suggestFDs(m, P.fds)[+t.closest('[data-i]').dataset.i]; if (s) { P.fds.push({ id: W.uid(), table: s.table, lhs: s.lhs, rhs: s.rhs }); touch(); renderLogicalSide(); } return; }
  if (act === 'del-fd') { P.fds = P.fds.filter((f) => f.id !== fdId); touch(); renderLogicalSide(); return; }
  if (act === 'decomp') {
    try {
      const r = W.decompose(m, P.fds, fdId);
      P.fds = r.fds; P.rulelog.push({ rule: 'HI', text: r.text, table: r.table.id });
      logicalChanged(); S.ld.render(); S.ld.setSelection(null, { silent: true }); renderLogicalSide();
      setTimeout(() => { S.ld.pulseTable?.(r.table.id); S.ld.fit(); }, 60);
      toast(r.text, 'success', 5000);
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  const tb = S.lsel?.type === 'table' ? D.tableById(m, S.lsel.id) : null;
  if (!tb) return;
  const done = () => { logicalChanged(); S.ld.render(); renderLogicalSide(); };
  if (act === 'add-col') { let n = 'spalte', i = 2; while (tb.cols.some((c) => c.name === n)) n = 'spalte' + i++; tb.cols.push(D.newCol(n, 'Text')); done(); const ins = $$('.c-name'); ins[ins.length - 1]?.select(); return; }
  if (act === 'del-col') { removeColumn(m, tb, t.closest('[data-c]').dataset.c); P.fds = P.fds.filter((f) => D.tableById(m, f.table) && f.lhs.concat(f.rhs).every((id) => D.tableById(m, f.table).cols.some((c) => c.id === id))); done(); return; }
  if (act === 'del-table') {
    if (!(await confirmBox('Tabelle löschen', `„${esc(tb.name)}“ und alle zugehörigen Beziehungen löschen?`, 'Löschen', true))) return;
    m.rels = m.rels.filter((r) => r.parent.t !== tb.id && r.child.t !== tb.id); m.tables = m.tables.filter((x) => x.id !== tb.id); P.fds = P.fds.filter((f) => f.table !== tb.id);
    S.lsel = null; S.ld.setSelection(null, { silent: true }); done(); return;
  }
  const flag = t.closest('[data-flag]');
  if (flag) {
    const c = tb.cols.find((x) => x.id === flag.closest('[data-c]').dataset.c), f = flag.dataset.flag;
    if (f === 'nn' && c.pk) return;
    c[f] = !c[f]; if (f === 'pk' && c.pk) c.nn = true; done();
  }
}

function removeColumn(m, t, cid) {
  t.cols = t.cols.filter((c) => c.id !== cid);
  m.rels = m.rels.filter((r) => !((r.child.t === t.id && (r.child.c === cid || r.more?.some((x) => x.c === cid))) || (r.parent.t === t.id && (r.parent.c === cid || r.more?.some((x) => x.p === cid)))));
}

function onLogicalChange(e) {
  const P = S.P, m = P.logical, t = e.target;
  if (t.id === 'fdTable') { S.fdL = []; S.fdR = []; renderFdCols(); return; }
  const tb = S.lsel?.type === 'table' ? D.tableById(m, S.lsel.id) : null;
  const done = (full) => { logicalChanged(); S.ld.render(); if (full) renderLogicalSide(); };
  if (t.id === 'tName' && tb) {
    const v = t.value.trim();
    if (!v) { t.value = tb.name; return; }
    if (m.tables.some((x) => x !== tb && x.name.toLowerCase() === v.toLowerCase())) { toast('Diesen Tabellennamen gibt es schon.', 'warn'); t.value = tb.name; return; }
    tb.name = v; done(); return;
  }
  const r = S.lsel?.type === 'rel' ? m.rels.find((x) => x.id === S.lsel.id) : null;
  if (r && t.id === 'rDel') { r.onDelete = t.value; logicalChanged(); return; }
  if (r && t.id === 'rUpd') { r.onUpdate = t.value; logicalChanged(); return; }
  if (!tb) return;
  const row = t.closest('[data-c]'), c = row && tb.cols.find((x) => x.id === row.dataset.c);
  if (!c) return;
  if (t.classList.contains('c-name')) {
    const v = t.value.trim();
    if (!v || tb.cols.some((x) => x !== c && x.name.toLowerCase() === v.toLowerCase())) { toast('Der Spaltenname ist leer oder doppelt.', 'warn'); t.value = c.name; return; }
    c.name = v; done();
  } else if (t.classList.contains('c-type')) { c.type = t.value; done(); }
}

/* =====================================================================
   Phase 4: Physisches Modell
   ===================================================================== */

function physModel() { return W.toPhysical(S.P.logical, $('#dbNameIn')?.value.trim() || S.P.name); }

function renderPhysical() {
  const P = S.P;
  if (!P.logical) return renderLogical();
  S.dbName = S.dbName || P.name;
  const pm = W.toPhysical(P.logical, S.dbName);
  S.pm = pm;
  $('#wfMain').innerHTML = `<div class="wf-canvas" id="pHost"></div>
    <div class="wf-float"><button class="icon-btn" id="pFit" title="Einpassen"><i class="bx bx-fullscreen"></i></button><button class="icon-btn" id="pZoomOut"><i class="bx bx-zoom-out"></i></button><button class="icon-btn" id="pZoomIn"><i class="bx bx-zoom-in"></i></button></div>`;
  S.pd = createDiagram($('#pHost'), { model: () => S.pm, onSelect: () => {}, onMoveEnd: () => {}, onConnect: () => {}, onAddColumn: () => {}, onAddTable: () => {}, onRename: () => {} });
  S.pd.render({ animateIn: true });
  setTimeout(() => S.pd.fit(false), 30);
  $('#pFit').onclick = () => S.pd.fit(); $('#pZoomIn').onclick = () => S.pd.zoomBy(1.2); $('#pZoomOut').onclick = () => S.pd.zoomBy(1 / 1.2);
  let ddl = '', err = '';
  try { D.validateModel(pm); ddl = D.fullDDL(pm); } catch (e) { err = e.message; }
  const colCount = pm.tables.reduce((n, t) => n + t.cols.length, 0);
  $('#wfSide').innerHTML = `<div class="wf-pad">
    <div class="insp-head"><span class="insp-title"><i class="bx bx-data"></i>Physisches Modell</span></div>
    <p class="muted small" style="margin-top:0">SQLite-Schema mit konkreten Datentypen. ${pm.tables.length} Tabellen, ${colCount} Spalten, ${pm.rels.length} Fremdschlüssel.</p>
    <label class="fld"><span>Name der Datenbank</span><input id="dbNameIn" value="${esc(S.dbName)}"></label>
    ${err ? `<div class="chk error"><i class="bx bx-error-circle"></i><span>${esc(err)} Korrigiere das im logischen Modell.</span></div>` : ''}
    <div class="insp-sec"><span>Exportieren</span></div>
    <div class="exp">
      <button class="exp-btn" data-x="sqlite" ${err ? 'disabled' : ''}><i class="bx bx-data"></i><span><b>SQLite-Datenbank (.sqlite)</b><small>Leere Datenbank mit allen Tabellen und Fremdschlüsseln</small></span></button>
      <button class="exp-btn" data-x="sql" ${err ? 'disabled' : ''}><i class="bx bx-code-alt"></i><span><b>SQL-Skript (.sql)</b><small>CREATE TABLE-Anweisungen zum Ausführen</small></span></button>
      <button class="exp-btn" data-x="vyl" ${err ? 'disabled' : ''}><i class="bx bx-export"></i><span><b>VylarisDB-Datei (.${esc(VYL.extension)})</b><small>Für den Editor im Hauptsystem, mit Diagramm-Layout</small></span></button>
      <button class="exp-btn primary" data-x="open" ${err ? 'disabled' : ''}><i class="bx bx-link-external"></i><span><b>Im Hauptsystem öffnen</b><small>Legt die Datenbank im Editor an, damit du Daten eintragen kannst</small></span></button>
    </div>
    <div class="insp-sec"><span>Typabbildung</span></div>
    <table class="typemap">${Object.entries({ Ganzzahl: 'INTEGER', Text: 'VARCHAR(255)', Langtext: 'TEXT', Dezimalzahl: 'DECIMAL(10,2)', Datum: 'DATE', Zeitstempel: 'DATETIME', 'Ja/Nein': 'BOOLEAN', 'Binär': 'BLOB' }).map(([a, b]) => `<tr><td>${a}</td><td><i class="bx bx-right-arrow-alt"></i></td><td><code>${b}</code></td></tr>`).join('')}</table>
    <div class="insp-sec"><span>SQL-Vorschau</span><button class="btn xs" data-x="copy"><i class="bx bx-copy"></i>Kopieren</button></div>
    <pre class="ddl" id="ddl">${esc(ddl)}</pre></div>`;
  const side = $('#wfSide');
  side.onclick = onPhysClick;
  side.onchange = (e) => { if (e.target.id === 'dbNameIn') { S.dbName = e.target.value.trim() || P.name; S.pm.name = S.dbName; } };
}

function physScript(pm) {
  return `-- ${pm.name}\n-- Erzeugt mit ${VYL.appName} (Workflow) am ${new Date().toLocaleString('de-CH')}\n\nPRAGMA foreign_keys = ON;\n\n${D.fullDDL(pm)}\n`;
}

async function onPhysClick(e) {
  const b = e.target.closest('[data-x]');
  if (!b) return;
  const pm = W.toPhysical(S.P.logical, $('#dbNameIn')?.value.trim() || S.dbName || S.P.name);
  const base = slug(pm.name);
  try {
    D.validateModel(pm);
    if (b.dataset.x === 'copy') { await navigator.clipboard.writeText(D.fullDDL(pm)); toast('SQL kopiert.', 'success'); return; }
    if (b.dataset.x === 'sql') { download(base + '.sql', [physScript(pm)], 'text/plain'); toast(`${base}.sql exportiert.`, 'success'); return; }
    const db = D.createDatabase(S.SQL, pm);
    if (b.dataset.x === 'sqlite') { download(base + '.sqlite', [D.exportBytes(db)], 'application/vnd.sqlite3'); toast(`${base}.sqlite exportiert.`, 'success'); return; }
    pm.view = { x: 80, y: 80, z: 1 };
    if (b.dataset.x === 'vyl') { download(`${base}.${VYL.extension}`, [await D.exportVylaris(pm, db, VYL.appName + ' Workflow')]); toast(`${base}.${VYL.extension} exportiert.`, 'success'); return; }
    if (b.dataset.x === 'open') {
      const id = W.uid();
      await D.saveRecord({ id, name: pm.name, updatedAt: Date.now(), model: JSON.parse(JSON.stringify(pm)), bytes: D.exportBytes(db) });
      localStorage.setItem('vyl.last', id);
      await persist();
      toast('Datenbank angelegt. Der Editor wird geöffnet …', 'success', 2500);
      setTimeout(() => { location.href = '../index.html'; }, 500);
    }
  } catch (err) { toast(err.message || String(err), 'error', 6000); }
}

/* =====================================================================
   Projekte
   ===================================================================== */

function renderProjectName() {
  const el = $('#pjName'); if (el) el.textContent = S.P.name;
  document.title = `${S.P.name} – ${VYL.appName} Workflow`;
}

async function openProject(p, pristine = false) {
  await persist();
  S.pristineSig = pristine ? sig(p) : null;   // unverändertes Beispiel wird erst bei einer Änderung gespeichert
  S.P = p; S.sel = null; S.lsel = null; S.dbName = null; S.fdL = []; S.fdR = [];
  renderProjectName();
  const st = p.stage || 'task';
  await goStage(p.logical || st !== 'physical' ? st : 'task', { force: true });
  if (S.stage === 'concept') S.cd?.fit(false);
  if (S.stage === 'logical') S.ld?.fit(false);
}

async function newProject(sample = false) {
  await persist();
  const p = sample ? W.sampleProject() : W.newProject('Neues Projekt');
  if (!sample) await W.saveProject(p);
  await openProject(p, sample);
}

async function projectsDialog() {
  if (isFixed()) { toast('In dieser Lektion arbeitest du nur in der vorgegebenen Datei.', 'info'); return; }
  await persist();
  const list = (await W.listProjects()).sort((a, b) => b.updatedAt - a.updatedAt);
  const stageLbl = { task: 'Aufgabe', concept: 'Konzeptionell', logical: 'Logisch', physical: 'Physisch' };
  const body = `<div class="pj-list">${list.map((p) => `<div class="pj${p.id === S.P.id ? ' cur' : ''}" data-id="${p.id}">${thumbHTML(p.thumb, 'bx-folder', esc)}
    <span><b>${esc(p.name)}</b><small>${stageLbl[p.stage] || ''} · ${p.concept.entities.length} Entitäten${p.logical ? ` · ${p.logical.tables.length} Tabellen` : ''} · ${new Date(p.updatedAt).toLocaleString('de-CH')}</small></span>
    <button class="icon-btn small" data-a="open" title="Öffnen"><i class="bx bx-folder-open"></i></button>
    <button class="icon-btn small" data-a="thumb" title="Vorschaubild wählen (Rechtsklick: entfernen)"><i class="bx bx-image-alt"></i></button>
    <button class="icon-btn small" data-a="export" title="Als .${esc(WFEXT)}-Datei sichern"><i class="bx bx-download"></i></button>
    <button class="icon-btn small danger" data-a="del" title="Löschen"><i class="bx bx-trash"></i></button></div>`).join('')}</div>
    <p class="muted small" style="margin-bottom:0"><i class="bx bx-info-circle"></i> Projekte liegen ausschliesslich in diesem Browser. Zum Sichern oder Weitergeben: als Datei speichern.</p>`;
  await modal({
    title: 'Projekte', icon: 'bx-folder', body, wide: true,
    actions: [{ label: 'Vorlagen', icon: 'bx-layout', run: () => { setTimeout(templatePicker, 250); } }, { label: 'Importieren', icon: 'bx-import', run: () => { $('#fileInput').click(); return false; } }, { label: 'Beispiel „Schulbibliothek“', icon: 'bx-book-open', run: async () => { await newProject(true); } }, { label: 'Neues Projekt', icon: 'bx-plus', primary: true, run: async () => { await newProject(false); } }],
    onMount: (box, close) => {
      box.addEventListener('click', async (e) => {
        const row = e.target.closest('.pj'); if (!row) return;
        const p = list.find((x) => x.id === row.dataset.id), a = e.target.closest('[data-a]')?.dataset.a || 'open';
        if (a === 'open') { close(null); if (p.id !== S.P.id) await openProject(p); }
        else if (a === 'export') { try { download(`${slug(p.name)}.${WFEXT}`, [await W.exportWorkflow(p, VYL.appName)]); } catch (err) { toast(err.message, 'error'); } }
        else if (a === 'thumb') {
          try {
            const useCur = p.id === S.P.id;
            if (p.thumb && !(await confirmBox('Vorschaubild', 'Es gibt schon ein Vorschaubild. Durch ein neues Bild ersetzen? (Zum Entfernen „Entfernen“ wählen.)', 'Neues Bild wählen', false))) { p.thumb = null; if (useCur) S.P.thumb = null; await W.saveProject(p); row.querySelector('.thumb').outerHTML = thumbHTML(null, 'bx-folder', esc); return; }
            const t = await pickThumb(); if (!t) return;
            p.thumb = t; if (useCur) S.P.thumb = t; await W.saveProject(p);
            row.querySelector('.thumb').outerHTML = thumbHTML(t, 'bx-folder', esc);
          } catch (err) { toast(err.message, 'error'); }
        }
        else if (a === 'del') {
          if (!(await confirmBox('Projekt löschen', `„${esc(p.name)}“ unwiderruflich löschen?`, 'Löschen', true))) return;
          await W.deleteProject(p.id); row.remove();
          if (p.id === S.P.id) { close(null); const rest = (await W.listProjects())[0]; rest ? await openProject(rest) : await newProject(); }
        }
      });
    },
  });
}

async function importBytes(u8, fileName = '', opts = {}) {
  if (!opts.internal && (!allows('import') || isFixed())) { toast(isFixed() ? 'In dieser Lektion arbeitest du nur in der vorgegebenen Datei.' : 'Der Import ist in dieser Lektion gesperrt.', 'warn'); return; }
  try {
    let p, thumb = null;
    if (new TextDecoder().decode(u8.subarray(0, 9)) === 'VYLARISDB') {
      p = W.projectFromDatabase(await D.parseVylaris(u8)); // Datenbank-Datei: Schema als logisches Modell übernehmen
      thumb = (await D.parseVylaris(u8)).thumb || null;
      toast('Das Schema der Datenbank wurde als logisches Modell übernommen. Das konzeptionelle Modell wurde daraus abgeleitet.', 'info', 6000);
    } else ({ project: p, thumb } = await W.parseWorkflow(u8));
    p.id = W.uid(); if (!p.cand) p.cand = { entities: [], rels: [] }; if (!p.marks) p.marks = []; if (!p.fds) p.fds = []; if (!p.rulelog) p.rulelog = [];
    if (fileName && !/^Aus Datenbank/.test(p.name) && !p.name.endsWith('(Import)')) p.name = p.name + ' (Import)';
    if (thumb) p.thumb = thumb;
    await W.saveProject(p); await openProject(p);
    toast('Projekt importiert.', 'success', 5000);
  } catch (e) { toast(e.message || 'Import fehlgeschlagen.', 'error'); }
}
const importProject = async (file) => importBytes(new Uint8Array(await file.arrayBuffer()), file.name);

/** Vorlagen: mitgeliefertes Beispiel und Vorlagen aus der Verwaltung. */
async function templatePicker() {
  if (!allows('templates') || isFixed()) { toast('Vorlagen sind in dieser Lektion gesperrt.', 'warn'); return; }
  let list = [], err = null;
  try { list = await listTemplates('../', 'workflow'); } catch (e) { err = e.message; }
  const body = document.createElement('div');
  body.innerHTML = `${err ? `<p class="muted"><i class="bx bx-error"></i> ${esc(err)}</p>` : ''}${templateGridHTML(list, '../', esc, [{ key: 'sample', name: 'Schulbibliothek', description: 'Aufgabe mit Büchern, Autoren, Schülern und Ausleihen. Gut für den Einstieg.', icon: 'bx-book-open' }])}
    <p class="muted small" style="margin-bottom:0"><i class="bx bx-info-circle"></i> Weitere Vorlagen legt die Verwaltung im Admin-Bereich an. Beim Öffnen entsteht immer eine eigene Kopie.</p>`;
  let closeFn;
  body.addEventListener('click', async (e) => {
    const c = e.target.closest('.tpl-card'); if (!c) return;
    closeFn(null);
    try {
      if (c.dataset.builtin) { await newProject(true); return; }
      const t = list.find((x) => x.id === c.dataset.tpl);
      const u8 = await fetchTemplateBytes('../', t.id);
      let p, thumb = null;
      if (new TextDecoder().decode(u8.subarray(0, 9)) === 'VYLARISDB') { const pl = await D.parseVylaris(u8); p = W.projectFromDatabase(pl); thumb = pl.thumb || null; }
      else ({ project: p, thumb } = await W.parseWorkflow(u8));
      p.id = W.uid(); p.name = t.name || p.name; if (!p.cand) p.cand = { entities: [], rels: [] }; if (!p.marks) p.marks = []; if (!p.fds) p.fds = []; if (!p.rulelog) p.rulelog = [];
      p.thumb = thumb || p.thumb || null;
      await persist(); await W.saveProject(p); await openProject(p);
      toast(`Vorlage „${p.name}“ geöffnet. Du arbeitest an einer eigenen Kopie.`, 'success', 4000);
    } catch (err2) { toast(err2.message || 'Die Vorlage konnte nicht geöffnet werden.', 'error', 5000); }
  });
  await modal({ title: 'Vorlagen', icon: 'bx-layout', body, wide: true, onMount: (box, close) => { closeFn = close; }, actions: [{ label: 'Schliessen', value: null }] });
}

/* =====================================================================
   Start
   ===================================================================== */

async function boot() {
  let fresh = false;
  try {
    S.SQL = await window.initSqlJs({ locateFile: (f) => `../assets/vendor/sqljs/${f}` });
    const all = await W.listProjects();
    const last = localStorage.getItem('vylwf.last');
    S.P = all.find((p) => p.id === last) || all.sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
    if (!S.P) { S.P = W.sampleProject(); fresh = true; S.pristineSig = sig(S.P); }
  } catch (e) {
    $('#boot').innerHTML = `<div class="boot-card err"><i class="bx bx-error-circle"></i><p>${esc(e.message || e)}</p></div>`;
    return;
  }
  bindTaskSide();
  renderProjectName();
  $('#pjName').closest('button').onclick = projectsDialog;
  $('#stages').addEventListener('click', (e) => { const b = e.target.closest('button[data-stage]'); if (b) goStage(b.dataset.stage); });
  mountExplain({ entries: WF_HELP, toggle: $('#btnExplain'), ctx: { model: () => null } });
  $('#btnTheme').onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next; try { localStorage.setItem('vyl.theme', next); } catch (_) { /* ok */ }
    $('#btnTheme i').className = 'bx ' + (next === 'dark' ? 'bx-sun' : 'bx-moon');
  };
  $('#btnTheme i').className = 'bx ' + (document.documentElement.dataset.theme === 'dark' ? 'bx-sun' : 'bx-moon');
  $('#btnTplWf').onclick = templatePicker;
  $('#btnWfExport').onclick = async () => {
    try { await persist(); download(`${slug(S.P.name)}.${WFEXT}`, [await W.exportWorkflow(S.P, VYL.appName)]); toast(`Als ${slug(S.P.name)}.${WFEXT} gesichert.`, 'success'); } catch (e) { toast(e.message, 'error'); }
  };
  $('#btnRename').onclick = async () => {
    const v = await modal({ title: 'Projekt umbenennen', icon: 'bx-edit-alt', body: `<label class="fld"><span>Name</span><input id="rn" value="${esc(S.P.name)}"></label>`, actions: [{ label: 'Abbrechen', value: null }, { label: 'Speichern', primary: true, run: (b) => b.querySelector('#rn').value.trim() || false }] });
    if (v) { S.P.name = v; S.dbName = null; renderProjectName(); touch(); }
  };
  $('#fileInput').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { $('#overlay .backdrop')?.remove(); importProject(f); } };
  window.addEventListener('beforeunload', () => { if (S.saveTimer) persist(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
  $('#boot').remove();
  $('#app').hidden = false;
  animate($('#app'), { opacity: [0, 1] }, { duration: 0.4 });
  await openProject(S.P, fresh);
  movePill(false);
  window.__wf = { S, W };
  await initLesson({
    kind: 'wf',
    open: (bytes) => importBytes(bytes, '', { internal: true }),
    exportBytes: async () => { await persist(); return W.exportWorkflow(S.P, VYL.appName); },
    current: () => S.P.id,
    openById: async (id) => { const p = await W.getProject(id); if (!p) return false; await openProject(p); return true; },
    create: async (name) => { const p = W.newProject(name); await W.saveProject(p); await openProject(p); return p.id; },
    project: () => S.P,
    stage: () => S.stage,
    goto: (st) => goStage(st, { force: true }),
    prepare: async () => { const t = prepareText(S.P); if (t) { await persist(); await goStage(S.stage, { force: true }); } },
    toast,
  });
}
boot();
