// Müze konumlarını OpenStreetMap (tourism=museum) ve Wikidata müzeleriyle karşılaştırır, öneri üretir.
// Uygulama verisine dokunmaz; rapor/muze-konum.json yazar.
import fs from 'node:fs';
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; muze konum kontrolu)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = 6371008.8, rad = Math.PI / 180;
const hav = (a, b, c, d) => { const x = Math.sin((c - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin((d - b) * rad / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const base = s => (s || '').replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const M = JSON.parse(fs.readFileSync('veri/muzeler.json', 'utf8'));
const IL = new Set(M.map(m => base(m.il)));
const GEN = new Set('muze muzesi museum ve ile arkeoloji arkeolojik etnografya etnografik ethnography archaeology archaeological of the and evi kultur merkezi sanat'.split(' '));
const toks = s => base(s).split(' ').filter(t => t.length > 1 && !GEN.has(t));
function score(a, b, il) {
  let A = toks(a), B = toks(b);
  const ilT = base(il);
  const A2 = A.filter(t => t !== ilT), B2 = B.filter(t => t !== ilT);
  if (A2.length) { A = A2; B = B2.length ? B2 : B; }
  if (!A.length || !B.length) return 0;
  const sb = new Set(B); let hit = 0;
  for (const t of A) if (sb.has(t) || [...sb].some(u => u.length >= 5 && t.length >= 5 && (u.startsWith(t.slice(0, 5)) || t.startsWith(u.slice(0, 5))))) hit++;
  return hit / Math.max(A.length, 1) * (hit / Math.max(B.length, 1)) ** 0.3;
}
async function getJSON(url, opt = {}, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { ...opt, headers: { 'User-Agent': UA, Accept: 'application/json', ...(opt.headers || {}) } }); if (r.ok) return await r.json(); console.log('HTTP', r.status); }
    catch (e) { console.log('hata', e.message); }
    await sleep(5000 * (i + 1));
  }
  throw new Error('alınamadı ' + url.slice(0, 60));
}
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const oq = '[out:json][timeout:180];area["ISO3166-1"="TR"][admin_level=2]->.tr;(nwr["tourism"="museum"](area.tr);nwr["name"~"[Mm]üze"](area.tr););out center tags;';
let oj = null;
for (let k = 0; k < 2 && !oj; k++) for (const m of MIRRORS) { try { oj = await getJSON(m, { method: 'POST', body: 'data=' + encodeURIComponent(oq), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 1); if (oj && oj.elements) break; oj = null; } catch (e) { console.log(m, e.message); } }
const OSM = (oj ? oj.elements : []).map(e => ({ id: e.type + '/' + e.id, lat: e.lat ?? e.center?.lat, lng: e.lon ?? e.center?.lon, name: e.tags?.['name:tr'] || e.tags?.name || '', alt: [e.tags?.name, e.tags?.['name:en'], e.tags?.['alt_name'], e.tags?.['old_name']].filter(Boolean).join(' | ') })).filter(o => o.lat != null && o.name);
console.log('OSM müze:', OSM.length);
const sq = `SELECT ?item ?itemLabel ?enLabel ?coord WHERE { ?item wdt:P31/wdt:P279* wd:Q33506 ; wdt:P17 wd:Q43 ; wdt:P625 ?coord . OPTIONAL { ?item rdfs:label ?enLabel FILTER(lang(?enLabel)='en') } SERVICE wikibase:label { bd:serviceParam wikibase:language "tr,en". } }`;
let WD = [];
try {
  const wj = await getJSON('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(sq));
  const seen = new Set();
  for (const b of wj.results.bindings) { const q = b.item.value.split('/').pop(); if (seen.has(q)) continue; seen.add(q); const m = /Point\(([-0-9.]+) ([-0-9.]+)\)/.exec(b.coord.value); if (m) WD.push({ id: q, lat: +m[2], lng: +m[1], name: b.itemLabel.value, alt: b.enLabel ? b.enLabel.value : '' }); }
} catch (e) { console.log('Wikidata alınamadı', e.message); }
console.log('Wikidata müze:', WD.length);
const best = (list, m) => {
  let top = null;
  for (const o of list) {
    const d = hav(m.lat, m.lng, o.lat, o.lng); if (d > 200000) continue;
    const s = Math.max(score(m.n, o.name, m.il), o.alt ? score(m.n, o.alt, m.il) : 0); if (s < 0.5) continue;
    const k = s - d / 2e6;
    if (!top || k > top.k) top = { ...o, s: +s.toFixed(2), d: Math.round(d), k };
  }
  return top;
};
const out = [];
for (const m of M) {
  if (m.yok) continue;
  const o = best(OSM, m), w = best(WD, m);
  const agree = o && w ? Math.round(hav(o.lat, o.lng, w.lat, w.lng)) : null;
  const stacked = M.filter(x => x !== m && !x.yok && hav(m.lat, m.lng, x.lat, x.lng) < 30).map(x => x.n);
  out.push({ id: m.id, n: m.n, il: m.il, lat: m.lat, lng: m.lng, stacked, osm: o && { id: o.id, name: o.name, lat: o.lat, lng: o.lng, s: o.s, d: o.d }, wd: w && { id: w.id, name: w.name, lat: w.lat, lng: w.lng, s: w.s, d: w.d }, osm_wd_m: agree });
}
fs.mkdirSync('rapor', { recursive: true });
fs.writeFileSync('rapor/muze-konum.json', JSON.stringify(out, null, 1));
const flag = out.filter(r => r.stacked.length || (r.osm && r.osm.d > 1000) || (r.wd && r.wd.d > 1000));
console.log('İşaretlenen:', flag.length);
for (const r of flag) console.log(`${r.id} ${r.n} | yığın:${r.stacked.length} | OSM ${r.osm ? r.osm.name + ' ' + r.osm.d + 'm s' + r.osm.s : '-'} | WD ${r.wd ? r.wd.name + ' ' + r.wd.d + 'm s' + r.wd.s : '-'} | uyum ${r.osm_wd_m ?? '-'}`);
