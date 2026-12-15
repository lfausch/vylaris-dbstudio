/* nf-core.js – Logik des Normalformen-Trainers (ohne Oberfläche, testbar in Node). */
(function (root) {
  'use strict';

  const setEq = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

  /** Hülle einer Attributmenge unter den funktionalen Abhängigkeiten. */
  function closure(attrs, fds) {
    const c = new Set(attrs);
    let ch = true;
    while (ch) {
      ch = false;
      for (const f of fds) {
        if (f.from.every((a) => c.has(a)) && !f.to.every((a) => c.has(a))) { f.to.forEach((a) => c.add(a)); ch = true; }
      }
    }
    return c;
  }

  const subsets = (arr) => {
    const out = [];
    for (let m = 1; m < (1 << arr.length); m++) out.push(arr.filter((_, i) => m & (1 << i)));
    return out.sort((a, b) => a.length - b.length);
  };

  /** Kleinste Teilmenge des Schlüssels, die das Attribut bestimmt. */
  function minimalKeyPart(attr, key, fds) {
    for (const s of subsets(key)) if (closure(s, fds).has(attr)) return s;
    return key;
  }

  /** 2NF aus den Abhängigkeiten rechnen (Vergleich für den Test). */
  function derive2NF(ex) {
    const nonkey = ex.cols.map((c) => c[0]).filter((a) => !ex.key.includes(a));
    const groups = new Map();
    for (const a of nonkey) {
      const part = minimalKeyPart(a, ex.key, ex.fds);
      const k = part.join('|');
      if (!groups.has(k)) groups.set(k, { pk: part, attrs: [] });
      groups.get(k).attrs.push(a);
    }
    const out = [...groups.values()].map((g) => ({ pk: g.pk, attrs: new Set([...g.pk, ...g.attrs]) }));
    if (!out.some((t) => setEq(new Set(t.pk), new Set(ex.key)))) out.push({ pk: ex.key, attrs: new Set(ex.key) });
    return out;
  }

  /** 3NF (Synthese): eine Tabelle je Determinante, Schlüsselattribute bleiben zusammen. */
  function derive3NF(ex) {
    const out = [];
    const dets = new Map();
    for (const f of ex.fds) {
      const k = f.from.join('|');
      if (!dets.has(k)) dets.set(k, { pk: f.from, to: new Set() });
      f.to.forEach((a) => dets.get(k).to.add(a));
    }
    for (const d of dets.values()) out.push({ pk: d.pk, attrs: new Set([...d.pk, ...d.to]) });
    return out;
  }

  const norm = (t) => ({ pk: new Set(t.pk), attrs: new Set(t.attrs) });

  /** Vergleicht die Tabellen der Lernenden mit der Lösung. Namen zählen nicht. */
  function gradeTables(stu, sol) {
    const S = stu.map(norm).filter((t) => t.attrs.size > 0);
    const T = sol.map(norm);
    const usedSol = new Set();
    const items = S.map(() => null);
    S.forEach((s, i) => {
      const j = T.findIndex((t, idx) => !usedSol.has(idx) && setEq(t.attrs, s.attrs) && setEq(t.pk, s.pk));
      if (j >= 0) { usedSol.add(j); items[i] = { status: 'ok', sol: j }; }
    });
    S.forEach((s, i) => {
      if (items[i]) return;
      let best = -1, bj = -1;
      T.forEach((t, j) => {
        if (usedSol.has(j)) return;
        const inter = [...s.attrs].filter((a) => t.attrs.has(a)).length;
        const sc = inter / (s.attrs.size + t.attrs.size - inter);
        if (sc > best) { best = sc; bj = j; }
      });
      if (bj < 0) { items[i] = { status: 'extra' }; return; }
      const t = T[bj];
      if (setEq(t.attrs, s.attrs)) { items[i] = { status: 'key', sol: bj }; return; }
      items[i] = {
        status: 'cols', sol: bj,
        missing: [...t.attrs].filter((a) => !s.attrs.has(a)),
        extra: [...s.attrs].filter((a) => !t.attrs.has(a)),
      };
    });
    const ok = items.length === T.length && items.every((x) => x.status === 'ok');
    const covered = new Set(S.flatMap((s) => [...s.attrs]));
    return { ok, items, solved: items.filter((x) => x.status === 'ok').length, expected: T.length, count: S.length, covered };
  }

  /** Fremdschlüssel einer Lösung: Spalten, die in einer anderen Tabelle der Primärschlüssel sind. */
  function foreignKeys(tables) {
    const res = [];
    for (const t of tables) {
      for (const u of tables) {
        if (u === t) continue;
        const f = u.pk;
        if (f.every((a) => t.attrs.includes(a)) && !(f.length === t.pk.length && f.every((a) => t.pk.includes(a)))) {
          res.push({ table: t.name, cols: f, ref: u.name });
        }
      }
    }
    return res;
  }

  const snake = (s) => s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue')
    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase();

  /** CREATE TABLE-Anweisungen für die Lösung (Datentypen aus den Beispielwerten). */
  function toSQL(ex, tables) {
    const colName = Object.fromEntries(ex.cols.map((c) => [c[0], snake(c[1])]));
    const idx = Object.fromEntries(ex.cols.map((c, i) => [c[0], i]));
    const type = (id) => {
      const vals = ex.rows.map((r) => r[idx[id]]);
      if (vals.every((v) => typeof v === 'number' || /^-?\d+$/.test(String(v)))) return 'INTEGER';
      if (vals.every((v) => /^-?\d+\.\d+$/.test(String(v)))) return 'REAL';
      return 'TEXT';
    };
    const fks = foreignKeys(tables);
    return tables.map((t) => {
      const lines = t.attrs.map((a) => `  ${colName[a]} ${type(a)}${t.pk.length === 1 && t.pk[0] === a ? ' PRIMARY KEY' : ''}`);
      if (t.pk.length > 1) lines.push(`  PRIMARY KEY (${t.pk.map((a) => colName[a]).join(', ')})`);
      fks.filter((f) => f.table === t.name).forEach((f) => {
        const ref = tables.find((x) => x.name === f.ref);
        lines.push(`  FOREIGN KEY (${f.cols.map((a) => colName[a]).join(', ')}) REFERENCES ${snake(ref.name)} (${ref.pk.map((a) => colName[a]).join(', ')})`);
      });
      return `CREATE TABLE ${snake(t.name)} (\n${lines.join(',\n')}\n);`;
    }).join('\n\n');
  }


  /* ---------- Eigene Dateien: unnormalisierte .vylarisdb einlesen und daraus eine Aufgabe bauen ---------- */

  const MAGIC = 'VYLARISDB';
  async function gunzip(u8) {
    const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  /** Liest eine .vylarisdb-Datei (Container: MAGIC | Version | Kompression | JSON) und liefert die Tabellen mit Datensätzen. */
  async function readVylaris(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (new TextDecoder().decode(u8.subarray(0, MAGIC.length)) !== MAGIC) throw new Error('Das ist keine gültige VylarisDB-Datei.');
    const flag = u8[MAGIC.length + 1];
    let body = u8.subarray(MAGIC.length + 2);
    if (flag === 1) body = await gunzip(body);
    const payload = JSON.parse(new TextDecoder().decode(body));
    if (payload.format !== 'vylarisdb' || !payload.model || !Array.isArray(payload.model.tables)) throw new Error('Die Datei ist beschädigt.');
    const tables = payload.model.tables.map((t) => {
      const d = payload.data && payload.data[t.id];
      const idx = d ? t.cols.map((c) => d.cols.indexOf(c.id)) : [];
      return {
        name: t.name, cols: t.cols.map((c) => c.name),
        rows: d ? d.rows.map((r) => idx.map((i) => (i >= 0 ? r[i] : null))) : [],
      };
    });
    return { name: payload.name || '', tables };
  }

  // Trenner für Mehrfachwerte: Strichpunkt, senkrechter Strich, Zeilenumbruch, Komma (nicht in Dezimalzahlen wie 14,50)
  const SPLIT = /\s*(?:;|\||\r?\n|,(?=\s|\D))\s*/;
  function splitCell(v) {
    if (v === null || v === undefined) return [''];
    if (typeof v !== 'string') return [String(v)];
    const parts = v.split(SPLIT).map((x) => x.trim()).filter((x) => x !== '');
    return parts.length ? parts : [''];
  }
  const detectMulti = (table) => table.cols.map((_, i) => i).filter((i) => table.rows.some((r) => splitCell(r[i]).length > 1));

  const MAX_ROWS = 400, MAX_COLS = 14;

  /** Alle minimalen eindeutigen Attributmengen (bis 3 Attribute) = Schlüsselkandidaten. */
  function candidateKeys(ids, rows) {
    const idx = Object.fromEntries(ids.map((a, i) => [a, i]));
    const uniq = (set) => new Set(rows.map((r) => set.map((a) => r[idx[a]]).join('\u0001'))).size === rows.length;
    const found = [];
    const combos = (k) => {
      const out = [];
      const rec = (start, cur) => { if (cur.length === k) { out.push(cur.slice()); return; } for (let i = start; i < ids.length; i++) { cur.push(ids[i]); rec(i + 1, cur); cur.pop(); } };
      rec(0, []);
      return out;
    };
    for (let k = 1; k <= 3; k++) {
      for (const c of combos(k)) {
        if (found.some((f) => f.every((a) => c.includes(a)))) continue;   // enthält schon einen Schlüssel: nicht minimal
        if (uniq(c)) found.push(c);
      }
    }
    return found;
  }

  /** Funktionale Abhängigkeiten aus den Daten (X -> A), mit X ein Attribut oder Teil eines dreiteiligen Schlüssels. */
  function discoverFDs(ids, rows, cands) {
    const idx = Object.fromEntries(ids.map((a, i) => [a, i]));
    const distinct = (set) => new Set(rows.map((r) => set.map((a) => r[idx[a]]).join('\u0001'))).size;
    const lhs = [];
    ids.forEach((a) => { const d = distinct([a]); if (d > 1 && d < rows.length) lhs.push([a]); });
    cands.filter((k) => k.length === 3).forEach((k) => {
      [[0, 1], [0, 2], [1, 2]].forEach(([i, j]) => lhs.push([k[i], k[j]]));
    });
    const seen = new Set(), out = [];
    for (const X of lhs) {
      const key = X.join('|'); if (seen.has(key)) continue; seen.add(key);
      if (distinct(X) === rows.length) continue;           // eindeutig = Schlüssel, kein Beleg für eine Abhängigkeit
      const groups = new Map();
      rows.forEach((r) => { const k = X.map((a) => r[idx[a]]).join('\u0001'); (groups.get(k) || groups.set(k, []).get(k)).push(r); });
      for (const A of ids) {
        if (X.includes(A) || distinct([A]) === 1) continue;
        if (X.length === 2 && X.some((x) => out.some((f) => f.from.length === 1 && f.from[0] === x && f.to[0] === A))) continue;
        let ok = true;
        for (const g of groups.values()) { if (g.some((r) => r[idx[A]] !== g[0][idx[A]])) { ok = false; break; } }
        if (ok) out.push({ from: X, to: [A], sup: [...groups.values()].filter((g) => g.length > 1).length });
      }
    }
    return out;
  }

  const idLike = (name) => /(nr|id|nummer|code|key|plz|kürzel|kuerzel)\.?$/i.test(String(name).trim());

  /** Gegenseitige Abhängigkeiten (A <-> B) sind Zufall oder Gleichwertigkeit: nur eine Richtung behalten (Schlüsselname vor früherem Attribut). */
  function breakMutual(fds, ids, nameOf) {
    const has = (list, x, a) => list.some((f) => f.from.length === 1 && f.from[0] === x && f.to[0] === a);
    const demoted = new Map();                      // x -> bevorzugter Partner y (y <-> x)
    const keep = fds.filter((f) => {
      if (f.from.length !== 1) return true;
      const x = f.from[0], a = f.to[0];
      if (!has(fds, a, x)) return true;
      const xi = idLike(nameOf[x]), ai = idLike(nameOf[a]);
      const win = xi !== ai ? xi : ids.indexOf(x) < ids.indexOf(a);
      if (!win) demoted.set(x, a);
      return win;
    });
    // Abhängigkeiten, die vom zurückgestuften Partner ausgehen, sind gleichwertig zu denen des bevorzugten Partners.
    return keep.filter((f) => {
      if (f.from.length !== 1 || !demoted.has(f.from[0])) return true;
      const y = demoted.get(f.from[0]);
      return !(has(keep, y, f.to[0]) || f.to[0] === y);
    });
  }

  /** Vorbelegung: Eine erkannte Abhängigkeit gilt als sinnvoll, wenn die linke Seite ein Schlüsselname ist
      oder wenn weder links noch rechts ein Schlüsselname steht und sie sich mindestens zweimal bestätigt. */
  function defaultOn(f, nameOf) {
    const l = f.from.some((a) => idLike(nameOf[a])), r = idLike(nameOf[f.to[0]]);
    if (l) return true;
    return !r && f.sup >= 2;
  }

  /** Entfernt Abhängigkeiten, die sich aus anderen ergeben (A -> B -> C macht A -> C überflüssig). */
  function reduceFDs(fds) {
    let cur = fds.slice();
    for (const f of fds) {
      const rest = cur.filter((g) => g !== f);
      if (closure(f.from, rest).has(f.to[0])) cur = rest;
    }
    return cur;
  }

  /** Baut aus einer Tabelle mit Datensätzen eine Übungsaufgabe (noch ohne gewählten Schlüssel). */
  function buildCustom(table, multiIdx, name) {
    const errors = [], warnings = [];
    if (table.cols.length < 2) errors.push('Die Tabelle hat nur ein Attribut.');
    if (table.cols.length > MAX_COLS) errors.push(`Die Tabelle hat ${table.cols.length} Attribute. Es sind höchstens ${MAX_COLS} möglich.`);
    if (table.rows.length < 3) errors.push('Die Tabelle braucht mindestens 3 Datensätze, damit sich Abhängigkeiten erkennen lassen.');
    if (table.rows.length > MAX_ROWS) errors.push(`Die Tabelle hat ${table.rows.length} Datensätze. Es sind höchstens ${MAX_ROWS} möglich.`);
    if (errors.length) return { errors, warnings };
    const ids = table.cols.map((_, i) => 'a' + i);
    const multi = new Set(multiIdx);
    const raw = { cols: table.cols.slice(), rows: [] }, rows = [];
    for (let r = 0; r < table.rows.length; r++) {
      const cells = table.rows[r].map((v, i) => (multi.has(i) ? splitCell(v) : [v === null || v === undefined ? '' : String(v)]));
      const counts = [...multi].map((i) => cells[i].length), n = counts.length ? Math.max(...counts) : 1;
      if (counts.some((c) => c !== n)) {
        errors.push(`Datensatz ${r + 1}: Die Mehrfachwert-Attribute enthalten unterschiedlich viele Werte (${[...multi].map((i) => `${table.cols[i]}: ${cells[i].length}`).join(', ')}). Dann lassen sich die Werte nicht zuordnen.`);
        break;
      }
      raw.rows.push(table.rows[r].map((v, i) => (multi.has(i) && cells[i].length > 1 ? cells[i] : (v === null || v === undefined ? '' : String(v)))));
      for (let k = 0; k < n; k++) rows.push(table.rows[r].map((v, i) => (multi.has(i) ? cells[i][k] : (v === null || v === undefined ? '' : String(v)))));
    }
    if (errors.length) return { errors, warnings };
    const cands = candidateKeys(ids, rows);
    if (!cands.length) return { errors: ['Es gibt keine Attributkombination (bis 3 Attribute), die jeden Datensatz eindeutig macht. Vermutlich gibt es doppelte Datensätze.'], warnings };
    if (rows.length < 5) warnings.push('Mit wenigen Datensätzen entstehen leicht zufällige Abhängigkeiten. Prüfe die erkannten Abhängigkeiten unten.');
    const nameOf = Object.fromEntries(ids.map((id, i) => [id, table.cols[i]]));
    const fds = breakMutual(discoverFDs(ids, rows, cands), ids, nameOf);
    fds.forEach((f) => { f.on = defaultOn(f, nameOf); });
    const ex = {
      id: 'custom', custom: true, title: name, tag: 'Eigene Datei', level: 0, story: '',
      raw, cols: ids.map((id, i) => [id, table.cols[i]]), rows,
      nf1: { bad: [...multi].map((i) => table.cols[i]), fix: 'rows' },
      keys: cands, fdsFound: fds,
    };
    return { ex, errors, warnings, rowsRaw: table.rows.length, rowsExpanded: rows.length };
  }

  /** Legt den gewählten Schlüssel fest und rechnet daraus Teilabhängigkeiten sowie die Lösungen für 2. NF und 3. NF aus. */
  function applyKey(ex, key, fdsSel) {
    const ids = ex.cols.map((c) => c[0]), N = Object.fromEntries(ex.cols);
    const nonkey = ids.filter((a) => !key.includes(a));
    const fds = (fdsSel || ex.fdsFound.filter((f) => f.on)).concat([{ from: key, to: nonkey }]);
    ex.key = key; ex.fds = fds;
    const pkName = (pk) => 'T_' + pk.map((a) => N[a].replace(/\s+/g, '')).join('_');
    const uniqueName = (tabs, nm) => { let n = nm, i = 2; while (tabs.some((t) => t.name === n)) n = nm + '_' + i++; return n; };
    ex.dep2 = {};
    nonkey.forEach((a) => { ex.dep2[a] = key.length === 1 ? key : minimalKeyPart(a, key, fds); });
    // 2. NF
    const t2 = [];
    if (key.length === 1) t2.push({ name: '', pk: key, attrs: ids.slice() });
    else derive2NF({ cols: ex.cols, key, fds }).forEach((t) => t2.push({ name: '', pk: t.pk, attrs: [...t.attrs] }));
    t2.forEach((t) => { t.attrs = ids.filter((a) => t.attrs.includes(a)); t.name = uniqueName(t2.filter((x) => x.name), pkName(t.pk)); });
    ex.t2 = t2;
    // 3. NF: unmittelbare Determinante je Nichtschlüsselattribut
    ex.det3 = {};
    const cl = Object.fromEntries(ids.map((a) => [a, closure([a], fds)]));
    t2.forEach((t) => {
      const nk = t.attrs.filter((a) => !t.pk.includes(a));
      const klass = (a) => nk.filter((y) => cl[a].has(y) && cl[y].has(a));
      nk.forEach((a) => {
        const k = klass(a), rep = k.length ? k[0] : a;
        if (a !== rep && nk.indexOf(rep) <= nk.indexOf(a)) { ex.det3[a] = rep; return; }
        const cand = nk.filter((x) => !k.includes(x) && cl[x].has(a) && !t.pk.every((p) => cl[x].has(p)));
        cand.sort((x, y) => cl[x].size - cl[y].size || nk.indexOf(x) - nk.indexOf(y));
        ex.det3[a] = cand.length ? cand[0] : 'key';
      });
    });
    const t3 = [];
    t2.forEach((t) => {
      const nk = t.attrs.filter((a) => !t.pk.includes(a));
      const main = t.pk.concat(nk.filter((a) => ex.det3[a] === 'key'));
      t3.push({ name: '', pk: t.pk, attrs: ids.filter((a) => main.includes(a)) });
      const dets = [...new Set(nk.map((a) => ex.det3[a]).filter((d) => d !== 'key'))];
      dets.forEach((x) => t3.push({ name: '', pk: [x], attrs: ids.filter((a) => a === x || nk.some((b) => b === a && ex.det3[b] === x)) }));
    });
    t3.forEach((t) => { t.name = uniqueName(t3.filter((x) => x.name), pkName(t.pk)); });
    ex.t3 = t3;
    // Erklärungen
    const nm = (arr) => arr.map((a) => N[a]).join(' + ');
    ex.why = {}; ex.why3 = {};
    nonkey.forEach((a) => {
      const part = ex.dep2[a];
      ex.why[a] = key.length === 1 ? '' : part.length < key.length
        ? `${N[a]} ist schon durch ${nm(part)} bestimmt (${nm(part)} → ${N[a]}). Das ist eine partielle Abhängigkeit, denn der Rest des Schlüssels wird nicht gebraucht.`
        : `${N[a]} ist erst durch den Gesamtschlüssel (${nm(key)}) bestimmt, also voll funktional abhängig.`;
      const d = ex.det3[a];
      ex.why3[a] = d === 'key' ? 'Hängt direkt vom Primärschlüssel ab.' : `${N[a]} hängt indirekt über ${N[d]} am Primärschlüssel (${N[d]} → ${N[a]}): transitive Abhängigkeit.`;
    });
    return ex;
  }

  root.NFCore = { idLike, breakMutual, readVylaris, splitCell, detectMulti, candidateKeys, discoverFDs, reduceFDs, buildCustom, applyKey, closure, minimalKeyPart, derive2NF, derive3NF, gradeTables, foreignKeys, toSQL, setEq, snake };
  if (typeof module !== 'undefined') module.exports = root.NFCore;
})(typeof window !== 'undefined' ? window : globalThis);
