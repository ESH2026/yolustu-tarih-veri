// Kullanıcının eklediği yeni yerleri (deneme/yeni-yerler.json) açık kaynaklarla sınar:
// Vikipedi başlığından Wikidata koordinatı, OpenStreetMap'te aynı yer, ters adresle il/ilçe, mevcut listeyle tekrar.
import fs from 'node:fs';
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; yeni yer denetimi)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, opt = {}, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { ...opt, headers: { 'User-Agent': UA, Accept: 'application/json', 'Accept-Language': 'tr', ...(opt.headers || {}) }, signal: AbortSignal.timeout(opt.ms || 60000) }); if (r.ok) return await r.json(); console.log('HTTP', r.status, url.slice(0, 70)); }
    catch (e) { console.log('hata', e.message); }
    await sleep(4000 * (i + 1));
  }
  return null;
}
const R = 6371008.8, rad = Math.PI / 180;
const hav = (a, b, c, d) => { const x = Math.sin((c - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin((d - b) * rad / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const low = s => (s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
const GEN = /\b(camii|cami|camisi|turbesi|turbe|kulliyesi|kulliye|muzesi|muze|kalesi|kale|kilisesi|kilise|manastiri|hani|han|koprusu|kopru|antik|kenti|oren|yeri|tarihi|koyu|ve|evi|konagi|sarayi|hamami|bedesteni|carsisi)\b/g;
const norm = s => low(s).replace(/[^a-z0-9 ]/g, ' ').replace(GEN, ' ').replace(/\s+/g, ' ').trim();
const sim = (x, y) => { const a = norm(x), b = norm(y); if (!a || !b) return 0; if (a === b) return 1; if (a.includes(b) || b.includes(a)) return 0.9; const A = new Set(a.split(' ')), B = new Set(b.split(' ')); let k = 0; for (const t of A) if (B.has(t)) k++; return k / Math.max(A.size, B.size); };
const Y = JSON.parse(fs.readFileSync('deneme/yeni-yerler.json', 'utf8'));
const S = JSON.parse(fs.readFileSync('dist/sites.json', 'utf8'));
const MEV = [...S.bakanlik, ...S.muze, ...S.diger];
/* Vikipedi başlığı → Wikidata */
const title = y => y.wl ? decodeURIComponent(y.wl.split('/wiki/')[1] || '').replace(/_/g, ' ') : '';
const T = [...new Set(Y.map(title).filter(Boolean))], WD = {};
for (let i = 0; i < T.length; i += 40) {
  const e = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&sites=trwiki&props=claims|labels|sitelinks&languages=tr&sitefilter=trwiki|enwiki&titles=${encodeURIComponent(T.slice(i, i + 40).join('|'))}`);
  for (const it of Object.values((e && e.entities) || {})) { if (!it.sitelinks || !it.sitelinks.trwiki) continue; const c = it.claims && it.claims.P625 && it.claims.P625[0].mainsnak.datavalue; const p31 = ((it.claims && it.claims.P31) || []).map(x => x.mainsnak.datavalue && x.mainsnak.datavalue.value.id); WD[it.sitelinks.trwiki.title] = { q: it.id, lat: c ? c.value.latitude : null, lng: c ? c.value.longitude : null, p31, en: it.sitelinks.enwiki ? it.sitelinks.enwiki.title : '' }; }
  await sleep(500);
}
/* OpenStreetMap: her noktanın 2 km çevresindeki adlı tarihi/dini/turistik yerler */
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const qs = Y.map(y => `nwr(around:2000,${y.lat},${y.lng})["name"]["historic"];nwr(around:2000,${y.lat},${y.lng})["name"]["tourism"~"museum|attraction"];nwr(around:2000,${y.lat},${y.lng})["name"]["amenity"="place_of_worship"];`).join('');
let oj = null; for (const m of MIRRORS) { oj = await getJSON(m, { method: 'POST', body: 'data=' + encodeURIComponent('[out:json][timeout:240];(' + qs + ');out center tags;'), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, ms: 280000 }, 1); if (oj && oj.elements) break; }
const OSM = oj ? oj.elements.map(e => ({ id: e.type + '/' + e.id, lat: e.lat ?? e.center?.lat, lng: e.lon ?? e.center?.lon, name: e.tags['name:tr'] || e.tags.name, q: e.tags.wikidata || '' })).filter(o => o.lat != null) : [];
console.log('OSM öğe', OSM.length, '· Wikidata', Object.keys(WD).length);
const out = [];
for (const y of Y) {
  const w = WD[title(y)] || null;
  const wd = w && w.lat != null ? { q: w.q, d: Math.round(hav(y.lat, y.lng, w.lat, w.lng)), lat: w.lat, lng: w.lng, en: w.en } : w ? { q: w.q, d: null, en: w.en } : null;
  let om = null;
  for (const o of OSM) { const d = hav(y.lat, y.lng, o.lat, o.lng); if (d > 2000) continue; const byQ = w && o.q === w.q; const sc = byQ ? 1.5 : Math.max(sim(y.n, o.name), sim(title(y), o.name)); if (sc < 0.6) continue; if (!om || sc > om.sc || (sc === om.sc && d < om.d)) om = { name: o.name, id: o.id, lat: o.lat, lng: o.lng, d: Math.round(d), sc: +sc.toFixed(2), byQ }; }
  const a = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&addressdetails=1&lat=${y.lat}&lon=${y.lng}`, {}, 2); await sleep(1100);
  const ad = (a && a.address) || {};
  const revIl = (ad.province || ad.state || '').replace(/ İli$/, ''), revIlce = ad.county || ad.town || ad.city_district || ad.municipality || '';
  const tekrar = MEV.map(s => ({ s, d: hav(y.lat, y.lng, s.lat, s.lng) })).filter(x => x.d < 400 || (x.d < 3000 && Math.max(sim(y.n, x.s.n), sim(title(y), x.s.n)) >= 0.8)).sort((p, q) => p.d - q.d).slice(0, 3).map(x => ({ id: x.s.id, n: x.s.n, d: Math.round(x.d) }));
  out.push({ ...y, title: title(y), wd, osm: om, revIl, revIlce, ilOk: !revIl || low(revIl) === low(y.il), tekrar });
}
fs.mkdirSync('rapor', { recursive: true });
fs.writeFileSync('rapor/yeni-kontrol.json', JSON.stringify(out, null, 1));
console.log('il uyumsuz', out.filter(o => !o.ilOk).length, '· WD yok', out.filter(o => !o.wd || o.wd.d == null).length, '· WD>1km', out.filter(o => o.wd && o.wd.d > 1000).length, '· OSM yok', out.filter(o => !o.osm).length, '· tekrar', out.filter(o => o.tekrar.length).length);
