// db.js – Datenmodell, SQL-Erzeugung, Migration, Layout, Dateiformat und Browser-Speicher.
// Reine Logik ohne DOM-Zugriff (ausser IndexedDB), damit sie testbar bleibt.

export const uid = () => Math.random().toString(36).slice(2, 10);
export const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';

export const GEO = { W: 240, HEAD: 42, ROW: 28, FOOT: 32 };
export const tableH = (t) => GEO.HEAD + t.cols.length * GEO.ROW + GEO.FOOT;

export const TYPES = ['INTEGER', 'VARCHAR(255)', 'TEXT', 'DECIMAL(10,2)', 'REAL', 'BOOLEAN', 'DATE', 'DATETIME', 'TIME', 'BLOB'];
export const COLORS = ['#5b5bf0', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#10b981', '#06b6d4', '#64748b'];
export const ACTIONS = ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT'];

// Martin-Notation (Krähenfuss): Symbol am Ende einer Beziehungslinie
export const ENDS = {
  one:      { label: 'Genau eins',        short: '1',    sql: 'genau ein Datensatz' },
  zeroOne:  { label: 'Null oder eins',    short: '0..1', sql: 'höchstens ein Datensatz' },
  oneMany:  { label: 'Eins oder mehrere', short: '1..N', sql: 'mindestens ein Datensatz' },
  zeroMany: { label: 'Null oder mehrere', short: '0..N', sql: 'beliebig viele Datensätze' },
};

/** Grammatisch passende Formen für Sätze wie «gehört zu …» (Dativ) und «hat …» (Akkusativ). */
export const endDat = (k) => ENDS[k].sql.replace('ein Datensatz', 'einem Datensatz').replace('viele Datensätze', 'vielen Datensätzen');
export const endAkk = (k) => ENDS[k].sql.replace('ein Datensatz', 'einen Datensatz');

/* ---------- Modell ---------- */

export function newCol(name = 'spalte', type = 'INTEGER', extra = {}) {
  return { id: uid(), name, type, pk: false, nn: false, uq: false, ai: false, def: '', ...extra };
}
export function newTable(name = 'tabelle', x = 0, y = 0, color = COLORS[0]) {
  return { id: uid(), name, x, y, color, cols: [newCol('id', 'INTEGER', { pk: true, ai: true, nn: true })] };
}
export function emptyModel(name = 'Neue Datenbank') {
  return { v: 1, name, tables: [], rels: [], view: { x: 80, y: 80, z: 1 } };
}
export function newRel(parentT, parentC, childT, childC, extra = {}) {
  return {
    id: uid(), parent: { t: parentT, c: parentC }, child: { t: childT, c: childC },
    pEnd: 'one', cEnd: 'zeroMany', onDelete: 'NO ACTION', onUpdate: 'NO ACTION', ...extra,
  };
}
export const tableById = (m, id) => m.tables.find((t) => t.id === id);
export const colById = (t, id) => t && t.cols.find((c) => c.id === id);

/* ---------- SQL-Erzeugung ---------- */

function defaultSql(d) {
  d = String(d ?? '').trim();
  if (!d) return null;
  if (/^(-?\d+(\.\d+)?|null|true|false|current_(timestamp|date|time)|\(.*\)|'.*')$/is.test(d)) return d;
  return "'" + d.replace(/'/g, "''") + "'";
}

export function tableDDL(model, t) {
  const pks = t.cols.filter((c) => c.pk);
  const rels = model.rels.filter((r) => r.child.t === t.id);
  const lines = [];
  for (const c of t.cols) {
    const single = pks.length === 1 && c.pk;
    const fk = rels.filter((r) => r.child.c === c.id);
    const nn = c.nn || c.pk || fk.some((r) => r.pEnd === 'one');
    const uq = c.uq || (fk.length === 1 && (fk[0].cEnd === 'one' || fk[0].cEnd === 'zeroOne'));
    let s = q(c.name) + ' ' + (c.type || 'TEXT');
    if (single) {
      s += ' PRIMARY KEY';
      if (c.ai && /^int/i.test(c.type)) s += ' AUTOINCREMENT';
    }
    if (nn) s += ' NOT NULL';
    if (uq && !single) s += ' UNIQUE';
    const d = defaultSql(c.def);
    if (d !== null) s += ' DEFAULT ' + d;
    lines.push(s);
  }
  if (pks.length > 1) lines.push('PRIMARY KEY (' + pks.map((c) => q(c.name)).join(', ') + ')');
  for (const r of rels) {
    const p = tableById(model, r.parent.t);
    const pc = colById(p, r.parent.c);
    const cc = colById(t, r.child.c);
    if (!p || !pc || !cc) continue;
    const pairs = [{ cc, pc }];
    for (const mo of r.more || []) {
      const c2 = colById(t, mo.c), p2 = colById(p, mo.p);
      if (c2 && p2) pairs.push({ cc: c2, pc: p2 });
    }
    let s = `FOREIGN KEY (${pairs.map((x) => q(x.cc.name)).join(', ')}) REFERENCES ${q(p.name)} (${pairs.map((x) => q(x.pc.name)).join(', ')})`;
    if (r.onDelete && r.onDelete !== 'NO ACTION') s += ' ON DELETE ' + r.onDelete;
    if (r.onUpdate && r.onUpdate !== 'NO ACTION') s += ' ON UPDATE ' + r.onUpdate;
    lines.push(s);
  }
  return `CREATE TABLE ${q(t.name)} (\n  ${lines.join(',\n  ')}\n);`;
}

export const fullDDL = (model) => model.tables.map((t) => tableDDL(model, t)).join('\n\n');

/** Validiert Namen und Struktur; wirft Error mit verständlicher Meldung. */
export function validateModel(model) {
  const seen = new Set();
  for (const t of model.tables) {
    const n = String(t.name || '').trim();
    if (!n) throw new Error('Tabellennamen dürfen nicht leer sein.');
    if (seen.has(n.toLowerCase())) throw new Error(`Die Tabelle "${n}" existiert bereits.`);
    if (/^sqlite_/i.test(n)) throw new Error('Tabellennamen dürfen nicht mit "sqlite_" beginnen.');
    seen.add(n.toLowerCase());
    if (!t.cols.length) throw new Error(`Die Tabelle "${n}" braucht mindestens eine Spalte.`);
    const cs = new Set();
    for (const c of t.cols) {
      const cn = String(c.name || '').trim();
      if (!cn) throw new Error(`In "${n}" gibt es eine Spalte ohne Namen.`);
      if (cs.has(cn.toLowerCase())) throw new Error(`In "${n}" gibt es die Spalte "${cn}" doppelt.`);
      cs.add(cn.toLowerCase());
    }
  }
}

/* ---------- Datenbank-Engine (sql.js) ---------- */

export function createDatabase(SQL, model, { fk = true } = {}) {
  validateModel(model);
  const db = new SQL.Database();
  db.run('PRAGMA foreign_keys = OFF');
  for (const t of model.tables) db.run(tableDDL(model, t));
  if (fk) db.run('PRAGMA foreign_keys = ON');
  return db;
}

/** Überträgt die Daten von oldDb in eine neu aufgebaute Datenbank nach neuem Schema. */
export function migrate(SQL, oldDb, oldModel, newModel) {
  const nu = createDatabase(SQL, newModel, { fk: false });
  let lost = 0;
  nu.run('BEGIN');
  for (const nt of newModel.tables) {
    const ot = oldModel.tables.find((t) => t.id === nt.id);
    if (!ot) continue;
    const common = nt.cols.filter((c) => ot.cols.some((o) => o.id === c.id));
    if (!common.length) continue;
    let st, ins;
    try {
      const sel = common.map((c) => q(ot.cols.find((o) => o.id === c.id).name)).join(', ');
      st = oldDb.prepare(`SELECT ${sel} FROM ${q(ot.name)}`);
      ins = nu.prepare(`INSERT INTO ${q(nt.name)} (${common.map((c) => q(c.name)).join(', ')}) VALUES (${common.map(() => '?').join(', ')})`);
      while (st.step()) {
        try { ins.run(st.get()); } catch (e) { lost++; }
      }
    } catch (e) {
      /* alte Tabelle nicht lesbar: überspringen */
    } finally {
      if (st) st.free();
      if (ins) ins.free();
    }
  }
  nu.run('COMMIT');
  nu.run('PRAGMA foreign_keys = ON');
  return { db: nu, lost, violations: countViolations(nu) };
}

export function countViolations(db) {
  try {
    const r = db.exec('PRAGMA foreign_key_check');
    return r[0] ? r[0].values.length : 0;
  } catch (e) { return 0; }
}

/** db.export() setzt PRAGMAs zurück – danach Fremdschlüssel wieder aktivieren. */
export function exportBytes(db) {
  const bytes = db.export();
  db.run('PRAGMA foreign_keys = ON');
  return bytes;
}

export function openFromBytes(SQL, bytes) {
  const db = new SQL.Database(bytes);
  db.run('PRAGMA foreign_keys = ON');
  return db;
}

export function rowsOf(db, sql, params) {
  const res = db.exec(sql, params);
  if (!res[0]) return [];
  const { columns, values } = res[0];
  return values.map((v) => Object.fromEntries(columns.map((c, i) => [c, v[i]])));
}

export function countRows(db, model) {
  const out = {};
  for (const t of model.tables) {
    try { out[t.id] = db.exec(`SELECT COUNT(*) FROM ${q(t.name)}`)[0].values[0][0]; } catch (e) { out[t.id] = 0; }
  }
  return out;
}

/* ---------- Schema aus Datenbank lesen (für SQL-Konsole & Import) ---------- */

export function introspect(db) {
  const names = rowsOf(db, "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid");
  return names.map(({ name, sql }) => {
    const info = rowsOf(db, `PRAGMA table_info(${q(name)})`);
    const fks = rowsOf(db, `PRAGMA foreign_key_list(${q(name)})`);
    const uniq = new Set();
    for (const ix of rowsOf(db, `PRAGMA index_list(${q(name)})`)) {
      if (!ix.unique) continue;
      const cols = rowsOf(db, `PRAGMA index_info(${q(ix.name)})`);
      if (cols.length === 1) uniq.add(String(cols[0].name).toLowerCase());
    }
    const pkCount = info.filter((c) => c.pk > 0).length;
    const hasAi = /autoincrement/i.test(sql || '');
    return {
      name,
      cols: info.map((c) => ({
        name: c.name, type: c.type || '', nn: !!c.notnull, pk: c.pk > 0,
        uq: uniq.has(String(c.name).toLowerCase()) && !(c.pk > 0 && pkCount === 1),
        ai: hasAi && c.pk > 0 && pkCount === 1,
        def: c.dflt_value ?? '',
      })),
      fks: Object.values(fks.reduce((acc, f) => {
        const g = (acc[f.id] ||= { from: f.from, table: f.table, to: f.to, onDelete: f.on_delete, onUpdate: f.on_update, more: [] });
        if (f.seq > 0) g.more.push({ from: f.from, to: f.to });
        return acc;
      }, {})),
    };
  });
}

/** Gleicht das Modell mit der real vorhandenen Datenbank ab (Positionen, Farben, Kardinalitäten bleiben erhalten). */
export function syncModel(model, intro) {
  const byName = new Map(model.tables.map((t) => [t.name.toLowerCase(), t]));
  const next = [];
  intro.forEach((it, i) => {
    let t = byName.get(it.name.toLowerCase());
    if (!t) { t = newTable(it.name, 0, 0, COLORS[(model.tables.length + i) % COLORS.length]); t.cols = []; t._new = true; }
    t.name = it.name;
    const old = new Map(t.cols.map((c) => [c.name.toLowerCase(), c]));
    t.cols = it.cols.map((ic) => {
      const c = old.get(ic.name.toLowerCase()) || newCol(ic.name);
      return Object.assign(c, { name: ic.name, type: ic.type, pk: ic.pk, nn: ic.nn, uq: ic.uq, ai: ic.ai, def: ic.def });
    });
    next.push(t);
  });
  model.tables = next;
  const tn = new Map(next.map((t) => [t.name.toLowerCase(), t]));
  const rels = [];
  for (const it of intro) {
    const child = tn.get(it.name.toLowerCase());
    const pkCount = child.cols.filter((c) => c.pk).length;
    for (const fk of it.fks) {
      const parent = tn.get(String(fk.table).toLowerCase());
      if (!parent) continue;
      const cc = child.cols.find((c) => c.name.toLowerCase() === String(fk.from).toLowerCase());
      const pc = fk.to ? parent.cols.find((c) => c.name.toLowerCase() === String(fk.to).toLowerCase()) : parent.cols.find((c) => c.pk);
      if (!cc || !pc) continue;
      const prev = model.rels.find((r) => r.child.t === child.id && r.child.c === cc.id && r.parent.t === parent.id && r.parent.c === pc.id);
      const more = (fk.more || []).map((m) => ({ c: child.cols.find((c) => c.name.toLowerCase() === String(m.from).toLowerCase())?.id, p: (m.to ? parent.cols.find((c) => c.name.toLowerCase() === String(m.to).toLowerCase()) : null)?.id })).filter((m) => m.c && m.p);
      if (prev) {
        Object.assign(prev, { onDelete: fk.onDelete || 'NO ACTION', onUpdate: fk.onUpdate || 'NO ACTION' });
        if (more.length) prev.more = more; else delete prev.more;
        rels.push(prev);
      } else {
        rels.push(newRel(parent.id, pc.id, child.id, cc.id, {
          pEnd: cc.nn || cc.pk ? 'one' : 'zeroOne',
          cEnd: cc.uq || (cc.pk && pkCount === 1) ? 'zeroOne' : 'zeroMany',
          onDelete: fk.onDelete || 'NO ACTION', onUpdate: fk.onUpdate || 'NO ACTION',
          ...(more.length ? { more } : {}),
        }));
      }
    }
  }
  model.rels = rels;
  placeNewTables(model);
  return model;
}

function placeNewTables(model) {
  const fresh = model.tables.filter((t) => t._new);
  if (!fresh.length) return;
  const placed = model.tables.filter((t) => !t._new);
  if (!placed.length) {
    model.tables.forEach((t) => delete t._new);
    applyLayout(model);
    return;
  }
  let x = Math.max(...placed.map((t) => t.x + GEO.W)) + 100;
  let y = Math.min(...placed.map((t) => t.y));
  for (const t of fresh) { t.x = x; t.y = y; y += tableH(t) + 40; delete t._new; }
}

/* ---------- Auto-Layout ---------- */

export function computeLayout(model) {
  const ts = model.tables;
  const parents = new Map(ts.map((t) => [t.id, new Set()]));
  const linked = new Set();
  for (const r of model.rels) {
    if (r.child.t === r.parent.t) continue;
    parents.get(r.child.t)?.add(r.parent.t);
    linked.add(r.child.t); linked.add(r.parent.t);
  }
  const main = ts.filter((t) => linked.has(t.id));
  const lone = ts.filter((t) => !linked.has(t.id));
  const level = new Map();
  const busy = new Set();
  const lv = (id) => {
    if (level.has(id)) return level.get(id);
    if (busy.has(id)) return 0;
    busy.add(id);
    let l = 0;
    for (const p of parents.get(id) || []) l = Math.max(l, lv(p) + 1);
    busy.delete(id);
    level.set(id, l);
    return l;
  };
  main.forEach((t) => lv(t.id));
  // Ebenen lückenlos nummerieren (bei Zyklen kann Ebene 0 leer bleiben)
  const used = [...new Set(main.map((t) => level.get(t.id)))].sort((a, b) => a - b);
  const norm = new Map(used.map((v, i) => [v, i]));
  const layers = used.map(() => []);
  main.forEach((t) => layers[norm.get(level.get(t.id))].push(t));
  const GAP = 44, XGAP = 96;
  const heights = layers.map((l) => l.reduce((s, t) => s + tableH(t), 0) + GAP * (l.length - 1));
  const maxH = Math.max(0, ...heights);
  const pos = new Map();
  const cy = (id) => { const p = pos.get(id); return p ? p.y + tableH(tableById(model, id)) / 2 : null; };
  layers.forEach((layer, li) => {
    if (!layer) return;
    if (li > 0) {
      const bary = (t) => {
        const ys = [...parents.get(t.id)].map(cy).filter((v) => v !== null);
        return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;
      };
      layer.sort((a, b) => bary(a) - bary(b));
    }
    let y = (maxH - heights[li]) / 2;
    for (const t of layer) { pos.set(t.id, { x: li * (GEO.W + XGAP), y }); y += tableH(t) + GAP; }
  });
  if (lone.length) {
    const top = maxH + (main.length ? 90 : 0);
    const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(lone.length))));
    const rowH = [];
    lone.forEach((t, i) => { const r = Math.floor(i / cols); rowH[r] = Math.max(rowH[r] || 0, tableH(t)); });
    lone.forEach((t, i) => {
      const r = Math.floor(i / cols), c = i % cols;
      const y = top + rowH.slice(0, r).reduce((a, b) => a + b + GAP, 0);
      pos.set(t.id, { x: c * (GEO.W + 60), y });
    });
  }
  return pos;
}

export function applyLayout(model) {
  const pos = computeLayout(model);
  for (const t of model.tables) { const p = pos.get(t.id); if (p) { t.x = Math.round(p.x); t.y = Math.round(p.y); } }
}

/** Vorschaubild muss ein kleines PNG/JPEG/WebP als Data-URL sein. */
export const THUMB_MAX = 200000;
export const validThumb = (t) => typeof t === 'string' && t.length <= THUMB_MAX && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(t);

/* ---------- .vylarisdb-Dateiformat ---------- */
// Aufbau: "VYLARISDB" (9 Byte) | Formatversion (1 Byte) | Kompression 0/1 (1 Byte) | Nutzdaten (JSON, optional gzip)

const MAGIC = 'VYLARISDB';
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function gzip(u8) {
  const stream = new Blob([u8]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function gunzip(u8) {
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function dumpData(db, model) {
  const data = {};
  for (const t of model.tables) {
    let rows = [];
    try {
      const res = db.exec(`SELECT ${t.cols.map((c) => q(c.name)).join(', ')} FROM ${q(t.name)}`);
      rows = res[0] ? res[0].values : [];
    } catch (e) { /* ignorieren */ }
    data[t.id] = { cols: t.cols.map((c) => c.id), rows };
  }
  return data;
}

/** Allgemeiner Datei-Container: MAGIC | Formatversion | Kompression | JSON (optional gzip). */
export async function packContainer(magic, payload, version = 1) {
  const json = JSON.stringify(payload, (k, v) => (v instanceof Uint8Array ? { $b64: b64(v) } : v));
  let body = enc.encode(json), flag = 0;
  if (typeof CompressionStream !== 'undefined') { body = await gzip(body); flag = 1; }
  const head = new Uint8Array(magic.length + 2);
  head.set(enc.encode(magic)); head[magic.length] = version; head[magic.length + 1] = flag;
  const out = new Uint8Array(head.length + body.length);
  out.set(head); out.set(body, head.length);
  return out;
}

export async function unpackContainer(bytes, magic, maxVersion = 1) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (dec.decode(u8.subarray(0, magic.length)) !== magic) throw new Error('Das ist keine gültige Datei dieses Formats.');
  const ver = u8[magic.length], flag = u8[magic.length + 1];
  if (ver > maxVersion) throw new Error('Diese Datei stammt aus einer neueren Programmversion.');
  let body = u8.subarray(magic.length + 2);
  if (flag === 1) body = await gunzip(body);
  return JSON.parse(dec.decode(body), (k, v) => (v && typeof v === 'object' && '$b64' in v ? unb64(v.$b64) : v));
}

export async function exportVylaris(model, db, appName = 'VylarisDB Studio', thumb = null) {
  const payload = {
    format: 'vylarisdb', version: 1, app: appName, exportedAt: new Date().toISOString(),
    name: model.name,
    ...(thumb ? { thumb } : {}),
    model: { tables: model.tables, rels: model.rels, view: model.view },
    data: dumpData(db, model),
  };
  return packContainer(MAGIC, payload);
}

export async function parseVylaris(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (dec.decode(u8.subarray(0, MAGIC.length)) !== MAGIC) throw new Error('Das ist keine gültige VylarisDB-Datei.');
  const payload = await unpackContainer(u8, MAGIC);
  if (payload.format !== 'vylarisdb' || !payload.model || !Array.isArray(payload.model.tables)) throw new Error('Die Datei ist beschädigt.');
  return payload;
}

/** Baut aus einer geparsten Datei Modell + Datenbank. */
export function buildFromPayload(SQL, payload) {
  const model = { v: 1, name: payload.name || 'Importiert', tables: payload.model.tables, rels: payload.model.rels || [], view: payload.model.view || { x: 80, y: 80, z: 1 } };
  const db = createDatabase(SQL, model, { fk: false });
  let lost = 0;
  db.run('BEGIN');
  for (const t of model.tables) {
    const d = payload.data?.[t.id];
    if (!d || !d.rows.length) continue;
    const cols = d.cols.map((id) => colById(t, id)).filter(Boolean);
    const idx = d.cols.map((id, i) => (colById(t, id) ? i : -1)).filter((i) => i >= 0);
    const ins = db.prepare(`INSERT INTO ${q(t.name)} (${cols.map((c) => q(c.name)).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
    for (const row of d.rows) {
      try { ins.run(idx.map((i) => row[i])); } catch (e) { lost++; }
    }
    ins.free();
  }
  db.run('COMMIT');
  db.run('PRAGMA foreign_keys = ON');
  return { model, db, lost, violations: countViolations(db), thumb: validThumb(payload.thumb) ? payload.thumb : null };
}

/* ---------- Beispiel-Datenbank ---------- */

export function sampleSchool(SQL) {
  const m = emptyModel('Schulverwaltung (Beispiel)');
  const mk = (name, color, cols) => {
    const t = newTable(name, 0, 0, color);
    t.cols = cols.map(([n, ty, ex]) => newCol(n, ty, ex || {}));
    m.tables.push(t);
    return t;
  };
  const pk = { pk: true, ai: true, nn: true };
  const lehrer = mk('lehrer', COLORS[1], [['id', 'INTEGER', pk], ['vorname', 'VARCHAR(255)', { nn: true }], ['nachname', 'VARCHAR(255)', { nn: true }], ['kuerzel', 'VARCHAR(8)', { uq: true }]]);
  const klasse = mk('klasse', COLORS[0], [['id', 'INTEGER', pk], ['name', 'VARCHAR(20)', { nn: true }], ['klassenlehrer_id', 'INTEGER']]);
  const schueler = mk('schueler', COLORS[5], [['id', 'INTEGER', pk], ['vorname', 'VARCHAR(255)', { nn: true }], ['nachname', 'VARCHAR(255)', { nn: true }], ['geburtsdatum', 'DATE'], ['klasse_id', 'INTEGER']]);
  const fach = mk('fach', COLORS[4], [['id', 'INTEGER', pk], ['bezeichnung', 'VARCHAR(100)', { nn: true }], ['lehrer_id', 'INTEGER']]);
  const note = mk('note', COLORS[2], [['id', 'INTEGER', pk], ['schueler_id', 'INTEGER', { nn: true }], ['fach_id', 'INTEGER', { nn: true }], ['wert', 'DECIMAL(3,1)'], ['datum', 'DATE', { def: 'CURRENT_DATE' }]]);
  const c = (t, n) => t.cols.find((x) => x.name === n).id;
  m.rels.push(
    newRel(lehrer.id, c(lehrer, 'id'), klasse.id, c(klasse, 'klassenlehrer_id'), { pEnd: 'zeroOne', cEnd: 'zeroOne' }),
    newRel(klasse.id, c(klasse, 'id'), schueler.id, c(schueler, 'klasse_id'), { pEnd: 'zeroOne', cEnd: 'zeroMany', onDelete: 'SET NULL' }),
    newRel(lehrer.id, c(lehrer, 'id'), fach.id, c(fach, 'lehrer_id'), { pEnd: 'zeroOne', cEnd: 'zeroMany' }),
    newRel(schueler.id, c(schueler, 'id'), note.id, c(note, 'schueler_id'), { pEnd: 'one', cEnd: 'zeroMany', onDelete: 'CASCADE' }),
    newRel(fach.id, c(fach, 'id'), note.id, c(note, 'fach_id'), { pEnd: 'one', cEnd: 'zeroMany' }),
  );
  applyLayout(m);
  const db = createDatabase(SQL, m, { fk: false });
  db.run(`
    INSERT INTO lehrer (vorname, nachname, kuerzel) VALUES ('Anna','Keller','KEL'),('Marco','Brunner','BRU'),('Sophie','Meier','MEI');
    INSERT INTO klasse (name, klassenlehrer_id) VALUES ('1a',1),('1b',2),('2a',NULL);
    INSERT INTO schueler (vorname, nachname, geburtsdatum, klasse_id) VALUES
      ('Lena','Huber','2010-03-14',1),('Noah','Frei','2010-07-02',1),('Mia','Steiner','2009-11-23',2),
      ('Luca','Moser','2009-05-30',2),('Elena','Weber','2008-09-09',3),('Jonas','Gerber','2010-01-18',1);
    INSERT INTO fach (bezeichnung, lehrer_id) VALUES ('Mathematik',1),('Informatik',2),('Deutsch',3);
    INSERT INTO note (schueler_id, fach_id, wert, datum) VALUES
      (1,1,5.5,'2026-09-12'),(1,2,6,'2026-09-20'),(2,1,4.5,'2026-09-12'),(3,3,5,'2026-10-02'),(4,2,5.5,'2026-10-05'),(5,1,4,'2026-10-11');
  `);
  db.run('PRAGMA foreign_keys = ON');
  return { model: m, db };
}

/* ---------- Speicher im Browser (IndexedDB) ---------- */

const IDB_NAME = 'vylarisdb-studio';
const STORE = 'dbs';
let idbPromise = null;

function idb() {
  if (!idbPromise) {
    idbPromise = new Promise((res, rej) => {
      if (!('indexedDB' in window)) return rej(new Error('IndexedDB nicht verfügbar'));
      const r = indexedDB.open(IDB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return idbPromise;
}
const tx = (mode, fn) => idb().then((d) => new Promise((res, rej) => {
  const t = d.transaction(STORE, mode);
  const r = fn(t.objectStore(STORE));
  t.oncomplete = () => res(r && 'result' in r ? r.result : undefined);
  t.onerror = () => rej(t.error);
  t.onabort = () => rej(t.error);
}));

export const saveRecord = (rec) => tx('readwrite', (s) => s.put(rec));
export const getRecord = (id) => tx('readonly', (s) => s.get(id));
export const listRecords = () => tx('readonly', (s) => s.getAll());
export const deleteRecord = (id) => tx('readwrite', (s) => s.delete(id));
