/* Erzeugt erfundene Demo-Daten (keine echten Werte) fuer Tests: test/demo.json */
const fs = require('fs'); const path = require('path');
const haendler = [['Supermarkt Muster', 'privat', 'Lebensmittel', 'privat'], ['Streaming Demo', 'privat', 'Abo', 'privat'],
  ['Werbeplattform X', 'Firma', 'Werbung', 'firma'], ['Software Y', 'Firma dbcc', 'IT/Software', 'firma'], ['Unbekannt Z', 'offen', '?', 'offen'],
  ['Hotel Beispiel', 'privat', 'Urlaub', 'privat'], ['Gemma Testkauf', 'Gemma (erstattet)', 'Einkauf', 'firma']];
const buchungen = []; let n = 0;
for (const m of ['05', '06', '07', '08', '09', '10']) for (let t = 1; t <= 6; t++) { const h = haendler[(n++) % haendler.length];
  buchungen.push({ datum: `${String(t * 4).padStart(2, '0')}.${m}.2026`, text: h[0], betrag: Math.round((10 + (n * 37) % 300) * 100) / 100, zuordnung: h[1], kat: h[2], art: h[3] }); }
buchungen.push({ datum: '20.07.2026', text: 'Demo Gutschrift Rückgabe', betrag: -45.5, zuordnung: 'privat', kat: 'Lebensmittel', art: 'privat' });
buchungen.sort((a, b) => b.datum.split('.').reverse().join('').localeCompare(a.datum.split('.').reverse().join('')));
const sum = a => Math.round(buchungen.filter(b => b.art === a).reduce((s, b) => s + b.betrag, 0) * 100) / 100;
const d = { stand: '03.12.2026 12:00', zeitraum: ['04.05.2026', '28.10.2026'], summen: { privat: sum('privat'), firma: sum('firma'), offen: sum('offen') },
  monate: [], privatKategorien: [], firma: [], buchungen,
  abos: [{ name: 'Streaming Demo', art: 'privat', zuordnung: 'privat', betrag: 9.99, rhythmus: 'monatlich', jahr: 119.88, anzahl: 6 },
         { name: 'Software Y', art: 'firma', zuordnung: 'Firma dbcc', betrag: 20, rhythmus: 'monatlich', jahr: 240, anzahl: 6 }],
  amex: { punkte: 12345, punkteStand: '2026-12-03', guthabenGenutzt: 50 }, hinweise: ['Demo-Hinweis eins', 'Demo-Hinweis zwei'],
  vermoegen: { gesamt: 50000, positionen: [{ name: 'Demo ETF Welt', wert: 30000 }, { name: 'Demo Tagesgeld', wert: 20000 }] },
  coach: { empfehlungen: [{ titel: 'Demo-Empfehlung', text: 'Nur ein Test', wirkung: '+10 €/Monat' }], monatsplan: [{ tag: 2, von: 'Girokonto', nach: 'Depot', betrag: 500, zweck: 'Demo-Sparplan' }] } };
fs.writeFileSync(path.join(__dirname, 'demo.json'), JSON.stringify(d, null, 1));
console.log('demo.json:', buchungen.length, 'Buchungen');
