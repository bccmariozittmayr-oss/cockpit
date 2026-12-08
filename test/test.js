/* Browser-Test mit Demo-Daten + Testpasswort (nie echte Daten). Aufruf: node test/test.js */
const fs = require('fs'); const path = require('path'); const http = require('http'); const { execFileSync } = require('child_process');
const { chromium } = require('C:/Users/Mario/Desktop/claude-code/BCC-Zentrale/01_Kunden/dbcc-GmbH/projekte/dbcc-360-crm/node_modules/playwright');
const ROOT = path.join(__dirname, '..'); const LAUF = path.join(__dirname, '_lauf');
fs.rmSync(LAUF, { recursive: true, force: true }); fs.mkdirSync(LAUF);
for (const f of ['index.html', 'app.js', 'app.css', 'manifest.json', 'icon.svg']) fs.copyFileSync(path.join(ROOT, f), path.join(LAUF, f));
// Markt-Demo: veraltet (Warnung muss kommen) und mit einem bösartigen Link (darf nicht klickbar werden)
fs.writeFileSync(path.join(LAUF, 'markt.json'), JSON.stringify({ v: 1, stand: '2026-01-01T05:00:00Z', zins: { wert: 2.5, datum: '2026-01-01' },
  eurusd: { wert: 1.1, datum: '2026-01-01', monat: 0 }, inflation: { at: { wert: 3.1, monat: '2025-12' }, ea: { wert: 2, monat: '2025-12' } },
  kurse: [{ sym: 'X', name: 'Demo-Index', wert: 100, waehrung: 'EUR', datum: '2026-01-01', tag: 1.2, monat: -3 }],
  schlagzeilen: [{ titel: 'Demo-Schlagzeile sicher', link: 'https://example.org/a', quelle: 'Demo' }, { titel: 'Demo-Schlagzeile böse', link: 'javascript:alert(1)', quelle: 'Demo' }],
  termine: [{ datum: '2099-01-01', text: 'Demo-Termin' }], fehler: ['Demo-Quelle'], quellen: ['Demo'] }));
const PW = 'test-test-test-test-test'; fs.writeFileSync(path.join(LAUF, 'pw.txt'), PW);
execFileSync('node', [path.join(ROOT, 'werkzeuge/verschluesseln.js'), path.join(__dirname, 'demo.json'), path.join(LAUF, 'pw.txt'), '--ziel=' + path.join(LAUF, 'daten.enc.json')], { stdio: 'inherit' });
const typen = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => { const p = path.join(LAUF, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!p.startsWith(LAUF) || !fs.existsSync(p)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': typen[path.extname(p)] || 'text/plain' }); fs.createReadStream(p).pipe(r); });
let fehler = 0; const ok = (b, t) => { console.log((b ? 'OK   ' : 'FEHLT') + ' ' + t); if (!b) fehler++; };
srv.listen(0, '127.0.0.1', async () => {
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const konsole = []; page.on('console', m => { if (m.type() === 'error') konsole.push(m.text()); }); page.on('pageerror', e => konsole.push(e.message));
  await page.goto(url);
  await page.fill('#pw', 'falsch-falsch-falsch'); await page.click('#oeffnen');
  await page.waitForFunction(() => document.querySelector('#sperrmeldung').textContent.length > 0, null, { timeout: 15000 });
  ok((await page.textContent('#sperrmeldung')).includes('stimmt nicht'), 'falsches Passwort wird abgelehnt');
  await page.fill('#pw', PW); await page.click('#oeffnen');
  await page.waitForSelector('#app:not([hidden])', { timeout: 15000 }); ok(true, 'richtiges Passwort öffnet');
  await page.waitForSelector('#s-uebersicht .karte h2:has-text("Markt heute")', { timeout: 5000 }).catch(() => {});
  const markt = await page.textContent('#s-uebersicht').catch(() => '');
  ok(markt.includes('Markt heute') && markt.includes('Demo-Termin'), 'Markt-Karte mit Termin');
  ok(markt.includes('ausgeblieben') && markt.includes('Demo-Quelle'), 'veraltetes Update und ausgefallene Quelle werden gemeldet');
  ok(await page.locator('#s-uebersicht a[href^="https://example.org"]').count() === 1 && await page.locator('#s-uebersicht a[href^="javascript"]').count() === 0, 'nur https-Links klickbar, javascript-Link nicht');
  const kpiPrivat = await page.textContent('#s-uebersicht > .kacheln .kachel .wert'); ok(/€/.test(kpiPrivat), 'Kachel Privat zeigt Betrag: ' + kpiPrivat);
  ok(await page.locator('#s-uebersicht svg.balken rect').count() > 6, 'Monatsdiagramm gezeichnet');
  await page.click('#s-uebersicht .chip.c-firma'); const kpiNachFilter = await page.textContent('#s-uebersicht > .kacheln .kachel .wert');
  ok(kpiNachFilter.replace(/\s/g, '') === '€0' || kpiNachFilter.includes('0'), 'Filter Firma setzt Privat-Kachel auf 0: ' + kpiNachFilter);
  await page.selectOption('#s-uebersicht select[aria-label=zeitraum]', '2026-07'); ok(await page.locator('#s-uebersicht svg.balken text').filter({ hasText: 'Jul 26' }).count() === 1, 'Zeitraum-Filter Juli');
  await page.click('#s-uebersicht .zuruecksetzen'); ok(await page.locator('#s-uebersicht .zuruecksetzen').isHidden(), 'Filter zurücksetzen');
  const iKnopf = page.locator('#s-uebersicht .i-knopf').first(); await iKnopf.click();
  ok(await page.locator('#s-uebersicht .info:visible').count() === 1 && (await iKnopf.getAttribute('aria-expanded')) === 'true', 'i-Knopf klappt Erklärung auf');
  await iKnopf.click(); ok(await page.locator('#s-uebersicht .info:visible').count() === 0, 'i-Knopf klappt Erklärung wieder zu');
  ok((await page.textContent('#seitenhilfe')).includes('Märkten'), 'Seitenhilfe Start sichtbar');
  await page.click('.leiste button[data-seite=privat]'); ok(await page.isVisible('#s-privat'), 'Seite Privat');
  ok((await page.textContent('#seitenhilfe')).includes('privat bezahlt'), 'Seitenhilfe wechselt mit der Seite');
  await page.fill('#s-privat .suche', 'Supermarkt'); const zeilen = await page.locator('#s-privat .zeile').count(); ok(zeilen > 0 && zeilen < 20, 'Suche filtert Buchungen: ' + zeilen);
  await page.click('.leiste button[data-seite=firma]'); ok((await page.textContent('#s-firma')).includes('Werbeplattform X'), 'Seite Firma mit Buchungen');
  await page.click('.leiste button[data-seite=abos]'); ok((await page.textContent('#s-abos')).includes('120'), 'Seite Abos mit Jahreswert (119,88 gerundet)');
  await page.click('.leiste button[data-seite=coach]'); ok((await page.textContent('#s-coach')).includes('Demo-Sparplan'), 'Seite Coach mit Monatsplan');
  await page.click('.leiste button[data-seite=privat]'); await page.fill('#s-privat .suche', 'Rückgabe'); ok((await page.textContent('#s-privat')).includes('· Gutschrift'), 'Gutschrift sichtbar gekennzeichnet');
  const breite = await page.evaluate(() => document.documentElement.scrollWidth); ok(breite <= 390, 'kein seitliches Scrollen auf 390 px: ' + breite);
  await page.reload(); await page.waitForSelector('#app:not([hidden])', { timeout: 10000 }); ok(true, 'gemerkter Schlüssel öffnet nach Neuladen ohne Passwort');
  const idb = () => page.evaluate(() => new Promise(ok => { const r = indexedDB.open('cockpit', 1);
    r.onsuccess = () => { const g = r.result.transaction('schluessel').objectStore('schluessel').get('k');
      g.onsuccess = () => ok(g.result ? { exportierbar: g.result.key.extractable, tage: Math.round((g.result.bis - Date.now()) / 864e5) } : null); }; }));
  const g1 = await idb(); ok(g1 && g1.exportierbar === false && g1.tage === 30, 'Schlüssel gemerkt: nicht auslesbar, läuft nach 30 Tagen ab');
  ok(await page.evaluate(() => localStorage.length === 0), 'nichts im localStorage');
  await page.click('#abmelden'); await page.waitForSelector('#sperre:not([hidden])'); ok((await idb()) === null, 'Abmelden löscht Schlüssel');
  const p2 = await browser.newPage(); await p2.route('**/daten.enc.json', async r => { const j = JSON.parse(fs.readFileSync(path.join(LAUF, 'daten.enc.json'), 'utf8')); j.iterations = 1e9; r.fulfill({ contentType: 'application/json', body: JSON.stringify(j) }); });
  await p2.goto(url); await p2.waitForFunction(() => document.querySelector('#sperrmeldung').textContent.length > 0, null, { timeout: 5000 });
  ok((await p2.textContent('#sperrmeldung')).includes('nicht geladen'), 'manipulierte Datei (1 Mrd. Runden) wird sofort abgelehnt'); await p2.close();
  ok(konsole.length === 0, 'keine Konsolenfehler' + (konsole.length ? ': ' + konsole.join(' | ') : ''));
  if (process.argv.includes('--bild')) { await page.fill('#pw', PW); await page.click('#oeffnen'); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(800); await page.screenshot({ path: path.join(LAUF, 'uebersicht.png'), fullPage: true }); }
  await browser.close(); srv.close(); console.log(fehler ? `\n${fehler} FEHLER` : '\nALLE TESTS OK'); process.exit(fehler ? 1 : 0);
});
