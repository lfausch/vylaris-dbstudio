// sqlhelp.js – SQL-Helfer ohne Oberfläche (läuft im Browser und in Node):
//   explainSQL()  verbale Vorschau auf Deutsch
//   suggest()     Autocomplete-Vorschläge passend zum Kontext
//   buildSQL()    SQL aus einer Builder-Beschreibung erzeugen
//   literal()     Wert passend zum Spaltentyp als SQL-Literal

export const KEYWORDS = ('select from where insert into values update set delete create table alter drop add column primary key foreign references not null unique default autoincrement and or in is like glob between order by group having limit offset join inner left right outer cross on as distinct union all intersect except case when then else end exists pragma begin commit rollback transaction index view trigger if check constraint cascade restrict action no asc desc using natural with replace rename to returning').split(' ');

export const TYPES = ['INTEGER', 'TEXT', 'REAL', 'NUMERIC', 'BLOB', 'VARCHAR(100)', 'CHAR(1)', 'BOOLEAN', 'DATE', 'DATETIME', 'TIME', 'DECIMAL(10,2)'];

export const FUNCS = [
  ['COUNT(', 'Anzahl der Zeilen'], ['SUM(', 'Summe'], ['AVG(', 'Durchschnitt'], ['MIN(', 'kleinster Wert'], ['MAX(', 'grösster Wert'],
  ['LENGTH(', 'Länge eines Textes'], ['UPPER(', 'Grossbuchstaben'], ['LOWER(', 'Kleinbuchstaben'], ['ROUND(', 'Runden'],
  ['COALESCE(', 'erster Wert, der nicht NULL ist'], ["DATE('now')", 'heutiges Datum'], ['SUBSTR(', 'Teil eines Textes'], ['IFNULL(', 'Ersatzwert für NULL'],
];

const isNum = (s) => /^[+-]?\d+(\.\d+)?$/.test(String(s).trim());
export const qname = (n) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) && !KEYWORDS.includes(String(n).toLowerCase()) ? n : `"${String(n).replace(/"/g, '""')}"`);
const lc = (s) => String(s ?? '').toLowerCase();

/* ===================================================================
   Tokenizer
   =================================================================== */

export function tokenize(sql) {
  const out = [];
  const re = /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*'?)|("(?:[^"]|"")*"?)|(`[^`]*`?)|(\[[^\]]*\]?)|(\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(<>|!=|<=|>=|\|\||[=<>+\-*/%])|([(),;.?])|(\s+)|(.)/g;
  let m;
  while ((m = re.exec(sql))) {
    const i = m.index, j = i + m[0].length;
    if (m[1] || m[10]) continue;
    if (m[2] !== undefined) out.push({ t: 'str', v: m[2].replace(/^'|'$/g, '').replace(/''/g, "'"), i, j });
    else if (m[3] !== undefined) out.push({ t: 'id', v: m[3].replace(/^"|"$/g, '').replace(/""/g, '"'), i, j, q: true });
    else if (m[4] !== undefined) out.push({ t: 'id', v: m[4].replace(/`/g, ''), i, j, q: true });
    else if (m[5] !== undefined) out.push({ t: 'id', v: m[5].replace(/^\[|\]$/g, ''), i, j, q: true });
    else if (m[6] !== undefined) out.push({ t: 'num', v: m[6], i, j });
    else if (m[7] !== undefined) out.push({ t: 'w', v: m[7], l: m[7].toLowerCase(), i, j });
    else if (m[8] !== undefined) out.push({ t: 'op', v: m[8], i, j });
    else if (m[9] !== undefined) out.push({ t: 'p', v: m[9], i, j });
    else out.push({ t: 'x', v: m[11], i, j });
  }
  return out;
}

/** Zerlegt ein Skript an Semikolons ausserhalb von Texten. */
export function splitStatements(sql) {
  const toks = tokenize(sql);
  const parts = [];
  let start = 0;
  for (const t of toks) {
    if (t.t === 'p' && t.v === ';') { parts.push(sql.slice(start, t.i)); start = t.j; }
  }
  parts.push(sql.slice(start));
  return parts.map((s) => s.trim()).filter(Boolean);
}

/* ===================================================================
   Verbale Erklärung
   =================================================================== */

const TYPE_DE = [
  [/^(int|integer|bigint|smallint|tinyint|mediumint)/, 'Ganzzahl'],
  [/^(real|float|double)/, 'Kommazahl'],
  [/^(numeric|decimal)/, 'Dezimalzahl'],
  [/^(bool)/, 'Ja/Nein-Wert'],
  [/^(datetime|timestamp)/, 'Datum mit Uhrzeit'],
  [/^date/, 'Datum'],
  [/^time/, 'Uhrzeit'],
  [/^blob/, 'Binärdaten'],
  [/^(text|varchar|char|nchar|nvarchar|clob|string)/, 'Text'],
];
export function typeDe(type) {
  const t = lc(type).trim();
  if (!t) return 'beliebiger Typ';
  for (const [re, name] of TYPE_DE) if (re.test(t)) {
    const len = t.match(/\(\s*(\d+)\s*\)/);
    return len && name === 'Text' ? `Text, bis ${len[1]} Zeichen` : name;
  }
  return type;
}

const B = (s) => `**${s}**`;

class P {
  constructor(sql) { this.sql = sql; this.toks = tokenize(sql); this.p = 0; }
  get cur() { return this.toks[this.p]; }
  peek(n = 0) { return this.toks[this.p + n]; }
  eof() { return this.p >= this.toks.length; }
  kw(...ws) { const t = this.cur; return !!t && t.t === 'w' && ws.includes(t.l); }
  kwAt(n, ...ws) { const t = this.peek(n); return !!t && t.t === 'w' && ws.includes(t.l); }
  eat(...ws) { if (this.kw(...ws)) { this.p++; return true; } return false; }
  punct(v) { const t = this.cur; return !!t && t.t === 'p' && t.v === v; }
  eatP(v) { if (this.punct(v)) { this.p++; return true; } return false; }
  op(...vs) { const t = this.cur; return !!t && t.t === 'op' && vs.includes(t.v); }
  ident() {
    const t = this.cur;
    if (!t || (t.t !== 'w' && t.t !== 'id')) return null;
    this.p++;
    let name = t.v;
    if (this.punct('.') && this.peek(1) && (this.peek(1).t === 'w' || this.peek(1).t === 'id')) { this.p++; name = this.cur.v; this.p++; }
    return name;
  }
  /** Liest "a" oder "t.a" und liefert {t, c}. */
  qualified() {
    const t = this.cur;
    if (!t || (t.t !== 'w' && t.t !== 'id')) return null;
    this.p++;
    if (this.punct('.') && this.peek(1) && (this.peek(1).t === 'w' || this.peek(1).t === 'id' || (this.peek(1).t === 'op' && this.peek(1).v === '*'))) {
      this.p++; const c = this.cur.v; this.p++;
      return { t: t.v, c };
    }
    return { t: null, c: t.v };
  }
  /** Rohtext bis zur schliessenden Klammer (Position steht nach "("). */
  balanced() {
    let depth = 1; const start = this.p;
    while (!this.eof()) {
      const t = this.cur;
      if (t.t === 'p' && t.v === '(') depth++;
      if (t.t === 'p' && t.v === ')') { depth--; if (!depth) break; }
      this.p++;
    }
    const slice = this.toks.slice(start, this.p);
    this.eatP(')');
    return slice;
  }
}

/** Wert (Literal, Spalte, Ausdruck) für die Anzeige. */
function showTokens(toks) {
  if (!toks.length) return '';
  if (toks.length === 1) {
    const t = toks[0];
    if (t.t === 'str') return `„${t.v}“`;
    if (t.t === 'num') return t.v;
    if (t.t === 'w' && t.l === 'null') return 'NULL (leer)';
    if (t.t === 'w' && ['true', 'false'].includes(t.l)) return t.l === 'true' ? 'wahr' : 'falsch';
    if (t.t === 'w' && t.l === 'current_date') return 'das heutige Datum';
    if (t.t === 'w' && t.l === 'current_timestamp') return 'Datum und Zeit von jetzt';
    if (t.t === 'p' && t.v === '?') return 'ein noch einzusetzender Wert';
    return B(t.v);
  }
  let s = '';
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], prev = toks[i - 1];
    let v = t.t === 'str' ? `„${t.v}“` : t.v;
    if (t.t === 'id' || (t.t === 'w' && !KEYWORDS.includes(t.l) && !(toks[i + 1] && toks[i + 1].v === '('))) v = B(t.v);
    const noSpace = !prev || (t.t === 'p' && (t.v === ')' || t.v === ',' || t.v === '.')) || (prev.t === 'p' && (prev.v === '(' || prev.v === '.')) || (t.t === 'p' && t.v === '(' && prev.t === 'w');
    s += (noSpace ? '' : ' ') + v;
  }
  return s;
}

const CMP = { '=': 'ist gleich', '<>': 'ist ungleich', '!=': 'ist ungleich', '>': 'ist grösser als', '>=': 'ist mindestens', '<': 'ist kleiner als', '<=': 'ist höchstens' };

/** Bedingung (WHERE, ON, HAVING) in Klartext. Gibt Text zurück, liest bis Klauselende. */
function parseCond(p, stop) {
  const isStop = () => p.eof() || p.punct(')') || p.punct(';') || p.punct(',') || p.kw(...stop);
  const operand = () => {
    const toks = [];
    let depth = 0;
    while (!p.eof()) {
      const t = p.cur;
      if (depth === 0 && (isStop() || (t.t === 'op' && CMP[t.v]) || (t.t === 'w' && ['and', 'or', 'like', 'glob', 'in', 'is', 'between', 'not'].includes(t.l)))) break;
      if (t.t === 'p' && t.v === '(') depth++;
      if (t.t === 'p' && t.v === ')') { if (!depth) break; depth--; }
      toks.push(t); p.p++;
    }
    return toks;
  };
  const predicate = () => {
    if (p.eat('not')) return `nicht (${predicate()})`;
    if (p.eat('exists') && p.eatP('(')) { const inner = p.balanced(); return `es gibt Ergebnisse einer Unterabfrage (${showTokens(inner.slice(0, 6))} …)`; }
    if (p.punct('(')) {
      const save = p.p; p.p++;
      const sub = orExpr();
      if (p.eatP(')')) return sub.includes(' oder ') || sub.includes(' und ') ? `(${sub})` : sub;
      p.p = save;
    }
    const left = operand();
    if (!left.length) return '…';
    const L = showTokens(left);
    if (p.op('=', '<>', '!=', '>', '>=', '<', '<=')) {
      const o = p.cur.v; p.p++;
      const right = operand();
      return `${L} ${CMP[o]} ${showTokens(right)}`;
    }
    let neg = false;
    if (p.kw('not')) { neg = true; p.p++; }
    if (p.eat('like', 'glob')) { const r = operand(); return `${L} ${neg ? 'passt nicht auf' : 'passt auf'} das Muster ${showTokens(r)}${/%/.test(r[0]?.v || '') ? ' (% steht für beliebig viele Zeichen)' : ''}`; }
    if (p.eat('in')) {
      if (p.eatP('(')) {
        const inner = p.balanced();
        if (inner[0] && inner[0].l === 'select') return `${L} ${neg ? 'kommt nicht vor' : 'kommt vor'} im Ergebnis einer Unterabfrage`;
        const items = []; let cur = [];
        for (const t of inner) { if (t.t === 'p' && t.v === ',') { items.push(cur); cur = []; } else cur.push(t); }
        if (cur.length) items.push(cur);
        return `${L} ${neg ? 'ist keiner von' : 'ist einer von'}: ${items.map(showTokens).join(', ')}`;
      }
      return `${L} ${neg ? 'ist nicht' : 'ist'} in einer Liste`;
    }
    if (p.eat('between')) { const a = operand(); p.eat('and'); const b = operand(); return `${L} liegt ${neg ? 'nicht ' : ''}zwischen ${showTokens(a)} und ${showTokens(b)}`; }
    if (p.eat('is')) {
      const not = p.eat('not');
      if (p.eat('null')) return `${L} ist ${not ? 'nicht ' : ''}leer (NULL)`;
      const r = operand(); return `${L} ist ${not ? 'nicht ' : ''}${showTokens(r)}`;
    }
    return L;
  };
  const andExpr = () => { const a = [predicate()]; while (p.kw('and')) { p.p++; a.push(predicate()); } return a.join(' und '); };
  const orExpr = () => { const a = [andExpr()]; while (p.kw('or')) { p.p++; a.push(andExpr()); } return a.join(' oder '); };
  return orExpr();
}

const AGG = { count: 'Anzahl', sum: 'Summe', avg: 'Durchschnitt', min: 'kleinster Wert', max: 'grösster Wert' };

function colSummary(def) {
  const bits = [typeDe(def.type)];
  if (def.pk) bits.push('Primärschlüssel');
  if (def.ai) bits.push('wird automatisch hochgezählt');
  if (def.nn && !def.pk) bits.push('Pflichtfeld');
  if (def.uq && !def.pk) bits.push('Werte nur einmal erlaubt');
  if (def.def !== undefined) bits.push(`Standardwert ${def.def}`);
  if (def.ref) bits.push(`verweist auf ${B(def.ref.t)}${def.ref.c ? '.' + B(def.ref.c) : ''}`);
  if (def.check) bits.push('mit Prüfregel');
  return `${B(def.name)} (${bits.join(', ')})`;
}

/** Spaltendefinition ab dem Namen lesen. */
function parseColDef(p) {
  const name = p.ident();
  const def = { name, type: '' };
  const tt = [];
  while (!p.eof() && p.cur.t === 'w' && !['primary', 'not', 'null', 'unique', 'default', 'references', 'check', 'constraint', 'autoincrement', 'collate', 'generated'].includes(p.cur.l)) { tt.push(p.cur.v); p.p++; if (p.punct('(')) { p.p++; tt.push('(' + p.balanced().map((x) => x.v).join(',') + ')'); } }
  def.type = tt.join(' ');
  while (!p.eof() && !p.punct(',') && !p.punct(')') && !p.punct(';')) {
    if (p.eat('primary')) { p.eat('key'); def.pk = true; p.eat('asc', 'desc'); }
    else if (p.eat('autoincrement')) def.ai = true;
    else if (p.kw('not') && p.kwAt(1, 'null')) { p.p += 2; def.nn = true; }
    else if (p.eat('null')) { /* erlaubt NULL */ }
    else if (p.eat('unique')) def.uq = true;
    else if (p.eat('default')) {
      if (p.eatP('(')) def.def = showTokens(p.balanced()); else { const t = p.cur; p.p++; def.def = showTokens([t]); }
    } else if (p.eat('references')) { const t = p.ident(); let c = null; if (p.eatP('(')) c = p.balanced().map((x) => x.v).join(', '); def.ref = { t, c }; }
    else if (p.eat('check')) { if (p.eatP('(')) p.balanced(); def.check = true; }
    else if (p.eat('constraint')) p.ident();
    else if (p.eat('on')) { p.eat('delete', 'update'); /* Aktion */ p.eat('cascade', 'restrict'); if (p.kw('set')) { p.p += 2; } if (p.kw('no')) p.p += 2; }
    else p.p++;
  }
  return def;
}

const ACTION_DE = { cascade: 'folgt mit (CASCADE)', restrict: 'wird verhindert (RESTRICT)', 'set null': 'wird auf NULL gesetzt', 'no action': 'bleibt ohne Folge (NO ACTION)' };

function explainCreateTable(p, ctx) {
  p.eat('temp', 'temporary');
  p.eat('table');
  const ifne = p.kw('if') && p.kwAt(1, 'not') ? (p.p += 3, true) : false;
  const name = p.ident();
  if (!name) return { kind: 'create', text: 'Es wird eine neue Tabelle erstellt (Name fehlt noch).', warn: ['Nach CREATE TABLE fehlt der Tabellenname.'] };
  const res = { kind: 'create', icon: 'bx-table', details: [], warn: [] };
  if (!p.eatP('(')) {
    if (p.eat('as')) { res.text = `Die Tabelle ${B(name)} wird erstellt und mit dem Ergebnis einer Abfrage gefüllt.`; ctx.known.add(lc(name)); return res; }
    res.text = `Die Tabelle ${B(name)} wird erstellt.`; res.warn.push('Die Spaltenliste in Klammern fehlt.'); return res;
  }
  const cols = [], fks = [], pks = [];
  while (!p.eof() && !p.punct(')')) {
    if (p.kw('primary') && p.kwAt(1, 'key')) { p.p += 2; if (p.eatP('(')) pks.push(...p.balanced().filter((t) => t.t !== 'p').map((t) => t.v)); }
    else if (p.kw('foreign')) {
      p.p += 2; let own = [];
      if (p.eatP('(')) own = p.balanced().filter((t) => t.t !== 'p').map((t) => t.v);
      let rt = null, rc = [], od = null;
      if (p.eat('references')) { rt = p.ident(); if (p.eatP('(')) rc = p.balanced().filter((t) => t.t !== 'p').map((t) => t.v); }
      while (p.kw('on')) { p.p++; const w = p.cur?.l; p.p++; const a = p.kw('set') ? (p.p += 2, 'set null') : p.kw('no') ? (p.p += 2, 'no action') : (p.cur?.l || ''); if (!['set null', 'no action'].includes(a)) p.p++; if (w === 'delete') od = a; }
      fks.push({ own, rt, rc, od });
    } else if (p.kw('unique') && p.kwAt(1) === false) { p.p++; if (p.eatP('(')) p.balanced(); }
    else if (p.kw('unique') && p.peek(1)?.v === '(') { p.p++; p.p++; p.balanced(); }
    else if (p.kw('check') || p.kw('constraint')) {
      if (p.kw('constraint')) { p.p++; p.ident(); if (p.kw('foreign', 'primary', 'unique')) continue; }
      if (p.eat('check') && p.eatP('(')) p.balanced();
    } else {
      const d = parseColDef(p);
      if (d.name) cols.push(d);
    }
    if (!p.eatP(',')) break;
  }
  for (const c of cols) if (pks.some((n) => lc(n) === lc(c.name))) c.pk = true;
  ctx.known.add(lc(name));
  ctx.created[lc(name)] = cols.map((c) => c.name);
  res.text = `Die Tabelle ${B(name)} wird erstellt${ifne ? ' (falls es sie noch nicht gibt)' : ''} und erhält ${cols.length === 1 ? 'die Spalte' : 'folgende Spalten'}: ${cols.map((c) => B(c.name)).join(', ') || '– (noch keine)'}.`;
  res.details = cols.map(colSummary);
  if (pks.length > 1) res.details.push(`Gemeinsamer Primärschlüssel aus: ${pks.map(B).join(' + ')}. Die Kombination muss eindeutig sein.`);
  for (const f of fks) res.details.push(`Fremdschlüssel: ${f.own.map(B).join(', ')} verweist auf ${B(f.rt || '?')}${f.rc.length ? ' (' + f.rc.map(B).join(', ') + ')' : ''}${f.od ? `; beim Löschen in der Elterntabelle ${ACTION_DE[f.od] || f.od}` : ''}.`);
  if (!cols.length) res.warn.push('Eine Tabelle braucht mindestens eine Spalte.');
  if (cols.length && !cols.some((c) => c.pk) && !pks.length) res.warn.push('Es ist kein Primärschlüssel festgelegt. Jede Tabelle sollte ihre Zeilen eindeutig identifizieren können.');
  return res;
}

function checkTable(ctx, name, res) {
  if (!name || !ctx.model) return;
  const k = lc(name);
  if (ctx.dropped.has(k)) { res.warn.push(`Die Tabelle ${B(name)} wurde weiter oben im Skript gelöscht.`); return; }
  if (!ctx.known.has(k) && !ctx.tables.has(k)) res.warn.push(`Die Tabelle ${B(name)} gibt es in dieser Datenbank nicht.`);
}
function colsOf(ctx, name) {
  const k = lc(name);
  if (ctx.created[k]) return ctx.created[k];
  return ctx.tables.get(k)?.cols.map((c) => c.name) || null;
}
function checkCols(ctx, table, names, res) {
  const have = colsOf(ctx, table);
  if (!have) return;
  for (const n of names) if (n && n !== '*' && !have.some((h) => lc(h) === lc(n))) res.warn.push(`Die Spalte ${B(n)} gibt es in der Tabelle ${B(table)} nicht.`);
}

function explainInsert(p, ctx) {
  p.eat('or'); if (p.kw('replace', 'ignore', 'abort', 'fail', 'rollback')) p.p++;
  p.eat('into');
  const table = p.ident();
  const res = { kind: 'insert', icon: 'bx-plus-circle', details: [], warn: [] };
  if (!table) { res.text = 'Ein neuer Datensatz wird eingefügt. Es fehlt noch der Tabellenname.'; return res; }
  checkTable(ctx, table, res);
  let cols = null;
  if (p.punct('(') ) { p.p++; cols = p.balanced().filter((t) => t.t !== 'p').map((t) => t.v); }
  if (p.eat('default') && p.eat('values')) { res.text = `In die Tabelle ${B(table)} wird ein Datensatz nur mit Standardwerten eingefügt.`; return res; }
  if (p.kw('select')) { res.text = `In die Tabelle ${B(table)} werden die Zeilen eingefügt, die eine Abfrage liefert${cols ? ` (Spalten: ${cols.map(B).join(', ')})` : ''}.`; return res; }
  if (!p.eat('values')) { res.text = `In die Tabelle ${B(table)} wird ein neuer Datensatz eingefügt.`; res.warn.push('Es fehlt der Teil VALUES (…) mit den Werten.'); return res; }
  const rows = [];
  while (p.eatP('(')) {
    const inner = p.balanced(); const vals = []; let cur = []; let depth = 0;
    for (const t of inner) {
      if (t.t === 'p' && t.v === '(') depth++;
      if (t.t === 'p' && t.v === ')') depth--;
      if (!depth && t.t === 'p' && t.v === ',') { vals.push(cur); cur = []; } else cur.push(t);
    }
    vals.push(cur);
    rows.push(vals);
    if (!p.eatP(',')) break;
  }
  const names = cols || colsOf(ctx, table);
  if (cols) checkCols(ctx, table, cols, res);
  const describe = (vals) => vals.map((v, i) => `${names && names[i] ? B(names[i]) : `Wert ${i + 1}`} = ${showTokens(v)}`).join(', ');
  if (rows.length === 1) {
    res.text = `In die Tabelle ${B(table)} wird ein neuer Datensatz eingefügt: ${describe(rows[0])}.`;
  } else {
    res.text = `In die Tabelle ${B(table)} werden ${rows.length} neue Datensätze eingefügt.`;
    res.details = rows.map((r, i) => `Datensatz ${i + 1}: ${describe(r)}`);
  }
  if (names) for (const r of rows) if (r.length !== names.length) { res.warn.push(`Es werden ${r.length} Werte angegeben, aber ${names.length} Spalten erwartet.`); break; }
  const t = ctx.tables.get(lc(table));
  if (t && cols) {
    const missing = t.cols.filter((c) => c.nn && !c.ai && !c.pk && c.def == null && !cols.some((x) => lc(x) === lc(c.name)));
    if (missing.length) res.warn.push(`Pflichtfeld${missing.length > 1 ? 'er' : ''} ohne Wert: ${missing.map((c) => B(c.name)).join(', ')}. Das führt zu einem Fehler (NOT NULL).`);
  }
  return res;
}

function whereText(p, stop = []) {
  if (!p.eat('where')) return null;
  return parseCond(p, ['group', 'order', 'limit', 'returning', ...stop]);
}

function explainUpdate(p, ctx) {
  if (p.eat('or') && p.cur) p.p++;
  const table = p.ident();
  const res = { kind: 'update', icon: 'bx-edit', details: [], warn: [] };
  if (!table) { res.text = 'Datensätze werden geändert. Es fehlt noch der Tabellenname.'; return res; }
  checkTable(ctx, table, res);
  const sets = [];
  if (p.eat('set')) {
    while (!p.eof() && !p.kw('where') && !p.punct(';')) {
      const c = p.ident();
      if (!p.op('=')) break;
      p.p++;
      const v = []; let depth = 0;
      while (!p.eof()) {
        const t = p.cur;
        if (!depth && ((t.t === 'p' && t.v === ',') || (t.t === 'w' && ['where', 'returning'].includes(t.l)))) break;
        if (t.t === 'p' && t.v === '(') depth++;
        if (t.t === 'p' && t.v === ')') depth--;
        v.push(t); p.p++;
      }
      sets.push([c, v]);
      if (!p.eatP(',')) break;
    }
  }
  checkCols(ctx, table, sets.map((s) => s[0]), res);
  const w = whereText(p);
  const what = sets.map(([c, v]) => `${B(c)} auf ${showTokens(v)}`).join(' und ');
  res.text = w
    ? `In der Tabelle ${B(table)} wird bei allen Datensätzen, für die gilt: ${w}, ${what || 'ein Wert'} gesetzt.`
    : `In der Tabelle ${B(table)} wird bei ALLEN Datensätzen ${what || 'ein Wert'} gesetzt.`;
  if (!w) res.warn.push('Es gibt keine WHERE-Bedingung. Dadurch werden alle Zeilen der Tabelle verändert.');
  if (!sets.length) res.warn.push('Nach SET fehlt, welche Spalte welchen Wert bekommen soll.');
  return res;
}

function explainDelete(p, ctx) {
  p.eat('from');
  const table = p.ident();
  const res = { kind: 'delete', icon: 'bx-trash', details: [], warn: [] };
  if (!table) { res.text = 'Datensätze werden gelöscht. Es fehlt noch der Tabellenname.'; return res; }
  checkTable(ctx, table, res);
  const w = whereText(p);
  res.text = w ? `Aus der Tabelle ${B(table)} werden alle Datensätze gelöscht, für die gilt: ${w}.` : `Aus der Tabelle ${B(table)} werden ALLE Datensätze gelöscht. Die Tabelle selbst bleibt bestehen.`;
  if (!w) res.warn.push('Es gibt keine WHERE-Bedingung. Dadurch werden alle Zeilen gelöscht.');
  return res;
}

function selectItemText(toks) {
  if (!toks.length) return '';
  let alias = null;
  const asI = toks.findIndex((t) => t.t === 'w' && t.l === 'as');
  let body = toks;
  if (asI > 0) { alias = toks[asI + 1]?.v; body = toks.slice(0, asI); }
  if (body.length === 1 && body[0].t === 'op' && body[0].v === '*') return 'alle Spalten';
  if (body.length === 3 && body[1].v === '.' && body[2].v === '*') return `alle Spalten von ${B(body[0].v)}`;
  const f = body[0];
  if (f && f.t === 'w' && AGG[f.l] && body[1]?.v === '(') {
    const inner = body.slice(2, -1);
    let s;
    if (f.l === 'count') s = inner.length === 1 && inner[0].v === '*' ? 'Anzahl der Zeilen' : `Anzahl der Werte in ${showTokens(inner.filter((t) => !(t.t === 'w' && t.l === 'distinct')))}${inner[0]?.l === 'distinct' ? ' (ohne Doppelte)' : ''}`;
    else s = `${AGG[f.l]} von ${showTokens(inner)}`;
    return alias ? `${s} (als ${B(alias)})` : s;
  }
  const s = showTokens(body);
  return alias ? `${s} (als ${B(alias)})` : s;
}

function explainSelect(p, ctx) {
  const res = { kind: 'select', icon: 'bx-search-alt', details: [], warn: [] };
  const distinct = p.eat('distinct');
  p.eat('all');
  const items = [];
  let cur = [], depth = 0;
  while (!p.eof() && !(depth === 0 && p.kw('from')) && !p.punct(';')) {
    const t = p.cur;
    if (t.t === 'p' && t.v === '(') depth++;
    if (t.t === 'p' && t.v === ')') depth--;
    if (!depth && t.t === 'p' && t.v === ',') { items.push(cur); cur = []; } else cur.push(t);
    p.p++;
  }
  if (cur.length) items.push(cur);
  const tables = []; // {name, alias}
  const joins = [];
  let whereTxt = null, groupTxt = null, havingTxt = null, orderTxt = null, limitTxt = null;
  const readSource = () => {
    if (p.eatP('(')) { p.balanced(); let a = null; p.eat('as'); if (p.cur && (p.cur.t === 'w' || p.cur.t === 'id') && !p.kw('where', 'join', 'inner', 'left', 'right', 'cross', 'on', 'group', 'order', 'limit', 'natural')) { a = p.cur.v; p.p++; } return { name: a || 'Unterabfrage', alias: a, sub: true }; }
    const name = p.ident(); let alias = null;
    p.eat('as');
    if (p.cur && (p.cur.t === 'w' || p.cur.t === 'id') && !p.kw('where', 'join', 'inner', 'left', 'right', 'cross', 'on', 'group', 'order', 'limit', 'natural', 'full', 'union', 'having')) { alias = p.cur.v; p.p++; }
    return { name, alias };
  };
  if (p.eat('from')) {
    tables.push(readSource());
    while (p.eatP(',')) tables.push(readSource());
    while (p.kw('join', 'inner', 'left', 'right', 'cross', 'natural', 'full')) {
      let kind = 'verknüpft';
      if (p.eat('left')) { p.eat('outer'); kind = 'links verknüpft (auch Zeilen ohne Gegenstück bleiben erhalten)'; }
      else if (p.eat('right')) { p.eat('outer'); kind = 'rechts verknüpft'; }
      else if (p.eat('full')) { p.eat('outer'); kind = 'vollständig verknüpft'; }
      else if (p.eat('cross')) kind = 'kreuzweise kombiniert (jede Zeile mit jeder)';
      else if (p.eat('inner')) kind = 'verknüpft (nur Zeilen mit Gegenstück)';
      p.eat('natural');
      if (!p.eat('join')) break;
      const src = readSource();
      let on = null;
      if (p.eat('on')) on = parseCond(p, ['join', 'inner', 'left', 'right', 'cross', 'where', 'group', 'order', 'limit', 'natural', 'full', 'having']);
      else if (p.eat('using') && p.eatP('(')) on = `${p.balanced().filter((t) => t.t !== 'p').map((t) => B(t.v)).join(', ')} übereinstimmt`;
      joins.push({ src, kind, on });
      tables.push(src);
    }
  }
  whereTxt = whereText(p, ['having']);
  if (p.eat('group') && p.eat('by')) { const g = []; while (!p.eof() && !p.kw('having', 'order', 'limit') && !p.punct(';') && !p.punct(')')) { const q = p.qualified(); if (q) g.push(q.t ? `${q.t}.${q.c}` : q.c); else p.p++; p.eatP(','); } groupTxt = g.map(B).join(', '); }
  if (p.eat('having')) havingTxt = parseCond(p, ['order', 'limit']);
  if (p.eat('order') && p.eat('by')) {
    const o = [];
    while (!p.eof() && !p.kw('limit') && !p.punct(';') && !p.punct(')')) {
      const toks = []; let d = 0;
      while (!p.eof()) { const t = p.cur; if (!d && ((t.t === 'p' && (t.v === ',' || t.v === ';')) || (t.t === 'w' && ['asc', 'desc', 'limit'].includes(t.l)))) break; if (t.t === 'p' && t.v === '(') d++; if (t.t === 'p' && t.v === ')') { if (!d) break; d--; } toks.push(t); p.p++; }
      let dir = 'aufsteigend';
      if (p.eat('desc')) dir = 'absteigend'; else p.eat('asc');
      if (toks.length) o.push(`${showTokens(toks)} ${dir}`);
      if (!p.eatP(',')) break;
    }
    orderTxt = o.join(', ');
  }
  if (p.eat('limit')) { const a = p.cur; p.p++; let off = null; if (p.eat('offset')) { off = p.cur?.v; p.p++; } else if (p.eatP(',')) { off = a.v; const b = p.cur; p.p++; limitTxt = `${b.v} Zeilen, beginnend nach den ersten ${off}`; } if (!limitTxt) limitTxt = `${a?.v} Zeilen${off ? `, beginnend nach den ersten ${off}` : ''}`; }

  const itemTxt = items.map(selectItemText);
  const hasAgg = items.some((it) => it[0] && it[0].t === 'w' && AGG[it[0].l]);
  const first = tables[0];
  const from = tables.length ? tables.map((t) => B(t.name) + (t.alias ? ` (Kurzname ${B(t.alias)})` : '')).join(', ') : null;
  res.text = `Es werden ${distinct ? 'verschiedene ' : ''}${itemTxt.length ? itemTxt.join(', ') : 'Werte'}${first ? ` aus der Tabelle ${B(first.name)}` : ''} gelesen${distinct ? ', doppelte Zeilen werden zusammengefasst' : ''}.`;
  if (!first) res.text = itemTxt.length ? `Es wird ein Ausdruck berechnet: ${itemTxt.join(', ')}.` : 'Eine Abfrage beginnt. Es fehlt noch, welche Spalten du lesen willst (zum Beispiel * für alle).';
  for (const j of joins) res.details.push(`Verknüpfung: Die Tabelle ${B(j.src.name)} wird ${j.kind}${j.on ? `. Zusammengehörige Zeilen erkennt man daran: ${j.on}` : ''}.`);
  if (whereTxt) res.details.push(`Filter: Es bleiben nur Zeilen, für die gilt: ${whereTxt}.`);
  if (groupTxt) res.details.push(`Gruppierung: Zeilen mit gleichem Wert in ${groupTxt} werden zu einer Zeile zusammengefasst${hasAgg ? ' und die Berechnungen gelten je Gruppe' : ''}.`);
  else if (hasAgg) res.details.push('Die Berechnung gilt für alle gefundenen Zeilen zusammen. Das Ergebnis ist eine einzige Zeile.');
  if (havingTxt) res.details.push(`Gruppenfilter: Es bleiben nur Gruppen, für die gilt: ${havingTxt}.`);
  if (orderTxt) res.details.push(`Sortierung: ${orderTxt}.`);
  if (limitTxt) res.details.push(`Begrenzung: höchstens ${limitTxt}.`);
  for (const t of tables) if (!t.sub) checkTable(ctx, t.name, res);
  if (joins.length && joins.some((j) => !j.on) && joins.some((j) => /kreuz/.test(j.kind) === false)) res.warn.push('Bei einer Verknüpfung fehlt die ON-Bedingung. Ohne sie wird jede Zeile mit jeder kombiniert.');
  if (tables.length > 1 && !joins.length && !whereTxt) res.warn.push('Mehrere Tabellen ohne Verknüpfung ergeben jede Kombination aller Zeilen.');
  if (first && !first.sub && tables.length === 1) {
    const names = [];
    for (const it of items) { if (it.length === 1 && (it[0].t === 'w' || it[0].t === 'id') && !['null', 'true', 'false', 'current_date', 'current_timestamp'].includes(it[0].l)) names.push(it[0].v); }
    checkCols(ctx, first.name, names, res);
  }
  return res;
}

function explainAlter(p, ctx) {
  p.eat('table');
  const table = p.ident();
  const res = { kind: 'alter', icon: 'bx-wrench', details: [], warn: [] };
  checkTable(ctx, table, res);
  if (p.eat('rename')) {
    if (p.eat('to')) { const n = p.ident(); res.text = `Die Tabelle ${B(table)} wird in ${B(n)} umbenannt. Die Daten bleiben erhalten.`; return res; }
    p.eat('column'); const a = p.ident(); p.eat('to'); const b = p.ident();
    res.text = `In der Tabelle ${B(table)} wird die Spalte ${B(a)} in ${B(b)} umbenannt. Die Daten bleiben erhalten.`;
    checkCols(ctx, table, [a], res);
    return res;
  }
  if (p.eat('add')) {
    p.eat('column');
    const d = parseColDef(p);
    res.text = `Zur Tabelle ${B(table)} wird die neue Spalte ${colSummary(d)} hinzugefügt.`;
    res.details.push('Bereits vorhandene Datensätze erhalten in dieser Spalte zunächst ' + (d.def !== undefined ? `den Standardwert ${d.def}` : 'den Wert NULL (leer)') + '.');
    if (d.nn && d.def === undefined) res.warn.push('Eine neue NOT-NULL-Spalte braucht einen DEFAULT-Wert, sonst lehnt SQLite die Änderung ab.');
    return res;
  }
  if (p.eat('drop')) {
    p.eat('column'); const c = p.ident();
    res.text = `Aus der Tabelle ${B(table)} wird die Spalte ${B(c)} mit allen darin gespeicherten Werten entfernt.`;
    res.warn.push('Die Werte dieser Spalte gehen unwiderruflich verloren.');
    checkCols(ctx, table, [c], res);
    return res;
  }
  res.text = `Die Tabelle ${B(table)} wird verändert.`;
  return res;
}

export function explainStatement(sql, ctx) {
  const p = new P(sql);
  const f = p.cur;
  if (!f) return null;
  if (f.t !== 'w') return { kind: 'other', icon: 'bx-code-alt', text: 'Diese Anweisung kann nicht erklärt werden.', details: [], warn: [] };
  try {
    p.p++;
    switch (f.l) {
      case 'create': {
        if (p.kw('table', 'temp', 'temporary')) return explainCreateTable(p, ctx);
        if (p.kw('unique') || p.kw('index')) {
          const uq = p.eat('unique'); p.eat('index');
          if (p.kw('if')) p.p += 3;
          const iname = p.ident(); p.eat('on'); const t = p.ident(); let cols = [];
          if (p.eatP('(')) cols = p.balanced().filter((x) => x.t !== 'p').map((x) => x.v);
          const res = { kind: 'create', icon: 'bx-fast-forward', details: [], warn: [] };
          res.text = `Für die Tabelle ${B(t)} wird ein ${uq ? 'eindeutiger ' : ''}Index ${B(iname)} auf ${cols.length > 1 ? 'den Spalten' : 'der Spalte'} ${cols.map(B).join(', ')} angelegt. Suchen und Sortieren nach ${cols.length > 1 ? 'dieser Kombination' : 'dieser Spalte'} werden dadurch schneller${uq ? '; ausserdem darf jeder Wert nur einmal vorkommen' : ''}.`;
          checkTable(ctx, t, res); checkCols(ctx, t, cols, res);
          return res;
        }
        if (p.eat('view')) { const n = p.ident(); return { kind: 'create', icon: 'bx-show', text: `Die gespeicherte Abfrage (Sicht) ${B(n)} wird angelegt. Sie verhält sich wie eine Tabelle, enthält aber keine eigenen Daten.`, details: [], warn: [] }; }
        return { kind: 'create', icon: 'bx-code-alt', text: 'Es wird ein neues Datenbankobjekt angelegt.', details: [], warn: [] };
      }
      case 'drop': {
        const what = p.cur?.l; p.p++;
        let ifx = false;
        if (p.kw('if')) { p.p += 2; ifx = true; }
        const n = p.ident();
        if (what === 'table') {
          const res = { kind: 'drop', icon: 'bx-trash', text: `Die Tabelle ${B(n)} wird samt allen Datensätzen gelöscht${ifx ? ', falls sie existiert' : ''}.`, details: [], warn: ['Das kann nicht rückgängig gemacht werden (ausser mit dem Rückgängig-Knopf im Editor).'] };
          checkTable(ctx, n, res);
          if (ctx.model) { ctx.dropped.add(lc(n)); }
          return res;
        }
        if (what === 'index') return { kind: 'drop', icon: 'bx-trash', text: `Der Index ${B(n)} wird gelöscht. Die Daten bleiben erhalten, Suchen kann langsamer werden.`, details: [], warn: [] };
        if (what === 'view') return { kind: 'drop', icon: 'bx-trash', text: `Die Sicht ${B(n)} wird gelöscht.`, details: [], warn: [] };
        return { kind: 'drop', icon: 'bx-trash', text: 'Ein Datenbankobjekt wird gelöscht.', details: [], warn: [] };
      }
      case 'alter': return explainAlter(p, ctx);
      case 'insert': return explainInsert(p, ctx);
      case 'replace': return explainInsert(p, ctx);
      case 'update': return explainUpdate(p, ctx);
      case 'delete': return explainDelete(p, ctx);
      case 'select': return explainSelect(p, ctx);
      case 'with': return { kind: 'select', icon: 'bx-search-alt', text: 'Eine Abfrage mit Zwischenergebnissen (WITH) wird ausgeführt und liefert Zeilen zurück.', details: [], warn: [] };
      case 'begin': return { kind: 'other', icon: 'bx-transfer', text: 'Eine Transaktion beginnt. Änderungen werden erst mit COMMIT fest übernommen.', details: [], warn: [] };
      case 'commit': case 'end': return { kind: 'other', icon: 'bx-check-double', text: 'Alle Änderungen der Transaktion werden fest übernommen.', details: [], warn: [] };
      case 'rollback': return { kind: 'other', icon: 'bx-undo', text: 'Alle Änderungen der Transaktion werden verworfen.', details: [], warn: [] };
      case 'pragma': return { kind: 'other', icon: 'bx-cog', text: `Eine SQLite-Einstellung wird abgefragt oder gesetzt: ${showTokens(p.toks.slice(1))}.`, details: [], warn: [] };
      case 'vacuum': return { kind: 'other', icon: 'bx-brush', text: 'Die Datenbank wird aufgeräumt und verkleinert.', details: [], warn: [] };
      default: return { kind: 'other', icon: 'bx-code-alt', text: `Anweisung ${f.v.toUpperCase()} kann nicht erklärt werden.`, details: [], warn: [] };
    }
  } catch (e) {
    return { kind: 'other', icon: 'bx-code-alt', text: 'Diese Anweisung ist noch unvollständig oder zu ungewöhnlich, um sie zu erklären.', details: [], warn: [] };
  }
}

/** Erklärt ein ganzes Skript. Gibt eine Liste mit je einer Erklärung pro Anweisung zurück. */
export function explainSQL(sql, model = null) {
  const ctx = { model, tables: new Map(), known: new Set(), created: {}, dropped: new Set() };
  if (model) for (const t of model.tables) ctx.tables.set(lc(t.name), t);
  const out = [];
  for (const st of splitStatements(sql)) {
    const e = explainStatement(st, ctx);
    if (e) out.push({ sql: st, ...e });
  }
  return out;
}

/* ===================================================================
   Autocomplete
   =================================================================== */

const STARTERS = [
  ['SELECT', 'Daten abfragen'], ['INSERT INTO', 'Datensatz einfügen'], ['UPDATE', 'Datensätze ändern'], ['DELETE FROM', 'Datensätze löschen'],
  ['CREATE TABLE', 'Tabelle anlegen'], ['ALTER TABLE', 'Tabelle verändern'], ['DROP TABLE', 'Tabelle löschen'], ['CREATE INDEX', 'Index anlegen'],
  ['PRAGMA', 'SQLite-Einstellung'], ['BEGIN', 'Transaktion starten'], ['COMMIT', 'Transaktion bestätigen'], ['ROLLBACK', 'Transaktion verwerfen'],
];
const AFTER_TABLE_SELECT = [['WHERE', 'Zeilen filtern'], ['JOIN', 'Tabelle verknüpfen'], ['LEFT JOIN', 'verknüpfen, auch ohne Gegenstück'], ['INNER JOIN', 'nur Zeilen mit Gegenstück'], ['GROUP BY', 'Zeilen gruppieren'], ['ORDER BY', 'Ergebnis sortieren'], ['LIMIT', 'Anzahl begrenzen']];
const COND_WORDS = [['AND', 'und'], ['OR', 'oder'], ['NOT', 'nicht'], ['IN (', 'ist einer von'], ['LIKE', 'Textmuster'], ['BETWEEN', 'liegt zwischen'], ['IS NULL', 'ist leer'], ['IS NOT NULL', 'ist nicht leer']];
const CONSTRAINTS = [['PRIMARY KEY', 'Primärschlüssel'], ['AUTOINCREMENT', 'automatisch hochzählen'], ['NOT NULL', 'Pflichtfeld'], ['UNIQUE', 'Wert nur einmal erlaubt'], ['DEFAULT', 'Standardwert'], ['REFERENCES', 'Fremdschlüssel']];

/** Tabellen, die im Statement vorkommen (nach FROM, JOIN, INTO, UPDATE, TABLE), mit Kurznamen. */
function statementTables(toks, model) {
  const found = [];
  const has = (n) => model.tables.find((t) => lc(t.name) === lc(n));
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'w' && ['from', 'join', 'into', 'update', 'table'].includes(t.l)) {
      let j = i + 1;
      while (toks[j] && toks[j].t === 'w' && ['if', 'not', 'exists', 'only'].includes(toks[j].l)) j++;
      const n = toks[j];
      if (n && (n.t === 'w' || n.t === 'id') && has(n.v)) {
        let alias = null;
        const a = toks[j + 1], b = toks[j + 2];
        if (a && a.t === 'w' && a.l === 'as' && b && (b.t === 'w' || b.t === 'id')) alias = b.v;
        else if (a && (a.t === 'w' || a.t === 'id') && !KEYWORDS.includes(a.l || '')) alias = a.v;
        found.push({ table: has(n.v), alias });
      }
      // kommagetrennte Tabellenliste
      let k = j + 1;
      while (t.l === 'from' && toks[k] && toks[k].v === ',' && toks[k + 1] && has(toks[k + 1].v)) { found.push({ table: has(toks[k + 1].v), alias: null }); k += 2; }
    }
  }
  return found;
}

/**
 * Liefert Vorschläge für die Position caret.
 * Rückgabe: { start, end, items: [{label, insert, kind, detail}] }
 */
export function suggest(sql, caret, model, { force = false } = {}) {
  const before = sql.slice(0, caret);
  const m = before.match(/[A-Za-z_][A-Za-z0-9_]*$/);
  const prefix = m ? m[0] : '';
  const start = caret - prefix.length;
  const afterCaretWord = sql.slice(caret).match(/^[A-Za-z0-9_]*/)[0];
  const end = caret + afterCaretWord.length;
  const dotCtx = before.slice(0, start).match(/([A-Za-z_][A-Za-z0-9_]*|"[^"]+")\.$/);

  // Anweisung um den Cursor
  const lastSemi = (() => { let pos = -1; for (const t of tokenize(before)) if (t.t === 'p' && t.v === ';') pos = t.j; return pos; })();
  let stmtEnd = sql.length;
  for (const t of tokenize(sql.slice(caret))) if (t.t === 'p' && t.v === ';') { stmtEnd = caret + t.i; break; }
  const stmtText = sql.slice(lastSemi < 0 ? 0 : lastSemi, stmtEnd);
  const stmtToks = tokenize(stmtText);
  const prevToks = tokenize(sql.slice(lastSemi < 0 ? 0 : lastSemi, start)); // vor dem aktuellen Wort

  const items = [];
  const add = (label, insert, kind, detail = '') => { if (!items.some((x) => x.insert === insert && x.kind === kind)) items.push({ label, insert, kind, detail }); };
  const tables = model.tables;
  const inScope = statementTables(stmtToks, model);
  const colItems = (list, withTable = false) => {
    for (const { table, alias } of list) for (const c of table.cols) add(withTable ? `${alias || table.name}.${c.name}` : c.name, withTable ? `${qname(alias || table.name)}.${qname(c.name)}` : qname(c.name), 'column', `${table.name} · ${c.type || ''}${c.pk ? ' · PK' : ''}`);
  };

  if (dotCtx) {
    const name = dotCtx[1].replace(/"/g, '');
    const hit = inScope.find((s) => lc(s.alias || s.table.name) === lc(name) || lc(s.table.name) === lc(name)) || (tables.find((t) => lc(t.name) === lc(name)) && { table: tables.find((t) => lc(t.name) === lc(name)) });
    if (hit) for (const c of hit.table.cols) add(c.name, qname(c.name), 'column', `${c.type || ''}${c.pk ? ' · PK' : ''}`);
    return finish();
  }

  const last = prevToks[prevToks.length - 1];
  const prev2 = prevToks[prevToks.length - 2];
  const first = stmtToks[0]?.l;
  const depthAt = () => { let d = 0; for (const t of prevToks) { if (t.t === 'p' && t.v === '(') d++; if (t.t === 'p' && t.v === ')') d--; } return d; };

  if (!prevToks.length) {
    for (const [k, d] of STARTERS) add(k, k, 'keyword', d);
  } else if (last && last.t === 'w' && ['from', 'join', 'into', 'update', 'table'].includes(last.l) && !(last.l === 'table' && first === 'create' && false)) {
    if (!(first === 'create' && last.l === 'table')) for (const t of tables) add(t.name, qname(t.name), 'table', `${t.cols.length} Spalten`);
    if (first === 'drop' || (first === 'create' && last.l === 'table')) { if (first === 'drop') add('IF EXISTS', 'IF EXISTS', 'keyword'); else add('IF NOT EXISTS', 'IF NOT EXISTS', 'keyword'); }
  } else if (last && last.t === 'p' && last.v === '(' && ['insert'].includes(first) && depthAt() === 1) {
    colItems(inScope);
  } else if (first === 'create' && stmtToks[1]?.l === 'table' && depthAt() === 1) {
    if (last && last.t === 'p' && last.v === ',') { add('PRIMARY KEY (', 'PRIMARY KEY (', 'keyword', 'zusammengesetzter Schlüssel'); add('FOREIGN KEY (', 'FOREIGN KEY (', 'keyword', 'Fremdschlüssel'); }
    else if (last && last.t === 'p' && last.v === '(') { /* Spaltenname */ }
    else if (prev2 && ((prev2.t === 'p' && (prev2.v === '(' || prev2.v === ',')) || prevToks.length === 1) && (last.t === 'w' || last.t === 'id')) {
      for (const t of TYPES) add(t, t, 'type', typeDe(t));
    } else if (last && (last.t === 'w' || last.t === 'id' || (last.t === 'p' && last.v === ')'))) {
      for (const [k, d] of CONSTRAINTS) add(k, k, 'keyword', d);
      if (last.l === 'references') for (const t of tables) add(t.name, qname(t.name), 'table');
    }
  } else if (last && last.t === 'w' && last.l === 'references') {
    for (const t of tables) add(t.name, qname(t.name), 'table');
  } else if (last && last.t === 'w' && last.l === 'on' && stmtToks.some((t) => t.l === 'join')) {
    // Join-Bedingung aus Beziehungen vorschlagen
    const names = inScope.map((s) => s.table);
    for (const r of model.rels || []) {
      const p = tables.find((t) => t.id === r.parent.t), c = tables.find((t) => t.id === r.child.t);
      if (!p || !c || !names.includes(p) || !names.includes(c)) continue;
      const pc = p.cols.find((x) => x.id === r.parent.c), cc = c.cols.find((x) => x.id === r.child.c);
      if (!pc || !cc) continue;
      const al = (t) => inScope.find((s) => s.table === t)?.alias || t.name;
      add(`${al(c)}.${cc.name} = ${al(p)}.${pc.name}`, `${qname(al(c))}.${qname(cc.name)} = ${qname(al(p))}.${qname(pc.name)}`, 'snippet', 'passend zur Beziehung');
    }
    colItems(inScope, true);
  } else if (['select', 'insert', 'update', 'delete'].includes(first) || first === 'with') {
    const kwBefore = [...prevToks].reverse().find((t) => t.t === 'w' && ['select', 'from', 'where', 'set', 'on', 'group', 'order', 'having', 'values', 'limit', 'join'].includes(t.l));
    const inCols = kwBefore && ['select', 'where', 'set', 'on', 'group', 'order', 'having'].includes(kwBefore.l);
    const afterTableName = last && (last.t === 'w' || last.t === 'id') && prev2 && prev2.t === 'w' && ['from', 'join'].includes(prev2.l);
    if (afterTableName) {
      for (const [k, d] of AFTER_TABLE_SELECT) add(k, k, 'keyword', d);
    } else if (inCols) {
      if (kwBefore.l === 'select' || (last && last.t === 'p' && last.v === ',' ) || (last && last.t === 'w' && ['select', 'where', 'and', 'or', 'set', 'on', 'by', 'having', 'not'].includes(last.l)) || (last && last.t === 'op')) {
        colItems(inScope, inScope.length > 1);
        if (kwBefore.l === 'select') { add('*', '*', 'keyword', 'alle Spalten'); add('DISTINCT', 'DISTINCT', 'keyword', 'ohne doppelte Zeilen'); for (const [f, d] of FUNCS) add(f, f, 'func', d); }
        if (kwBefore.l === 'where' || kwBefore.l === 'having') for (const [f, d] of FUNCS.slice(0, 5)) add(f, f, 'func', d);
      } else {
        // nach Spalte/Wert: Operatoren und Schlüsselwörter
        for (const [k, d] of COND_WORDS) add(k, k, 'keyword', d);
        if (kwBefore.l === 'select') { add('FROM', 'FROM', 'keyword', 'Tabelle wählen'); add('AS', 'AS', 'keyword', 'Kurzname vergeben'); }
        if (['where', 'on', 'having'].includes(kwBefore.l)) { add('ORDER BY', 'ORDER BY', 'keyword', 'sortieren'); add('GROUP BY', 'GROUP BY', 'keyword', 'gruppieren'); add('LIMIT', 'LIMIT', 'keyword', 'begrenzen'); }
        if (kwBefore.l === 'order') { add('ASC', 'ASC', 'keyword', 'aufsteigend'); add('DESC', 'DESC', 'keyword', 'absteigend'); add('LIMIT', 'LIMIT', 'keyword'); }
        if (kwBefore.l === 'set') add('WHERE', 'WHERE', 'keyword', 'Zeilen auswählen');
      }
    } else if (first === 'insert' && last && last.t === 'p' && last.v === ')') {
      add('VALUES (', 'VALUES (', 'keyword', 'Werte angeben');
    } else if (first === 'insert' && last && last.t === 'w' && (last.l === 'into' || stmtToks.length)) {
      add('VALUES (', 'VALUES (', 'keyword'); add('SELECT', 'SELECT', 'keyword');
    } else if (first === 'update' && last && (last.t === 'w' || last.t === 'id')) {
      add('SET', 'SET', 'keyword', 'Werte festlegen');
    } else if (first === 'delete' && last && (last.t === 'w' || last.t === 'id')) {
      add('FROM', 'FROM', 'keyword'); add('WHERE', 'WHERE', 'keyword', 'Zeilen auswählen');
    }
  } else if (first === 'alter' && stmtToks[1]?.l === 'table') {
    const n = prevToks.length;
    if (last && last.t === 'p') { /* nichts */ }
    else if (n === 3) { add('ADD COLUMN', 'ADD COLUMN', 'keyword', 'Spalte hinzufügen'); add('RENAME TO', 'RENAME TO', 'keyword', 'Tabelle umbenennen'); add('RENAME COLUMN', 'RENAME COLUMN', 'keyword', 'Spalte umbenennen'); add('DROP COLUMN', 'DROP COLUMN', 'keyword', 'Spalte löschen'); }
    else if (last && last.t === 'w' && ['column'].includes(last.l) && prev2 && ['drop', 'rename'].includes(prev2.l)) { const t = inScope[0]?.table; if (t) for (const c of t.cols) add(c.name, qname(c.name), 'column'); }
    else if (prev2 && prev2.l === 'add' || (prev2 && prev2.l === 'column' && prevToks[prevToks.length - 3]?.l === 'add')) { /* Spaltenname */ }
    else if (last && (last.t === 'w' || last.t === 'id') && prevToks.some((t) => t.l === 'add')) for (const t of TYPES) add(t, t, 'type', typeDe(t));
  } else if (first === 'create' && (stmtToks[1]?.l === 'index' || stmtToks[1]?.l === 'unique')) {
    if (last && last.t === 'w' && last.l === 'on') for (const t of tables) add(t.name, qname(t.name), 'table');
    else if (depthAt() === 1) colItems(inScope);
  } else if (first === 'drop') {
    if (last && last.t === 'w' && last.l === 'drop') { add('TABLE', 'TABLE', 'keyword'); add('INDEX', 'INDEX', 'keyword'); add('VIEW', 'VIEW', 'keyword'); }
  } else if (first === 'create' && prevToks.length === 1) {
    add('TABLE', 'TABLE', 'keyword'); add('INDEX', 'INDEX', 'keyword'); add('UNIQUE INDEX', 'UNIQUE INDEX', 'keyword'); add('VIEW', 'VIEW', 'keyword');
  }
  return finish();

  function finish() {
    // Fallback: allgemeine Vorschläge (Schlüsselwörter, Tabellen, Spalten), wenn nichts Passendes gefunden wurde
    if (!items.length && (prefix || force) && !dotCtx) {
      for (const k of KEYWORDS) add(k.toUpperCase(), k.toUpperCase(), 'keyword');
      for (const t of tables) add(t.name, qname(t.name), 'table', `${t.cols.length} Spalten`);
      for (const t of tables) for (const c of t.cols) add(c.name, qname(c.name), 'column', t.name);
    }
    const p = lc(prefix);
    let list = items;
    if (p) {
      list = items.filter((x) => lc(x.label).replace(/^.*\./, '').startsWith(p) || lc(x.label).startsWith(p) || lc(x.insert).startsWith(p) || (p.length >= 2 && lc(x.label).includes(p)));
      list.sort((a, b) => {
        const sa = lc(a.label).startsWith(p) || lc(a.label).replace(/^.*\./, '').startsWith(p) ? 0 : 1;
        const sb = lc(b.label).startsWith(p) || lc(b.label).replace(/^.*\./, '').startsWith(p) ? 0 : 1;
        return sa - sb;
      });
      list = list.filter((x) => !(lc(x.insert) === p && x.kind !== 'column' && x.kind !== 'table')); // schon vollständig getippt
    } else if (!force && !dotCtx && prevToks.length) {
      // ohne Eingabe nur auf ausdrückliche Anfrage (Strg+Leertaste) oder nach Punkt zeigen
      if (!(last && last.t === 'p' && last.v === '(') && !(last && last.t === 'p' && last.v === ',')) list = [];
    } else if (!force && !dotCtx && !prevToks.length) list = [];
    return { start, end, prefix, items: list.slice(0, 40) };
  }
}

/* ===================================================================
   Builder: Beschreibung -> SQL
   =================================================================== */

const NUMERIC = /^(int|integer|bigint|smallint|tinyint|real|float|double|numeric|decimal|bool)/i;

/** Wert für ein SQL-Statement aufbereiten. Zahlen bei Zahlenspalten bleiben ohne Anführungszeichen. */
export function literal(raw, type = '') {
  const s = String(raw ?? '');
  const t = s.trim();
  if (/^null$/i.test(t)) return 'NULL';
  if (/^(current_date|current_timestamp|current_time)$/i.test(t)) return t.toUpperCase();
  if (/^\?$/.test(t)) return '?';
  if (isNum(t) && (NUMERIC.test(type) || !type)) return t;
  if (isNum(t) && /^(text|varchar|char|date|time)/i.test(type) === false) return t;
  return `'${s.replace(/'/g, "''")}'`;
}

function whereSQL(where, cols) {
  if (!where || !where.length) return '';
  const typeOf = (c) => cols?.find((x) => x.name === String(c).split('.').pop())?.type || '';
  const parts = where.filter((w) => w.col).map((w, i) => {
    const c = String(w.col).split('.').map(qname).join('.');
    let cond;
    switch (w.op) {
      case 'is null': cond = `${c} IS NULL`; break;
      case 'is not null': cond = `${c} IS NOT NULL`; break;
      case 'in': cond = `${c} IN (${String(w.value).split(',').map((v) => literal(v.trim(), typeOf(w.col))).join(', ')})`; break;
      case 'between': { const [a, b] = String(w.value).split(/\s*(?:,|;|\bund\b)\s*/); cond = `${c} BETWEEN ${literal(a, typeOf(w.col))} AND ${literal(b ?? a, typeOf(w.col))}`; break; }
      case 'like': cond = `${c} LIKE ${literal(w.value, 'text')}`; break;
      case 'not like': cond = `${c} NOT LIKE ${literal(w.value, 'text')}`; break;
      default: cond = `${c} ${w.op || '='} ${literal(w.value, typeOf(w.col))}`;
    }
    return (i ? `${(w.join || 'AND').toUpperCase()} ` : '') + cond;
  });
  return parts.length ? 'WHERE ' + parts.join('\n  ') : '';
}

function colDefSQL(c) {
  const type = c.type === 'VARCHAR' || c.type === 'CHAR' ? `${c.type}(${c.len || 100})` : c.type;
  let s = `${qname(c.name || 'neue_spalte')} ${type || 'TEXT'}`;
  if (c.pk) s += ' PRIMARY KEY' + (c.ai ? ' AUTOINCREMENT' : '');
  if (c.nn && !c.pk) s += ' NOT NULL';
  if (c.uq && !c.pk) s += ' UNIQUE';
  if (c.def !== undefined && c.def !== '') s += ` DEFAULT ${literal(c.def, c.type)}`;
  return s;
}

export function buildSQL(spec, model = null) {
  const cols = (name) => model?.tables.find((t) => lc(t.name) === lc(name))?.cols;
  switch (spec.type) {
    case 'createTable': {
      const lines = (spec.cols || []).filter((c) => c.name).map((c) => '  ' + colDefSQL(c));
      for (const f of spec.fks || []) if (f.col && f.refTable && f.refCol) lines.push(`  FOREIGN KEY (${qname(f.col)}) REFERENCES ${qname(f.refTable)} (${qname(f.refCol)})${f.onDelete && f.onDelete !== 'NO ACTION' ? ` ON DELETE ${f.onDelete}` : ''}`);
      return `CREATE TABLE ${spec.ifNotExists ? 'IF NOT EXISTS ' : ''}${qname(spec.name || 'tabelle')} (\n${lines.join(',\n')}\n);`;
    }
    case 'dropTable': return `DROP TABLE ${spec.ifExists ? 'IF EXISTS ' : ''}${qname(spec.name || 'tabelle')};`;
    case 'alterTable': {
      const t = qname(spec.name || 'tabelle');
      if (spec.op === 'renameTable') return `ALTER TABLE ${t} RENAME TO ${qname(spec.to || 'neu')};`;
      if (spec.op === 'renameColumn') return `ALTER TABLE ${t} RENAME COLUMN ${qname(spec.from || 'spalte')} TO ${qname(spec.to || 'neu')};`;
      if (spec.op === 'dropColumn') return `ALTER TABLE ${t} DROP COLUMN ${qname(spec.from || 'spalte')};`;
      return `ALTER TABLE ${t} ADD COLUMN ${colDefSQL(spec.col || { name: 'spalte', type: 'TEXT' })};`;
    }
    case 'insert': {
      const vals = (spec.values || []).filter((v) => v.col && !v.skip);
      if (!vals.length) return `INSERT INTO ${qname(spec.table || 'tabelle')} DEFAULT VALUES;`;
      const cs = cols(spec.table);
      const typeOf = (c) => cs?.find((x) => x.name === c)?.type || '';
      return `INSERT INTO ${qname(spec.table)} (${vals.map((v) => qname(v.col)).join(', ')})\nVALUES (${vals.map((v) => literal(v.value, typeOf(v.col))).join(', ')});`;
    }
    case 'update': {
      const cs = cols(spec.table);
      const typeOf = (c) => cs?.find((x) => x.name === c)?.type || '';
      const sets = (spec.sets || []).filter((s) => s.col).map((s) => `${qname(s.col)} = ${literal(s.value, typeOf(s.col))}`);
      const w = whereSQL(spec.where, cs);
      return `UPDATE ${qname(spec.table || 'tabelle')}\nSET ${sets.join(',\n    ') || 'spalte = wert'}${w ? '\n' + w : ''};`;
    }
    case 'delete': {
      const w = whereSQL(spec.where, cols(spec.table));
      return `DELETE FROM ${qname(spec.table || 'tabelle')}${w ? '\n' + w : ''};`;
    }
    case 'select': {
      const sel = (spec.cols || []).filter((c) => c.col || c.agg === 'COUNT*').map((c) => {
        const ref = c.col === '*' ? '*' : c.col?.includes('.') ? c.col.split('.').map((x) => (x === '*' ? x : qname(x))).join('.') : qname(c.col);
        let e = c.agg === 'COUNT*' ? 'COUNT(*)' : c.agg ? `${c.agg}(${ref})` : ref;
        if (c.alias) e += ` AS ${qname(c.alias)}`;
        return e;
      });
      let s = `SELECT ${spec.distinct ? 'DISTINCT ' : ''}${sel.join(', ') || '*'}\nFROM ${qname(spec.table || 'tabelle')}`;
      for (const j of spec.joins || []) if (j.table) s += `\n${(j.type || 'INNER').toUpperCase()} JOIN ${qname(j.table)} ON ${j.left ? j.left.split('.').map(qname).join('.') : '…'} = ${j.right ? j.right.split('.').map(qname).join('.') : '…'}`;
      const w = whereSQL(spec.where, cols(spec.table));
      if (w) s += '\n' + w;
      if (spec.groupBy?.length) s += `\nGROUP BY ${spec.groupBy.map((g) => g.split('.').map(qname).join('.')).join(', ')}`;
      if (spec.orderBy?.length) s += `\nORDER BY ${spec.orderBy.filter((o) => o.col).map((o) => `${o.col.split('.').map(qname).join('.')}${o.dir === 'DESC' ? ' DESC' : ''}`).join(', ')}`;
      if (spec.limit) s += `\nLIMIT ${parseInt(spec.limit, 10) || 10}`;
      return s + ';';
    }
    case 'createIndex': return `CREATE ${spec.unique ? 'UNIQUE ' : ''}INDEX ${qname(spec.name || `idx_${spec.table}_${(spec.cols || []).join('_')}`)}\nON ${qname(spec.table || 'tabelle')} (${(spec.cols || []).map(qname).join(', ')});`;
    default: return '';
  }
}
