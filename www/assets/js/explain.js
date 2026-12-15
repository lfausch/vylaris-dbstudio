/*
 * Erklärungs-Modus
 *  - Kurze Tooltips (immer aktiv) für alles, was im Wörterbuch steht.
 *  - Längere Erklärungen, sobald der Erklärungs-Modus eingeschaltet ist (Schalter in der Kopfzeile, wird gemerkt).
 *  - Dynamische Texte werden aus dem aktuellen Modell erzeugt (z. B. "Jeder Schüler gehört zu genau einer Klasse").
 * Die Einträge docken per CSS-Selektor an, deshalb muss das Markup nicht angefasst werden.
 *   Eintrag: { sel, tip, title?, ex?, dyn?(el, ctx) -> { title?, tip?, ex? } }
 */

const KEY = 'vylaris.explain';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>').replace(/\n\n/g, '</p><p>');

export function mountExplain({ entries, ctx = {}, toggle, root = document }) {
  let on = false;
  try { on = localStorage.getItem(KEY) === '1'; } catch { /* privater Modus */ }

  const tipEl = document.createElement('div');
  tipEl.className = 'ex-tip';
  tipEl.hidden = true;
  tipEl.setAttribute('role', 'tooltip');
  document.body.appendChild(tipEl);

  let cur = null, timer = 0, stashed = null;

  function resolve(target) {
    for (let n = target; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
      for (const e of entries) {
        if (n.matches(e.sel)) {
          let d = { title: e.title, tip: e.tip, ex: e.ex };
          if (e.dyn) {
            try { d = { ...d, ...(e.dyn(n, ctx) || {}) }; } catch { /* Modell evtl. gerade im Umbau */ }
          }
          if (d.tip || d.ex) return { el: n, ...d };
        }
      }
    }
    return null;
  }

  function place(el) {
    const r = el.getBoundingClientRect();
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    let x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
    let y = r.bottom + 10;
    if (y + h > innerHeight - 8) y = Math.max(8, r.top - h - 10);
    tipEl.style.left = x + 'px';
    tipEl.style.top = y + 'px';
  }

  function show(hit) {
    const long = on && hit.ex;
    tipEl.className = 'ex-tip' + (long ? ' long' : '');
    tipEl.innerHTML = long
      ? `<div class="ex-h"><i class="bx bx-bulb"></i>${esc(hit.title || hit.tip)}</div>` + (hit.tip && hit.title ? `<div class="ex-s">${esc(hit.tip)}</div>` : '') + `<div class="ex-b"><p>${rich(hit.ex)}</p></div>`
      : esc(hit.tip || hit.title);
    tipEl.hidden = false;
    place(hit.el);
  }

  function hide() {
    clearTimeout(timer);
    tipEl.hidden = true;
    if (stashed) { stashed.el.setAttribute('title', stashed.t); stashed = null; }
    cur = null;
  }

  root.addEventListener('mouseover', (e) => {
    if (e.target.closest?.('.ex-tip')) return;
    const hit = resolve(e.target);
    if (!hit) { if (cur) hide(); return; }
    if (cur === hit.el) return;
    hide();
    cur = hit.el;
    const t = hit.el.getAttribute('title');
    if (t !== null) { hit.el.removeAttribute('title'); stashed = { el: hit.el, t }; }
    timer = setTimeout(() => show(hit), on ? 250 : 550);
  });
  root.addEventListener('mouseleave', hide, true);
  document.addEventListener('mousedown', hide, true);
  document.addEventListener('scroll', hide, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  addEventListener('blur', hide);

  function apply() {
    document.body.classList.toggle('ex-on', on);
    if (toggle) {
      toggle.classList.toggle('active', on);
      toggle.setAttribute('aria-pressed', String(on));
      toggle.title = on ? 'Erklärungs-Modus ausschalten' : 'Erklärungs-Modus einschalten: Zeigt zu allem eine ausführliche Erklärung';
    }
  }
  function set(v) {
    on = !!v;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* ignorieren */ }
    apply();
    hide();
    ctx.onToggle?.(on);
  }
  toggle?.addEventListener('click', () => set(!on));
  apply();
  return { set, get: () => on };
}

/* ---------- Wörterbuch Editor ---------- */

const cnt = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export const EDITOR_HELP = [
  { sel: '#tabs [data-view="diagram"]', tip: 'Tabellen und ihre Beziehungen zeichnen', title: 'Diagramm', ex: 'Hier entwirfst du das Datenbankschema. Jede Karte ist eine **Tabelle**, jede Zeile darin eine **Spalte**. Die Linien dazwischen sind **Beziehungen**: Sie sagen, welche Datensätze zu welchen anderen gehören. Die Darstellung folgt der Martin-Notation (Krähenfuss).' },
  { sel: '#tabs [data-view="data"]', tip: 'Die Datensätze der Tabellen ansehen und ändern', title: 'Daten', ex: 'Hier füllst du die Tabellen mit Inhalt. Jede Zeile ist ein **Datensatz** (ein Schüler, ein Buch, eine Ausleihe). Änderungen gelten sofort. Die Datenbank liegt nur in deinem Browser.' },
  { sel: '#tabs [data-view="sql"]', tip: 'SQL schreiben oder zusammenklicken', title: 'SQL', ex: 'SQL ist die Sprache, mit der man Datenbanken bedient. Du kannst Anweisungen frei schreiben (mit Vorschlägen beim Tippen) oder im Baukasten zusammenklicken. Zu jeder Anweisung erklärt dir die Vorschau in Worten, was passieren wird.' },
  { sel: '#btnDbs', tip: 'Datenbanken wechseln, anlegen oder löschen', title: 'Meine Datenbanken', ex: 'Du kannst mehrere Datenbanken parallel führen. Sie werden im Browser gespeichert (IndexedDB), nicht auf dem Server. Zum Weitergeben oder Sichern exportierst du sie als Datei. Über «Vorlagen» startest du mit einem fertigen Beispiel.' },
  { sel: '#btnUndo', tip: 'Letzte Änderung rückgängig machen', title: 'Rückgängig', ex: 'Macht die letzte Änderung am Schema oder an den Daten rückgängig. Tastenkürzel: Strg + Z.' },
  { sel: '#btnRedo', tip: 'Rückgängig gemachte Änderung wiederholen', title: 'Wiederholen', ex: 'Stellt eine eben rückgängig gemachte Änderung wieder her. Tastenkürzel: Strg + Y.' },
  { sel: '#btnImport', tip: 'Datenbank aus einer Datei laden', title: 'Importieren', ex: 'Lädt eine zuvor exportierte Datei (`.vylarisdb`), eine SQLite-Datei oder ein SQL-Skript. Die Datenbank wird als neue Datenbank angelegt, nichts wird überschrieben.' },
  { sel: '#btnExport', tip: 'Datenbank speichern oder weitergeben', title: 'Exportieren', ex: 'Du kannst die Datenbank als eigene Datei (mit Vorschaubild), als SQLite-Datei, als SQL-Skript oder als Bild des Diagramms herunterladen. So gibst du Aufgaben und Lösungen weiter.' },
  { sel: '#btnTheme', tip: 'Hell oder dunkel', title: 'Design', ex: 'Wechselt zwischen hellem und dunklem Design. Die Wahl wird im Browser gemerkt.' },
  { sel: 'a[href="setup.php"], a[href="admin.php"]', tip: 'Verwaltung (Anmeldung nötig)', title: 'Verwaltung', ex: 'Nur für die Betreuung der Anwendung: Vorlagen bereitstellen, Einstellungen ändern, Updates einspielen. Für die Arbeit im Editor brauchst du das nicht.' },
  { sel: 'a[href="workflow/"]', tip: 'Von der Aufgabe zum Datenbankmodell', title: 'Workflow', ex: 'Der Workflow führt dich Schritt für Schritt von einer Textaufgabe über das **konzeptionelle** und **logische** Modell zur fertigen SQLite-Datenbank. Das Ergebnis kannst du hier im Editor weiterbearbeiten.' },
  { sel: 'a[href="normalform/"]', tip: 'Normalformen üben', title: 'Normalformen', ex: 'Hier übst du an Beispielaufgaben, eine Tabelle in die **erste**, **zweite** und **dritte Normalform** zu bringen. Du erkennst die Abhängigkeiten, baust die neuen Tabellen und bekommst sofort eine Rückmeldung.' },
  { sel: '#btnAddTable', tip: 'Neue Tabelle anlegen', title: 'Neue Tabelle', ex: 'Legt eine leere Tabelle mit einem Primärschlüssel an. Danach fügst du Spalten hinzu und benennst alles um.' },
  { sel: '#tableSearch', tip: 'Tabellen nach Namen filtern', ex: 'Praktisch bei vielen Tabellen: Die Liste zeigt nur die Treffer.' },
  {
    sel: '.titem', tip: 'Tabelle auswählen', title: 'Tabelle',
    ex: 'Ein Klick wählt die Tabelle aus und zeigt sie im Diagramm. Rechts im Inspektor kannst du sie bearbeiten.',
    dyn(el, c) {
      const t = c.model()?.tables.find((x) => x.id === el.dataset.id);
      if (!t) return null;
      const pk = t.cols.filter((x) => x.pk).map((x) => x.name);
      return { title: `Tabelle ${t.name}`, ex: `Die Tabelle **${t.name}** hat ${cnt(t.cols.length, 'Spalte', 'Spalten')}${pk.length ? `. Als Primärschlüssel dient **${pk.join(' + ')}**: Damit wird jeder Datensatz eindeutig erkannt` : ''}.` };
    },
  },
  {
    sel: '.dg-head', tip: 'Tabellenname. Ziehen zum Verschieben', title: 'Tabelle',
    ex: 'Der Kopf einer Tabellenkarte. Du kannst die Karte am Kopf frei verschieben. Ein Klick wählt sie aus.',
    dyn(el, c) {
      const t = c.model()?.tables.find((x) => x.id === el.closest('.dg-card')?.dataset.id);
      if (!t) return null;
      const m = c.model();
      const out = m.rels.filter((r) => r.parent.t === t.id).map((r) => c.model().tables.find((x) => x.id === r.child.t)?.name).filter(Boolean);
      const inc = m.rels.filter((r) => r.child.t === t.id).map((r) => m.tables.find((x) => x.id === r.parent.t)?.name).filter(Boolean);
      let s = `Die Tabelle **${t.name}** speichert eine Sorte von Dingen, ein Ding pro Zeile. Sie hat ${cnt(t.cols.length, 'Spalte', 'Spalten')}.`;
      if (inc.length) s += `\n\nSie verweist auf: ${[...new Set(inc)].join(', ')}.`;
      if (out.length) s += `\n\nAuf sie verweisen: ${[...new Set(out)].join(', ')}.`;
      return { title: `Tabelle ${t.name}`, ex: s };
    },
  },
  {
    sel: '.dg-row', tip: 'Spalte (Eigenschaft der Tabelle)', title: 'Spalte',
    ex: 'Eine Spalte beschreibt eine Eigenschaft, die jeder Datensatz hat, zum Beispiel einen Namen oder ein Datum.',
    dyn(el, c) {
      const m = c.model(); const card = el.closest('.dg-card');
      const t = m?.tables.find((x) => x.id === card?.dataset.id);
      const col = t?.cols.find((x) => x.id === el.dataset.col);
      if (!col) return null;
      const fk = m.rels.find((r) => r.child.t === t.id && r.child.c === col.id);
      const parts = [`Die Spalte **${col.name}** in **${t.name}** speichert Werte vom Typ \`${col.type}\`.`];
      if (col.pk) parts.push('Sie gehört zum **Primärschlüssel**: Ihr Wert erkennt jeden Datensatz eindeutig und darf nie leer sein.');
      if (fk) {
        const pt = m.tables.find((x) => x.id === fk.parent.t); const pc = pt?.cols.find((x) => x.id === fk.parent.c);
        parts.push(`Sie ist ein **Fremdschlüssel**: Der Wert verweist auf **${pt?.name}.${pc?.name}**. So hängen die Tabellen zusammen.`);
      }
      if (col.nn && !col.pk) parts.push('Sie ist ein **Pflichtfeld** (NOT NULL): Ohne Wert kann kein Datensatz gespeichert werden.');
      if (col.uq) parts.push('Jeder Wert darf nur **einmal** vorkommen (UNIQUE).');
      return { title: `Spalte ${col.name}`, ex: parts.join('\n\n') };
    },
  },
  { sel: '.dg-ico .bxs-key', tip: 'Primärschlüssel', title: 'Primärschlüssel', ex: 'Der Primärschlüssel erkennt jeden Datensatz einer Tabelle eindeutig, wie eine Matrikelnummer. Er darf nie leer sein und sich nicht wiederholen.' },
  { sel: '.dg-ico .bx-link-alt', tip: 'Fremdschlüssel', title: 'Fremdschlüssel', ex: 'Ein Fremdschlüssel verweist auf den Primärschlüssel einer anderen Tabelle. So weiss die Datenbank, welcher Ausleihe welcher Schüler gehört.' },
  { sel: '.dg-ctype', tip: 'Datentyp der Spalte', title: 'Datentyp', ex: 'Der Datentyp legt fest, was in der Spalte stehen darf: `INTEGER` ganze Zahlen, `TEXT` Zeichenketten, `REAL` Kommazahlen, `DATE` Datumsangaben.' },
  { sel: '.dg-count', tip: 'Anzahl Datensätze', title: 'Datensätze', ex: 'So viele Zeilen enthält die Tabelle im Moment.' },
  { sel: '.dg-hdl', tip: 'Ziehen, um eine Beziehung zu erstellen', title: 'Beziehung ziehen', ex: 'Ziehe von diesem Punkt auf eine Spalte einer anderen Tabelle. Es entsteht ein Fremdschlüssel samt Beziehungslinie. Du wählst danach noch, wie viele Datensätze jeweils beteiligt sind.' },
  { sel: '.dg-add', tip: 'Spalte hinzufügen', title: 'Neue Spalte', ex: 'Fügt der Tabelle unten eine Spalte hinzu. Name und Typ änderst du im Inspektor.' },
  {
    sel: '.dg-rel', tip: 'Beziehung zwischen zwei Tabellen', title: 'Beziehung',
    ex: 'Die Linie zeigt, dass Datensätze zweier Tabellen zusammengehören. Die Symbole an den Enden sagen, **wie viele** Datensätze beteiligt sein können (Martin-Notation).',
    dyn(el, c) {
      const m = c.model(); const r = m?.rels.find((x) => x.id === el.dataset.id);
      if (!r) return null;
      const p = m.tables.find((x) => x.id === r.parent.t), ch = m.tables.find((x) => x.id === r.child.t);
      if (!p || !ch || !c.dat) return null;
      return { title: `Beziehung ${ch.name} – ${p.name}`, ex: `Jeder Datensatz in **${ch.name}** gehört zu **${c.dat(r.pEnd)}** in ${p.name}.\n\nEin Datensatz in **${p.name}** hat **${c.akk(r.cEnd)}** in ${ch.name}.\n\nTechnisch steht in der Spalte **${ch.name}.${ch.cols.find((x) => x.id === r.child.c)?.name}** der Schlüssel aus **${p.name}**.` };
    },
  },
  { sel: '.dg-rel .sym', tip: 'Symbol der Martin-Notation', title: 'Symbole am Linienende', ex: 'Ein **Strich** bedeutet «genau eins», ein **Kreis** «null», der **Krähenfuss** «viele». Zwei Striche heissen «mindestens eins», Kreis plus Krähenfuss «beliebig viele».' },
  { sel: '#zoomPct', tip: 'Zoom zurücksetzen', ex: 'Zeigt die aktuelle Vergrösserung. Ein Klick stellt 100 % wieder her.' },
  { sel: '#dgTools', tip: 'Ansicht anpassen', ex: 'Hier zoomst du, passt das Diagramm in das Fenster ein oder ordnest die Tabellen automatisch an.' },
  { sel: '.insp-title', tip: 'Eigenschaften der Auswahl', title: 'Inspektor', ex: 'Der Inspektor zeigt alles, was du an der gewählten Tabelle oder Beziehung ändern kannst. Änderungen gelten sofort.' },
  { sel: '.insp-sec', tip: 'Bereich des Inspektors', ex: 'Hier stellst du die Eigenschaften ein. Hilfe zu einzelnen Feldern erscheint, wenn du mit der Maus darauf bleibst.' },
  { sel: '[data-flag="pk"]', tip: 'Primärschlüssel ein/aus', title: 'PK', ex: 'Macht die Spalte zum Primärschlüssel oder entfernt das wieder. Mehrere PK-Spalten bilden zusammen einen zusammengesetzten Schlüssel.' },
  { sel: '[data-flag="nn"]', tip: 'Pflichtfeld (NOT NULL)', title: 'NN', ex: 'Wenn aktiv, muss jeder Datensatz in dieser Spalte einen Wert haben. Leer ist nicht erlaubt.' },
  { sel: '[data-flag="uq"]', tip: 'Eindeutig (UNIQUE)', title: 'UQ', ex: 'Wenn aktiv, darf kein Wert zweimal vorkommen, etwa eine E-Mail-Adresse.' },
  { sel: '[data-act="dup-table"]', tip: 'Tabelle duplizieren', ex: 'Legt eine Kopie der Tabelle (ohne Daten) an. Nützlich für ähnliche Strukturen.' },
  { sel: '[data-act="del-table"]', tip: 'Tabelle löschen', ex: 'Entfernt die Tabelle samt Daten und Beziehungen. Mit «Rückgängig» holst du sie zurück.' },
  { sel: '[data-act="del-rel"]', tip: 'Beziehung löschen', ex: 'Entfernt die Beziehung und den Fremdschlüssel. Die Daten bleiben erhalten.' },
  { sel: '[data-act="col-up"], [data-act="col-down"]', tip: 'Spalte verschieben', ex: 'Ändert die Reihenfolge der Spalten. Auf die Bedeutung hat das keinen Einfluss.' },
  { sel: '[data-act="col-del"]', tip: 'Spalte löschen', ex: 'Entfernt die Spalte und alle Werte darin.' },
  { sel: '[data-act="color"], .swatch', tip: 'Farbe der Tabelle', ex: 'Die Farbe dient nur der Übersicht im Diagramm, zum Beispiel um Themen zu gruppieren.' },
  { sel: '.thumb-edit', tip: 'Vorschaubild der Datei', title: 'Vorschaubild', ex: 'Das Bild wird in der exportierten Datei mitgespeichert und erscheint in der Datenbankübersicht. Du kannst ein eigenes Bild wählen, eines aus dem Diagramm erzeugen oder es entfernen.' },
  { sel: '.grid-wrap th, .grid th', tip: 'Spaltenname', ex: 'Die Kopfzeile zeigt die Spalten der Tabelle. Ein Schlüsselsymbol kennzeichnet den Primärschlüssel.' },
  { sel: '.grid td', tip: 'Wert bearbeiten (Doppelklick)', title: 'Zelle', ex: 'Ein Doppelklick ändert den Wert. Bei Fremdschlüsseln musst du einen Wert wählen, den es in der verknüpften Tabelle gibt, sonst lehnt die Datenbank die Änderung ab.' },
  { sel: '.newrow', tip: 'Neuen Datensatz einfügen', title: 'Neue Zeile', ex: 'Fülle die Felder aus und bestätige. Pflichtfelder müssen einen Wert haben, Primärschlüssel dürfen sich nicht wiederholen.' },
  { sel: '#gridFilter', tip: 'Datensätze filtern', ex: 'Zeigt nur Zeilen, in denen der Suchbegriff vorkommt. Die Daten selbst bleiben unverändert.' },
  { sel: '#sqlTabs [data-t="free"]', tip: 'SQL frei schreiben', title: 'Freitext-Editor', ex: 'Schreibe SQL selbst. Beim Tippen schlägt der Editor Tabellen, Spalten und Schlüsselwörter vor (Tab oder Enter übernimmt). Darunter erklärt die Vorschau in Worten, was passieren wird.' },
  { sel: '#sqlTabs [data-t="builder"]', tip: 'SQL zusammenklicken', title: 'Baukasten', ex: 'Wähle, was du tun willst (Tabelle anlegen, Daten einfügen, abfragen …), und fülle das Formular aus. Du siehst sofort das fertige SQL und eine Erklärung in Worten.' },
  { sel: '#exToggle', tip: 'Erklärung in Worten ein/aus', ex: 'Blendet unter dem SQL die Erklärung ein oder aus, die in Alltagssprache beschreibt, was die Anweisung bewirkt.' },
  { sel: '#sqlOut', tip: 'Ergebnis der Ausführung', title: 'Ergebnis', ex: 'Hier erscheint, was die Datenbank zurückgibt: bei einer Abfrage eine Tabelle, bei Änderungen die Zahl der betroffenen Zeilen, bei Fehlern eine Meldung.' },
  { sel: '#exPanel', tip: 'Was das SQL bewirkt', title: 'Erklärung in Worten', ex: 'Jede Anweisung wird in einem Satz beschrieben. Gelb markierte Hinweise warnen, zum Beispiel bei UPDATE oder DELETE ohne WHERE: Dann sind alle Zeilen betroffen.' },
  { sel: '#bdRun', tip: 'SQL ausführen', ex: 'Führt die erzeugte Anweisung auf deiner Datenbank aus. Änderungen lassen sich mit «Rückgängig» zurücknehmen.' },
  { sel: '#bdAdopt', tip: 'SQL in den Freitext übernehmen', ex: 'Kopiert das erzeugte SQL in den Freitext-Editor, damit du es von Hand weiter anpassen kannst.' },
  { sel: '#bdAdd', tip: 'Zum Skript hinzufügen', ex: 'Hängt die Anweisung an den Freitext an. So baust du mehrere Schritte nacheinander zu einem Skript zusammen.' },
  { sel: '.tmp, .tmpdot', tip: 'Ungespeicherte Änderungen', ex: 'Unveränderte Beispiel-Datenbanken werden nicht gespeichert. Sobald du etwas änderst, wird sie in deine Liste übernommen.' },
  { sel: '#saveState', tip: 'Speicherstatus', ex: 'Zeigt, ob deine Arbeit im Browser gesichert ist. Das passiert automatisch nach jeder Änderung.' },
];

/* ---------- Wörterbuch Workflow ---------- */

const STAGE_HELP = {
  task: ['Aufgabe', 'Hier steht die Beschreibung, aus der das Modell entstehen soll. Markiere im Text Substantive (mögliche **Entitäten**), Verben (mögliche **Beziehungen**) und Eigenschaften (mögliche **Attribute**). So lernst du, aus Text ein Modell abzuleiten.'],
  concept: ['Konzeptionelles Modell', 'Das konzeptionelle Modell beschreibt die Fachwelt, ohne an eine Datenbank zu denken: **Entitäten** (Dinge), **Attribute** (Eigenschaften) und **Beziehungen** mit Kardinalitäten. Es ist die Sprache, in der du mit Fachleuten sprichst.'],
  logical: ['Logisches Modell', 'Hier wird das konzeptionelle Modell nach festen **Regeln (R1 bis R7)** in Tabellen, Primär- und Fremdschlüssel übersetzt. Du siehst zu jedem Schritt, warum etwas so entsteht, und kannst die Normalformen prüfen.'],
  physical: ['Physisches Modell', 'Das physische Modell ist die tatsächliche Datenbank mit konkreten SQLite-Datentypen. Du siehst das CREATE-TABLE-Skript, kannst es ausführen und die Datenbank im Editor öffnen.'],
};

const RULE_HELP = {
  R1: ['Regel R1: Entität wird Tabelle', 'Jede Entität wird zu einer Tabelle, ihre Attribute zu Spalten. Das Schlüsselattribut wird zum **Primärschlüssel**. Fehlt ein Schlüssel, ergänzt das Werkzeug einen automatisch hochzählenden Ersatzschlüssel `id`.'],
  R2: ['Regel R2: 1:n-Beziehung', 'Bei einer 1:n-Beziehung kommt der **Fremdschlüssel auf die n-Seite**. Beispiel: Viele Schüler gehören zu einer Klasse, also bekommt die Tabelle Schüler eine Spalte `klasse_id`.'],
  R3: ['Regel R3: schwache Entität', 'Eine schwache Entität lässt sich ohne ihren Eigentümer nicht erkennen (etwa «Zimmer» eines Hotels). Der Primärschlüssel des Eigentümers wird deshalb **Teil des eigenen Primärschlüssels**.'],
  R4: ['Regel R4: Spezialisierung', 'Eine Unterklasse bekommt eine eigene Tabelle. Ihr Primärschlüssel ist zugleich **Fremdschlüssel auf die Oberklasse**. So bleibt gemeinsame Information an einem Ort.'],
  R5: ['Regel R5: mehrwertiges Attribut', 'Kann ein Attribut mehrere Werte haben (etwa mehrere Telefonnummern), wird dafür eine **eigene Tabelle** mit Fremdschlüssel und Wert angelegt. Eine Zelle soll nur einen Wert enthalten.'],
  R6: ['Regel R6: n:m-Beziehung', 'Eine n:m-Beziehung braucht eine **Zwischentabelle** mit zwei Fremdschlüsseln. Zusammen bilden sie den Primärschlüssel. Beispiel: Schüler und Kurse über «belegt».'],
  R7: ['Regel R7: 1:1-Beziehung', 'Bei 1:1 kommt ein **eindeutiger Fremdschlüssel** zu der Entität, die immer teilnimmt (Pflicht). So kann es keine zwei Verweise auf denselben Datensatz geben.'],
  HI: ['Hinweis', 'Ein Hinweis des Werkzeugs zu einer Entscheidung oder einem möglichen Problem im Modell.'],
};

export const WF_HELP = [
  { sel: '#stages [data-stage]', tip: 'Schritt des Workflows', dyn: (el) => { const h = STAGE_HELP[el.dataset.stage]; return h ? { title: h[0], tip: 'Zu diesem Schritt wechseln', ex: h[1] } : null; } },
  { sel: '#pjName, .dbpick', tip: 'Projekte verwalten', title: 'Projekte', ex: 'Ein Projekt enthält Aufgabe, Modelle und Datenbank. Es wird im Browser gespeichert. Zum Weitergeben exportierst du es als `.vylarisworkflow`-Datei. Über «Vorlagen» startest du mit einer fertigen Aufgabe.' },
  { sel: '#btnRename', tip: 'Projekt umbenennen' },
  { sel: '#btnTplWf', tip: 'Vorlage als Projekt öffnen', title: 'Vorlagen', ex: 'Hier liegen Vorlagen, die auf dem Server bereitgestellt wurden. Beim Öffnen bekommst du eine eigene Kopie, die Vorlage bleibt unverändert. Auch Datenbank-Dateien können als Ausgangspunkt dienen.' },
  { sel: '#btnWfExport', tip: 'Projekt als Datei speichern', title: 'Exportieren', ex: 'Speichert das ganze Projekt (Aufgabe, Modelle, Vorschaubild) als `.vylarisworkflow`-Datei. Diese kannst du später wieder importieren oder als Vorlage bereitstellen.' },
  { sel: '#btnTheme', tip: 'Hell oder dunkel' },
  { sel: 'a[href="../setup.php"], a[href="../admin.php"]', tip: 'Verwaltung (Anmeldung nötig)', title: 'Verwaltung', ex: 'Nur für die Betreuung: Vorlagen, Einstellungen und Updates.' },
  { sel: '#saveState', tip: 'Speicherstatus', ex: 'Zeigt, ob dein Projekt im Browser gesichert ist. Das passiert automatisch.' },
  { sel: '.rtag', tip: 'Umwandlungsregel', dyn: (el) => { const k = (el.className.match(/r-(R\d|HI)/) || [])[1]; const h = RULE_HELP[k]; return h ? { title: h[0], ex: h[1] } : null; } },
  { sel: '.rule', tip: 'Schritt der Umwandlung', title: 'Umwandlungsschritt', ex: 'Jede Zeile beschreibt einen Schritt vom konzeptionellen zum logischen Modell und nennt die angewendete Regel. Ein Klick springt zur betroffenen Tabelle.' },
  {
    sel: '.ncard', tip: 'Normalform der Tabelle', title: 'Normalform',
    ex: 'Normalformen prüfen, ob eine Tabelle **Redundanz** (doppelte Information) vermeidet. **1NF**: nur einzelne Werte pro Zelle. **2NF**: jedes Nichtschlüsselattribut hängt vom ganzen Schlüssel ab. **3NF**: keine Abhängigkeiten zwischen Nichtschlüsselattributen.',
  },
  { sel: '.wf-legendbox', tip: 'Legende der Notation', title: 'Legende', ex: 'Erklärt die Symbole im Diagramm: Rechtecke sind Entitäten, Rauten Beziehungen, Ovale Attribute. Die Kardinalitäten (1, n, 0..1) stehen an den Linien.' },
  { sel: '.wf-canvas', tip: 'Zeichenfläche', title: 'Diagramm', ex: 'Ziehe Elemente an die gewünschte Stelle. Mit dem Mausrad zoomst du, mit gedrückter Maustaste auf freier Fläche verschiebst du die Ansicht.' },
  { sel: '.cand', tip: 'Vorschlag aus dem Aufgabentext', title: 'Kandidat', ex: 'Aus den markierten Wörtern entstehen Kandidaten. Du entscheidest, ob daraus eine Entität, ein Attribut oder eine Beziehung wird.' },
  { sel: '[data-act="to-logical"]', tip: 'Ins logische Modell umwandeln', title: 'Umwandeln', ex: 'Wendet die Regeln R1 bis R7 an. Das konzeptionelle Modell bleibt unverändert, das logische Modell wird daraus neu erzeugt.' },
  { sel: '[data-act="to-physical"]', tip: 'Ins physische Modell übernehmen', title: 'Physisch', ex: 'Ersetzt die allgemeinen Typen durch SQLite-Typen und erzeugt das SQL-Skript.' },
  { sel: '[data-act="decomp"]', tip: 'Tabelle normalisieren', title: 'Zerlegen', ex: 'Zerlegt die Tabelle anhand der eingetragenen funktionalen Abhängigkeiten, um Redundanz zu beseitigen.' },
  { sel: '[data-act="sug-fd"], [data-sug]', tip: 'Vorschlag übernehmen', ex: 'Übernimmt die vorgeschlagene funktionale Abhängigkeit.' },
  { sel: '.fd-pick', tip: 'Funktionale Abhängigkeit', title: 'Funktionale Abhängigkeit', ex: 'Eine Abhängigkeit **A → B** heisst: Wenn man A kennt, ist B eindeutig bestimmt (Postleitzahl → Ort). Daran erkennt man, ob eine Tabelle normalisiert werden sollte.' },
  { sel: '.rel-sum', tip: 'Zusammenfassung der Beziehung', title: 'Beziehung', ex: 'Fasst in einem Satz zusammen, wie die beteiligten Entitäten zusammenhängen.' },
  { sel: '.attr, .a-name', tip: 'Attribut (Eigenschaft einer Entität)', title: 'Attribut', ex: 'Attribute beschreiben eine Entität. Ein unterstrichenes Attribut ist der **Schlüssel**, der jede Instanz eindeutig erkennbar macht.' },
  { sel: '.insp-title', tip: 'Eigenschaften der Auswahl', title: 'Inspektor', ex: 'Zeigt alles, was du an der gewählten Entität, Beziehung oder Tabelle ändern kannst.' },
  { sel: '.wf-empty', tip: 'Noch nichts vorhanden', ex: 'Starte mit der Aufgabe: Markiere im Text die wichtigen Wörter oder lege Elemente von Hand an.' },
  { sel: '.thumb-edit', tip: 'Vorschaubild des Projekts', title: 'Vorschaubild', ex: 'Erscheint in der Projektübersicht und wird in der Exportdatei mitgespeichert.' },
];
