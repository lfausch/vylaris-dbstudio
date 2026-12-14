// core.js – Workflow-System: Projektmodell, Umwandlungsregeln (konzeptionell -> logisch),
// Normalisierung (1NF–3NF mit funktionalen Abhängigkeiten), Typabbildung und Speicherung.
// Läuft getrennt vom Hauptsystem (eigene IndexedDB), nutzt nur dessen Datenbank-Hilfen (db.js).

import * as D from '../../../assets/js/db.js';
export { D };
export const uid = D.uid;

/* ---------- Namen & Typen ---------- */

const UML = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'ae', Ö: 'oe', Ü: 'ue', ß: 'ss' };
export function ident(s) {
  let t = String(s ?? '').replace(/[äöüÄÖÜß]/g, (c) => UML[c]).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (/^\d/.test(t)) t = '_' + t;
  return t;
}

export const GENERIC = ['Ganzzahl', 'Text', 'Langtext', 'Dezimalzahl', 'Datum', 'Zeitstempel', 'Ja/Nein', 'Binär'];
const PHYS = { Ganzzahl: 'INTEGER', Text: 'VARCHAR(255)', Langtext: 'TEXT', Dezimalzahl: 'DECIMAL(10,2)', Datum: 'DATE', Zeitstempel: 'DATETIME', 'Ja/Nein': 'BOOLEAN', 'Binär': 'BLOB' };
export const physType = (t) => PHYS[t] || t;

export function guessType(name) {
  const s = ident(name);
  if (/(datum|geburtstag|_am$|beginn|ende$|stichtag)/.test(s)) return 'Datum';
  if (/(zeitstempel|timestamp|uhrzeit|zeit$)/.test(s)) return 'Zeitstempel';
  if (/(preis|betrag|lohn|gehalt|kosten|gewicht|note$|saldo|summe|prozent|betrag|honorar)/.test(s)) return 'Dezimalzahl';
  if (/(^id$|_id$|nummer|nr$|anzahl|menge|alter|jahr$|stueck|punkte|plz$|postleitzahl)/.test(s)) return 'Ganzzahl';
  if (/(^ist_|aktiv|gesperrt|bezahlt|verfuegbar)/.test(s)) return 'Ja/Nein';
  if (/(beschreibung|bemerkung|notiz|kommentar|text$|inhalt)/.test(s)) return 'Langtext';
  return 'Text';
}
export const guessKey = (name) => /(^id$|_id$|nummer$|nr$|isbn$|kuerzel$|kennung$|code$)/.test(ident(name));

/* ---------- Konzeptionelles Modell ---------- */

export const CTXT = { one: 'genau ein', zeroOne: 'höchstens ein', oneMany: 'mindestens ein', zeroMany: 'beliebig viele' };
export const isMany = (k) => k === 'oneMany' || k === 'zeroMany';

export const newEntity = (name, x = 0, y = 0, color = D.COLORS[0]) => ({ id: uid(), name, x, y, color, weakOf: null, superId: null, attrs: [] });
export const newAttr = (name, extra = {}) => ({ id: uid(), name, key: false, req: false, uniq: false, multi: false, ...extra });
export const newCRel = (a, b, name = '', extra = {}) => ({ id: uid(), name, a, b, endA: 'one', endB: 'zeroMany', attrs: [], ...extra });

/** Beziehungstyp aus Sicht A:B. endA = Anzahl A je B, endB = Anzahl B je A. */
export function relType(r) {
  const a = isMany(r.endA), b = isMany(r.endB);
  if (a && b) return 'n:m';
  if (!a && b) return '1:n';
  if (a && !b) return 'n:1';
  return '1:1';
}

export const entityH = (e) => 40 + Math.max(1, e.attrs.length) * 26 + 12;
export const ENT_W = 230;

/** Prüfhinweise für das konzeptionelle Modell. */
export function checkConcept(c) {
  const out = [];
  const names = new Map();
  for (const e of c.entities) {
    const k = ident(e.name);
    if (!k) out.push({ lvl: 'error', text: 'Eine Entität hat keinen Namen.' });
    else if (names.has(k)) out.push({ lvl: 'error', text: `Der Entitätsname „${e.name}“ kommt mehrfach vor.` });
    names.set(k, e.id);
    if (!e.attrs.length) out.push({ lvl: 'info', text: `„${e.name}“ hat noch keine Attribute.` });
    else if (!e.superId && !e.attrs.some((a) => a.key && !a.multi)) {
      out.push({ lvl: 'info', text: e.weakOf ? `„${e.name}“ (schwach) hat keinen Teilschlüssel: es wird eine laufende Nummer ergänzt.` : `„${e.name}“ hat keinen Schlüssel: es wird ein Ersatzschlüssel „id“ ergänzt.` });
    }
    if (e.weakOf && !c.entities.some((x) => x.id === e.weakOf)) out.push({ lvl: 'error', text: `Die schwache Entität „${e.name}“ braucht eine Eigentümer-Entität.` });
    if (e.superId && !c.entities.some((x) => x.id === e.superId)) out.push({ lvl: 'error', text: `Die Spezialisierung „${e.name}“ braucht eine Oberklasse.` });
    const seen = new Set();
    for (const a of e.attrs) {
      const ak = ident(a.name);
      if (!ak) out.push({ lvl: 'error', text: `„${e.name}“ enthält ein Attribut ohne Namen.` });
      else if (seen.has(ak)) out.push({ lvl: 'error', text: `„${e.name}“ enthält das Attribut „${a.name}“ doppelt.` });
      seen.add(ak);
    }
  }
  // Zyklen in Spezialisierung / schwachen Entitäten
  for (const e of c.entities) {
    let cur = e, n = 0;
    while (cur && (cur.superId || cur.weakOf) && n++ < 50) cur = c.entities.find((x) => x.id === (cur.superId || cur.weakOf));
    if (n >= 50) { out.push({ lvl: 'error', text: `Zyklus bei „${e.name}“ (Spezialisierung/schwache Entität).` }); break; }
  }
  for (const r of c.rels) {
    const a = c.entities.find((e) => e.id === r.a), b = c.entities.find((e) => e.id === r.b);
    if (!a || !b) { out.push({ lvl: 'error', text: 'Eine Beziehung verweist auf eine fehlende Entität.' }); continue; }
    if (!r.name.trim()) out.push({ lvl: 'warn', text: `Die Beziehung zwischen „${a.name}“ und „${b.name}“ hat keinen Namen (Verb, z. B. „schreibt“).` });
    if (relType(r) === 'n:m') out.push({ lvl: 'info', text: `„${a.name}“ – „${b.name}“ ist n:m: im logischen Modell entsteht eine Zwischentabelle.` });
  }
  if (!c.entities.length) out.push({ lvl: 'warn', text: 'Das Modell ist noch leer.' });
  return out;
}

/** Fruchterman-Reingold-Layout für das konzeptionelle Modell. */
export function layoutConcept(c) {
  const es = c.entities, n = es.length, pos = new Map();
  if (!n) return pos;
  const k = 380;
  const P = es.map((e, i) => ({ id: e.id, x: Math.cos((2 * Math.PI * i) / n) * (150 + 70 * n), y: Math.sin((2 * Math.PI * i) / n) * (120 + 55 * n), dx: 0, dy: 0 }));
  const idx = new Map(P.map((p, i) => [p.id, i]));
  const edges = [];
  for (const r of c.rels) if (r.a !== r.b && idx.has(r.a) && idx.has(r.b)) edges.push([idx.get(r.a), idx.get(r.b)]);
  for (const e of es) if (e.superId && idx.has(e.superId)) edges.push([idx.get(e.id), idx.get(e.superId)]);
  for (const e of es) if (e.weakOf && idx.has(e.weakOf)) edges.push([idx.get(e.id), idx.get(e.weakOf)]);
  let t = 260;
  for (let it = 0; it < 320; it++) {
    P.forEach((p) => { p.dx = 0; p.dy = 0; });
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let dx = P[i].x - P[j].x, dy = P[i].y - P[j].y;
      const d = Math.max(1, Math.hypot(dx, dy)), f = (k * k) / d;
      dx /= d; dy /= d;
      P[i].dx += dx * f; P[i].dy += dy * f; P[j].dx -= dx * f; P[j].dy -= dy * f;
    }
    for (const [u, v] of edges) {
      let dx = P[u].x - P[v].x, dy = P[u].y - P[v].y;
      const d = Math.max(1, Math.hypot(dx, dy)), f = (d * d) / k;
      dx /= d; dy /= d;
      P[u].dx -= dx * f; P[u].dy -= dy * f; P[v].dx += dx * f; P[v].dy += dy * f;
    }
    for (const p of P) {
      const len = Math.max(1, Math.hypot(p.dx, p.dy));
      p.x += (p.dx / len) * Math.min(len, t); p.y += (p.dy / len) * Math.min(len, t);
    }
    t *= 0.985;
  }
  const mx = Math.min(...P.map((p) => p.x)), my = Math.min(...P.map((p) => p.y));
  for (const p of P) pos.set(p.id, { x: Math.round((p.x - mx + 40) / 10) * 10, y: Math.round((p.y - my + 40) / 10) * 10 });
  return pos;
}

/** Aus den markierten Kandidaten der Aufgabenbeschreibung ein konzeptionelles Modell bauen. */
export function candidatesToConcept(cand) {
  const c = { entities: [], rels: [], view: null };
  const map = new Map();
  cand.entities.forEach((ce, i) => {
    const e = newEntity(ce.name, 0, 0, D.COLORS[i % D.COLORS.length]);
    // Hat die Person Primärschlüssel festgelegt, gelten genau diese; sonst wird der erste passende Name geraten.
    const chosen = ce.attrs.some((a) => a.key);
    e.attrs = ce.attrs.map((a) => newAttr(a.name, chosen ? { key: !!a.key, req: !!a.key } : { key: guessKey(a.name) }));
    if (!chosen) { let seen = false; e.attrs.forEach((a) => { if (a.key) { if (seen) a.key = false; seen = true; } }); }
    map.set(ce.id, e);
    c.entities.push(e);
  });
  for (const cr of cand.rels) {
    const a = map.get(cr.a), b = map.get(cr.b);
    if (!a || !b) continue;
    c.rels.push(newCRel(a.id, b.id, cr.name, { endA: cr.endA, endB: cr.endB, attrs: cr.attrs.map((x) => newAttr(x.name)) }));
  }
  const pos = layoutConcept(c);
  c.entities.forEach((e) => { const p = pos.get(e.id); e.x = p.x; e.y = p.y; });
  return c;
}

/* ---------- Umwandlung konzeptionell -> logisch ---------- */

export const RULES = {
  R1: 'Entität wird zur Tabelle, Schlüsselattribute zum Primärschlüssel (ohne Schlüssel: Ersatzschlüssel „id“).',
  R2: '1:n-Beziehung: Fremdschlüssel auf der n-Seite.',
  R3: 'Schwache Entität: Primärschlüssel des Eigentümers wird Teil des eigenen Primärschlüssels.',
  R4: 'Spezialisierung: eigene Tabelle, deren Primärschlüssel zugleich Fremdschlüssel auf die Oberklasse ist.',
  R5: 'Mehrwertiges Attribut: eigene Tabelle mit Fremdschlüssel und Wert.',
  R6: 'n:m-Beziehung: Zwischentabelle mit zwei Fremdschlüsseln als zusammengesetzter Primärschlüssel.',
  R7: '1:1-Beziehung: eindeutiger Fremdschlüssel bei der Entität mit Pflicht-Teilnahme.',
  HI: 'Hinweis',
};

export function transform(c, name = 'Logisches Modell') {
  const log = [], tables = [], rels = [];
  const used = new Set();
  const uniq = (base) => { const b = base || 'tabelle'; let n = b, i = 2; while (used.has(n)) n = b + i++; used.add(n); return n; };
  const tOf = new Map();
  const note = (rule, text, t) => log.push({ rule, text, table: t ? t.id : null });
  const colName = (t, base) => { let n = base, i = 2; while (t.cols.some((x) => x.name === n)) n = base + i++; return n; };
  const mkTable = (e, nm) => ({ id: uid(), name: uniq(ident(nm)), x: e?.x ?? 0, y: e?.y ?? 0, color: e?.color ?? D.COLORS[7], cols: [] });
  const pkOf = (t) => t.cols.filter((x) => x.pk);
  const fkBase = (pt, pc) => (pc.name.startsWith(pt.name + '_') ? pc.name : `${pt.name}_${pc.name}`);

  function link(parent, child, o) {
    const { nn = true, uq = false, pk = false, pEnd = 'one', cEnd = 'zeroMany', onDelete = 'NO ACTION', prefix = '', suffix = '' } = o;
    const ppk = pkOf(parent);
    const cols = ppk.map((pc) => {
      let base = fkBase(parent, pc);
      if (prefix && (parent === child || child.cols.some((x) => x.name === base))) base = prefix + '_' + base;
      const col = D.newCol(colName(child, base + suffix), pc.type, { nn: nn || pk, pk, uq: uq && ppk.length === 1 });
      child.cols.push(col);
      return col;
    });
    const r = D.newRel(parent.id, ppk[0].id, child.id, cols[0].id, { pEnd, cEnd, onDelete });
    if (ppk.length > 1) r.more = ppk.slice(1).map((pc, i) => ({ p: pc.id, c: cols[i + 1].id }));
    rels.push(r);
    return cols;
  }

  function build(e) {
    const t = mkTable(e, e.name);
    tables.push(t);
    tOf.set(e.id, t);
    const single = e.attrs.filter((a) => !a.multi);
    const keyed = new Set();
    if (e.weakOf && tOf.has(e.weakOf)) {
      const owner = tOf.get(e.weakOf);
      link(owner, t, { pk: true, pEnd: 'one', cEnd: 'zeroMany', onDelete: 'CASCADE' });
      const partial = single.filter((a) => a.key);
      if (!partial.length) {
        t.cols.push(D.newCol('lfd_nr', 'Ganzzahl', { pk: true, nn: true }));
        note('R3', `„${e.name}“ ist schwach (abhängig von „${owner.name}“): kein Teilschlüssel definiert, laufende Nummer „lfd_nr“ ergänzt.`, t);
      } else {
        partial.forEach((a) => { t.cols.push(D.newCol(colName(t, ident(a.name)), guessType(a.name), { pk: true, nn: true })); keyed.add(a.id); });
        note('R3', `„${e.name}“ ist schwach: Primärschlüssel = Schlüssel von „${owner.name}“ + Teilschlüssel (${partial.map((a) => a.name).join(', ')}).`, t);
      }
    } else if (e.superId && tOf.has(e.superId)) {
      const sup = tOf.get(e.superId);
      link(sup, t, { pk: true, pEnd: 'one', cEnd: 'zeroOne', onDelete: 'CASCADE' });
      note('R4', `„${e.name}“ ist eine Spezialisierung von „${sup.name}“: Primärschlüssel zugleich Fremdschlüssel auf „${sup.name}“.`, t);
    } else {
      const keys = single.filter((a) => a.key);
      if (!keys.length) {
        t.cols.push(D.newCol('id', 'Ganzzahl', { pk: true, ai: true, nn: true }));
        note('R1', `Entität „${e.name}“ → Tabelle „${t.name}“. Kein Schlüssel angegeben: Ersatzschlüssel „id“ (automatisch hochzählend) ergänzt.`, t);
      } else {
        keys.forEach((a) => { t.cols.push(D.newCol(colName(t, ident(a.name)), guessType(a.name), { pk: true, nn: true })); keyed.add(a.id); });
        note('R1', `Entität „${e.name}“ → Tabelle „${t.name}“. Primärschlüssel: ${keys.map((a) => a.name).join(', ')}${keys.length > 1 ? ' (zusammengesetzt)' : ''}.`, t);
      }
    }
    for (const a of single) {
      if (keyed.has(a.id)) continue;
      t.cols.push(D.newCol(colName(t, ident(a.name)), guessType(a.name), { nn: a.req, uq: a.uniq }));
    }
    for (const a of e.attrs.filter((x) => x.multi)) {
      const mt = mkTable(e, `${t.name}_${ident(a.name)}`);
      mt.x += 40; mt.y += 40;
      tables.push(mt);
      link(t, mt, { pk: true, pEnd: 'one', cEnd: 'zeroMany', onDelete: 'CASCADE' });
      mt.cols.push(D.newCol(colName(mt, ident(a.name)), guessType(a.name), { pk: true, nn: true }));
      note('R5', `Mehrwertiges Attribut „${a.name}“ von „${e.name}“ → eigene Tabelle „${mt.name}“.`, mt);
    }
  }

  const done = new Set();
  let guard = c.entities.length * 3 + 3;
  const ready = (e) => (!e.weakOf || done.has(e.weakOf) || !c.entities.some((x) => x.id === e.weakOf)) && (!e.superId || done.has(e.superId) || !c.entities.some((x) => x.id === e.superId));
  while (done.size < c.entities.length && guard--) {
    for (const e of c.entities) if (!done.has(e.id) && ready(e)) { build(e); done.add(e.id); }
  }
  for (const e of c.entities) if (!done.has(e.id)) { build(e); done.add(e.id); }

  for (const r of c.rels) {
    const A = tOf.get(r.a), B = tOf.get(r.b);
    if (!A || !B) { note('HI', 'Eine Beziehung konnte nicht umgewandelt werden (Entität fehlt).'); continue; }
    const pre = ident(r.name);
    const addAttrs = (t) => r.attrs.forEach((a) => t.cols.push(D.newCol(colName(t, ident(a.name)), guessType(a.name), { nn: a.req })));
    const mA = isMany(r.endA), mB = isMany(r.endB);
    const label = r.name ? `„${r.name}“` : `${A.name}–${B.name}`;
    if (mA && mB) {
      const jt = { id: uid(), name: uniq(pre || `${A.name}_${B.name}`), x: Math.round((A.x + B.x) / 2), y: Math.round((A.y + B.y) / 2), color: '#64748b', cols: [] };
      tables.push(jt);
      const self = A === B;
      link(A, jt, { pk: true, pEnd: 'one', cEnd: 'zeroMany', onDelete: 'CASCADE', suffix: self ? '_1' : '' });
      link(B, jt, { pk: true, pEnd: 'one', cEnd: 'zeroMany', onDelete: 'CASCADE', suffix: self ? '_2' : '' });
      addAttrs(jt);
      note('R6', `n:m-Beziehung ${label} → Zwischentabelle „${jt.name}“ mit Fremdschlüsseln auf „${A.name}“ und „${B.name}“${r.attrs.length ? ` und den Beziehungsattributen ${r.attrs.map((a) => a.name).join(', ')}` : ''}.`, jt);
    } else if (!mA && !mB) {
      let child, parent, pEnd, cEnd;
      if (r.endB === 'one') { child = A; parent = B; pEnd = r.endB; cEnd = r.endA; }
      else if (r.endA === 'one') { child = B; parent = A; pEnd = r.endA; cEnd = r.endB; }
      else { child = B; parent = A; pEnd = r.endA; cEnd = r.endB; }
      link(parent, child, { nn: pEnd === 'one', uq: true, pEnd, cEnd, prefix: pre });
      addAttrs(child);
      note('R7', `1:1-Beziehung ${label}: eindeutiger Fremdschlüssel in „${child.name}“ auf „${parent.name}“.`, child);
    } else {
      let parent, child, pEnd, cEnd;
      if (mB) { parent = A; child = B; pEnd = r.endA; cEnd = r.endB; }
      else { parent = B; child = A; pEnd = r.endB; cEnd = r.endA; }
      link(parent, child, { nn: pEnd === 'one', pEnd, cEnd, prefix: pre });
      addAttrs(child);
      note('R2', `1:n-Beziehung ${label}: Fremdschlüssel in „${child.name}“ (n-Seite) auf „${parent.name}“ (1-Seite).`, child);
    }
    if (r.endA === 'oneMany' || r.endB === 'oneMany') {
      note('HI', `Bei ${label} ist „mindestens ein“ (1..N) angegeben. SQL kann das nicht direkt erzwingen; es muss in der Anwendung oder per Trigger geprüft werden.`);
    }
  }

  const model = { v: 1, name, tables, rels, view: null };
  D.applyLayout(model);
  return { model, log };
}

export function toPhysical(model, name) {
  const m = JSON.parse(JSON.stringify(model));
  m.name = name || m.name;
  m.tables.forEach((t) => t.cols.forEach((c) => { c.type = physType(c.type); }));
  return m;
}

/* ---------- Normalisierung ---------- */

export function analyze(model, fds) {
  const res = new Map();
  for (const t of model.tables) {
    const pk = t.cols.filter((c) => c.pk);
    const pkIds = new Set(pk.map((c) => c.id));
    const cand = new Set(t.cols.filter((c) => c.uq && !c.pk).map((c) => c.id));
    const prime = new Set([...pkIds, ...cand]);
    const nm = (ids) => ids.map((id) => t.cols.find((c) => c.id === id)?.name).filter(Boolean).join(', ');
    const f1 = [], f2 = [], f3 = [];
    if (!pk.length) f1.push({ text: 'Kein Primärschlüssel: Datensätze sind nicht eindeutig identifizierbar.' });
    const groups = {};
    t.cols.forEach((c) => { if (c.pk) return; const m = c.name.match(/^(.*?)_?(\d+)$/); if (m && m[1]) (groups[m[1]] ||= []).push(c.name); });
    for (const l of Object.values(groups)) if (l.length > 1) f1.push({ text: `Wiederholungsgruppe (${l.join(', ')}): besser in eine eigene Tabelle auslagern.` });
    t.cols.forEach((c) => { if (/(liste|mehrere|_list)$/.test(ident(c.name))) f1.push({ text: `Spalte „${c.name}“ enthält womöglich mehrere Werte (nicht atomar).` }); });
    const superKey = (lhs) => (pk.length > 0 && pk.every((c) => lhs.includes(c.id))) || lhs.some((id) => cand.has(id));
    for (const fd of fds.filter((f) => f.table === t.id)) {
      const lhs = fd.lhs.filter((id) => t.cols.some((c) => c.id === id));
      const rhs = fd.rhs.filter((id) => t.cols.some((c) => c.id === id) && !lhs.includes(id));
      if (!lhs.length || !rhs.length || superKey(lhs)) continue;
      const np = rhs.filter((id) => !prime.has(id));
      if (!np.length) continue;
      if (pk.length > 1 && lhs.every((id) => pkIds.has(id))) {
        f2.push({ fd: fd.id, text: `Teilabhängigkeit: ${nm(lhs)} → ${nm(np)} hängt nur von einem Teil des Schlüssels ab.` });
      } else {
        f3.push({ fd: fd.id, text: `Transitive Abhängigkeit: ${nm(lhs)} → ${nm(np)}, aber ${nm(lhs)} ist kein Schlüssel.` });
      }
    }
    const ok1 = !f1.length, ok2 = ok1 && !f2.length, ok3 = ok2 && !f3.length;
    res.set(t.id, { f1, f2, f3, ok1, ok2, ok3 });
  }
  return res;
}

export function suggestFDs(model, fds) {
  const out = [];
  const has = (tid, l, r) => fds.some((f) => f.table === tid && f.lhs.length === l.length && l.every((x) => f.lhs.includes(x)) && r.every((x) => f.rhs.includes(x)));
  for (const t of model.tables) {
    const by = (re) => t.cols.find((c) => re.test(ident(c.name)) && !c.pk);
    const plz = by(/^(plz|postleitzahl)$/), ort = by(/^(ort|stadt|wohnort)$/);
    if (plz && ort && !has(t.id, [plz.id], [ort.id])) out.push({ table: t.id, lhs: [plz.id], rhs: [ort.id], text: `${t.name}: ${plz.name} → ${ort.name}` });
    for (const c of t.cols) {
      const m = ident(c.name).match(/^(.+)_(id|nr|nummer)$/);
      if (!m || c.pk) continue;
      const others = t.cols.filter((o) => o !== c && ident(o.name).startsWith(m[1] + '_') && !/_(id|nr|nummer)$/.test(ident(o.name)));
      if (others.length && !has(t.id, [c.id], others.map((o) => o.id))) out.push({ table: t.id, lhs: [c.id], rhs: others.map((o) => o.id), text: `${t.name}: ${c.name} → ${others.map((o) => o.name).join(', ')}` });
    }
  }
  return out;
}

export function decompose(model, fds, fdId) {
  const fd = fds.find((f) => f.id === fdId);
  const t = fd && D.tableById(model, fd.table);
  if (!t) throw new Error('Funktionale Abhängigkeit nicht gefunden.');
  const lhs = fd.lhs.map((id) => D.colById(t, id)).filter(Boolean);
  const rhs = fd.rhs.map((id) => D.colById(t, id)).filter((c) => c && !lhs.includes(c) && !c.pk && !c.uq);
  if (!lhs.length || !rhs.length) throw new Error('Nichts zu zerlegen.');
  let base = ident(lhs[0].name.replace(/_?(id|nr|nummer)$/i, '')) || ident(lhs[0].name);
  let nameN = base, i = 2;
  const taken = (n) => model.tables.some((x) => x.name === n);
  if (taken(nameN) || /^(name|id|nr|nummer|bezeichnung|titel)$/.test(nameN)) nameN = `${t.name}_${base}`;
  while (taken(nameN)) nameN = `${base}${i++}`;
  const copies = lhs.map((c) => D.newCol(c.name, c.type, { pk: true, nn: true }));
  const nt = { id: uid(), name: nameN, x: t.x + D.GEO.W + 90, y: t.y, color: D.COLORS[model.tables.length % D.COLORS.length], cols: [...copies, ...rhs] };
  t.cols = t.cols.filter((c) => !rhs.includes(c));
  const r = D.newRel(nt.id, copies[0].id, t.id, lhs[0].id, { pEnd: lhs.every((c) => c.nn || c.pk) ? 'one' : 'zeroOne', cEnd: 'zeroMany' });
  if (lhs.length > 1) r.more = lhs.slice(1).map((c, k) => ({ p: copies[k + 1].id, c: c.id }));
  model.rels.forEach((rr) => { if (rr.child.t === t.id && rhs.some((c) => c.id === rr.child.c)) rr.child.t = nt.id; });
  model.tables.push(nt);
  model.rels.push(r);
  const moved = new Set(rhs.map((c) => c.id));
  const nextFds = fds.filter((f) => f.id !== fdId && !(f.table === t.id && [...f.lhs, ...f.rhs].some((id) => moved.has(id))));
  return { fds: nextFds, table: nt, text: `Zerlegt: ${rhs.map((c) => c.name).join(', ')} nach „${nt.name}“ ausgelagert (Schlüssel: ${lhs.map((c) => c.name).join(', ')}).` };
}

/* ---------- Beispielaufgabe ---------- */

export const SAMPLE = {
  name: 'Schulbibliothek',
  text: `Eine Schulbibliothek verwaltet ihre Bücher und Ausleihen. Jedes Buch hat einen Titel, eine ISBN und ein Erscheinungsjahr. Ein Buch wird von einem oder mehreren Autoren geschrieben, ein Autor hat einen Namen und ein Geburtsdatum und kann mehrere Bücher verfasst haben.
Schüler können Bücher ausleihen. Jeder Schüler hat eine Schülernummer, einen Namen und eine Klasse. Bei jeder Ausleihe werden das Ausleihdatum und das Rückgabedatum festgehalten. Ein Schüler kann beliebig viele Bücher ausleihen, und ein Buch wird im Lauf der Zeit von vielen Schülern ausgeliehen.
Jedes Buch gehört zu genau einem Verlag. Ein Verlag hat einen Namen und einen Ort.`,
  entities: [
    { name: 'Buch', attrs: ['Titel', 'ISBN', 'Erscheinungsjahr'] },
    { name: 'Autor', attrs: ['Name', 'Geburtsdatum'] },
    { name: 'Schüler', attrs: ['Schülernummer', 'Name', 'Klasse'] },
    { name: 'Verlag', attrs: ['Name', 'Ort'] },
  ],
  rels: [
    { name: 'geschrieben', a: 'Autor', b: 'Buch', endA: 'oneMany', endB: 'zeroMany', attrs: [] },
    { name: 'ausleihen', a: 'Schüler', b: 'Buch', endA: 'zeroMany', endB: 'zeroMany', attrs: ['Ausleihdatum', 'Rückgabedatum'] },
    { name: 'gehört zu', a: 'Verlag', b: 'Buch', endA: 'one', endB: 'zeroMany', attrs: [] },
  ],
};

/* ---------- Projekt ---------- */

export function newProject(name = 'Neues Projekt') {
  return {
    id: uid(), name, text: '', marks: [], cand: { entities: [], rels: [] },
    concept: { entities: [], rels: [], view: null },
    logical: null, rulelog: [], fds: [], logicalEdited: false, logicalStale: false,
    stage: 'task', updatedAt: Date.now(),
  };
}

export function sampleProject() {
  const P = newProject(SAMPLE.name);
  P.text = SAMPLE.text;
  const ents = new Map();
  for (const se of SAMPLE.entities) {
    const e = { id: uid(), name: se.name, attrs: se.attrs.map((a) => ({ id: uid(), name: a })) };
    ents.set(se.name, e);
    P.cand.entities.push(e);
  }
  const rels = [];
  for (const sr of SAMPLE.rels) {
    const r = { id: uid(), name: sr.name, a: ents.get(sr.a).id, b: ents.get(sr.b).id, endA: sr.endA, endB: sr.endB, attrs: sr.attrs.map((a) => ({ id: uid(), name: a })) };
    rels.push(r);
    P.cand.rels.push(r);
  }
  // Markierungen im Text suchen (Entitäten, Attribute, Beziehungen)
  const taken = [];
  const mark = (word, kind, ref, from = 0) => {
    const lower = P.text.toLowerCase();
    let pos = from;
    while ((pos = lower.indexOf(word.toLowerCase(), pos)) >= 0) {
      const e = pos + word.length;
      if (!taken.some((m) => pos < m.e && e > m.s) && !/[A-Za-zÄÖÜäöüß]/.test(P.text[e] ?? ' ') ) { const m = { id: uid(), s: pos, e, kind, ref, txt: P.text.slice(pos, e) }; taken.push(m); return; }
      pos = e;
    }
  };
  for (const e of P.cand.entities) { mark(e.name, 'e', e.id); for (const a of e.attrs) mark(a.name, 'a', a.id); }
  for (const r of P.cand.rels) { mark(r.name, 'r', r.id); for (const a of r.attrs) mark(a.name, 'a', a.id); }
  P.marks = taken;
  return P;
}

/* ---------- Projekt aus einer Datenbank (.vylarisdb) ableiten ---------- */

const GENERIC_OF = [[/^(int|integer|bigint|smallint|tinyint)/i, 'Ganzzahl'], [/^(bool)/i, 'Ja/Nein'], [/^(datetime|timestamp)/i, 'Zeitstempel'], [/^date/i, 'Datum'], [/^(real|float|double|numeric|decimal)/i, 'Dezimalzahl'], [/^blob/i, 'Binär'], [/^text/i, 'Langtext'], [/^(varchar|char|nchar|nvarchar|string)/i, 'Text']];
export const genericType = (t) => { for (const [re, g] of GENERIC_OF) if (re.test(String(t || ''))) return g; return GENERIC.includes(t) ? t : 'Text'; };
const prettyName = (n) => String(n).replace(/_+/g, ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * Erzeugt aus dem Schema einer Datenbank ein Workflow-Projekt: das logische Modell ist das Schema selbst,
 * das konzeptionelle Modell wird daraus abgeleitet (Zwischentabellen werden zu n:m-Beziehungen).
 */
export function projectFromDatabase(payload) {
  const name = payload.name || 'Aus Datenbank';
  const P = newProject(name);
  const tables = JSON.parse(JSON.stringify(payload.model.tables));
  const rels = JSON.parse(JSON.stringify(payload.model.rels || []));
  for (const t of tables) for (const c of t.cols) c.type = genericType(c.type);
  const byId = new Map(tables.map((t) => [t.id, t]));
  const fkCols = (t) => new Set(rels.filter((r) => r.child.t === t.id).flatMap((r) => [r.child.c, ...(r.more || []).map((m) => m.c)]));
  // Zwischentabellen: Primärschlüssel nur aus Fremdschlüsseln zweier Eltern
  const junction = new Map();
  for (const t of tables) {
    const own = rels.filter((r) => r.child.t === t.id && r.parent.t !== t.id);
    const fk = fkCols(t), pk = t.cols.filter((c) => c.pk);
    if (own.length === 2 && pk.length >= 2 && pk.every((c) => fk.has(c.id)) && !rels.some((r) => r.parent.t === t.id)) junction.set(t.id, own);
  }
  const ents = new Map();
  tables.forEach((t, i) => {
    if (junction.has(t.id)) return;
    const fk = fkCols(t);
    const e = newEntity(prettyName(t.name), t.x || 0, t.y || 0, t.color || D.COLORS[i % D.COLORS.length]);
    e.attrs = t.cols.filter((c) => !fk.has(c.id)).map((c) => newAttr(prettyName(c.name), { key: !!c.pk, req: !!c.nn && !c.pk, uniq: !!c.uq && !c.pk }));
    ents.set(t.id, e);
    P.concept.entities.push(e);
  });
  for (const r of rels) {
    if (junction.has(r.child.t)) continue;
    const a = ents.get(r.parent.t), b = ents.get(r.child.t);
    if (!a || !b) continue;
    const childCol = byId.get(r.child.t)?.cols.find((c) => c.id === r.child.c);
    P.concept.rels.push(newCRel(a.id, b.id, '', { endA: r.pEnd || 'one', endB: r.cEnd || (childCol?.uq ? 'zeroOne' : 'zeroMany') }));
  }
  for (const [tid, own] of junction) {
    const t = byId.get(tid), a = ents.get(own[0].parent.t), b = ents.get(own[1].parent.t);
    if (!a || !b) continue;
    const fk = fkCols(t);
    P.concept.rels.push(newCRel(a.id, b.id, t.name.replace(/_/g, ' '), { endA: 'zeroMany', endB: 'zeroMany', attrs: t.cols.filter((c) => !fk.has(c.id)).map((c) => newAttr(prettyName(c.name))) }));
  }
  if (P.concept.entities.length) {
    const pos = layoutConcept(P.concept);
    // vorhandene Positionen der Tabellen bleiben, wenn sie plausibel sind, sonst automatisch anordnen
    if (P.concept.entities.every((e) => !e.x && !e.y)) P.concept.entities.forEach((e) => { const q = pos.get(e.id); if (q) { e.x = q.x; e.y = q.y; } });
    else P.concept.entities.forEach((e) => { const q = pos.get(e.id); if (q) { e.x = q.x; e.y = q.y; } });
  }
  P.logical = { v: 1, name, tables, rels, view: null };
  P.logicalEdited = true;
  P.stage = 'logical';
  return P;
}

/* ---------- Dateiformat .vylarisworkflow ---------- */
// Aufbau wie bei .vylarisdb: "VYLARISWF" | Version | Kompression | JSON (gzip). Das alte JSON-Format (.vylariswf) lässt sich weiterhin einlesen.

export const WF_MAGIC = 'VYLARISWF';
export const WF_DEFAULT_EXT = 'vylarisworkflow';

export async function exportWorkflow(project, appName = 'VylarisDB Studio') {
  const { thumb, ...rest } = project;
  const payload = { format: 'vylarisworkflow', version: 1, app: appName, exportedAt: new Date().toISOString(), name: project.name, ...(D.validThumb(thumb) ? { thumb } : {}), project: rest };
  return D.packContainer(WF_MAGIC, payload);
}

/** Liest .vylarisworkflow (binär) oder das alte JSON-Format. Gibt { project, thumb } zurück. */
export async function parseWorkflow(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let payload;
  if (new TextDecoder().decode(u8.subarray(0, WF_MAGIC.length)) === WF_MAGIC) payload = await D.unpackContainer(u8, WF_MAGIC);
  else {
    try { const j = JSON.parse(new TextDecoder().decode(u8)); payload = j.format === 'vylariswf' ? { project: j.project } : j; } catch (e) { payload = null; }
  }
  if (!payload || !payload.project || !payload.project.concept) throw new Error('Das ist keine Workflow-Projektdatei.');
  const thumb = D.validThumb(payload.thumb) ? payload.thumb : (D.validThumb(payload.project.thumb) ? payload.project.thumb : null);
  return { project: payload.project, thumb };
}

/* ---------- Speicher (eigene IndexedDB, getrennt vom Hauptsystem) ---------- */

let idbp = null;
const idb = () => (idbp ||= new Promise((res, rej) => {
  const r = indexedDB.open('vylarisdb-workflow', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('projects', { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}));
const tx = (mode, fn) => idb().then((d) => new Promise((res, rej) => {
  const t = d.transaction('projects', mode);
  const r = fn(t.objectStore('projects'));
  t.oncomplete = () => res(r && 'result' in r ? r.result : undefined);
  t.onerror = () => rej(t.error);
  t.onabort = () => rej(t.error);
}));
export const saveProject = (p) => { p.updatedAt = Date.now(); return tx('readwrite', (s) => s.put(JSON.parse(JSON.stringify(p)))); };
export const getProject = (id) => tx('readonly', (s) => s.get(id));
export const listProjects = () => tx('readonly', (s) => s.getAll());
export const deleteProject = (id) => tx('readwrite', (s) => s.delete(id));
