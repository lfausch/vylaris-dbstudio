/* nf-data.js – Aufgaben für den Normalformen-Trainer.
   Jede Aufgabe: Rohtabelle (raw) -> NF1-Tabelle (cols/rows/key) -> Abhängigkeiten (fds) -> Lösung NF2 (t2) und NF3 (t3).
   Die Lösungen werden im Test (tests/nf.mjs) aus den Abhängigkeiten nachgerechnet. */
(function (root) {
  'use strict';
  const L = (...a) => a;   // mehrwertige Zelle (mehrere Werte in einer Zelle)

  const NF_EXERCISES = [
    {
      id: 'pizza', title: 'Pizzakurier', level: 1, tag: 'Bestellungen',
      story: 'Ein Pizzakurier führt alle Bestellungen in einer einzigen Tabelle. Pro Bestellung stehen alle bestellten Artikel in derselben Zeile.',
      raw: {
        cols: ['BestellNr', 'Datum', 'KundenNr', 'KundenName', 'Ort', 'ArtikelNr', 'Artikel', 'Einzelpreis', 'Menge'],
        rows: [
          [1001, '02.12.2026', 'K1', 'Anna Keller', 'Herisau', L('P1', 'P3'), L('Margherita', 'Funghi'), L('14.50', '16.00'), L(2, 1)],
          [1002, '02.12.2026', 'K2', 'Beat Egger', 'Heiden', L('P1'), L('Margherita'), L('14.50'), L(3)],
          [1003, '03.12.2026', 'K1', 'Anna Keller', 'Herisau', L('P2', 'P3', 'P4'), L('Salami', 'Funghi', 'Cola'), L('15.50', '16.00', '3.50'), L(1, 2, 4)],
        ],
      },
      nf1: { bad: ['ArtikelNr', 'Artikel', 'Einzelpreis', 'Menge'], fix: 'rows' },
      cols: [['bnr', 'BestellNr'], ['dat', 'Datum'], ['knr', 'KundenNr'], ['kname', 'KundenName'], ['kort', 'Ort'], ['anr', 'ArtikelNr'], ['abez', 'Artikel'], ['apreis', 'Einzelpreis'], ['menge', 'Menge']],
      rows: [
        [1001, '02.12.2026', 'K1', 'Anna Keller', 'Herisau', 'P1', 'Margherita', '14.50', 2],
        [1001, '02.12.2026', 'K1', 'Anna Keller', 'Herisau', 'P3', 'Funghi', '16.00', 1],
        [1002, '02.12.2026', 'K2', 'Beat Egger', 'Heiden', 'P1', 'Margherita', '14.50', 3],
        [1003, '03.12.2026', 'K1', 'Anna Keller', 'Herisau', 'P2', 'Salami', '15.50', 1],
        [1003, '03.12.2026', 'K1', 'Anna Keller', 'Herisau', 'P3', 'Funghi', '16.00', 2],
        [1003, '03.12.2026', 'K1', 'Anna Keller', 'Herisau', 'P4', 'Cola', '3.50', 4],
      ],
      key: ['bnr', 'anr'],
      fds: [
        { from: ['bnr'], to: ['dat', 'knr'] }, { from: ['knr'], to: ['kname', 'kort'] },
        { from: ['anr'], to: ['abez', 'apreis'] }, { from: ['bnr', 'anr'], to: ['menge'] },
      ],
      dep2: { dat: ['bnr'], knr: ['bnr'], kname: ['bnr'], kort: ['bnr'], abez: ['anr'], apreis: ['anr'], menge: ['bnr', 'anr'] },
      t2: [
        { name: 'Bestellung', pk: ['bnr'], attrs: ['bnr', 'dat', 'knr', 'kname', 'kort'] },
        { name: 'Artikel', pk: ['anr'], attrs: ['anr', 'abez', 'apreis'] },
        { name: 'Position', pk: ['bnr', 'anr'], attrs: ['bnr', 'anr', 'menge'] },
      ],
      det3: { dat: 'key', knr: 'key', kname: 'knr', kort: 'knr', abez: 'key', apreis: 'key', menge: 'key' },
      t3: [
        { name: 'Bestellung', pk: ['bnr'], attrs: ['bnr', 'dat', 'knr'] },
        { name: 'Kunde', pk: ['knr'], attrs: ['knr', 'kname', 'kort'] },
        { name: 'Artikel', pk: ['anr'], attrs: ['anr', 'abez', 'apreis'] },
        { name: 'Position', pk: ['bnr', 'anr'], attrs: ['bnr', 'anr', 'menge'] },
      ],
      why: {
        dat: 'Das Datum gehört zur ganzen Bestellung – der Artikel spielt keine Rolle.',
        knr: 'Wer bestellt hat, steht pro Bestellung fest, unabhängig vom Artikel.',
        kname: 'Der Kundenname hängt am Kunden – und der Kunde an der Bestellung. Der Artikel ist egal.',
        kort: 'Der Wohnort hängt am Kunden – und der Kunde an der Bestellung. Der Artikel ist egal.',
        abez: 'Die Bezeichnung ist durch die ArtikelNr festgelegt, egal in welcher Bestellung.',
        apreis: 'Der Einzelpreis ist durch die ArtikelNr festgelegt, egal in welcher Bestellung.',
        menge: 'Die Menge gibt es nur für die Kombination aus Bestellung und Artikel.',
      },
      why3: {
        kname: 'Den Namen kennt man über die KundenNr, nicht direkt über die BestellNr.',
        kort: 'Den Ort kennt man über die KundenNr, nicht direkt über die BestellNr.',
      },
    },

    {
      id: 'schule', title: 'Schule und Kurse', level: 2, tag: 'Noten',
      story: 'Eine Schule verwaltet Schülerinnen, Klassen, Kurse und Noten in einer Liste. Jede Schülerin besucht mehrere Kurse.',
      raw: {
        cols: ['SchuelerNr', 'Name', 'Klasse', 'Klassenlehrer', 'KursNr', 'Kurs', 'Dozent', 'Note'],
        rows: [
          ['S1', 'Lena Frei', '1a', 'Frau Aebi', L('K10', 'K20'), L('Mathematik', 'Informatik'), L('Herr Brun', 'Frau Sutter'), L('5.0', '5.5')],
          ['S2', 'Marco Lutz', '1b', 'Herr Graf', L('K10', 'K30'), L('Mathematik', 'Englisch'), L('Herr Brun', 'Herr Hug'), L('4.5', '5.0')],
          ['S3', 'Nina Roth', '1a', 'Frau Aebi', L('K20'), L('Informatik'), L('Frau Sutter'), L('6.0')],
        ],
      },
      nf1: { bad: ['KursNr', 'Kurs', 'Dozent', 'Note'], fix: 'rows' },
      cols: [['snr', 'SchuelerNr'], ['sname', 'Name'], ['klasse', 'Klasse'], ['klehrer', 'Klassenlehrer'], ['knr', 'KursNr'], ['kname', 'Kurs'], ['dozent', 'Dozent'], ['note', 'Note']],
      rows: [
        ['S1', 'Lena Frei', '1a', 'Frau Aebi', 'K10', 'Mathematik', 'Herr Brun', '5.0'],
        ['S1', 'Lena Frei', '1a', 'Frau Aebi', 'K20', 'Informatik', 'Frau Sutter', '5.5'],
        ['S2', 'Marco Lutz', '1b', 'Herr Graf', 'K10', 'Mathematik', 'Herr Brun', '4.5'],
        ['S2', 'Marco Lutz', '1b', 'Herr Graf', 'K30', 'Englisch', 'Herr Hug', '5.0'],
        ['S3', 'Nina Roth', '1a', 'Frau Aebi', 'K20', 'Informatik', 'Frau Sutter', '6.0'],
      ],
      key: ['snr', 'knr'],
      fds: [
        { from: ['snr'], to: ['sname', 'klasse'] }, { from: ['klasse'], to: ['klehrer'] },
        { from: ['knr'], to: ['kname', 'dozent'] }, { from: ['snr', 'knr'], to: ['note'] },
      ],
      dep2: { sname: ['snr'], klasse: ['snr'], klehrer: ['snr'], kname: ['knr'], dozent: ['knr'], note: ['snr', 'knr'] },
      t2: [
        { name: 'Schueler', pk: ['snr'], attrs: ['snr', 'sname', 'klasse', 'klehrer'] },
        { name: 'Kurs', pk: ['knr'], attrs: ['knr', 'kname', 'dozent'] },
        { name: 'Note', pk: ['snr', 'knr'], attrs: ['snr', 'knr', 'note'] },
      ],
      det3: { sname: 'key', klasse: 'key', klehrer: 'klasse', kname: 'key', dozent: 'key', note: 'key' },
      t3: [
        { name: 'Schueler', pk: ['snr'], attrs: ['snr', 'sname', 'klasse'] },
        { name: 'Klasse', pk: ['klasse'], attrs: ['klasse', 'klehrer'] },
        { name: 'Kurs', pk: ['knr'], attrs: ['knr', 'kname', 'dozent'] },
        { name: 'Note', pk: ['snr', 'knr'], attrs: ['snr', 'knr', 'note'] },
      ],
      why: {
        sname: 'Der Name gehört zur Schülerin, der Kurs spielt keine Rolle.',
        klasse: 'Die Klasse gehört zur Schülerin, der Kurs spielt keine Rolle.',
        klehrer: 'Die Klassenlehrperson ist durch die Schülerin (und ihre Klasse) bestimmt, nicht durch den Kurs.',
        kname: 'Der Kursname ist durch die KursNr festgelegt, egal wer den Kurs besucht.',
        dozent: 'Die Dozentin ist durch die KursNr festgelegt, egal wer den Kurs besucht.',
        note: 'Die Note gibt es nur für die Kombination aus Schülerin und Kurs.',
      },
      why3: { klehrer: 'Die Klassenlehrperson hängt an der Klasse, nicht direkt an der SchuelerNr: Alle Schüler der Klasse 1a haben dieselbe.' },
    },

    {
      id: 'auto', title: 'Autohaus', level: 2, tag: 'Zellen aufteilen',
      story: 'Ein Autohaus führt seine Fahrzeuge in einer Tabelle. Der Halter steht als ganzer Name in einer Zelle. Hier gibt es nur eine Schlüsselspalte.',
      raw: {
        cols: ['FahrzeugNr', 'Kennzeichen', 'Halter', 'ModellNr', 'Modell', 'Marke', 'Herkunftsland'],
        rows: [
          ['F1', 'AR 1234', 'Anna Keller', 'M1', 'Golf', 'VW', 'Deutschland'],
          ['F2', 'AR 5678', 'Beat Egger', 'M2', 'Polo', 'VW', 'Deutschland'],
          ['F3', 'SG 4711', 'Carla Rutz', 'M3', 'Yaris', 'Toyota', 'Japan'],
          ['F4', 'AR 9001', 'Anna Keller', 'M3', 'Yaris', 'Toyota', 'Japan'],
        ],
      },
      nf1: { bad: ['Halter'], fix: 'cols' },
      cols: [['fnr', 'FahrzeugNr'], ['kz', 'Kennzeichen'], ['hvn', 'Vorname'], ['hnn', 'Nachname'], ['mnr', 'ModellNr'], ['modell', 'Modell'], ['marke', 'Marke'], ['land', 'Herkunftsland']],
      rows: [
        ['F1', 'AR 1234', 'Anna', 'Keller', 'M1', 'Golf', 'VW', 'Deutschland'],
        ['F2', 'AR 5678', 'Beat', 'Egger', 'M2', 'Polo', 'VW', 'Deutschland'],
        ['F3', 'SG 4711', 'Carla', 'Rutz', 'M3', 'Yaris', 'Toyota', 'Japan'],
        ['F4', 'AR 9001', 'Anna', 'Keller', 'M3', 'Yaris', 'Toyota', 'Japan'],
      ],
      key: ['fnr'],
      fds: [
        { from: ['fnr'], to: ['kz', 'hvn', 'hnn', 'mnr'] }, { from: ['mnr'], to: ['modell', 'marke'] }, { from: ['marke'], to: ['land'] },
      ],
      dep2: {},
      t2: [{ name: 'Fahrzeug', pk: ['fnr'], attrs: ['fnr', 'kz', 'hvn', 'hnn', 'mnr', 'modell', 'marke', 'land'] }],
      det3: { kz: 'key', hvn: 'key', hnn: 'key', mnr: 'key', modell: 'mnr', marke: 'mnr', land: 'marke' },
      t3: [
        { name: 'Fahrzeug', pk: ['fnr'], attrs: ['fnr', 'kz', 'hvn', 'hnn', 'mnr'] },
        { name: 'Modell', pk: ['mnr'], attrs: ['mnr', 'modell', 'marke'] },
        { name: 'Marke', pk: ['marke'], attrs: ['marke', 'land'] },
      ],
      why: {},
      why3: {
        modell: 'Das Modell kennt man über die ModellNr, nicht direkt über das Fahrzeug.',
        marke: 'Die Marke ist durch das Modell festgelegt, nicht durch das einzelne Fahrzeug.',
        land: 'Das Herkunftsland ist durch die Marke festgelegt (VW kommt immer aus Deutschland). Das ist ein Zwischenschritt über zwei Ebenen.',
      },
    },

    {
      id: 'rechnung', title: 'Rechnungen', level: 3, tag: 'Alle Stufen',
      story: 'Ein Computerhändler schreibt Rechnungen. Eine Rechnung hat mehrere Positionen. Die Kundendaten und die Produktdaten stehen in jeder Zeile mit. Diese Aufgabe hat Abhängigkeiten über mehrere Ebenen.',
      raw: {
        cols: ['RechnungsNr', 'Datum', 'KundenNr', 'KundenName', 'PLZ', 'Ort', 'ProduktNr', 'Produkt', 'Preis', 'Anzahl'],
        rows: [
          [2001, '02.12.2026', 'K1', 'Anna Keller', 9100, 'Herisau', L('P1', 'P2'), L('Maus', 'Tastatur'), L('25.00', '59.00'), L(2, 1)],
          [2002, '03.12.2026', 'K2', 'Beat Egger', 9410, 'Heiden', L('P1'), L('Maus'), L('25.00'), L(1)],
          [2003, '04.12.2026', 'K3', 'Carla Rutz', 9100, 'Herisau', L('P3', 'P2', 'P1'), L('Monitor', 'Tastatur', 'Maus'), L('189.00', '59.00', '25.00'), L(2, 1, 1)],
          [2004, '07.12.2026', 'K1', 'Anna Keller', 9100, 'Herisau', L('P3', 'P1'), L('Monitor', 'Maus'), L('189.00', '25.00'), L(1, 3)],
          [2005, '08.12.2026', 'K2', 'Beat Egger', 9410, 'Heiden', L('P2'), L('Tastatur'), L('59.00'), L(1)],
        ],
      },
      nf1: { bad: ['ProduktNr', 'Produkt', 'Preis', 'Anzahl'], fix: 'rows' },
      cols: [['rnr', 'RechnungsNr'], ['datum', 'Datum'], ['knr', 'KundenNr'], ['kname', 'KundenName'], ['plz', 'PLZ'], ['ort', 'Ort'], ['pos', 'Position'], ['pnr', 'ProduktNr'], ['prod', 'Produkt'], ['preis', 'Preis'], ['anz', 'Anzahl']],
      rows: [
        [2001, '02.12.2026', 'K1', 'Anna Keller', 9100, 'Herisau', 1, 'P1', 'Maus', '25.00', 2],
        [2001, '02.12.2026', 'K1', 'Anna Keller', 9100, 'Herisau', 2, 'P2', 'Tastatur', '59.00', 1],
        [2002, '03.12.2026', 'K2', 'Beat Egger', 9410, 'Heiden', 1, 'P1', 'Maus', '25.00', 1],
        [2003, '04.12.2026', 'K3', 'Carla Rutz', 9100, 'Herisau', 1, 'P3', 'Monitor', '189.00', 2],
        [2003, '04.12.2026', 'K3', 'Carla Rutz', 9100, 'Herisau', 2, 'P2', 'Tastatur', '59.00', 1],
        [2003, '04.12.2026', 'K3', 'Carla Rutz', 9100, 'Herisau', 3, 'P1', 'Maus', '25.00', 1],
        [2004, '07.12.2026', 'K1', 'Anna Keller', 9100, 'Herisau', 1, 'P3', 'Monitor', '189.00', 1],
        [2004, '07.12.2026', 'K1', 'Anna Keller', 9100, 'Herisau', 2, 'P1', 'Maus', '25.00', 3],
        [2005, '08.12.2026', 'K2', 'Beat Egger', 9410, 'Heiden', 1, 'P2', 'Tastatur', '59.00', 1],
      ],
      key: ['rnr', 'pos'],
      fds: [
        { from: ['rnr'], to: ['datum', 'knr'] }, { from: ['knr'], to: ['kname', 'plz'] }, { from: ['plz'], to: ['ort'] },
        { from: ['rnr', 'pos'], to: ['pnr', 'anz'] }, { from: ['pnr'], to: ['prod', 'preis'] },
      ],
      dep2: { datum: ['rnr'], knr: ['rnr'], kname: ['rnr'], plz: ['rnr'], ort: ['rnr'], pnr: ['rnr', 'pos'], prod: ['rnr', 'pos'], preis: ['rnr', 'pos'], anz: ['rnr', 'pos'] },
      t2: [
        { name: 'Rechnung', pk: ['rnr'], attrs: ['rnr', 'datum', 'knr', 'kname', 'plz', 'ort'] },
        { name: 'Position', pk: ['rnr', 'pos'], attrs: ['rnr', 'pos', 'pnr', 'prod', 'preis', 'anz'] },
      ],
      det3: { datum: 'key', knr: 'key', kname: 'knr', plz: 'knr', ort: 'plz', pnr: 'key', prod: 'pnr', preis: 'pnr', anz: 'key' },
      t3: [
        { name: 'Rechnung', pk: ['rnr'], attrs: ['rnr', 'datum', 'knr'] },
        { name: 'Kunde', pk: ['knr'], attrs: ['knr', 'kname', 'plz'] },
        { name: 'Ort', pk: ['plz'], attrs: ['plz', 'ort'] },
        { name: 'Position', pk: ['rnr', 'pos'], attrs: ['rnr', 'pos', 'pnr', 'anz'] },
        { name: 'Produkt', pk: ['pnr'], attrs: ['pnr', 'prod', 'preis'] },
      ],
      why: {
        datum: 'Das Datum gehört zur ganzen Rechnung, nicht zu einer einzelnen Position.',
        knr: 'Wer die Rechnung bekommt, steht pro Rechnung fest – die Position spielt keine Rolle.',
        kname: 'Der Kundenname ist über die Rechnung (und deren Kunden) bestimmt. Die Position spielt keine Rolle.',
        plz: 'Die PLZ ist über die Rechnung (und deren Kunden) bestimmt. Die Position spielt keine Rolle.',
        ort: 'Der Ort ist über die Rechnung bestimmt. Die Position spielt keine Rolle.',
        pnr: 'Welches Produkt auf einer Position steht, ist erst durch Rechnung UND Position bestimmt.',
        prod: 'Das Produkt steht erst durch Rechnung UND Position fest (über die ProduktNr).',
        preis: 'Der Preis steht erst durch Rechnung UND Position fest (über die ProduktNr).',
        anz: 'Die Anzahl gibt es nur für die Kombination aus Rechnung und Position.',
      },
      why3: {
        kname: 'Der Name hängt am Kunden (KundenNr), nicht direkt an der Rechnung.',
        plz: 'Die PLZ hängt am Kunden (KundenNr), nicht direkt an der Rechnung.',
        ort: 'Der Ort ist durch die PLZ festgelegt (9100 = Herisau). Zwei Kunden mit gleicher PLZ haben denselben Ort.',
        prod: 'Das Produkt ist durch die ProduktNr festgelegt, nicht durch die Position.',
        preis: 'Der Preis ist durch die ProduktNr festgelegt, nicht durch die Position.',
      },
    },
  ];

  root.NF_EXERCISES = NF_EXERCISES;
  if (typeof module !== 'undefined') module.exports = NF_EXERCISES;
})(typeof window !== 'undefined' ? window : globalThis);
