/* Erzeugt EINMALIG ein zufaelliges Passwort (~119 Bit) und schreibt es in die angegebene Datei.
   Gibt das Passwort NIE aus. Bricht ab, wenn die Datei schon existiert (kein Ueberschreiben).
   Aufruf: node werkzeuge/passwort-erzeugen.js <pfad-zur-passwortdatei> */
const fs = require('fs');
const { randomInt } = require('crypto');
const ziel = process.argv[2];
if (!ziel) { console.error('Pfad fehlt'); process.exit(1); }
if (fs.existsSync(ziel)) { console.error('Datei existiert schon – nichts geändert: ' + ziel); process.exit(1); }
const zeichen = 'abcdefghjkmnpqrstuvwxyz23456789';
const gruppen = Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => zeichen[randomInt(zeichen.length)]).join(''));
fs.writeFileSync(ziel, gruppen.join('-') + '\n', { mode: 0o600 });
console.log('Passwort erzeugt und gespeichert in: ' + ziel + ' (nicht angezeigt)');
