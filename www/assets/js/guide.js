// guide.js – Kriterien für die geführte Workflow-Aufgabe.
// Ein Kriterium pro Zeile, z. B. «Entität: Buch», «Attribut: Buch.titel», «Beziehung: Buch - Mitglied (n:m)».
// Wird im Workflow (Prüfung der Lernenden) und auf der Lehrerseite (Kriterien aus Datei erzeugen) verwendet.

export const STAGE_ORDER = ['task', 'concept', 'logical', 'physical'];
export const STAGE_LABEL = { task: 'Aufgabe', concept: 'Konzeptionell', logical: 'Logisch', physical: 'Physisch' };

const norm = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[\s_\-]+/g, '');
const KEYS = {
  kandidaten: 'cands', kandidat: 'cand',
  entitaeten: 'ents', entitaet: 'ent', entity: 'ent',
  attribut: 'attr', schluessel: 'key', beziehung: 'rel',
  tabellen: 'tables', tabelle: 'table', spalte: 'col', fremdschluessel: 'fk',
};

export function parseCrit(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^([^:]+):\s*(.+)$/);
    const kind = m ? KEYS[norm(m[1])] : null;
    out.push({ line, kind, val: m ? m[2].trim() : '' });
  }
  return out;
}

const minOf = (v) => { const m = v.match(/(\d+)/); return m ? parseInt(m[1], 10) : 1; };
const isMany = (k) => k === 'oneMany' || k === 'zeroMany';
const relKind = (a, b) => (isMany(a) && isMany(b) ? 'n:m' : !isMany(a) && isMany(b) ? '1:n' : isMany(a) && !isMany(b) ? 'n:1' : '1:1');
const swapKind = (t) => ({ '1:n': 'n:1', 'n:1': '1:n' }[t] || t);

function evalOne(P, stage, c) {
  const names = (list) => list.map((x) => norm(x.name));
  if (!c.kind) return { ok: false, label: `Unbekanntes Kriterium: ${c.line}` };
  if (stage === 'task') {
    const E = P.cand?.entities || [];
    if (c.kind === 'cands') return { ok: E.length >= minOf(c.val), label: `Mindestens ${minOf(c.val)} Kandidaten markiert` };
    if (c.kind === 'cand') return { ok: names(E).includes(norm(c.val)), label: `Kandidat «${c.val}» markiert` };
  }
  if (stage === 'concept') {
    const C = P.concept || { entities: [], rels: [] };
    const E = C.entities;
    if (c.kind === 'ents') return { ok: E.length >= minOf(c.val), label: `Mindestens ${minOf(c.val)} Entitäten` };
    if (c.kind === 'ent') return { ok: names(E).includes(norm(c.val)), label: `Entität «${c.val}»` };
    if (c.kind === 'key') { const e = E.find((x) => norm(x.name) === norm(c.val)); return { ok: !!e && e.attrs.some((a) => a.key), label: `Schlüsselattribut bei «${c.val}»` }; }
    if (c.kind === 'attr') {
      const [en, an] = c.val.split('.').map((x) => (x || '').trim());
      const e = E.find((x) => norm(x.name) === norm(en));
      return { ok: !!e && e.attrs.some((a) => norm(a.name) === norm(an)), label: `Attribut «${an}» bei «${en}»` };
    }
    if (c.kind === 'rel') {
      const m = c.val.match(/^(.+?)\s*[-–—]\s*(.+?)(?:\s*\(([^)]+)\))?$/);
      if (!m) return { ok: false, label: c.line };
      const [, an, bn, want] = m;
      const A = E.find((x) => norm(x.name) === norm(an)), B = E.find((x) => norm(x.name) === norm(bn));
      const hit = A && B && C.rels.some((r) => {
        const fwd = r.a === A.id && r.b === B.id, back = r.a === B.id && r.b === A.id;
        if (!fwd && !back) return false;
        if (!want) return true;
        const t = relKind(r.endA, r.endB);
        return norm(want) === norm(fwd ? t : swapKind(t));
      });
      return { ok: !!hit, label: `Beziehung «${an.trim()}» – «${bn.trim()}»${want ? ` (${want})` : ''}` };
    }
  }
  if (stage === 'logical') {
    const M = P.logical;
    const T = M ? M.tables : [];
    if (c.kind === 'tables') return { ok: T.length >= minOf(c.val), label: `Mindestens ${minOf(c.val)} Tabellen` };
    if (c.kind === 'table') return { ok: names(T).includes(norm(c.val)), label: `Tabelle «${c.val}»` };
    if (c.kind === 'col') {
      const [tn, cn] = c.val.split('.').map((x) => (x || '').trim());
      const t = T.find((x) => norm(x.name) === norm(tn));
      return { ok: !!t && t.cols.some((x) => norm(x.name) === norm(cn)), label: `Spalte «${cn}» in «${tn}»` };
    }
    if (c.kind === 'fk') {
      const m = c.val.match(/^(.+?)\.(.+?)\s*(?:->|→|=>)\s*(.+)$/);
      if (!m) return { ok: false, label: c.line };
      const [, tn, cn, pn] = m.map((x) => (x || '').trim());
      const t = T.find((x) => norm(x.name) === norm(tn)), pt = T.find((x) => norm(x.name) === norm(pn));
      const ok = !!(t && pt && M.rels.some((r) => r.child.t === t.id && r.parent.t === pt.id && (t.cols.find((x) => x.id === r.child.c)?.name && norm(t.cols.find((x) => x.id === r.child.c).name) === norm(cn) || (r.more || []).some((mm) => norm(t.cols.find((x) => x.id === mm.c)?.name) === norm(cn)))));
      return { ok, label: `Fremdschlüssel «${tn}.${cn}» zeigt auf «${pn}»` };
    }
  }
  return { ok: false, label: `Passt nicht zum Schritt «${STAGE_LABEL[stage]}»: ${c.line}` };
}

/** Prüft die Kriterien eines Schritts. Ohne Kriterien ist der Schritt erfüllt. */
export function evalStage(P, stage, text) {
  const items = parseCrit(text).map((c) => ({ line: c.line, ...evalOne(P, stage, c) }));
  return { items, ok: items.every((i) => i.ok), done: items.filter((i) => i.ok).length, total: items.length };
}

/** Erzeugt Kriterien aus einem fertigen Projekt (Referenzlösung). */
export function genCriteria(P) {
  const task = (P.cand?.entities || []).length ? [`Kandidaten: mind. ${P.cand.entities.length}`] : [];
  (P.cand?.entities || []).forEach((e) => task.push(`Kandidat: ${e.name}`));
  const C = P.concept || { entities: [], rels: [] };
  const concept = C.entities.length ? [`Entitäten: mind. ${C.entities.length}`] : [];
  const byId = new Map(C.entities.map((e) => [e.id, e]));
  C.entities.forEach((e) => {
    concept.push(`Entität: ${e.name}`);
    if (e.attrs.some((a) => a.key)) concept.push(`Schlüssel: ${e.name}`);
    e.attrs.forEach((a) => concept.push(`Attribut: ${e.name}.${a.name}`));
  });
  C.rels.forEach((r) => { const a = byId.get(r.a), b = byId.get(r.b); if (a && b) concept.push(`Beziehung: ${a.name} - ${b.name} (${relKind(r.endA, r.endB)})`); });
  const logical = [];
  const M = P.logical;
  if (M) {
    logical.push(`Tabellen: mind. ${M.tables.length}`);
    const tb = new Map(M.tables.map((t) => [t.id, t]));
    M.tables.forEach((t) => { logical.push(`Tabelle: ${t.name}`); t.cols.forEach((c) => logical.push(`Spalte: ${t.name}.${c.name}`)); });
    M.rels.forEach((r) => {
      const c = tb.get(r.child.t), p = tb.get(r.parent.t);
      const col = c?.cols.find((x) => x.id === r.child.c);
      if (c && p && col) logical.push(`Fremdschlüssel: ${c.name}.${col.name} -> ${p.name}`);
    });
  }
  return { task: task.join('\n'), concept: concept.join('\n'), logical: logical.join('\n') };
}
