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
    return [...groups.values()].map((g) => ({ pk: g.pk, attrs: new Set([...g.pk, ...g.attrs]) }));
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

  root.NFCore = { closure, minimalKeyPart, derive2NF, derive3NF, gradeTables, foreignKeys, toSQL, setEq, snake };
  if (typeof module !== 'undefined') module.exports = root.NFCore;
})(typeof window !== 'undefined' ? window : globalThis);
