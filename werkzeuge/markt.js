/* Tägliches Markt-Update für das Cockpit. Läuft jeden Morgen in GitHub Actions (.github/workflows/markt.yml),
   lokal testbar mit: node werkzeuge/markt.js [--ziel=pfad]
   Nur öffentliche Marktdaten, keine KI, keine Schlüssel, keine Privatdaten. Ergebnis: markt.json (unverschlüsselt, öffentlich).
   Quellen: EZB-Datenportal (Leitzins, EUR/USD), Eurostat (HVPI), Yahoo Finance (Kurse, inoffiziell), RSS (derStandard, tagesschau, EZB).
   Fällt eine Quelle aus, bleibt ihr letzter Wert stehen und sie wird in "fehler" vermerkt (fail safe, nicht fail silent). */
const fs = require('fs'); const path = require('path');
const ZIEL = (process.argv.find(a => a.startsWith('--ziel=')) || '').slice(7) || path.join(__dirname, '..', 'markt.json');
const UA = { 'User-Agent': 'cockpit-markt/1.0 (+github.com/bccmariozittmayr-oss/cockpit)' };

// Termine von Hand gepflegt, nur belegte Daten (EZB-Sitzungen: ecb.europa.eu, Kalender der geldpolitischen Sitzungen)
const TERMINE = [
  { datum: '2026-12-17', text: 'EZB-Zinsentscheid' },
];
// Kurse: breite Märkte, keine persönlichen Depotpositionen (das Repo ist öffentlich)
const KURSE = [
  // bewusst US-gelistete Index-ETFs (in Europa nicht kaufbar), damit nichts auf die eigenen Depotpositionen schließen lässt
  { sym: 'URTH', name: 'Weltaktien (MSCI World, $)' },
  { sym: 'EEM', name: 'Schwellenländer (MSCI EM, $)' },
  { sym: '^NDX', name: 'Nasdaq 100 (US-Technik)' },
  { sym: '^GDAXI', name: 'DAX' },
  { sym: '^ATX', name: 'ATX (Wien)' },
];
const RSS = [
  { quelle: 'derStandard', url: 'https://www.derstandard.at/rss/wirtschaft', max: 3 },
  { quelle: 'tagesschau', url: 'https://www.tagesschau.de/wirtschaft/index~rss2.xml', max: 3 },
  { quelle: 'EZB', url: 'https://www.ecb.europa.eu/rss/press.html', max: 2 },
];
const STICHWORTE = /zins|inflation|teuerung|börse|aktie|anleihe|gold|ezb|fed|notenbank|etf|dax|atx|dollar|euro|konjunktur|zoll|öl|energie|rezession|wachstum|lagarde|bank|kredit|immobil/i;

async function holen(url, art = 'text') {
  // bis zu 3 Versuche: Server-Fehler (5xx) und Netzaussetzer sind oft nur kurz
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
      if (r.status >= 500 && i < 3) throw new Error(`${r.status}`);
      if (!r.ok) throw Object.assign(new Error(`${r.status} ${url}`), { endgueltig: true });
      return art === 'json' ? await r.json() : await r.text();
    } catch (e) {
      if (e.endgueltig || i >= 3) throw e;
      await new Promise(ok => setTimeout(ok, i * 5000));
    }
  }
}
// EZB-Datenportal, CSV: letzte n Beobachtungen [{zeit, wert}]
async function ezb(serie, n = 1) {
  const t = await holen(`https://data-api.ecb.europa.eu/service/data/${serie}?lastNObservations=${n}&format=csvdata`);
  const [kopf, ...zeilen] = t.trim().split(/\r?\n/).map(z => z.split(','));
  const iz = kopf.indexOf('TIME_PERIOD'), iw = kopf.indexOf('OBS_VALUE');
  const L = zeilen.map(z => ({ zeit: z[iz], wert: Number(z[iw]) })).filter(x => Number.isFinite(x.wert));
  if (!L.length) throw new Error('EZB leer: ' + serie);
  return L;
}
async function hvpi(geo) {
  const d = await holen(`https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_minr?geo=${geo}&unit=RCH_A&coicop18=TOTAL&lastTimePeriod=2`, 'json');
  const zeiten = Object.keys(d.dimension.time.category.index);
  const L = Object.entries(d.value).map(([i, w]) => ({ zeit: zeiten[Number(i)], wert: w })).sort((a, b) => a.zeit.localeCompare(b.zeit));
  if (!L.length) throw new Error('Eurostat leer: ' + geo);
  return L;
}
async function kurs(sym) {
  const d = await holen(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1mo&interval=1d`, 'json');
  const r = d.chart.result[0]; const q = r.indicators.quote[0].close;
  const P = r.timestamp.map((t, i) => ({ t, c: q[i] })).filter(p => Number.isFinite(p.c));
  if (P.length < 2) throw new Error('Yahoo zu wenig Daten: ' + sym);
  const letzt = P[P.length - 1], vor = P[P.length - 2], erst = P[0];
  return { wert: letzt.c, waehrung: r.meta.currency, datum: new Date(letzt.t * 1000).toISOString().slice(0, 10),
    tag: (letzt.c / vor.c - 1) * 100, monat: (letzt.c / erst.c - 1) * 100 };
}
const ALT_TAGE = 4; // Kurs älter als so viele Tage = 'nicht aktuell'
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function sauber(s, max = 180) {
  return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(1).replace(/^x/i, ''), /^#x/i.test(e) ? 16 : 10)) : (ENT[e.toLowerCase()] ?? m))
    .replace(/\s+/g, ' ').trim().slice(0, max);
}
async function schlagzeilen(f) {
  const x = await holen(f.url);
  const items = [...x.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map(m => m[0]).map(it => ({
    titel: sauber((it.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]),
    link: sauber((it.match(/<link>([\s\S]*?)<\/link>/i) || [])[1], 2000),
    zeit: sauber((it.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1]),
    quelle: f.quelle,
  })).filter(i => i.titel && /^https:\/\/[^\s"'<>]+$/.test(i.link));
  const wichtig = items.filter(i => STICHWORTE.test(i.titel));
  return [...wichtig, ...items.filter(i => !wichtig.includes(i))].slice(0, f.max)
    .map(i => ({ ...i, zeit: Number.isNaN(Date.parse(i.zeit)) ? '' : new Date(i.zeit).toISOString() }));
}

(async () => {
  let alt = {}; try { alt = JSON.parse(fs.readFileSync(ZIEL, 'utf8')); } catch { /* erster Lauf */ }
  const fehler = [];
  const versuch = async (name, f, ersatz) => { try { return await f(); } catch (e) { fehler.push(name); console.error('FEHLER', name, e.message); return ersatz; } };

  const zins = await versuch('EZB-Leitzins', async () => { const L = await ezb('FM/D.U2.EUR.4F.KR.DFR.LEV', 1); return { wert: L[0].wert, datum: L[0].zeit }; }, alt.zins);
  const usd = await versuch('EUR/USD', async () => { const L = await ezb('EXR/D.USD.EUR.SP00.A', 25); const a = L[L.length - 1];
    return { wert: a.wert, datum: a.zeit, vortag: L.length > 1 ? L[L.length - 2].wert : a.wert, erster: L[0].wert, monat: (a.wert / L[0].wert - 1) * 100 }; }, alt.eurusd);
  const infAT = await versuch('Inflation AT', async () => { const L = await hvpi('AT'); const a = L[L.length - 1]; return { wert: a.wert, monat: a.zeit, vorher: L.length > 1 ? L[0].wert : null }; }, alt.inflation?.at);
  const infEA = await versuch('Inflation Eurozone', async () => { const L = await hvpi('EA'); const a = L[L.length - 1]; return { wert: a.wert, monat: a.zeit, vorher: L.length > 1 ? L[0].wert : null }; }, alt.inflation?.ea);

  const kurse = [];
  for (const k of KURSE) {
    const altK = (alt.kurse || []).find(a => a.sym === k.sym);
    const r = await versuch(k.name, () => kurs(k.sym), null);
    if (r) kurse.push({ sym: k.sym, name: k.name, ...r, veraltet: (Date.now() - Date.parse(r.datum)) / 864e5 > ALT_TAGE });
    else if (altK) kurse.push({ ...altK, veraltet: true });
  }
  // Gold in €/Unze = Gold-Future (USD) / EUR-USD (EZB-Referenzkurs)
  const g = await versuch('Gold', () => kurs('GC=F'), null);
  const altGold = (alt.kurse || []).find(a => a.sym === 'GOLD');
  // Prozent in €: Gold-Veränderung in $ bereinigt um die Veränderung des Euro-Kurses (EZB-Referenzkurse)
  if (g && usd?.wert) kurse.push({ sym: 'GOLD', name: 'Gold (€ je Unze)', wert: g.wert / usd.wert, waehrung: 'EUR', datum: g.datum,
    tag: ((1 + g.tag / 100) / (usd.wert / (usd.vortag || usd.wert)) - 1) * 100, monat: ((1 + g.monat / 100) / (usd.wert / (usd.erster || usd.wert)) - 1) * 100 });
  else if (altGold) kurse.push({ ...altGold, veraltet: true });

  let news = [];
  for (const f of RSS) news.push(...await versuch('Nachrichten ' + f.quelle, () => schlagzeilen(f), []));
  if (!news.length && alt.schlagzeilen) news = alt.schlagzeilen;

  const heute = new Date().toISOString().slice(0, 10);
  const erg = {
    v: 1, stand: new Date().toISOString(),
    zins, eurusd: usd, inflation: { at: infAT, ea: infEA },
    kurse, schlagzeilen: news,
    termine: TERMINE.filter(t => t.datum >= heute),
    fehler,
    quellen: ['EZB-Datenportal', 'Eurostat (HVPI)', 'Yahoo Finance (Kurse, inoffiziell)', 'derStandard', 'tagesschau', 'EZB-Presse'],
  };
  if (!zins && !kurse.length && !news.length) { console.error('Alle Quellen ausgefallen – markt.json bleibt unverändert.'); process.exit(1); }
  fs.writeFileSync(ZIEL, JSON.stringify(erg, null, 1) + '\n');
  console.log(`markt.json: Zins ${zins?.wert} %, Inflation AT ${infAT?.wert} % (${infAT?.monat}), ${kurse.length} Kurse, ${news.length} Schlagzeilen, Fehler: ${fehler.join(', ') || 'keine'}`);
})();
