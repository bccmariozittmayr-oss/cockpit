/* Cockpit – Finanz-Dashboard. Laedt daten.enc.json, entschluesselt im Browser (AES-256-GCM, PBKDF2),
   zeigt Uebersicht, Privat, Firma, Abos, Coach. Alle Texte per textContent (kein innerHTML mit Daten). */
'use strict';
const SPEICHER = 'cockpit_schluessel'; // alt (localStorage), wird nur noch geloescht
const TAGE_MERKEN = 30;
const $ = s => document.querySelector(s);
const eur = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });
const eur0 = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const MONATE = ['Jän', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const TITEL = { uebersicht: 'Start', privat: 'Privat', firma: 'Firma', abos: 'Abos', coach: 'Vermögen' };
// Ein Satz je Seite, steht immer unter dem Titel (Mario 08.12.2026: "besser zurechtfinden ... was was ist und was heißt")
const HILFE = {
  uebersicht: 'Oben: was heute an den Märkten los ist. Darunter: deine Ausgaben mit der Amex-Karte.',
  privat: 'Alles, was du mit der Amex privat bezahlt hast: nach Kategorie und als Liste zum Durchsuchen.',
  firma: 'Was du mit deiner privaten Karte für BCC oder dbcc bezahlt hast. Das holst du dir über die Buchhaltung zurück.',
  abos: 'Alles, was regelmäßig abgebucht wird, aufs Jahr hochgerechnet. Gut zum Ausmisten.',
  coach: 'Was du hast (Konten, Depot), was der Coach dir rät und was du wann geplant hast.',
};
// Erklärungen hinter dem i-Knopf jeder Karte
const INFO = {
  markt: 'Wird jeden Morgen automatisch aus öffentlichen Quellen geholt (EZB, Eurostat, Börsenkurse, Wirtschaftsnachrichten).\n• EZB-Zins: Zinssatz, den Banken bei der Europäischen Zentralbank bekommen. Danach richten sich die Sparzinsen, auch bei Trade Republic.\n• Inflation AT: um wie viel das Leben in Österreich binnen eines Jahres teurer wurde.\n• 1 € in $: Wechselkurs. Wichtig, weil viele ETFs und Gold in Dollar gehandelt werden.\n• Real: Zins nach Steuer minus Inflation. So viel Kaufkraft gewinnt oder verliert dein Geld wirklich.\n• Kurse: Schlusskurs des letzten Handelstags, daneben die Veränderung zum Vortag (grün gestiegen, rot gefallen) und über einen Monat.\nInformation, keine Kaufempfehlung.',
  ausgaben: 'Grundlage sind deine Amex-Monatsabrechnungen.\n• Privat: für dich.\n• Für Firma: Ausgaben für BCC oder dbcc, die du mit der privaten Karte vorgestreckt hast.\n• Ungeklärt: noch nicht zugeordnet, dazu frage ich dich.\nDie Filter (Knöpfe und Auswahlfelder) wirken auf alle Seiten.',
  monate: 'Ein Balken je Monat, aufgeteilt in Privat (blau), Firma (grau) und Ungeklärt (gelb). Antippen zeigt die Beträge.',
  kategorien: 'Wofür im gewählten Zeitraum das meiste Geld weggeht.',
  hinweise: 'Auffälligkeiten aus deinen Buchungen, die ich beim Auswerten gefunden habe.',
  amex: 'Membership-Rewards-Punkte: Punktestand deiner Platinum-Karte.\nPlatinum-Guthaben genutzt: wie viel der jährlichen Gutschriften (z. B. Entertainment) du schon verbraucht hast.',
  privatKat: 'Deine privaten Ausgaben nach Art. Die Zahl in Klammern ist die Anzahl der Buchungen.',
  liste: 'Jede einzelne Buchung. Suche nach Händler, Kategorie oder Betrag. „Gutschrift“ heißt: Geld kam zurück.',
  zuordnung: '„Firma“ = BCC GmbH, „Firma dbcc“ = dbcc GmbH, „Gemma (erstattet)“ = schon zurückbezahlt. Alles geht über die Buchhaltung auf dein Verrechnungskonto.',
  firmaKat: 'Firmenausgaben nach Art, z. B. Werbung oder Software.',
  abos: 'Monatliche Abos werden mal 12 gerechnet. Als Preis gilt der zuletzt bezahlte Betrag, Preiserhöhungen siehst du also sofort.',
  vermoegen: 'Kontostände und Depot, zuletzt aus dem Finanzfluss Copilot übernommen.\n• Bargeld: Geld, das nicht angelegt ist und nur Zinsen bekommt.\n• Depot ETF: Fonds, die einen ganzen Index abbilden (z. B. die Weltbörse).\n• Depot Aktien: einzelne Firmen.',
  empfehlungen: 'Tipps aus meiner Auswertung, Fristen stehen oben. Rechts steht, was es bringt oder kostet.',
  monatsplan: 'Was du wann von wo nach wo verschieben willst, z. B. Geld für eine geplante Ausgabe oder den Sparplan.',
};
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

function el(tag, attrs = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v);
  }
  for (const k of kinder) if (k != null) e.append(k);
  return e;
}
function svg(tag, attrs = {}) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}
const monatName = m => { const [j, mo] = m.split('-'); return MONATE[+mo - 1] + ' ' + j.slice(2); };

/* ---------- Entschluesseln ---------- */
async function ladeVerschluesselt() {
  const r = await fetch('daten.enc.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('Daten nicht gefunden');
  return r.json();
}
function pruefeMetadaten(enc) {
  // Schutz vor manipulierten Dateien: nur genau das erwartete Format wird ueberhaupt verarbeitet
  const laenge = x => { try { return b64(x).length; } catch { return -1; } };
  if (!enc || enc.v !== 1 || enc.kdf !== 'PBKDF2-SHA256' || enc.iterations !== 600000) throw new Error('Format');
  if (laenge(enc.salt) !== 16 || laenge(enc.iv) !== 12) throw new Error('Format');
  if (typeof enc.data !== 'string' || enc.data.length < 24 || enc.data.length > 30e6) throw new Error('Format');
}
async function schluesselAusPasswort(pw, enc) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  // nicht exportierbar: der Schluessel kann benutzt, aber nie ausgelesen werden
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(enc.salt), iterations: enc.iterations, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
async function entschluesseln(key, enc) {
  const klar = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(enc.iv) }, key, b64(enc.data));
  return JSON.parse(new TextDecoder().decode(klar));
}
function db() {
  return new Promise((ok, fehler) => { const r = indexedDB.open('cockpit', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('schluessel'); r.onsuccess = () => ok(r.result); r.onerror = () => fehler(r.error); });
}
async function dbTun(modus, f) {
  const d = await db();
  return new Promise((ok, fehler) => { const t = d.transaction('schluessel', modus); const r = f(t.objectStore('schluessel'));
    t.oncomplete = () => ok(r && r.result); t.onerror = () => fehler(t.error); });
}
const merkeSchluessel = (key, salt) => dbTun('readwrite', st => st.put({ key, salt, bis: Date.now() + TAGE_MERKEN * 864e5 }, 'k'));
const vergissSchluessel = async () => { localStorage.removeItem(SPEICHER); try { await dbTun('readwrite', st => st.delete('k')); } catch {} };
async function gemerkterSchluessel(enc) {
  try {
    localStorage.removeItem(SPEICHER); // Altbestand aus der Erstfassung entfernen
    const g = await dbTun('readonly', st => st.get('k'));
    if (!g || g.salt !== enc.salt || !(g.bis > Date.now())) { if (g) await vergissSchluessel(); return null; }
    return g.key;
  } catch { return null; }
}

async function start() {
  let enc;
  try { enc = await ladeVerschluesselt(); pruefeMetadaten(enc); } catch (e) { $('#sperrmeldung').textContent = 'Daten konnten nicht geladen werden.'; return; }
  const key = await gemerkterSchluessel(enc);
  if (key) {
    try { zeige(await entschluesseln(key, enc)); return; } catch { await vergissSchluessel(); }
  }
  $('#sperrform').addEventListener('submit', async ev => {
    ev.preventDefault();
    const knopf = $('#oeffnen'); knopf.disabled = true; knopf.textContent = 'Öffne …';
    $('#sperrmeldung').textContent = '';
    try {
      const k = await schluesselAusPasswort($('#pw').value.trim(), enc);
      const daten = await entschluesseln(k, enc);
      if ($('#merken').checked) await merkeSchluessel(k, enc.salt);
      $('#pw').value = '';
      zeige(daten);
    } catch {
      $('#sperrmeldung').textContent = 'Passwort stimmt nicht.';
    } finally { knopf.disabled = false; knopf.textContent = 'Öffnen'; }
  });
}

/* ---------- Oberflaeche ---------- */
let D = null;
function zeige(daten) {
  D = daten;
  $('#sperre').hidden = true; $('#app').hidden = false;
  $('#stand').textContent = `Daten vom ${D.stand} · Buchungen ${D.zeitraum[0]} – ${D.zeitraum[1]}`;
  $('#seitenhilfe').textContent = HILFE.uebersicht;
  alleSeiten();
  ladeMarkt().then(() => { if (M) seiteUebersicht(); });
  document.querySelectorAll('.leiste button').forEach(b => b.addEventListener('click', () => wechsle(b.dataset.seite)));
  $('#abmelden').addEventListener('click', async () => { await vergissSchluessel(); location.reload(); });
}
function wechsle(seite) {
  document.querySelectorAll('.seite').forEach(s => { s.hidden = s.id !== 's-' + seite; });
  document.querySelectorAll('.leiste button').forEach(b => b.classList.toggle('aktiv', b.dataset.seite === seite));
  $('#seitentitel').textContent = TITEL[seite]; $('#seitenhilfe').textContent = HILFE[seite] || '';
  versteckeTooltip(); window.scrollTo(0, 0);
}
function karte(titel, ...inhalt) { return el('section', { class: 'karte' }, titel ? el('h2', { text: titel }) : null, ...inhalt); }
// Kopfzeile mit i-Knopf: Tippen klappt die Erklärung auf und zu
function kopfMitInfo(titel, info) {
  const p = el('p', { class: 'info', text: info }); p.hidden = true;
  const b = el('button', { type: 'button', class: 'i-knopf', 'aria-label': 'Erklärung: ' + titel, 'aria-expanded': 'false', text: 'i' });
  b.addEventListener('click', () => { p.hidden = !p.hidden; b.setAttribute('aria-expanded', String(!p.hidden)); });
  return [el('div', { class: 'kartenkopf' }, el('h2', { text: titel }), b), p];
}
function karteI(titel, info, ...inhalt) { return el('section', { class: 'karte' }, ...kopfMitInfo(titel, info), ...inhalt); }
function abschnitt(titel, info) { return el('div', { class: 'abschnitt' }, ...kopfMitInfo(titel, info)); }
function kachel(titel, wert, art) {
  return el('div', { class: 'kachel' },
    el('div', { class: 'titel' }, art ? el('span', { class: 'punkt p-' + art }) : null, titel),
    el('div', { class: 'wert', text: wert }));
}

/* Tooltip (Hover am PC, Tippen am Handy) */
const tip = () => $('#tooltip');
function zeigeTooltip(x, y, titel, zeilen) {
  const t = tip(); t.replaceChildren(el('b', { text: titel }), ...zeilen.map(z => el('div', { text: z })));
  t.hidden = false;
  const w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2)) + 'px';
  t.style.top = Math.max(8, y - h - 12) + 'px';
}
function versteckeTooltip() { tip().hidden = true; }
document.addEventListener('click', e => { if (!e.target.closest('.ziel')) versteckeTooltip(); });

/* Gestapelte Monatsbalken: privat unten, firma darueber, offen oben */
function monatsDiagramm(monate) {
  const W = 340, H = 180, L = 4, U = 22, O = 8;
  const max = Math.max(...monate.map(m => m.privat + m.firma + Math.max(0, m.offen)), 1);
  const schritt = (W - L) / monate.length, bw = Math.min(28, schritt * 0.6);
  const y = v => O + (H - U - O) * (1 - v / max);
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'balken', role: 'img', 'aria-label': 'Ausgaben je Monat, privat und Firma' });
  for (const f of [0.5, 1]) s.append(svg('line', { x1: 0, x2: W, y1: y(max * f), y2: y(max * f), class: 'gitter' }));
  for (const f of [0.5, 1]) { const t = svg('text', { x: 0, y: y(max * f) - 3 }); t.textContent = eur0.format(max * f); s.append(t); }
  monate.forEach((m, i) => {
    const x = L + i * schritt + (schritt - bw) / 2;
    let unten = 0;
    for (const art of ['privat', 'firma', 'offen']) {
      const v = Math.max(0, m[art]); if (v <= 0) continue;
      const y1 = y(unten + v), y0 = y(unten);
      const hoehe = Math.max(3, y0 - y1 - (unten > 0 ? 2 : 0)); // 2px Fuge, mind. 3px sichtbar
      const r = svg('rect', { x, y: y1, width: bw, height: hoehe, rx: 3 });
      r.style.fill = `var(--${art})`; s.append(r); unten += v;
    }
    const lab = svg('text', { x: x + bw / 2, y: H - 6, 'text-anchor': 'middle' }); lab.textContent = monatName(m.monat); s.append(lab);
    const ziel = svg('rect', { x: L + i * schritt, y: 0, width: schritt, height: H, class: 'ziel' });
    const zeigen = ev => { const b = ziel.getBoundingClientRect();
      zeigeTooltip(b.left + b.width / 2, b.top + 20, monatName(m.monat),
        [`Privat ${eur.format(m.privat)}`, `Firma ${eur.format(m.firma)}`, ...(m.offen ? [`Offen ${eur.format(m.offen)}`] : [])]); ev.stopPropagation(); };
    ziel.addEventListener('mouseenter', zeigen); ziel.addEventListener('click', zeigen); ziel.addEventListener('mouseleave', versteckeTooltip);
    s.append(ziel);
  });
  return s;
}
function legende(arten) {
  const namen = { privat: 'Privat', firma: 'Firma (vorgestreckt)', offen: 'Ungeklärt' };
  return el('div', { class: 'legende' }, ...arten.map(a => el('span', {}, el('span', { class: 'punkt p-' + a }), namen[a])));
}
function tabelle(kopf, zeilen, zahlspalten) {
  return el('table', {},
    el('thead', {}, el('tr', {}, ...kopf.map((k, i) => el('th', { class: zahlspalten.includes(i) ? 'zahl' : '', text: k })))),
    el('tbody', {}, ...zeilen.map(z => el('tr', {}, ...z.map((c, i) => el('td', { class: zahlspalten.includes(i) ? 'zahl' : '', text: c }))))));
}
function balkenListe(eintraege, art) {
  const max = Math.max(...eintraege.map(e => Math.abs(e.betrag)), 1);
  return el('div', {}, ...eintraege.map(e => {
    const f = el('div', { class: 'fuellung' + (e.betrag < 0 ? ' gutschrift' : '') }); f.style.width = Math.max(1, Math.abs(e.betrag) / max * 100) + '%';
    const a = e.art || art || 'privat';
    return el('div', { class: 'balkenzeile ' + a },
      el('div', { class: 'kopfzeile' }, el('span', {}, el('span', { class: 'punkt p-' + a }), ' ' + e.name + (e.betrag < 0 ? ' · Gutschrift' : '')), el('span', { class: 'betrag', text: eur.format(e.betrag) })),
      el('div', { class: 'spur' }, f));
  }));
}
function buchungsListe(basis) {
  const suche = el('input', { class: 'suche', type: 'search', placeholder: 'Suchen (Händler, Kategorie, Betrag) …' });
  const liste = el('div', {}); const mehr = el('button', { class: 'mehr', type: 'button', text: 'Mehr anzeigen' });
  let grenze = 30;
  const zeichne = () => {
    const q = suche.value.trim().toLowerCase();
    const treffer = basis.filter(b => !q || `${b.text} ${b.kat} ${b.zuordnung} ${b.datum} ${eur.format(b.betrag)}`.toLowerCase().includes(q));
    liste.replaceChildren(...(treffer.length ? treffer.slice(0, grenze).map(b => el('div', { class: 'zeile z-' + b.art },
      el('div', {}, el('div', { text: b.text }), el('div', { class: 'neben', text: `${b.datum} · ${b.kat} · ${b.zuordnung}` + (b.betrag < 0 ? ' · Gutschrift' : '') })),
      el('div', { class: 'betrag' + (b.betrag < 0 ? ' plus' : ''), text: eur.format(b.betrag) }))) : [el('p', { class: 'leer', text: 'Keine Buchungen gefunden.' })]));
    mehr.hidden = treffer.length <= grenze;
  };
  suche.addEventListener('input', () => { grenze = 30; zeichne(); });
  mehr.addEventListener('click', () => { grenze += 50; zeichne(); });
  zeichne();
  return el('div', {}, suche, liste, mehr);
}

/* ---------- Filter (wirken auf alle Seiten) ---------- */
const F = { zeitraum: 'alle', art: 'alle', zuordnung: 'alle', kat: 'alle' };
const monatVon = b => b.datum.slice(6, 10) + '-' + b.datum.slice(3, 5);
function gefiltert(ohne) {
  const alleMonate = [...new Set(D.buchungen.map(monatVon))].sort();
  let monate = alleMonate;
  if (F.zeitraum === 'letzte3') monate = alleMonate.slice(-3);
  else if (F.zeitraum !== 'alle') monate = [F.zeitraum];
  return D.buchungen.filter(b => monate.includes(monatVon(b))
    && (ohne === 'art' || F.art === 'alle' || b.art === F.art)
    && (ohne === 'zuordnung' || F.zuordnung === 'alle' || b.zuordnung === F.zuordnung)
    && (ohne === 'kat' || F.kat === 'alle' || b.kat === F.kat));
}
function auswahl(name, optionen) {
  const s = el('select', { 'aria-label': name });
  for (const [wert, text] of optionen) { const o = el('option', { value: wert, text }); if (F[name] === wert) o.selected = true; s.append(o); }
  s.addEventListener('change', () => { F[name] = s.value; alleSeiten(); });
  return s;
}
function filterleiste() {
  const monate = [...new Set(D.buchungen.map(monatVon))].sort().reverse();
  const zuord = [...new Set(D.buchungen.map(b => b.zuordnung))].sort();
  const kats = [...new Set(D.buchungen.map(b => b.kat))].sort((a, b) => a.localeCompare(b, 'de'));
  const chips = el('div', { class: 'chips' }, ...[['alle', 'Alle'], ['privat', 'Privat'], ['firma', 'Firma'], ['offen', 'Ungeklärt']].map(([w, t]) => {
    const c = el('button', { type: 'button', class: 'chip c-' + w + (F.art === w ? ' an' : ''), text: t });
    c.addEventListener('click', () => { F.art = w; alleSeiten(); }); return c;
  }));
  const aktiv = F.zeitraum !== 'alle' || F.art !== 'alle' || F.zuordnung !== 'alle' || F.kat !== 'alle';
  const reset = el('button', { type: 'button', class: 'textknopf zuruecksetzen', text: 'Filter zurücksetzen' });
  reset.hidden = !aktiv;
  reset.addEventListener('click', () => { Object.assign(F, { zeitraum: 'alle', art: 'alle', zuordnung: 'alle', kat: 'alle' }); alleSeiten(); });
  return el('div', { class: 'filter' }, chips,
    el('div', { class: 'auswahlen' },
      auswahl('zeitraum', [['alle', 'Gesamter Zeitraum'], ['letzte3', 'Letzte 3 Monate'], ...monate.map(m => [m, monatName(m)])]),
      auswahl('zuordnung', [['alle', 'Alle Zuordnungen'], ...zuord.map(z => [z, z])]),
      auswahl('kat', [['alle', 'Alle Kategorien'], ...kats.map(k => [k, k])])),
    reset);
}
const summe = (L, art) => L.filter(b => !art || b.art === art).reduce((s, b) => s + b.betrag, 0);
function proMonat(L) {
  const m = {};
  for (const b of L) { const k = monatVon(b); m[k] ??= { monat: k, privat: 0, firma: 0, offen: 0 }; m[k][b.art] += b.betrag; }
  return Object.values(m).sort((a, b) => a.monat.localeCompare(b.monat));
}
function gruppiert(L, schluessel) {
  const g = {};
  for (const b of L) { const k = schluessel(b); g[k] ??= { name: k, betrag: 0, anzahl: 0, art: b.art }; g[k].betrag += b.betrag; g[k].anzahl++; }
  return Object.values(g).sort((a, b) => Math.abs(b.betrag) - Math.abs(a.betrag));
}
function alleSeiten() { seiteUebersicht(); seitePrivat(); seiteFirma(); seiteAbos(); seiteCoach(); }

/* ---------- Markt heute (markt.json: öffentliche Marktdaten, täglich per GitHub Actions) ---------- */
let M = null;
async function ladeMarkt() {
  try { const r = await fetch('markt.json', { cache: 'no-store' }); M = r.ok ? await r.json() : null; } catch { M = null; }
  if (M && (M.v !== 1 || typeof M.stand !== 'string')) M = null;
}
const zahl = (x, d = 2) => Number(x).toLocaleString('de-AT', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x, d = 1) => (x > 0 ? '+' : '') + zahl(x, d) + ' %';
function marktKarte() {
  if (!M) return null;
  try { return marktKarteBauen(); } catch (e) { return null; } // kaputte markt.json darf die Seite nie blockieren
}
const lokalesDatum = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function marktKarteBauen() {
  const stand = new Date(M.stand); const stunden = (Date.now() - stand) / 36e5;
  const standText = stand.toLocaleString('de-AT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const kacheln = [];
  if (M.zins) kacheln.push(kachel('EZB-Zins', zahl(M.zins.wert) + ' %'));
  if (M.inflation?.at) kacheln.push(kachel('Inflation AT ' + monatName(M.inflation.at.monat), zahl(M.inflation.at.wert, 1) + ' %'));
  if (M.eurusd) kacheln.push(kachel('1 € in $', zahl(M.eurusd.wert, 4)));
  const kurse = (M.kurse || []).map(k => el('div', { class: 'zeile' },
    el('div', {}, el('div', { text: k.name }), el('div', { class: 'neben', text: `${String(k.datum || '').split('-').reverse().slice(0, 2).join('.')}. · 1 Monat ${pct(k.monat)}${k.veraltet ? ' · nicht aktuell' : ''}` })),
    el('div', { class: 'betrag' + (k.tag >= 0 ? ' plus' : ' minus'), text: `${zahl(k.wert, k.wert > 1000 ? 0 : 2)} · ${pct(k.tag)}` })));
  // Persönlicher Bezug: nur hier im Browser gerechnet, nichts davon verlässt das Gerät
  const bar = (D.vermoegen?.positionen || []).find(p => /bargeld/i.test(p.name));
  let persoenlich = null;
  if (bar && M.zins && M.inflation?.at) {
    // KESt: 25 % für Sparzinsen, bei ausländischer Bank laut BMF ev. 27,5 % – nicht belegt, daher beide Werte
    const inf = M.inflation.at.wert, real25 = M.zins.wert * 0.75 - inf, real275 = M.zins.wert * 0.725 - inf;
    const j = r => (r >= 0 ? '+' : '−') + eur0.format(Math.abs(bar.wert * r / 100));
    persoenlich = el('p', { class: 'markt-du', text: `Dein Bargeld bei Trade Republic (${eur0.format(bar.wert)}): ${zahl(M.zins.wert)} % Zins (TR folgt laut Presse dem EZB-Satz), nach KESt (25 % bzw. 27,5 %, Steuerberater fragen) und minus Inflation ${zahl(inf, 1)} % real ${pct(real25)} bis ${pct(real275)}, also ${j(real25)} bis ${j(real275)} Kaufkraft pro Jahr.` });
  }
  const heute = lokalesDatum();
  const termine = (M.termine || []).filter(t => t.datum >= heute).map(t => {
    const tage = Math.round((Date.parse(t.datum) - Date.parse(heute)) / 864e5);
    return el('li', { text: `${t.datum.split('-').reverse().slice(0, 2).join('.')}. ${t.text}${tage === 0 ? ' (heute)' : ` (in ${tage} Tagen)`}` });
  });
  const news = (M.schlagzeilen || []).filter(n => typeof n.titel === 'string').slice(0, 8).map(n => el('li', {},
    /^https:\/\/[^\s"'<>]+$/.test(n.link || '') ? el('a', { href: n.link, target: '_blank', rel: 'noopener noreferrer', text: n.titel }) : el('span', { text: n.titel }),
    el('span', { class: 'klein', text: ' · ' + (n.quelle || '') })));
  const warnungen = [];
  if (stunden > 30) warnungen.push(`Das Update ist ausgeblieben, die Daten sind von ${standText}.`);
  if (M.fehler?.length) warnungen.push('Heute nicht erreichbar: ' + M.fehler.join(', ') + ' (letzter Wert bleibt stehen).');
  return karteI(`Markt heute · ${standText}`, INFO.markt,
    ...warnungen.map(w => el('p', { class: 'markt-warn', text: w })),
    kacheln.length ? el('div', { class: 'kacheln' }, ...kacheln) : null,
    persoenlich,
    termine.length ? el('ul', { class: 'hinweise termine' }, ...termine) : null,
    kurse.length ? el('details', { class: 'markt-kurse' }, el('summary', { text: 'Kurse (Schlusskurs, Veränderung zum Vortag)' }), el('div', {}, ...kurse)) : null,
    news.length ? el('div', {}, el('h3', { text: 'Schlagzeilen' }), el('ul', { class: 'hinweise' }, ...news)) : null,
    el('p', { class: 'klein', text: 'Öffentliche Quellen: ' + (M.quellen || []).join(', ') + '. Information, keine Kaufempfehlung.' }));
}

/* ---------- Seiten ---------- */
function seiteUebersicht() {
  const L = gefiltert();
  const anz = L.length;
  $('#s-uebersicht').replaceChildren(marktKarte() || '', abschnitt('Deine Ausgaben (Amex)', INFO.ausgaben), filterleiste(),
    el('div', { class: 'kacheln' },
      kachel('Privat', eur0.format(summe(L, 'privat')), 'privat'),
      kachel('Für Firma', eur0.format(summe(L, 'firma')), 'firma'),
      kachel('Ungeklärt', eur0.format(summe(L, 'offen')), 'offen')),
    karteI(`Ausgaben je Monat (${anz} Buchungen)`, INFO.monate, legende(['privat', 'firma', 'offen']), anz ? monatsDiagramm(proMonat(L)) : el('p', { class: 'leer', text: 'Keine Buchungen für diesen Filter.' }),
      el('details', {}, el('summary', { class: 'klein', text: 'Als Tabelle' }),
        tabelle(['Monat', 'Privat', 'Firma', 'Ungeklärt'], proMonat(L).map(m => [monatName(m.monat), eur.format(m.privat), eur.format(m.firma), eur.format(m.offen)]), [1, 2, 3]))),
    karteI('Größte Kategorien', INFO.kategorien, balkenListe(gruppiert(L, b => b.kat).slice(0, 8).map(g => ({ name: g.name, betrag: g.betrag, art: g.art })))),
    D.hinweise?.length ? karteI('Hinweise vom Coach', INFO.hinweise, el('ul', { class: 'hinweise' }, ...D.hinweise.map(h => el('li', { text: h })))) : null,
    D.amex ? karteI('Amex-Karte', INFO.amex, tabelle(['', ''], [
      ['Membership-Rewards-Punkte', (D.amex.punkte ?? '–').toLocaleString('de-AT') + (D.amex.punkteStand ? ` (Stand ${D.amex.punkteStand.split('-').reverse().join('.')})` : '')],
      ['Platinum-Guthaben genutzt', eur.format(D.amex.guthabenGenutzt)]], [1])) : null);
}
function seitePrivat() {
  const L = gefiltert('art').filter(b => b.art === 'privat');
  const mon = Math.max(1, new Set(L.map(monatVon)).size);
  $('#s-privat').replaceChildren(filterleiste(),
    el('div', { class: 'kacheln' }, kachel('Privat', eur0.format(summe(L)), 'privat'),
      kachel('Ø pro Monat', eur0.format(summe(L) / mon)), kachel('Buchungen', String(L.length))),
    karteI('Nach Kategorie', INFO.privatKat, balkenListe(gruppiert(L, b => b.kat).map(g => ({ name: `${g.name} (${g.anzahl}×)`, betrag: g.betrag, art: 'privat' })))),
    karteI('Buchungen privat', INFO.liste, buchungsListe(L)));
}
function seiteFirma() {
  const L = gefiltert('art').filter(b => b.art === 'firma');
  $('#s-firma').replaceChildren(filterleiste(),
    el('div', { class: 'kacheln' }, kachel('Vorgestreckt', eur0.format(summe(L)), 'firma'),
      kachel('Buchungen', String(L.length)), kachel('Anbieter', String(new Set(L.map(b => b.text.split(/[ *]/)[0])).size))),
    karteI('Je Firma', INFO.zuordnung, tabelle(['Firma', 'Betrag'], gruppiert(L, b => b.zuordnung).map(g => [g.name, eur.format(g.betrag)]), [1]),
      el('p', { class: 'klein', text: '„Firma“ = noch nicht auf BCC/dbcc aufgeteilt. Geht über die Buchhaltung aufs Verrechnungskonto.' })),
    karteI('Je Kategorie', INFO.firmaKat, balkenListe(gruppiert(L, b => b.kat).map(g => ({ name: `${g.name} (${g.anzahl}×)`, betrag: g.betrag, art: 'firma' })))),
    karteI('Buchungen Firma', INFO.liste, buchungsListe(L)));
}
function seiteAbos() {
  const teil = art => D.abos.filter(a => a.art === art);
  const block = (titel, art, liste) => karteI(titel, INFO.abos,
    liste.length ? el('div', {}, ...liste.map(a => el('div', { class: 'zeile z-' + art },
      el('div', {}, el('div', { text: a.name }), el('div', { class: 'neben', text: `${eur.format(a.betrag)} ${a.rhythmus === 'monatlich' ? 'pro Monat' : '(einmal/jährlich)'}${a.seit ? ' · zuletzt ' + a.seit : ''}` })),
      el('div', { class: 'betrag', text: eur0.format(a.jahr) + ' /Jahr' })))) : el('p', { class: 'leer', text: 'Keine.' }),
    liste.length ? el('p', { class: 'klein', text: 'Hochgerechnet: ' + eur0.format(liste.reduce((s, a) => s + a.jahr, 0)) + ' pro Jahr' }) : null);
  $('#s-abos').replaceChildren(
    el('div', { class: 'kacheln' },
      kachel('Privat /Jahr', eur0.format(teil('privat').reduce((s, a) => s + a.jahr, 0)), 'privat'),
      kachel('Firma /Jahr', eur0.format(teil('firma').reduce((s, a) => s + a.jahr, 0)), 'firma'),
      kachel('Abos', String(D.abos.length))),
    block('Private Abos', 'privat', teil('privat')), block('Firmen-Abos (über deine Karte)', 'firma', teil('firma')));
}
function seiteCoach() {
  const s = $('#s-coach'); const teile = [];
  if (D.vermoegen) {
    teile.push(karteI('Vermögen', INFO.vermoegen, el('div', { class: 'kacheln' }, kachel('Gesamt', eur0.format(D.vermoegen.gesamt), 'coach')),
      balkenListe((D.vermoegen.positionen || []).map(p => ({ name: p.name, betrag: p.wert })), 'coach')));
  }
  if (D.coach?.empfehlungen?.length) {
    teile.push(karteI('Empfehlungen', INFO.empfehlungen, el('div', {}, ...D.coach.empfehlungen.map(e => el('div', { class: 'zeile' },
      el('div', {}, el('div', { text: e.titel }), el('div', { class: 'neben', text: e.text })), el('div', { class: 'betrag', text: e.wirkung || '' }))))));
  }
  if (D.coach?.monatsplan?.length) {
    teile.push(karteI('Monatsplan', INFO.monatsplan, tabelle(['Tag', 'Von → Nach', 'Betrag', 'Wozu'],
      D.coach.monatsplan.map(m => [String(m.tag), `${m.von} → ${m.nach}`, eur.format(m.betrag), m.zweck]), [2])));
  }
  if (!teile.length) {
    teile.push(karte('Kommt mit dem Copilot-Export',
      el('p', { text: 'Sobald deine Konten, das Depot (mit ISIN) und die Sparpläne aus dem Finanzfluss Copilot da sind, steht hier:' }),
      el('ul', { class: 'hinweise' }, ...['Vermögen auf einen Blick', 'ETF-Prüfung: Kosten, Überschneidungen, Rendite in %',
        'Konkrete Änderungsvorschläge mit Begründung', 'Monatsplan: wann, wohin, wie viel (z. B. Trade Republic)'].map(t => el('li', { text: t })))));
  }
  s.replaceChildren(...teile);
}

if ('serviceWorker' in navigator) { /* bewusst kein Offline-Cache: immer aktueller Stand */ }
start();
