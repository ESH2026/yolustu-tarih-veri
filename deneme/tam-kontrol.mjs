// Tam denetim: uygulamadaki tüm yerlerin (Bakanlık ören yerleri, müzeler, diğer gezilecek yerler) konumunu
// 1) ters adresle il/ilçe uyumu (Nominatim), 2) Wikidata koordinatı, 3) OpenStreetMap kaydı ile karşılaştırır.
// Ayrıca dışarıdan önerilen birkaç konum düzeltmesini aynı kaynaklarla sınar. Sonuç: rapor/tam-kontrol.json
import fs from 'node:fs';
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; konum denetimi)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, opt = {}, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { ...opt, headers: { 'User-Agent': UA, Accept: 'application/json', 'Accept-Language': 'tr', ...(opt.headers || {}) }, signal: AbortSignal.timeout(opt.ms || 60000) }); if (r.ok) return await r.json(); console.log('HTTP', r.status, url.slice(0, 70)); }
    catch (e) { console.log('hata', e.message, url.slice(0, 60)); }
    await sleep(4000 * (i + 1));
  }
  return null;
}
const R = 6371008.8, rad = Math.PI / 180;
const hav = (a, b, c, d) => { const x = Math.sin((c - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin((d - b) * rad / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const S = JSON.parse(fs.readFileSync('dist/sites.json', 'utf8'));
const ALL = [...S.bakanlik.map(s => ({ ...s, L: 'bakanlik' })), ...S.muze.map(s => ({ ...s, L: 'muze' })), ...S.diger.map(s => ({ ...s, L: 'diger' }))];
const IL = [...new Set(ALL.map(s => s.il))];
const low = s => (s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
const GEN = new RegExp('\\b(' + ['muzesi', 'muze', 'muzeleri', 'antik', 'kenti', 'kent', 'oren', 'yeri', 'oreni', 'harabeleri', 'harabesi', 'kalesi', 'kale', 've', 'castle', 'fortress', 'museum', 'ancient', 'city', 'ruins', 'archaeological', 'site', 'arkeolojik', 'alani', 'arkeoloji', 'etnografya', 'of', 'the', 'hoyugu', 'hoyuk', 'anit', 'aniti', 'il', 'ili', ...IL.map(low)].join('|') + ')\\b', 'g');
const norm = s => low(s).replace(/[^a-z0-9 ]/g, ' ').replace(GEN, ' ').replace(/\s+/g, ' ').trim();
function lev(a, b) { const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n); let p = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const q = [i]; for (let j = 1; j <= n; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[n]; }
const sim = (x, y) => { const a = norm(x), b = norm(y); if (!a || !b) return 0; if (a === b) return 1; if (a.includes(b) || b.includes(a)) return 0.9; return 1 - lev(a, b) / Math.max(a.length, b.length); };

/* ---------- OpenStreetMap: müzeler, adı olan tarihi yapılar ve turistik yerler ---------- */
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const oq = '[out:json][timeout:300];area["ISO3166-1"="TR"][admin_level=2]->.tr;(nwr["tourism"="museum"](area.tr);nwr["historic"]["name"](area.tr);nwr["tourism"="attraction"]["name"](area.tr););out center tags;';
let oj = null;
for (let round = 0; round < 2 && !oj; round++) for (const m of MIRRORS) {
  oj = await getJSON(m, { method: 'POST', body: 'data=' + encodeURIComponent(oq), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, ms: 330000 }, 1);
  if (oj && oj.elements && oj.elements.length > 1000) break; oj = null;
}
const OSM = oj ? oj.elements.map(e => ({ id: e.type + '/' + e.id, lat: e.lat ?? e.center?.lat, lng: e.lon ?? e.center?.lon, name: e.tags?.['name:tr'] || e.tags?.name || '', t: e.tags?.tourism === 'museum' ? 'museum' : e.tags?.historic || e.tags?.tourism, q: e.tags?.wikidata || '' })).filter(o => o.lat != null && o.name) : [];
console.log('OSM öğe:', OSM.length);
const grid = new Map(), gk = (a, b) => Math.floor(a * 10) + ':' + Math.floor(b * 10); /* ~11 km hücre */
for (const o of OSM) { const k = gk(o.lat, o.lng); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(o); }
const around = (la, lo) => { const out = [], a = Math.floor(la * 10), b = Math.floor(lo * 10); for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) out.push(...(grid.get((a + i) + ':' + (b + j)) || [])); return out; };
const byQ = new Map(); for (const o of OSM) if (o.q) { if (!byQ.has(o.q)) byQ.set(o.q, []); byQ.get(o.q).push(o); }
function osmMatch(s) {
  if (s.q && byQ.has(s.q)) { const o = byQ.get(s.q).map(o => ({ o, d: hav(s.lat, s.lng, o.lat, o.lng) })).sort((a, b) => a.d - b.d)[0]; return { ...o, how: 'wikidata etiketi', sc: 1 }; }
  let best = null;
  for (const o of around(s.lat, s.lng)) {
    if (s.c === 'muze' && o.t !== 'museum') continue;
    const sc = sim(s.n, o.name); if (sc < 0.8) continue;
    const d = hav(s.lat, s.lng, o.lat, o.lng); if (d > 30000) continue;
    if (!best || sc > best.sc + 0.05 || (Math.abs(sc - best.sc) <= 0.05 && d < best.d)) best = { o, d, sc, how: 'ad benzerliği' };
  }
  return best;
}

/* ---------- Wikidata: q kodu olanların koordinatı + Türkiye'deki müzeler ---------- */
const WDC = {};
const qs = [...new Set(ALL.map(s => s.q).filter(Boolean))];
for (let i = 0; i < qs.length; i += 50) {
  const e = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels&languages=tr|en&ids=${qs.slice(i, i + 50).join('|')}`);
  for (const [q, it] of Object.entries((e && e.entities) || {})) { const c = it.claims && it.claims.P625 && it.claims.P625[0].mainsnak.datavalue; if (c) WDC[q] = { lat: c.value.latitude, lng: c.value.longitude, name: (it.labels.tr || it.labels.en || {}).value || '' }; }
  await sleep(400);
}
const mq = `SELECT ?item ?itemLabel ?coord WHERE { ?item wdt:P31/wdt:P279* wd:Q33506 ; wdt:P17 wd:Q43 ; wdt:P625 ?coord . SERVICE wikibase:label { bd:serviceParam wikibase:language "tr,en". } }`;
const mj = await getJSON('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(mq), { headers: { Accept: 'application/sparql-results+json' }, ms: 120000 });
const WDM = []; for (const b of (mj ? mj.results.bindings : [])) { const m = /Point\(([-0-9.]+) ([-0-9.]+)\)/.exec(b.coord.value); if (m) WDM.push({ q: b.item.value.split('/').pop(), name: b.itemLabel.value, lat: +m[2], lng: +m[1] }); }
console.log('Wikidata q koordinatı:', Object.keys(WDC).length, '· Wikidata müze:', WDM.length);
function wdMatch(s) {
  if (s.q && WDC[s.q]) return { ...WDC[s.q], q: s.q, d: hav(s.lat, s.lng, WDC[s.q].lat, WDC[s.q].lng), how: 'q kodu' };
  if (s.c !== 'muze') return null;
  let best = null;
  for (const w of WDM) { const d = hav(s.lat, s.lng, w.lat, w.lng); if (d > 30000) continue; const sc = sim(s.n, w.name); if (sc < 0.8) continue; if (!best || sc > best.sc + 0.05 || (Math.abs(sc - best.sc) <= 0.05 && d < best.d)) best = { ...w, d, sc, how: 'ad benzerliği' }; }
  return best;
}

/* ---------- Nominatim ters adres ---------- */
async function rev(lat, lng, zoom = 10) {
  const a = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=${zoom}&addressdetails=1&lat=${lat}&lon=${lng}`, {}, 2); await sleep(1100);
  const ad = (a && a.address) || {};
  return { il: (ad.province || ad.state || '').replace(/ İli$/, ''), ilce: ad.county || ad.town || ad.city_district || ad.municipality || '', ad: a ? a.display_name : '' };
}
const out = [];
let n = 0;
for (const s of ALL) {
  const r = await rev(s.lat, s.lng);
  const om = osmMatch(s), wm = wdMatch(s);
  const ilOk = !r.il || low(r.il) === low(s.il);
  const ilceOk = !s.ilce || !r.ilce || low(r.ilce).includes(low(s.ilce)) || low(s.ilce).includes(low(r.ilce));
  out.push({ id: s.id, L: s.L, n: s.n, il: s.il, ilce: s.ilce || '', lat: s.lat, lng: s.lng, revIl: r.il, revIlce: r.ilce, ilOk, ilceOk,
    osm: om ? { id: om.o.id, name: om.o.name, lat: om.o.lat, lng: om.o.lng, d: Math.round(om.d), how: om.how, sc: +om.sc.toFixed(2) } : null,
    wd: wm ? { q: wm.q, name: wm.name, lat: wm.lat, lng: wm.lng, d: Math.round(wm.d), how: wm.how } : null });
  if (++n % 100 === 0) console.log('ilerleme', n);
}

/* ---------- dışarıdan önerilen konumlar ---------- */
const ONERI = [
  { n: 'Bursa Atatürk Evi Müzesi', lat: 40.19815, lng: 29.02685, ara: ['Atatürk Müzesi, Çekirge Caddesi, Bursa', 'Atatürk Köşkü, Osmangazi, Bursa'] },
  { n: 'Isparta Uluborlu Müzesi', lat: 38.07542, lng: 30.44528, ara: ['Anafartalar Caddesi, Uluborlu', 'Topraklık, Uluborlu, Isparta'] },
  { n: 'Kahramankazan 15 Temmuz Şehitleri ve Demokrasi Müzesi', lat: 40.20165, lng: 32.68018, ara: ['Enver Paşa Sokak, Kahramankazan', 'Yıldırım Beyazıt, Kahramankazan, Ankara'] },
  { n: 'Kırşehir Müzesi', lat: 39.14585, lng: 34.1642, ara: ['Kırşehir Müzesi', 'Bağbaşı, Kırşehir'] },
  { n: 'Diyarbakır Atatürk Evi Müzesi', lat: 37.88785, lng: 40.22382, ara: ['Atatürk Köşkü, Diyarbakır', 'Gazi Köşkü, Diyarbakır'] },
  { n: 'Pınarbaşı, Karaman Höyüğü', lat: 37.49379, lng: 33.01907, ara: [] },
];
const ON = [];
for (const g of ONERI) {
  const s = ALL.find(x => x.n === g.n);
  const r = await rev(g.lat, g.lng, 18), r10 = await rev(g.lat, g.lng, 10);
  const yakin = OSM.filter(o => (o.t === 'museum' || o.t === 'castle' || o.t === 'archaeological_site' || o.t === 'attraction') && hav(g.lat, g.lng, o.lat, o.lng) < 800).map(o => ({ name: o.name, t: o.t, d: Math.round(hav(g.lat, g.lng, o.lat, o.lng)), lat: o.lat, lng: o.lng })).sort((a, b) => a.d - b.d).slice(0, 5);
  const bul = [];
  for (const q of g.ara) { const j = await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=3&countrycodes=tr&q=${encodeURIComponent(q)}`, {}, 2); await sleep(1100); for (const x of j || []) bul.push({ q, name: x.display_name.slice(0, 120), lat: +x.lat, lng: +x.lon, t: x.category + '/' + x.type, dOneri: Math.round(hav(g.lat, g.lng, +x.lat, +x.lon)) }); }
  ON.push({ ...g, mevcut: s ? { lat: s.lat, lng: s.lng, ilce: s.ilce } : null, dMevcut: s ? Math.round(hav(g.lat, g.lng, s.lat, s.lng)) : null, adres: r.ad, il: r10.il, ilce: r10.ilce, yakinOsm: yakin, adresArama: bul, kayit: out.find(o => o.n === g.n) });
}
fs.mkdirSync('rapor', { recursive: true });
fs.writeFileSync('rapor/tam-kontrol.json', JSON.stringify({ tarih: new Date().toISOString(), osm: OSM.length, wdMuze: WDM.length, yerler: out, oneriler: ON }, null, 1));
const bad = out.filter(o => !o.ilOk);
console.log('il uyumsuz:', bad.length); for (const b of bad) console.log('IL', b.L, b.id, b.n, '|', b.il, '→', b.revIl, b.revIlce);
const far = out.filter(o => o.ilOk && ((o.osm && o.osm.d > 1500) || (o.wd && o.wd.d > 1500)));
console.log('uzak (>1,5 km):', far.length); for (const b of far) console.log('UZAK', b.L, b.id, b.n, '| OSM', b.osm && b.osm.d, b.osm && b.osm.name, '| WD', b.wd && b.wd.d, b.wd && b.wd.name);
for (const g of ON) console.log('ONERI', g.n, '| mevcuttan', g.dMevcut, 'm |', g.il, g.ilce, '|', g.adres.slice(0, 100), '| yakın:', g.yakinOsm.map(y => `${y.name} ${y.d}m`).join('; '), '| arama:', g.adresArama.map(a => `${a.q} → ${a.dOneri}m`).join('; '));
