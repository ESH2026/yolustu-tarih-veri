// Deneme raporu: Wikidata ve OpenStreetMap'te kayıtlı, Bakanlık listesinde olmayan tarihi yerler
// ve iki kaynağın konumlarının ne kadar tutarlı olduğu. Uygulamaya hiçbir şey eklemez; rapor/ klasörüne yazar.
import fs from 'node:fs';

const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; deneme raporu)';
const OUT = 'rapor';
fs.mkdirSync(OUT, { recursive: true });
const sites = JSON.parse(fs.readFileSync('dist/sites.json', 'utf8'));
const MIN = [...sites.bakanlik, ...sites.muze];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = 6371008.8, rad = Math.PI / 180;
const hav = (a, b, c, d) => { const x = Math.sin((c - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin((d - b) * rad / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const STOP = /\b(antik|kenti?|kent|oren|yeri|oreni|harabeleri?|kalesi|kale|castle|fortress|fort|ancient|city|ruins?|archaeological|site|arkeolojik|alani|hoyugu?|hoyuk|tepe|of|the|ve)\b/g;
const norm = s => (s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9 ]/g, ' ').replace(STOP, ' ').replace(/\s+/g, ' ').trim();
function lev(a, b) { const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n); let p = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const q = [i]; for (let j = 1; j <= n; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[n]; }
const similar = (x, y) => { const a = norm(x), b = norm(y); if (!a || !b) return false; if (a === b || a.includes(b) || b.includes(a)) return true; return 1 - lev(a, b) / Math.max(a.length, b.length) >= 0.75; };

async function getJSON(url, opt = {}, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { ...opt, headers: { 'User-Agent': UA, Accept: 'application/json', ...(opt.headers || {}) } }); if (r.ok) return await r.json(); console.log('HTTP', r.status, url.slice(0, 80)); }
    catch (e) { console.log('hata', e.message); }
    await sleep(5000 * (i + 1));
  }
  throw new Error('alınamadı: ' + url.slice(0, 80));
}

/* ---------- Wikidata ---------- */
const CLS = { Q839954: 'Arkeolojik alan', Q15661340: 'Antik kent', Q23413: 'Kale', Q57821: 'Tahkimat', Q109607: 'Harabe', Q1785071: 'Kale (fort)' };
const sparql = `SELECT ?item ?itemLabel ?coord ?cls ?sl ?trw ?enw WHERE {
  VALUES ?cls { ${Object.keys(CLS).map(q => 'wd:' + q).join(' ')} }
  ?item wdt:P31 ?cls ; wdt:P17 wd:Q43 ; wdt:P625 ?coord ; wikibase:sitelinks ?sl .
  OPTIONAL { ?trw schema:about ?item ; schema:isPartOf <https://tr.wikipedia.org/> . }
  OPTIONAL { ?enw schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "tr,en". }
}`;
const wdj = await getJSON('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(sparql));
const WD = new Map();
for (const b of wdj.results.bindings) {
  const q = b.item.value.split('/').pop();
  const m = /Point\(([-0-9.]+) ([-0-9.]+)\)/.exec(b.coord.value); if (!m) continue;
  if (WD.has(q)) { WD.get(q).cls.add(CLS[b.cls.value.split('/').pop()]); continue; }
  WD.set(q, { q, name: b.itemLabel.value, lat: +m[2], lng: +m[1], cls: new Set([CLS[b.cls.value.split('/').pop()]]), sl: +b.sl.value, trw: b.trw ? b.trw.value : '', enw: b.enw ? b.enw.value : '' });
}
console.log('Wikidata:', WD.size);

/* il (bilgi amaçlı; zaman aşımında boş kalır) */
try {
  const ilq = `SELECT ?item ?ilLabel WHERE { VALUES ?cls { ${Object.keys(CLS).map(q => 'wd:' + q).join(' ')} } ?item wdt:P31 ?cls ; wdt:P17 wd:Q43 ; wdt:P625 ?c . ?item wdt:P131+ ?il . ?il wdt:P31 wd:Q48336 . SERVICE wikibase:label { bd:serviceParam wikibase:language "tr". } }`;
  const ij = await getJSON('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(ilq), {}, 2);
  for (const b of ij.results.bindings) { const w = WD.get(b.item.value.split('/').pop()); if (w && !w.il) w.il = b.ilLabel.value.replace(/ ili$| Province$/i, ''); }
} catch (e) { console.log('il sorgusu atlandı:', e.message); }

/* ---------- OpenStreetMap ---------- */
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const oq = '[out:json][timeout:240];area["ISO3166-1"="TR"][admin_level=2]->.tr;nwr["historic"~"^(archaeological_site|castle|ruins|fort)$"](area.tr);out center tags;';
let oj = null;
for (let round = 0; round < 2 && !oj; round++) for (const m of MIRRORS) {
  try { oj = await getJSON(m, { method: 'POST', body: 'data=' + encodeURIComponent(oq), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 1); if (oj && oj.elements) break; oj = null; }
  catch (e) { console.log('overpass', m, e.message); }
}
if (!oj) throw new Error('Overpass alınamadı');
const OSM = oj.elements.map(e => ({ id: e.type + '/' + e.id, lat: e.lat ?? e.center?.lat, lng: e.lon ?? e.center?.lon, name: e.tags?.['name:tr'] || e.tags?.name || '', h: e.tags?.historic, q: e.tags?.wikidata || '' })).filter(o => o.lat != null);
console.log('OSM:', OSM.length);
const grid = new Map(), key = (la, lo) => Math.floor(la * 50) + ':' + Math.floor(lo * 50); /* ~2 km hücre */
for (const o of OSM) { const k = key(o.lat, o.lng); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(o); }
const near = (la, lo) => { const out = []; const a = Math.floor(la * 50), b = Math.floor(lo * 50); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(grid.get((a + i) + ':' + (b + j)) || [])); return out; };
const byQ = new Map(); for (const o of OSM) if (o.q) { if (!byQ.has(o.q)) byQ.set(o.q, []); byQ.get(o.q).push(o); }

/* ---------- Bakanlık listesinde mi? ---------- */
function inMinistry(lat, lng, name) {
  let best = null;
  for (const s of MIN) { const d = hav(lat, lng, s.lat, s.lng); if (d <= 2000 || (d <= 25000 && similar(name, s.n))) { if (!best || d < best.d) best = { d, s }; } }
  return best;
}

/* ---------- eşleştir ---------- */
const rows = [];
for (const w of WD.values()) {
  let m = null, how = '';
  const tagged = byQ.get(w.q);
  if (tagged) { m = tagged.map(o => ({ o, d: hav(w.lat, w.lng, o.lat, o.lng) })).sort((a, b) => a.d - b.d)[0]; how = 'etiket'; }
  else {
    const c = near(w.lat, w.lng).map(o => ({ o, d: hav(w.lat, w.lng, o.lat, o.lng) })).filter(x => x.d <= 1000 && similar(w.name, x.o.name)).sort((a, b) => a.d - b.d);
    if (c.length) { m = c[0]; how = 'ad+konum'; }
  }
  const mi = inMinistry(m ? m.o.lat : w.lat, m ? m.o.lng : w.lng, w.name);
  rows.push({ q: w.q, ad: w.name, tur: [...w.cls].join(' / '), il: w.il || '', sl: w.sl, trw: w.trw, enw: w.enw,
    wlat: w.lat, wlng: w.lng, osm: m ? m.o.id : '', olat: m ? m.o.lat : null, olng: m ? m.o.lng : null, oad: m ? m.o.name : '',
    eslesme: how, fark_m: m ? Math.round(m.d) : null, uyumlu: !!m && m.d <= 500,
    bakanlikta: !!mi, bakanlik_ad: mi ? mi.s.n : '', bakanlik_m: mi ? Math.round(mi.d) : null });
}

/* ---------- özet ---------- */
const matched = rows.filter(r => r.osm), agree = rows.filter(r => r.uyumlu), extra = agree.filter(r => !r.bakanlikta);
const bins = [[0, 50], [50, 100], [100, 250], [250, 500], [500, 1000], [1000, 5000], [5000, Infinity]];
const dist = bins.map(([a, b]) => ({ aralik: b === Infinity ? `${a / 1000} km+` : a >= 1000 ? `${a / 1000}–${b / 1000} km` : `${a}–${b} m`, adet: matched.filter(r => r.fark_m >= a && r.fark_m < b).length }));
const sorted = matched.map(r => r.fark_m).sort((a, b) => a - b), pct = p => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null;
const byType = {}; for (const r of extra) for (const t of r.tur.split(' / ')) byType[t] = (byType[t] || 0) + 1;
const byIl = {}; for (const r of extra) if (r.il) byIl[r.il] = (byIl[r.il] || 0) + 1;
let seed = 20261129; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const sample = extra.slice().sort(() => rnd() - 0.5).slice(0, 20);
const osmTypes = {}; for (const o of OSM) osmTypes[o.h] = (osmTypes[o.h] || 0) + 1;
const ozet = {
  tarih: new Date().toISOString(), bakanlik_liste: MIN.length,
  wikidata: WD.size, osm: OSM.length, osm_turler: osmTypes, osm_wikidata_etiketli: OSM.filter(o => o.q).length,
  eslesen: matched.length, eslesen_etiket: matched.filter(r => r.eslesme === 'etiket').length, eslesen_adkonum: matched.filter(r => r.eslesme === 'ad+konum').length,
  uyumlu_500m: agree.length, uyumsuz_500m_ustu: matched.length - agree.length, eslesmeyen: rows.length - matched.length,
  uyumlu_bakanlikta: agree.filter(r => r.bakanlikta).length, ek_aday: extra.length,
  fark_medyan_m: pct(0.5), fark_p90_m: pct(0.9), fark_dagilim: dist,
  ek_tur: byType, ek_il_ilk15: Object.entries(byIl).sort((a, b) => b[1] - a[1]).slice(0, 15),
  ek_iller_bilinen: extra.filter(r => r.il).length,
  en_bilinen_30: extra.slice().sort((a, b) => b.sl - a.sl).slice(0, 30),
  rastgele_20: sample,
  en_buyuk_fark_10: matched.filter(r => r.eslesme === 'etiket').sort((a, b) => b.fark_m - a.fark_m).slice(0, 10)
};
fs.writeFileSync(OUT + '/ek-yerler-ozet.json', JSON.stringify(ozet, null, 1));
const cols = ['q', 'ad', 'tur', 'il', 'sl', 'wlat', 'wlng', 'osm', 'olat', 'olng', 'oad', 'eslesme', 'fark_m', 'uyumlu', 'bakanlikta', 'bakanlik_ad', 'bakanlik_m', 'trw', 'enw'];
const esc = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
fs.writeFileSync(OUT + '/ek-yerler-tum.csv', [cols.join(','), ...rows.sort((a, b) => b.sl - a.sl).map(r => cols.map(c => esc(r[c])).join(','))].join('\n'));
console.log(JSON.stringify({ ...ozet, en_bilinen_30: undefined, rastgele_20: undefined, en_buyuk_fark_10: undefined }, null, 1));
