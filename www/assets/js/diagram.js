// diagram.js – visueller ER-Editor mit Martin-Notation (Krähenfuss), Pan/Zoom, Drag & Drop.
import { GEO, tableH, tableById } from './db.js';

const { animate } = window.Motion;
const STUB = 38;
const EASE = [0.22, 1, 0.36, 1];

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- Martin-Notation: Symbole am Linienende ---------- */
// Ursprung = Tabellenkante, d = Richtung weg von der Tabelle (+1 rechts, -1 links)
export function endSymbols(kind, d = 1) {
  const x = (v) => v * d;
  const bar = (p) => `<path d="M${x(p)} -7V7"/>`;
  const foot = `<path d="M0 -8L${x(14)} 0L0 8"/>`;
  const circ = (p) => `<circle class="dg-circ" cx="${x(p)}" cy="0" r="4.6"/>`;
  switch (kind) {
    case 'one': return bar(10) + bar(16);
    case 'zeroOne': return bar(10) + circ(20.5);
    case 'oneMany': return foot + bar(19);
    case 'zeroMany': return foot + circ(23.5);
    default: return '';
  }
}

/** Kleines Vorschau-Glyph (für Legende und Auswahl) */
export function endGlyph(kind, w = 70) {
  return `<svg class="dg-glyph" viewBox="0 0 ${w} 24" width="${w}" height="24" aria-hidden="true">
    <g transform="translate(7 12)"><path class="edge" d="M0 -10V10"/><path class="ln" d="M0 0H${w - 8}"/>${endSymbols(kind, 1)}</g></svg>`;
}

/* ---------- Geometrie ---------- */

function relGeom(model, r) {
  const ct = tableById(model, r.child.t);
  const pt = tableById(model, r.parent.t);
  if (!ct || !pt) return null;
  const ci = ct.cols.findIndex((c) => c.id === r.child.c);
  const pi = pt.cols.findIndex((c) => c.id === r.parent.c);
  if (ci < 0 || pi < 0) return null;
  let sp = 1, sc = 1;
  if (ct !== pt) {
    if (pt.x + GEO.W + STUB * 1.2 <= ct.x) { sp = 1; sc = -1; }
    else if (ct.x + GEO.W + STUB * 1.2 <= pt.x) { sp = -1; sc = 1; }
    else {
      // horizontal überlappend: beide Anschlüsse auf der Seite, die näher am gemeinsamen Zentrum liegt
      const mid = (Math.min(pt.x, ct.x) + Math.max(pt.x, ct.x) + GEO.W) / 2;
      const right = mid >= (pt.x + ct.x + GEO.W) / 2 ? 1 : -1;
      sp = sc = right;
    }
  }
  const ay = pt.y + GEO.HEAD + pi * GEO.ROW + GEO.ROW / 2;
  const by = ct.y + GEO.HEAD + ci * GEO.ROW + GEO.ROW / 2;
  const a = { x: sp > 0 ? pt.x + GEO.W : pt.x, y: ay };
  const b = { x: sc > 0 ? ct.x + GEO.W : ct.x, y: by };
  const a1 = a.x + sp * STUB, b1 = b.x + sc * STUB;
  let d;
  if (sp !== sc) {
    const dx = Math.max(40, Math.abs(b1 - a1) * 0.5);
    d = `M${a.x} ${a.y}H${a1}C${a1 + sp * dx} ${a.y} ${b1 + sc * dx} ${b.y} ${b1} ${b.y}H${b.x}`;
  } else {
    const out = sp > 0 ? Math.max(a1, b1) + 46 : Math.min(a1, b1) - 46;
    const wob = Math.abs(ay - by) < 1 ? 26 : 0;
    d = `M${a.x} ${a.y}H${a1}C${out} ${a.y - wob} ${out} ${b.y + wob} ${b1} ${b.y}H${b.x}`;
  }
  return { a, b, sp, sc, d };
}

/* ---------- Diagramm ---------- */

export function createDiagram(host, api) {
  host.innerHTML = `
    <div class="dg-viewport" tabindex="-1">
      <div class="dg-world">
        <svg class="dg-links" width="1" height="1"><g class="dg-rels"></g><g class="dg-temp"></g></svg>
        <div class="dg-cards"></div>
      </div>
      <div class="dg-empty" hidden>
        <i class="bx bx-table"></i>
        <h3>Noch keine Tabellen</h3>
        <p>Lege deine erste Tabelle an, um loszulegen.</p>
        <button class="btn primary" data-act="add-table"><i class="bx bx-plus"></i>Tabelle erstellen</button>
      </div>
    </div>`;
  const vp = host.querySelector('.dg-viewport');
  const world = host.querySelector('.dg-world');
  const cardsEl = host.querySelector('.dg-cards');
  const relsG = host.querySelector('.dg-rels');
  const tempG = host.querySelector('.dg-temp');
  const emptyEl = host.querySelector('.dg-empty');

  const els = new Map();
  let sel = null;
  let hoverRel = null;
  let view = { x: 80, y: 80, z: 1 };
  let tween = null;

  const model = () => api.model();

  /* ----- View ----- */
  function applyView() {
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
    vp.style.setProperty('--gx', view.x + 'px');
    vp.style.setProperty('--gy', view.y + 'px');
    vp.style.setProperty('--gs', 24 * view.z + 'px');
    api.onViewChange?.(view);
  }
  function setView(v, { silent } = {}) {
    view = { x: v.x, y: v.y, z: v.z };
    applyView();
  }
  function tweenView(target, dur = 0.5) {
    tween?.stop();
    const from = { ...view };
    tween = animate(0, 1, {
      duration: dur, ease: EASE,
      onUpdate: (p) => {
        view = { x: from.x + (target.x - from.x) * p, y: from.y + (target.y - from.y) * p, z: from.z + (target.z - from.z) * p };
        applyView();
      },
    });
  }
  const size = () => vp.getBoundingClientRect();

  function zoomAt(cx, cy, factor, animated = false) {
    const z = Math.min(2.5, Math.max(0.25, view.z * factor));
    const k = z / view.z;
    const t = { x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k, z };
    animated ? tweenView(t, 0.25) : setView(t);
  }

  function bounds() {
    const ts = model().tables;
    if (!ts.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const t of ts) { x1 = Math.min(x1, t.x); y1 = Math.min(y1, t.y); x2 = Math.max(x2, t.x + GEO.W); y2 = Math.max(y2, t.y + tableH(t)); }
    return { x1, y1, x2, y2, w: x2 - x1, h: y2 - y1 };
  }

  /* ----- Karten ----- */
  function cardHTML(t) {
    const m = model();
    const fk = new Set(m.rels.filter((r) => r.child.t === t.id).map((r) => r.child.c));
    const count = api.counts?.()[t.id];
    const rows = t.cols.map((c) => `
      <div class="dg-row${c.pk ? ' is-pk' : ''}${fk.has(c.id) ? ' is-fk' : ''}" data-col="${c.id}">
        <span class="dg-ico">${c.pk ? '<i class="bx bxs-key"></i>' : fk.has(c.id) ? '<i class="bx bx-link-alt"></i>' : ''}</span>
        <span class="dg-cname${c.nn || c.pk ? ' req' : ''}">${esc(c.name)}</span>
        <span class="dg-ctype">${esc(c.type)}</span>
        <i class="dg-hdl l" data-side="-1" title="Beziehung ziehen"></i><i class="dg-hdl r" data-side="1" title="Beziehung ziehen"></i>
      </div>`).join('');
    return `<div class="dg-in" style="--c:${t.color}">
      <div class="dg-head"><i class="bx bx-table"></i><span class="dg-tname">${esc(t.name)}</span>${count !== undefined ? `<span class="dg-count" title="Datensätze">${count}</span>` : ''}</div>
      <div class="dg-rows">${rows}</div>
      <button class="dg-add" data-act="add-col"><i class="bx bx-plus"></i>Spalte</button>
    </div>`;
  }

  function place(el, t) { el.style.transform = `translate(${t.x}px, ${t.y}px)`; }

  function render({ animateIn = false } = {}) {
    const m = model();
    const live = new Set(m.tables.map((t) => t.id));
    for (const [id, el] of els) {
      if (!live.has(id)) {
        els.delete(id);
        const inner = el.firstElementChild;
        animate(inner, { opacity: 0, scale: 0.9 }, { duration: 0.18 }).then(() => el.remove());
      }
    }
    const fresh = [];
    m.tables.forEach((t) => {
      let el = els.get(t.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'dg-card';
        el.dataset.id = t.id;
        cardsEl.appendChild(el);
        els.set(t.id, el);
        fresh.push(el);
      }
      el.innerHTML = cardHTML(t);
      el.style.width = GEO.W + 'px';
      place(el, t);
      el.classList.toggle('selected', sel?.type === 'table' && sel.id === t.id);
    });
    if (fresh.length) {
      const ins = fresh.map((e) => e.firstElementChild);
      if (animateIn) {
        ins.forEach((el, i) => animate(el, { opacity: [0, 1], y: [24, 0], scale: [0.94, 1] }, { duration: 0.55, delay: 0.04 * i, ease: EASE }));
      } else {
        ins.forEach((el) => animate(el, { opacity: [0, 1], scale: [0.85, 1] }, { duration: 0.35, ease: EASE }));
      }
    }
    emptyEl.hidden = m.tables.length > 0;
    renderLinks();
  }

  function renderLinks() {
    const m = model();
    let html = '';
    for (const r of m.rels) {
      const g = relGeom(m, r);
      if (!g) continue;
      const on = sel?.type === 'rel' && sel.id === r.id;
      html += `<g class="dg-rel${on ? ' selected' : ''}${hoverRel === r.id ? ' hover' : ''}" data-id="${r.id}">
        <path class="hit" d="${g.d}"/><path class="ln" d="${g.d}"/>
        <g class="sym" transform="translate(${g.a.x} ${g.a.y})">${endSymbols(r.pEnd, g.sp)}</g>
        <g class="sym" transform="translate(${g.b.x} ${g.b.y})">${endSymbols(r.cEnd, g.sc)}</g></g>`;
    }
    relsG.innerHTML = html;
  }

  /* ----- Auswahl ----- */
  function setSelection(s, { silent = false } = {}) {
    sel = s;
    for (const [id, el] of els) el.classList.toggle('selected', s?.type === 'table' && s.id === id);
    renderLinks();
    if (!silent) api.onSelect?.(s);
  }

  /* ----- Interaktion ----- */
  const toWorld = (e) => {
    const r = size();
    return { x: (e.clientX - r.left - view.x) / view.z, y: (e.clientY - r.top - view.y) / view.z };
  };
  let drag = null;

  vp.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    tween?.stop();
    const hdl = e.target.closest('.dg-hdl');
    const card = e.target.closest('.dg-card');
    const relHit = e.target.closest('.dg-rel');
    if (e.target.closest('.dg-add') || e.target.closest('[data-act]')) return;

    if (hdl && card) {
      const row = hdl.closest('.dg-row');
      const t = tableById(model(), card.dataset.id);
      const ci = t.cols.findIndex((c) => c.id === row.dataset.col);
      const side = Number(hdl.dataset.side);
      drag = { kind: 'connect', t: t.id, c: row.dataset.col, side, ax: side > 0 ? t.x + GEO.W : t.x, ay: t.y + GEO.HEAD + ci * GEO.ROW + GEO.ROW / 2 };
      host.classList.add('connecting');
      vp.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (card) {
      const t = tableById(model(), card.dataset.id);
      const w = toWorld(e);
      drag = { kind: 'card', id: t.id, ox: w.x - t.x, oy: w.y - t.y, sx: e.clientX, sy: e.clientY, moved: false, el: card };
      vp.setPointerCapture(e.pointerId);
      return;
    }
    if (relHit) {
      drag = { kind: 'rel', id: relHit.dataset.id };
      return;
    }
    drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
    vp.setPointerCapture(e.pointerId);
    vp.classList.add('panning');
  });

  vp.addEventListener('pointermove', (e) => {
    if (!drag) {
      const r = e.target.closest?.('.dg-rel');
      const id = r ? r.dataset.id : null;
      if (id !== hoverRel) { hoverRel = id; renderLinks(); }
      return;
    }
    if (drag.kind === 'pan') {
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      setView({ x: drag.vx + dx, y: drag.vy + dy, z: view.z });
    } else if (drag.kind === 'card') {
      if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 4) return;
      if (!drag.moved) { drag.moved = true; drag.el.classList.add('dragging'); }
      const t = tableById(model(), drag.id);
      const w = toWorld(e);
      t.x = Math.round((w.x - drag.ox) / 10) * 10;
      t.y = Math.round((w.y - drag.oy) / 10) * 10;
      place(drag.el, t);
      renderLinks();
    } else if (drag.kind === 'connect') {
      const w = toWorld(e);
      const dx = Math.max(50, Math.abs(w.x - drag.ax) * 0.5) * drag.side;
      tempG.innerHTML = `<path class="tmp" d="M${drag.ax} ${drag.ay}C${drag.ax + dx} ${drag.ay} ${w.x - Math.sign(dx) * 40} ${w.y} ${w.x} ${w.y}"/><circle class="tmpdot" cx="${w.x}" cy="${w.y}" r="5"/>`;
      host.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target'));
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const tgt = under?.closest('.dg-row') || under?.closest('.dg-head');
      if (tgt && !(tgt.closest('.dg-card').dataset.id === drag.t && tgt.dataset.col === drag.c)) tgt.classList.add('drop-target');
    }
  });

  const finish = (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    vp.classList.remove('panning');
    host.classList.remove('connecting');
    try { vp.releasePointerCapture(e.pointerId); } catch (_) { /* ok */ }
    if (d.kind === 'pan') {
      if (!d.moved) setSelection(null);
    } else if (d.kind === 'card') {
      d.el.classList.remove('dragging');
      if (d.moved) api.onMoveEnd?.();
      else setSelection({ type: 'table', id: d.id });
    } else if (d.kind === 'rel') {
      setSelection({ type: 'rel', id: d.id });
    } else if (d.kind === 'connect') {
      tempG.innerHTML = '';
      host.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target'));
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const rowEl = under?.closest('.dg-row');
      const cardEl = under?.closest('.dg-card');
      if (cardEl) {
        const to = { t: cardEl.dataset.id, c: rowEl ? rowEl.dataset.col : null };
        if (!(to.t === d.t && to.c === d.c)) api.onConnect?.({ t: d.t, c: d.c }, to);
      }
    }
  };
  vp.addEventListener('pointerup', finish);
  vp.addEventListener('pointercancel', finish);

  vp.addEventListener('dblclick', (e) => {
    const head = e.target.closest('.dg-head');
    if (head) api.onRename?.(head.closest('.dg-card').dataset.id);
  });

  vp.addEventListener('click', (e) => {
    const add = e.target.closest('[data-act]');
    if (!add) return;
    if (add.dataset.act === 'add-col') api.onAddColumn?.(add.closest('.dg-card').dataset.id);
    if (add.dataset.act === 'add-table') api.onAddTable?.();
  });

  vp.addEventListener('wheel', (e) => {
    e.preventDefault();
    tween?.stop();
    const r = size();
    if (e.shiftKey) { setView({ x: view.x - e.deltaY, y: view.y, z: view.z }); return; }
    const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0012));
    zoomAt(e.clientX - r.left, e.clientY - r.top, f);
  }, { passive: false });

  /* ----- Öffentliche Methoden ----- */
  function fit(animated = true) {
    const b = bounds();
    const r = size();
    if (!b || !r.width) { setView({ x: 80, y: 80, z: 1 }); return; }
    const pad = 48;
    const z = Math.min(1.15, Math.max(0.25, Math.min((r.width - pad * 2) / b.w, (r.height - pad * 2 - 40) / b.h)));
    const t = { x: (r.width - b.w * z) / 2 - b.x1 * z, y: (r.height - b.h * z) / 2 - b.y1 * z - 10, z };
    animated ? tweenView(t, 0.6) : setView(t);
  }

  function centerOn(id) {
    const t = tableById(model(), id);
    if (!t) return;
    const r = size();
    const z = Math.max(view.z, 0.8);
    tweenView({ x: r.width / 2 - (t.x + GEO.W / 2) * z, y: r.height / 2 - (t.y + tableH(t) / 2) * z, z }, 0.5);
  }

  function zoomBy(f) {
    const r = size();
    zoomAt(r.width / 2, r.height / 2, f, true);
  }

  function animateLayout(pos, done) {
    const m = model();
    const from = new Map(m.tables.map((t) => [t.id, { x: t.x, y: t.y }]));
    animate(0, 1, {
      duration: 0.7, ease: EASE,
      onUpdate: (p) => {
        for (const t of m.tables) {
          const a = from.get(t.id), b = pos.get(t.id);
          if (!b) continue;
          t.x = a.x + (b.x - a.x) * p; t.y = a.y + (b.y - a.y) * p;
          const el = els.get(t.id);
          if (el) place(el, t);
        }
        renderLinks();
      },
    }).then(() => {
      for (const t of m.tables) { const b = pos.get(t.id); if (b) { t.x = Math.round(b.x); t.y = Math.round(b.y); } }
      renderLinks();
      done?.();
    });
  }

  function pulseRel(id) {
    const p = relsG.querySelector(`.dg-rel[data-id="${id}"] .ln`);
    if (!p) return;
    const len = p.getTotalLength();
    p.style.strokeDasharray = len;
    animate(p, { strokeDashoffset: [len, 0] }, { duration: 0.8, ease: EASE }).then(() => {
      p.style.strokeDasharray = ''; p.style.strokeDashoffset = '';
    });
  }

  function pulseTable(id) {
    const el = els.get(id);
    if (el) animate(el.firstElementChild, { scale: [1, 1.04, 1] }, { duration: 0.4 });
  }

  /** Reines SVG des Diagramms (für Export als Bild). */
  function toSVG() {
    const m = model();
    const b = bounds();
    if (!b) return null;
    const pad = 48;
    const W = b.w + pad * 2, H = b.h + pad * 2;
    const ln = '#475069';
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${b.x1 - pad} ${b.y1 - pad} ${W} ${H}" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif">
<rect x="${b.x1 - pad}" y="${b.y1 - pad}" width="${W}" height="${H}" fill="#f7f8fc"/>`;
    for (const r of m.rels) {
      const g = relGeom(m, r);
      if (!g) continue;
      const sym = (kind, d) => endSymbols(kind, d).replace(/class="dg-circ"/g, 'fill="#f7f8fc"');
      s += `<g fill="none" stroke="${ln}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${g.d}"/>
<g transform="translate(${g.a.x} ${g.a.y})">${sym(r.pEnd, g.sp)}</g><g transform="translate(${g.b.x} ${g.b.y})">${sym(r.cEnd, g.sc)}</g></g>`;
    }
    for (const t of m.tables) {
      const h = tableH(t);
      const fk = new Set(m.rels.filter((r) => r.child.t === t.id).map((r) => r.child.c));
      s += `<g transform="translate(${t.x} ${t.y})"><rect width="${GEO.W}" height="${h - GEO.FOOT + 8}" rx="12" fill="#fff" stroke="#d9dcea"/>
<path d="M0 ${GEO.HEAD}V12a12 12 0 0 1 12-12h${GEO.W - 24}a12 12 0 0 1 12 12V${GEO.HEAD}z" fill="${t.color}"/>
<text x="16" y="${GEO.HEAD / 2 + 5}" font-size="15" font-weight="700" fill="#fff">${esc(t.name)}</text>`;
      t.cols.forEach((c, i) => {
        const y = GEO.HEAD + i * GEO.ROW + GEO.ROW / 2 + 4.5;
        const tag = c.pk ? 'PK' : fk.has(c.id) ? 'FK' : '';
        s += `<text x="14" y="${y}" font-size="10" font-weight="700" fill="${c.pk ? '#d99000' : '#6b7390'}">${tag}</text>
<text x="38" y="${y}" font-size="13" font-weight="${c.pk || c.nn ? 600 : 400}" fill="#1c2033">${esc(c.name)}</text>
<text x="${GEO.W - 14}" y="${y}" font-size="11" text-anchor="end" fill="#6b7390">${esc(c.type)}</text>`;
      });
      s += '</g>';
    }
    return { svg: s + '</svg>', width: W, height: H };
  }

  return {
    render, renderLinks, setSelection, getSelection: () => sel, setView, getView: () => ({ ...view }),
    fit, centerOn, zoomBy, animateLayout, pulseRel, pulseTable, toSVG,
    resize: () => {},
  };
}
