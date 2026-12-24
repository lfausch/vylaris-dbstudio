// lesson.js – Lektions-Modus für Editor und Workflow (nur auf der Lektions-Subdomain mit Lernenden-Kontext).
// Hinweis: Alle Sperren, die Prüfungsüberwachung und die Schritt-Prüfung laufen im Browser. Sie sind eine
// Unterrichtshilfe und kein technischer Schutz gegen Personen, die sich mit Entwicklerwerkzeugen auskennen.
import { evalStage, STAGE_ORDER, STAGE_LABEL } from './guide.js';

const el = document.getElementById('lessonData');
let DATA = null;
try { DATA = el ? JSON.parse(el.textContent) : null; } catch { DATA = null; }
const L = DATA ? DATA.lesson : null;
const G = DATA ? DATA.guide : null;
const html = document.documentElement;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignorieren */ } },
};

/* ---------- Abfragen für app.js / wf.js / tpl.js ---------- */
export const lessonOn = !!DATA;
export const allows = (k) => !(L && L.restrict && L.restrict[k]);
export const isFixed = () => !!(L && L.fixed);
export const lockText = () => !!(G && G.lockText);
export function prepareText(P) {
  if (L && L.wfText && !String(P.text || '').trim()) { P.text = L.wfText; return true; }
  return false;
}

function applyClasses() {
  if (!L) return;
  html.classList.add('lesson-mode');
  for (const k of ['editor', 'workflow', 'export', 'import', 'templates', 'sql', 'sqlhelp', 'noexplain']) html.classList.toggle('lr-no' + k.replace(/^no/, ''), !!L.restrict[k]);
  html.classList.toggle('lr-fixed', !!L.fixed);
  html.classList.toggle('lr-exam', !!(L.exam && L.exam.on));
  html.classList.toggle('lr-locktext', lockText());
  // Erklärungs-Modus: fest ein oder fest aus
  if (L.explain) ls.set('vylaris.explain', '1'); else if (L.restrict.noexplain) ls.set('vylaris.explain', '0');
}
applyClasses();

/* ---------- Kleine Oberflächenhelfer ---------- */
const M = window.Motion;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const anim = (t, kf, o) => { if (M && !calm) return M.animate(t, kf, o); return null; };
const EASE = [0.22, 1, 0.36, 1];
let hostRef = null;
export function lessonToast(msg, type = 'info') {
  const t = document.getElementById('toasts');
  if (hostRef && hostRef.toast) return hostRef.toast(msg, type);
  if (!t) return;
  const d = document.createElement('div'); d.className = 'toast ' + type; d.textContent = msg; t.appendChild(d); setTimeout(() => d.remove(), 3500);
}

/* ---------- Schritt-Prüfung (Workflow) ---------- */
const attKey = (s) => `vylaris.lesson.${L.id}.${DATA.pid || 'p'}.try.${s}`;
const tries = (s) => parseInt(ls.get(attKey(s)) || '0', 10);
let panelApi = null;

/** Gibt false zurück, wenn der Schritt noch nicht freigegeben ist. */
export function stageGate(target, P, current) {
  if (!G || !G.gate || !P) return true;
  const to = STAGE_ORDER.indexOf(target), from = STAGE_ORDER.indexOf(current);
  if (to <= from) return true;
  for (let i = 0; i < to; i++) {
    const s = STAGE_ORDER[i];
    if (s === 'physical') break;
    const r = evalStage(P, s, G.crit[s] || '');
    if (!r.ok) {
      ls.set(attKey(s), String(tries(s) + 1));
      lessonToast(`Schritt «${STAGE_LABEL[s]}» ist noch nicht vollständig (${r.done} von ${r.total} Kriterien erfüllt).`, 'warn');
      if (panelApi) panelApi.show(s, true);
      return false;
    }
  }
  return true;
}
export function stageChanged(stage, P) { if (panelApi) panelApi.stage(stage, P); }

/* ---------- Hauptteil ---------- */
export async function initLesson(host) {
  if (!DATA) return;
  hostRef = host;
  const bar = document.querySelector('.top-actions');
  const anchor = document.getElementById('btnExplain');
  if (!bar || !anchor) return;
  document.querySelectorAll('a[href$="index.php"]').forEach((a) => { a.href = a.getAttribute('href') + '?app=1'; });

  /* Erklärungs-Modus an den Zustand anpassen */
  const ex = document.getElementById('btnExplain');
  if (L.restrict.noexplain) { if (ex.getAttribute('aria-pressed') === 'true') ex.click(); ex.style.display = 'none'; }
  else if (L.explain && ex.getAttribute('aria-pressed') !== 'true') ex.click();
  if (L.explain && !L.restrict.noexplain) ex.style.pointerEvents = 'none';

  /* Knopf, Uhr, Panel */
  const clock = document.createElement('span');
  clock.className = 'lesson-clock'; clock.hidden = true; clock.innerHTML = '<i class="bx bx-timer"></i><b>--:--</b>';
  bar.insertBefore(clock, anchor);
  const btn = document.createElement('button');
  btn.className = 'btn small lesson-btn'; btn.id = 'btnLesson'; btn.title = 'Lektion: Aufgabe, Anleitung und Abgabe';
  btn.innerHTML = '<i class="bx bx-chalkboard"></i><span class="lbl">Lektion</span><span class="lbadge" hidden></span>';
  bar.insertBefore(btn, anchor);
  const panel = document.createElement('div');
  panel.className = 'lesson-panel'; panel.hidden = true;
  document.body.appendChild(panel);

  const canOpen = () => L.attach && (host.kind === 'wf' || L.attach.format === 'vylarisdb') && (host.kind === 'db' || true);
  const workKey = `vylaris.lesson.${L.id}.${DATA.pid || 'p'}.${host.kind}`;

  async function attachBytes() {
    const r = await fetch(DATA.api + '?a=file', { credentials: 'same-origin' });
    if (!r.ok) throw new Error('Die Vorlage ist nicht verfügbar.');
    return new Uint8Array(await r.arrayBuffer());
  }
  async function freshCopy() {
    await host.open(await attachBytes(), L.attach.name);
    const id = host.current && host.current();
    if (id) ls.set(workKey, id);
    if (host.prepare) await host.prepare();
  }
  /** Stellt die eigene Arbeitskopie dieser Lektion her (öffnet sie oder legt sie aus der Vorlage an). */
  async function ensureWork() {
    const stored = ls.get(workKey);
    if (stored && host.openById && await host.openById(stored).catch(() => false)) { if (host.prepare) await host.prepare(); return; }
    if (canOpen() && L.attach) { await freshCopy(); return; }
    if (host.create && G) { const id = await host.create(L.title); if (id) ls.set(workKey, id); if (host.prepare) await host.prepare(); }
  }
  const startFlag = /[?&]start=1/.test(location.search);
  const wantsWork = (L.fixed && L.attach) || (startFlag && L.attach) || (host.kind === 'wf' && G);
  if (!DATA.preview || L.fixed) { if (wantsWork && (L.fixed || startFlag || host.kind === 'wf')) { try { await ensureWork(); } catch (e) { lessonToast('Die Vorlage konnte nicht geöffnet werden: ' + e.message, 'error'); } } }
  else if (host.kind === 'wf' && host.prepare) { await host.prepare(); }

  /* ---------- Anzeige im Panel ---------- */
  let stageNow = host.stage ? host.stage() : null;
  function guideHTML(forceStage) {
    if (!G || host.kind !== 'wf') return '';
    const s = forceStage || stageNow || 'task';
    const P = host.project();
    let h = `<h4><i class="bx bx-map-alt"></i> Schritt: ${esc(STAGE_LABEL[s])}</h4>`;
    if (G.text[s]) h += `<div class="lp-text lp-step">${G.text[s]}</div>`;
    if (s !== 'physical' && G.crit[s] && G.crit[s].trim()) {
      const r = evalStage(P, s, G.crit[s]);
      const need = tries(s) >= G.tries;
      h += `<div class="lp-prog"><span class="lp-bar"><i style="width:${r.total ? Math.round(100 * r.done / r.total) : 100}%"></i></span><b>${r.done} von ${r.total}</b> Kriterien erfüllt</div>`;
      if (r.ok) h += '<p class="lp-ok"><i class="bx bx-check-circle"></i> Dieser Schritt ist vollständig. Du kannst weitergehen.</p>';
      else if (need) h += `<ul class="lp-todo">${r.items.filter((i) => !i.ok).map((i) => `<li><i class="bx bx-circle"></i>${esc(i.label)}</li>`).join('')}</ul>`;
      else h += `<p class="lp-muted">Noch nicht alles erfüllt. Die Hinweise erscheinen, wenn du ${G.tries} Mal versucht hast weiterzugehen (bisher ${tries(s)}).</p>`;
    }
    return h;
  }
  function updateBadge() {
    const b = btn.querySelector('.lbadge');
    if (!G || host.kind !== 'wf' || !G.crit[stageNow] || !G.crit[stageNow].trim() || stageNow === 'physical') { b.hidden = true; return; }
    const r = evalStage(host.project(), stageNow, G.crit[stageNow]);
    b.hidden = false; b.textContent = `${r.done}/${r.total}`; b.classList.toggle('ok', r.ok);
  }

  async function subs() {
    if (DATA.preview) return '<p class="lp-muted">In der Vorschau gibt es keine Abgaben.</p>';
    try {
      const j = await (await fetch(DATA.api + '?a=mysubs', { credentials: 'same-origin' })).json();
      if (!j.subs || !j.subs.length) return '<p class="lp-muted">Noch nichts abgegeben.</p>';
      return j.subs.map((s) => `<div class="lp-sub"><b>${esc(s.time)}</b> <em>${esc(s.status)}</em>${s.comment ? `<div class="lp-fb"><i class="bx bx-message-detail"></i>${esc(s.comment)}</div>` : ''}</div>`).join('');
    } catch { return '<p class="lp-muted">Abgaben konnten nicht geladen werden.</p>'; }
  }

  let forceStage = null;
  async function render() {
    const X = L.exam;
    const exam = X && X.on && !DATA.preview;
    const canSubmit = !DATA.preview && L.state === 'open' && (!X.on || X.status === 'run' || (X.status === 'over' && !submitted));
    panel.innerHTML = `<div class="lp-head"><b><i class="bx bx-chalkboard"></i> ${esc(L.title)}</b><button class="icon-btn small" data-x title="Schliessen"><i class="bx bx-x"></i></button></div>
      <div class="lp-body">
        ${exam ? `<div class="lp-exam"><i class="bx bx-timer"></i><span>Prüfung läuft. Hilfen sind ausgeschaltet. Fenster- und Tab-Wechsel werden festgehalten.</span>${document.fullscreenEnabled && !document.fullscreenElement ? '<button class="btn small" data-fs><i class="bx bx-fullscreen"></i>Vollbild</button>' : ''}</div>` : ''}
        ${guideHTML(forceStage)}
        <h4><i class="bx bx-task"></i> Aufgabe</h4>
        <div class="lp-text">${L.html || '<p class="lp-muted">Kein Aufgabentext.</p>'}</div>
        <div class="lp-actions">
          ${canOpen() && !X.on ? `<button class="btn small" data-open><i class="bx bx-reset"></i>${L.fixed ? 'Auf Vorlage zurücksetzen' : 'Vorlage erneut öffnen'}</button>` : ''}
          ${canSubmit ? `<button class="btn small primary" data-submit><i class="bx bx-upload"></i>${X.on ? 'Prüfung abgeben' : 'Aktuellen Stand abgeben'}</button>` : ''}
          ${DATA.preview && host.kind === 'wf' ? '<button class="btn small" data-ref><i class="bx bx-bookmark"></i>Als Referenz hinterlegen</button>' : ''}
          <a class="btn small" href="${esc(DATA.lessonUrl)}"><i class="bx bx-link-external"></i>Lektionsseite</a>
        </div>
        ${X.on ? '' : '<h4>Meine Abgaben</h4><div data-subs><p class="lp-muted">Lade …</p></div>'}
      </div>`;
    const sb = panel.querySelector('[data-subs]');
    if (sb) sb.innerHTML = await subs();
    updateBadge();
  }

  function show(stage, open) {
    forceStage = stage || null;
    if (open && panel.hidden) { panel.hidden = false; anim(panel, { opacity: [0, 1], y: [-10, 0] }, { duration: 0.3, ease: EASE }); }
    if (!panel.hidden) render();
    anim(btn, { scale: [1, 1.08, 1] }, { duration: 0.4 });
  }
  const seen = new Set();
  panelApi = {
    show,
    stage: (s) => {
      stageNow = s; forceStage = null; updateBadge();
      if (!panel.hidden) render();
      else if (G && G.text[s] && !seen.has(s) && !DATA.preview) { seen.add(s); lessonToast('Neue Anleitung zu diesem Schritt: Knopf «Lektion».', 'info'); anim(btn, { scale: [1, 1.12, 1] }, { duration: 0.5 }); }
    },
  };
  if (host.project) { const tk = setInterval(updateBadge, 2000); void tk; }

  /* ---------- Abgabe ---------- */
  let submitted = L.exam.status === 'done';
  async function submit(auto = false) {
    const bytes = await host.exportBytes();
    const ext = host.kind === 'wf' ? (window.VYL.wfExtension || 'vylarisworkflow') : (window.VYL.extension || 'vylarisdb');
    const fd = new FormData();
    fd.append('csrf', DATA.csrf); fd.append('action', 'submit'); fd.append('ajax', '1');
    fd.append('file', new Blob([bytes]), `${(DATA.name || 'abgabe').replace(/[^\w.-]+/g, '_')}.${ext}`);
    const r = await fetch(DATA.api, { method: 'POST', body: fd, credentials: 'same-origin', headers: { Accept: 'application/json' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || 'Abgabe fehlgeschlagen.');
    if (j.done) { submitted = true; lock('Prüfung abgegeben', auto ? 'Die Zeit ist abgelaufen, deine Arbeit wurde automatisch abgegeben.' : 'Deine Prüfung wurde abgegeben. Du kannst jetzt das Fenster schliessen.', 'bx-check-circle'); }
    return j;
  }

  let locked = false;
  function lock(title, text, icon = 'bx-lock-alt') {
    if (locked) return; locked = true;
    clearInterval(clockT);
    const o = document.createElement('div');
    o.className = 'lesson-lock';
    o.innerHTML = `<div class="ll-card"><i class="bx ${icon}"></i><h2>${esc(title)}</h2><p>${esc(text)}</p><a class="btn primary" href="${esc(DATA.lessonUrl)}">Zur Lektionsseite</a></div>`;
    document.body.appendChild(o);
    anim(o, { opacity: [0, 1] }, { duration: 0.35 });
    anim(o.firstElementChild, { opacity: [0, 1], y: [24, 0], scale: [0.96, 1] }, { duration: 0.5, ease: EASE });
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  panel.addEventListener('click', async (e) => {
    if (e.target.closest('[data-x]')) { panel.hidden = true; return; }
    if (e.target.closest('[data-fs]')) { document.documentElement.requestFullscreen?.().then(() => { fsEntered = true; render(); }).catch(() => {}); return; }
    if (e.target.closest('[data-open]')) {
      if (await UI.confirm(L.fixed ? 'Deine Arbeitsdatei wird auf die Vorlage zurückgesetzt. Dein bisheriger Stand geht verloren. Fortfahren?' : 'Die Vorlage wird als zusätzliche Kopie geöffnet. Deine bisherige Arbeit bleibt erhalten. Fortfahren?')) { try { await freshCopy(); lessonToast('Vorlage geöffnet.', 'success'); } catch (er) { UI.toast(er.message, 'error'); } }
      return;
    }
    if (e.target.closest('[data-ref]')) {
      if (!await UI.confirm('Den aktuellen Stand als Referenz für die Kriterien hinterlegen? Bestehende Kriterien werden ersetzt.')) return;
      try {
        const { genCriteria } = await import('./guide.js');
        const bytes = await host.exportBytes();
        const fd = new FormData();
        fd.append('csrf', DATA.csrf); fd.append('action', 't_ref'); fd.append('id', L.id); fd.append('ajax', '1');
        fd.append('file', new Blob([bytes]), 'referenz.' + (window.VYL.wfExtension || 'vylarisworkflow'));
        const g = genCriteria(host.project());
        for (const k of ['task', 'concept', 'logical']) fd.append('crit[' + k + ']', g[k]);
        fd.append('text', host.project().text || '');
        const r = await fetch(DATA.api, { method: 'POST', body: fd, credentials: 'same-origin', headers: { Accept: 'application/json' } });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || 'Speichern fehlgeschlagen.');
        lessonToast('Referenz und Kriterien gespeichert. Prüfe sie in der Lektion unter «Workflow-Anleitung».', 'success');
      } catch (er) { UI.toast(er.message, 'error'); }
      return;
    }
    const sb = e.target.closest('[data-submit]');
    if (sb) {
      if (!await UI.confirm(L.exam.on ? 'Die Prüfung jetzt abgeben? Danach ist keine Änderung mehr möglich.' : 'Den aktuellen Stand jetzt abgeben?')) return;
      sb.disabled = true;
      try { await submit(false); lessonToast('Abgabe gespeichert.', 'success'); render(); } catch (er) { UI.toast(er.message, 'error'); sb.disabled = false; }
    }
  });
  btn.addEventListener('click', () => { forceStage = null; panel.hidden = !panel.hidden; if (!panel.hidden) { render(); anim(panel, { opacity: [0, 1], y: [-10, 0] }, { duration: 0.3, ease: EASE }); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') panel.hidden = true; });

  /* ---------- Uhr und Prüfung ---------- */
  let clockT = null, fsEntered = false, autoDone = false;
  const fmt = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  let endAt = null;
  function setupClock() {
    clearInterval(clockT);
    const X = L.exam;
    if (!X.on || DATA.preview || X.status !== 'run' || X.left === null) { clock.hidden = true; endAt = null; return; }
    endAt = Date.now() + X.left * 1000;
    clock.hidden = false;
    const tick = async () => {
      const left = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      clock.querySelector('b').textContent = fmt(left);
      clock.classList.toggle('low', left <= 60);
      if (left <= 10 && left > 0) anim(clock, { scale: [1, 1.1, 1] }, { duration: 0.4 });
      if (left <= 0 && !autoDone) {
        autoDone = true;
        try { await submit(true); } catch { lock('Zeit abgelaufen', 'Die Prüfungszeit ist vorbei. Die automatische Abgabe ist fehlgeschlagen. Melde dich bei deiner Lehrperson.', 'bx-alarm-exclamation'); }
      }
    };
    tick(); clockT = setInterval(tick, 1000);
    anim(clock, { opacity: [0, 1], x: [10, 0] }, { duration: 0.4, ease: EASE });
  }

  function logEvent(type) {
    if (!(L.exam.on && L.exam.status === 'run') || DATA.preview) return;
    const fd = new FormData(); fd.append('csrf', DATA.csrf); fd.append('action', 'log'); fd.append('type', type); fd.append('ajax', '1');
    fetch(DATA.api, { method: 'POST', body: fd, credentials: 'same-origin', keepalive: true }).catch(() => {});
  }
  let lastLog = 0;
  const logOnce = (t) => { const n = Date.now(); if (n - lastLog < 1500) return; lastLog = n; logEvent(t); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) logOnce('hidden'); });
  window.addEventListener('blur', () => logOnce('blur'));
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && fsEntered) { fsEntered = false; logOnce('fullscreen'); if (L.exam.on && !panel.hidden) render(); } });
  document.addEventListener('paste', () => logOnce('paste'));

  /* ---------- Zustand aktuell halten (Änderungen der Lehrperson greifen ohne Neuladen) ---------- */
  async function refresh() {
    if (document.hidden && !L.exam.on) return;
    try {
      const j = await (await fetch(DATA.api + '?a=ping', { credentials: 'same-origin' })).json();
      if (!j.ok) return;
      const prevStatus = L.exam.status;
      Object.assign(L, { state: j.state, restrict: j.restrict, explain: j.explain, fixed: j.fixed, exam: j.exam });
      applyClasses();
      if (j.restrict[host.kind === 'wf' ? 'workflow' : 'editor']) { location.href = DATA.lessonUrl; return; }
      if (!DATA.preview) {
        if (j.exam.status !== prevStatus || j.exam.on) setupClockIfChanged(prevStatus);
        if (j.exam.on && ['ended', 'done'].includes(j.exam.status)) lock(j.exam.status === 'done' ? 'Prüfung abgegeben' : 'Prüfung beendet', j.exam.status === 'done' ? 'Deine Prüfung wurde abgegeben.' : 'Die Lehrperson hat die Prüfung beendet.', 'bx-check-circle');
        else if (j.state !== 'open') lock('Lektion beendet', 'Diese Lektion ist nicht mehr offen.');
        else if (j.exam.on && j.exam.status === 'over' && !autoDone && !locked) { autoDone = true; try { await submit(true); } catch { lock('Zeit abgelaufen', 'Die Prüfungszeit ist vorbei.', 'bx-alarm-exclamation'); } }
      }
      if (!panel.hidden) render();
    } catch { /* offline: weiterarbeiten */ }
  }
  function setupClockIfChanged(prev) { if (prev !== L.exam.status || !endAt) setupClock(); }

  setupClock();
  setInterval(refresh, L.exam.on ? 15000 : 45000);
  if (!DATA.preview) { const ping = () => fetch(DATA.api + '?a=ping', { credentials: 'same-origin' }).catch(() => {}); setInterval(ping, 60000); }
  updateBadge();
  if (G && host.kind === 'wf' && !DATA.preview && G.text.task) setTimeout(() => show('task', true), 900);
  if (L.exam.on && !DATA.preview && document.fullscreenEnabled) setTimeout(() => { if (!document.fullscreenElement) show(null, true); }, 700);
}
