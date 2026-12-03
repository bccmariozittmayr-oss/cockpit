/* Verschluesselt die Dashboard-Daten fuer die Handy-Seite.
   AES-256-GCM, Schluessel per PBKDF2-SHA256 (600.000 Runden) aus dem Passwort.
   Der Salt bleibt ueber Monate gleich (aus der bestehenden Zieldatei), damit das Handy den gemerkten
   Schluessel weiter nutzen kann. --neuer-salt nur nach einem Passwortwechsel.
   Aufruf: node werkzeuge/verschluesseln.js <daten.json> <passwort.txt> [--ziel=daten.enc.json] [--neuer-salt] */
const fs = require('fs');
const path = require('path');
const { webcrypto } = require('crypto');
const ITER = 600000;
(async () => {
  const [quelle, pwPfad] = process.argv.slice(2).filter(a => !a.startsWith('--'));
  const opt = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; }));
  if (!quelle || !pwPfad) { console.error('Aufruf: node werkzeuge/verschluesseln.js <daten.json> <passwort.txt> [--ziel=..] [--neuer-salt]'); process.exit(1); }
  const ziel = path.resolve(opt.ziel || path.join(__dirname, '..', 'daten.enc.json'));
  const klartext = fs.readFileSync(quelle, 'utf8');
  const daten = JSON.parse(klartext); // bricht bei kaputtem JSON ab
  for (const k of ['stand', 'summen', 'monate', 'buchungen']) if (!(k in daten)) throw new Error('Feld fehlt: ' + k);
  const pw = fs.readFileSync(pwPfad, 'utf8').trim();
  if (pw.length < 16) throw new Error('Passwort zu kurz');
  let salt;
  if (!opt['neuer-salt'] && fs.existsSync(ziel)) salt = Buffer.from(JSON.parse(fs.readFileSync(ziel, 'utf8')).salt, 'base64');
  else salt = Buffer.from(webcrypto.getRandomValues(new Uint8Array(16)));
  const subtle = webcrypto.subtle;
  const base = await subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(klartext)));
  // Gegenprobe: sofort wieder entschluesseln
  const zurueck = new TextDecoder().decode(await subtle.decrypt({ name: 'AES-GCM', iv }, key, ct));
  if (zurueck !== klartext) throw new Error('Gegenprobe fehlgeschlagen');
  const b64 = a => Buffer.from(a).toString('base64');
  fs.writeFileSync(ziel, JSON.stringify({ v: 1, kdf: 'PBKDF2-SHA256', iterations: ITER, salt: b64(salt), iv: b64(iv), data: b64(ct) }));
  console.log('verschlüsselt: ' + ziel + ' (' + daten.buchungen.length + ' Buchungen, Gegenprobe ok)');
})().catch(e => { console.error('FEHLER: ' + e.message); process.exit(1); });
