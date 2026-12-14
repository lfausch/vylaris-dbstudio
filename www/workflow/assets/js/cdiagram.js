// cdiagram.js – Diagramm für das konzeptionelle Datenmodell (Entitäten, Beziehungen in Martin-Notation).
import { endSymbols, esc } from '../../../assets/js/diagram.js';
import { entityH, ENT_W } from './core.js';

const { animate } = window.Motion;
const EASE = [0.22, 1, 0.36, 1];

function edgePoint(e, tx, ty) {
  const h = entityH(e), cx = e.x + ENT_W / 2, cy = e.y + h / 2;
  const dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const k = Math.min((ENT_W / 2) / Math.abs(dx || 1e-9), (h / 2) / Math.abs(dy || 1e-9));
  return { x: cx + dx * k, y: cy + dy * k };
}

export function createConcept(host, api) {
  host.innerHTML = `
    <div class="dg-viewport" tabindex="-1">
      <div class="dg-world">
        <svg class="dg-links" width="1" height="1"><g class="cg-gen"></g><g class="dg-rels"></g><g class="dg-temp"></g></svg>
        <div class="dg-cards"></div>
      </div>
      <div class="dg-empty" hidden>
        <i class="bx bx-shape-square"></i>
        <h3>Noch keine Entitäten</h3>
        <p>Übernimm Vorschläge aus der Aufgabenbeschreibung oder lege Entitäten von Hand an.</p>
        <button class="btn primary" data-act="add-entity"><i class="bx bx-plus"></i>Entität anlegen</button>
      </div>
    </div>`;
  const vp = host.querySelector('.dg-viewport'), world = host.querySelector('.dg-world');
  const cardsEl = host.querySelector('.dg-cards'), relsG = host.querySelector('.dg-rels'), genG = host.querySelector('.cg-gen');
  const tempG = host.querySelector('.dg-temp'), emptyEl = host.querySelector('.dg-empty');
  const els = new Map();
  let sel = null, view = { x: 60, y: 60, z: 1 };
  const C = () => api.concept();

  function applyView() {
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
    vp.style.setProperty('--gx', view.x + 'px'); vp.style.setProperty('--gy', view.y + 'px'); vp.style.setProperty('--gs', 24 * view.z + 'px');
  }
  const setView = (v) => { view = { ...v }; applyView(); };

  function cardHTML(e) {
    const rows = e.attrs.map((a) => `<div class="cg-row${a.key ? ' is-key' : ''}">
        <span class="dg-ico">${a.key ? '<i class="bx bxs-key"></i>' : a.multi ? '<i class="bx bx-layer"></i>' : ''}</span>
        <span class="cg-an${a.req ? ' req' : ''}">${esc(a.name)}</span>
        <span class="cg-tag">${a.multi ? 'mehrwertig' : a.uniq ? 'eindeutig' : ''}</span></div>`).join('') || '<div class="cg-row cg-none">keine Attribute</div>';
    const sup = e.superId ? C().entities.find((x) => x.id === e.superId) : null;
    return `<div class="dg-in cg-in${e.weakOf ? ' weak' : ''}" style="--c:${e.color}">
      <div class="dg-head"><i class="bx ${e.weakOf ? 'bx-link-external' : e.superId ? 'bx-subdirectory-right' : 'bx-shape-square'}"></i>
        <span class="dg-tname">${esc(e.name || 'Entität')}</span>${sup ? `<span class="dg-count">von ${esc(sup.name)}</span>` : ''}</div>
      <div class="cg-rows">${rows}</div>
      <i class="cg-handle" title="Beziehung ziehen"><i class="bx bx-link"></i></i>
    </div>`;
  }

  function render({ animateIn = false } = {}) {
    const c = C();
    const live = new Set(c.entities.map((e) => e.id));
    for (const [id, el] of els) if (!live.has(id)) { els.delete(id); animate(el.firstElementChild, { opacity: 0, scale: 0.9 }, { duration: 0.18 }).then(() => el.remove()); }
    const fresh = [];
    c.entities.forEach((e) => {
      let el = els.get(e.id);
      if (!el) { el = document.createElement('div'); el.className = 'dg-card'; el.dataset.id = e.id; cardsEl.appendChild(el); els.set(e.id, el); fresh.push(el); }
      el.innerHTML = cardHTML(e);
      el.style.width = ENT_W + 'px';
      el.style.transform = `translate(${e.x}px, ${e.y}px)`;
      el.classList.toggle('selected', sel?.type === 'entity' && sel.id === e.id);
    });
    fresh.forEach((el, i) => animate(el.firstElementChild, { opacity: [0, 1], y: animateIn ? [24, 0] : [0, 0], scale: [0.9, 1] }, { duration: 0.5, delay: animateIn ? 0.05 * i : 0, ease: EASE }));
    emptyEl.hidden = c.entities.length > 0;
    renderLinks();
  }

  function renderLinks() {
    const c = C();
    const byId = new Map(c.entities.map((e) => [e.id, e]));
    const pairCount = new Map();
    let html = '';
    for (const r of c.rels) {
      const A = byId.get(r.a), B = byId.get(r.b);
      if (!A || !B) continue;
      const on = sel?.type === 'rel' && sel.id === r.id;
      let d, a, b, ra, rb, lx, ly, da = 1, db = 1;
      if (A === B) {
        const h = entityH(A);
        a = { x: A.x + ENT_W, y: A.y + 34 }; b = { x: A.x + ENT_W, y: A.y + h - 22 };
        d = `M${a.x} ${a.y}C${a.x + 110} ${a.y} ${a.x + 110} ${b.y} ${b.x} ${b.y}`;
        ra = 0; rb = 0; lx = a.x + 84; ly = (a.y + b.y) / 2;
      } else {
        const key = [r.a, r.b].sort().join('|');
        const n = pairCount.get(key) || 0; pairCount.set(key, n + 1);
        const ca = { x: A.x + ENT_W / 2, y: A.y + entityH(A) / 2 }, cb = { x: B.x + ENT_W / 2, y: B.y + entityH(B) / 2 };
        const mx = (ca.x + cb.x) / 2, my = (ca.y + cb.y) / 2;
        const dx = cb.x - ca.x, dy = cb.y - ca.y, len = Math.hypot(dx, dy) || 1;
        const off = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 70 * (r.a < r.b ? 1 : -1);
        const cp = { x: mx - (dy / len) * off * 2, y: my + (dx / len) * off * 2 };
        a = edgePoint(A, cp.x, cp.y); b = edgePoint(B, cp.x, cp.y);
        d = `M${a.x} ${a.y}Q${cp.x} ${cp.y} ${b.x} ${b.y}`;
        ra = Math.atan2(cp.y - a.y, cp.x - a.x) * 180 / Math.PI; rb = Math.atan2(cp.y - b.y, cp.x - b.x) * 180 / Math.PI;
        lx = 0.25 * a.x + 0.5 * cp.x + 0.25 * b.x; ly = 0.25 * a.y + 0.5 * cp.y + 0.25 * b.y;
      }
      const label = r.name || '…';
      const w = Math.max(34, label.length * 7.2 + 18);
      html += `<g class="dg-rel${on ? ' selected' : ''}" data-id="${r.id}">
        <path class="hit" d="${d}"/><path class="ln" d="${d}"/>
        <g class="sym" transform="translate(${a.x} ${a.y}) rotate(${ra})">${endSymbols(r.endA, 1)}</g>
        <g class="sym" transform="translate(${b.x} ${b.y}) rotate(${rb})">${endSymbols(r.endB, 1)}</g>
        <g class="cg-lbl" transform="translate(${lx} ${ly})"><rect x="${-w / 2}" y="-12" width="${w}" height="24" rx="12"/><text text-anchor="middle" dy="4.5">${esc(label)}</text></g></g>`;
    }
    relsG.innerHTML = html;
    relsG.querySelectorAll('.hit, .cg-lbl').forEach((n) => { n.style.pointerEvents = n.classList.contains('hit') ? 'stroke' : 'all'; });
    // Spezialisierung / schwache Entität
    let g = '';
    for (const e of c.entities) {
      if (e.superId && byId.get(e.superId)) {
        const S = byId.get(e.superId);
        const sc = { x: S.x + ENT_W / 2, y: S.y + entityH(S) / 2 }, ec = { x: e.x + ENT_W / 2, y: e.y + entityH(e) / 2 };
        const a = edgePoint(S, ec.x, ec.y), b = edgePoint(e, sc.x, sc.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
        g += `<g class="cg-isa"><path class="ln" d="M${a.x} ${a.y}L${b.x} ${b.y}"/><path class="tri" transform="translate(${a.x} ${a.y}) rotate(${ang})" d="M0 0L16 -9V9Z"/></g>`;
      }
      if (e.weakOf && byId.get(e.weakOf)) {
        const O = byId.get(e.weakOf);
        const oc = { x: O.x + ENT_W / 2, y: O.y + entityH(O) / 2 }, ec = { x: e.x + ENT_W / 2, y: e.y + entityH(e) / 2 };
        const a = edgePoint(O, ec.x, ec.y), b = edgePoint(e, oc.x, oc.y);
        g += `<g class="cg-weak"><path class="ln" d="M${a.x} ${a.y}L${b.x} ${b.y}"/><g transform="translate(${(a.x + b.x) / 2} ${(a.y + b.y) / 2})"><rect x="-38" y="-11" width="76" height="22" rx="11"/><text text-anchor="middle" dy="4">abhängig</text></g></g>`;
      }
    }
    genG.innerHTML = g;
  }

  function setSelection(s, { silent = false } = {}) {
    sel = s;
    els.forEach((el, id) => el.classList.toggle('selected', s?.type === 'entity' && s.id === id));
    renderLinks();
    if (!silent) api.onSelect?.(s);
  }

  const toWorld = (ev) => { const r = vp.getBoundingClientRect(); return { x: (ev.clientX - r.left - view.x) / view.z, y: (ev.clientY - r.top - view.y) / view.z }; };

  vp.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const r = vp.getBoundingClientRect(), cx = ev.clientX - r.left, cy = ev.clientY - r.top;
    if (ev.ctrlKey || ev.metaKey || Math.abs(ev.deltaY) > 50) {
      const z = Math.min(2.2, Math.max(0.3, view.z * Math.exp(-ev.deltaY * 0.0015))), k = z / view.z;
      setView({ x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k, z });
    } else setView({ x: view.x - ev.deltaX, y: view.y - ev.deltaY, z: view.z });
  }, { passive: false });

  vp.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    const handle = ev.target.closest('.cg-handle'), head = ev.target.closest('.dg-head'), card = ev.target.closest('.dg-card');
    const relEl = ev.target.closest('.dg-rel');
    if (handle) {
      const from = C().entities.find((e) => e.id === handle.closest('.dg-card').dataset.id);
      const a = { x: from.x + ENT_W / 2, y: from.y + entityH(from) / 2 };
      vp.setPointerCapture(ev.pointerId);
      const mv = (e2) => { const p = toWorld(e2); tempG.innerHTML = `<path class="tmp" d="M${a.x} ${a.y}L${p.x} ${p.y}"/><circle class="tmpdot" cx="${p.x}" cy="${p.y}" r="4"/>`; };
      const up = (e2) => {
        vp.removeEventListener('pointermove', mv); vp.removeEventListener('pointerup', up);
        tempG.innerHTML = '';
        const t = document.elementFromPoint(e2.clientX, e2.clientY)?.closest('.dg-card');
        if (t) api.onConnect?.(from.id, t.dataset.id);
      };
      vp.addEventListener('pointermove', mv); vp.addEventListener('pointerup', up);
      return;
    }
    if (head && card) {
      const e = C().entities.find((x) => x.id === card.dataset.id);
      setSelection({ type: 'entity', id: e.id });
      const start = toWorld(ev), ox = e.x, oy = e.y;
      let moved = false;
      card.classList.add('dragging'); vp.setPointerCapture(ev.pointerId);
      const mv = (e2) => {
        const p = toWorld(e2);
        if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < 3) return;
        moved = true;
        e.x = Math.round((ox + p.x - start.x) / 10) * 10; e.y = Math.round((oy + p.y - start.y) / 10) * 10;
        card.style.transform = `translate(${e.x}px, ${e.y}px)`; renderLinks();
      };
      const up = () => { vp.removeEventListener('pointermove', mv); vp.removeEventListener('pointerup', up); card.classList.remove('dragging'); if (moved) api.onMoveEnd?.(); };
      vp.addEventListener('pointermove', mv); vp.addEventListener('pointerup', up);
      return;
    }
    if (relEl) { setSelection({ type: 'rel', id: relEl.dataset.id }); return; }
    if (card) { setSelection({ type: 'entity', id: card.dataset.id }); return; }
    if (ev.target.closest('[data-act]')) return;
    // Hintergrund: schieben
    setSelection(null);
    const sx = ev.clientX, sy = ev.clientY, v0 = { ...view };
    vp.classList.add('panning'); vp.setPointerCapture(ev.pointerId);
    const mv = (e2) => setView({ x: v0.x + e2.clientX - sx, y: v0.y + e2.clientY - sy, z: v0.z });
    const up = () => { vp.removeEventListener('pointermove', mv); vp.removeEventListener('pointerup', up); vp.classList.remove('panning'); };
    vp.addEventListener('pointermove', mv); vp.addEventListener('pointerup', up);
  });
  vp.addEventListener('dblclick', (ev) => { const card = ev.target.closest('.dg-card'); if (card) api.onEdit?.(card.dataset.id); });
  vp.addEventListener('click', (ev) => { if (ev.target.closest('[data-act="add-entity"]')) api.onAddEntity?.(); });

  function fit(animated = true) {
    const es = C().entities;
    if (!es.length) return;
    const x1 = Math.min(...es.map((e) => e.x)) - 150, y1 = Math.min(...es.map((e) => e.y)) - 60;
    const x2 = Math.max(...es.map((e) => e.x + ENT_W)) + 150, y2 = Math.max(...es.map((e) => e.y + entityH(e))) + 60;
    const r = vp.getBoundingClientRect();
    const z = Math.min(1.2, Math.max(0.3, Math.min(r.width / (x2 - x1), r.height / (y2 - y1))));
    const t = { x: (r.width - (x2 - x1) * z) / 2 - x1 * z, y: (r.height - (y2 - y1) * z) / 2 - y1 * z, z };
    if (!animated) return setView(t);
    const f = { ...view };
    animate(0, 1, { duration: 0.5, ease: EASE, onUpdate: (p) => setView({ x: f.x + (t.x - f.x) * p, y: f.y + (t.y - f.y) * p, z: f.z + (t.z - f.z) * p }) });
  }
  function animateLayout(pos) {
    const c = C(), from = new Map(c.entities.map((e) => [e.id, { x: e.x, y: e.y }]));
    animate(0, 1, { duration: 0.7, ease: EASE, onUpdate: (p) => {
      c.entities.forEach((e) => { const f = from.get(e.id), t = pos.get(e.id); if (!t) return; e.x = f.x + (t.x - f.x) * p; e.y = f.y + (t.y - f.y) * p; els.get(e.id).style.transform = `translate(${e.x}px, ${e.y}px)`; });
      renderLinks();
    } }).then(() => { c.entities.forEach((e) => { const t = pos.get(e.id); if (t) { e.x = t.x; e.y = t.y; } }); renderLinks(); api.onMoveEnd?.(); });
  }
  const zoomBy = (f) => { const r = vp.getBoundingClientRect(), cx = r.width / 2, cy = r.height / 2; const z = Math.min(2.2, Math.max(0.3, view.z * f)), k = z / view.z; setView({ x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k, z }); };

  return { render, renderLinks, setSelection, getSelection: () => sel, fit, animateLayout, zoomBy, setView, getView: () => ({ ...view }) };
}
