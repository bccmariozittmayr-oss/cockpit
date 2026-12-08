/* Prüft vor jedem Commit: nur erlaubte Dateien, daten.enc.json wirklich verschlüsselt, keine Klartext-Muster. */
const { execSync } = require('child_process');
const erlaubt = [/^index\.html$/, /^app\.(js|css)$/, /^manifest\.json$/, /^icon\.svg$/, /^daten\.enc\.json$/, /^README\.md$/,
  /^\.gitignore$/, /^markt\.json$/, /^\.github\/workflows\/markt\.yml$/, /^werkzeuge\/[\w.-]+\.js$/, /^werkzeuge\/hooks\/pre-commit$/, /^test\/[\w.-]+\.js$/, /^test\/demo\.json$/];
const dateien = execSync('git diff --cached --name-only --diff-filter=ACMR', { encoding: 'utf8' }).split('\n').filter(Boolean);
const fehler = [];
for (const f of dateien) {
  if (!erlaubt.some(r => r.test(f))) { fehler.push(`nicht erlaubte Datei: ${f}`); continue; }
  const inhalt = execSync(`git show ":${f}"`, { encoding: 'utf8', maxBuffer: 64e6 });
  if (f === 'daten.enc.json') {
    let j; try { j = JSON.parse(inhalt); } catch { fehler.push('daten.enc.json ist kein gültiges JSON'); continue; }
    const schluessel = Object.keys(j).sort().join(',');
    if (schluessel !== 'data,iterations,iv,kdf,salt,v') fehler.push('daten.enc.json hat nicht genau das verschlüsselte Format (Klartext?)');
  }
  if (/\bAT\d{2}(?: ?\d{4}){4}\b/.test(inhalt)) fehler.push(`IBAN-ähnliche Zeichenfolge in ${f}`);
  if (f === 'test/demo.json' && !inhalt.includes('Demo')) fehler.push('test/demo.json enthält keine Demo-Kennung – echte Daten?');
}
if (fehler.length) { console.error('COMMIT GESPERRT:\n- ' + fehler.join('\n- ')); process.exit(1); }
