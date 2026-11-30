// Kullanıcının düzelttiği konumların bağımsız denetimi: Nominatim ad araması, Wikidata, ters adres.
import fs from 'node:fs';
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; konum denetimi)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, opt = {}) { for (let i = 0; i < 3; i++) { try { const r = await fetch(url, { ...opt, headers: { 'User-Agent': UA, 'Accept-Language': 'tr', ...(opt.headers || {}) }, signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); console.log('HTTP', r.status, url.slice(0, 80)); } catch (e) { console.log('HATA', e.message); } await sleep(4000 * (i + 1)); } return null; }
const R = 6371008.8, rad = Math.PI / 180;
const hav = (p, q) => { const x = Math.sin((q[0] - p[0]) * rad / 2) ** 2 + Math.cos(p[0] * rad) * Math.cos(q[0] * rad) * Math.sin((q[1] - p[1]) * rad / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(x))); };
const L = JSON.parse(fs.readFileSync('deneme/kontrol3-girdi.json', 'utf8'));
const out = [];
for (const s of L) {
  const r = { ...s, nom: [], ov: [], wd: [], rev: {} };
  const ek = p => ({ dEski: hav(s.eski, p), dYeni: hav(s.yeni, p) });
  for (const q of s.q) {
    const j = await get(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=4&countrycodes=tr&q=${encodeURIComponent(q)}`); await sleep(1200);
    for (const x of j || []) r.nom.push({ q, ad: x.display_name.slice(0, 120), t: x.category + '/' + x.type, lat: +x.lat, lng: +x.lon, ...ek([+x.lat, +x.lon]) });
  }
  r.ov.sort((a, b) => Math.min(a.dEski, a.dYeni) - Math.min(b.dEski, b.dYeni)); r.ov = r.ov.slice(0, 12);
  const w = await get(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=tr&uselang=tr&limit=6&search=${encodeURIComponent(s.n)}`);
  const ids = ((w && w.search) || []).map(x => x.id);
  if (ids.length) { const e = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels&languages=tr|en&ids=${ids.join('|')}`); for (const id of ids) { const it = e && e.entities[id]; const c = it && it.claims && it.claims.P625 && it.claims.P625[0].mainsnak.datavalue; if (c) r.wd.push({ q: id, ad: (it.labels.tr || it.labels.en || {}).value, lat: c.value.latitude, lng: c.value.longitude, ...ek([c.value.latitude, c.value.longitude]) }); } }
  for (const [k, p] of [['eski', s.eski], ['yeni', s.yeni]]) { const j = await get(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&lat=${p[0]}&lon=${p[1]}`); await sleep(1200); const a = (j && j.address) || {}; r.rev[k] = { il: a.province || a.state, ilce: a.town || a.county || a.city_district || a.city, mah: a.suburb || a.village || a.quarter || a.neighbourhood, ad: j && j.display_name && j.display_name.slice(0, 120) }; }
  out.push(r);
  console.log('\n##', s.n, '| eski→yeni', hav(s.eski, s.yeni), 'm');
  console.log(' ters:', JSON.stringify(r.rev));
  for (const x of r.nom) console.log(' NOM', x.dEski, x.dYeni, x.t, x.ad.slice(0, 70));
  for (const x of r.ov) console.log(' OSM', x.dEski, x.dYeni, x.t, x.ad);
  for (const x of r.wd) console.log(' WD ', x.dEski, x.dYeni, x.q, x.ad);
}
fs.mkdirSync('rapor', { recursive: true });
fs.writeFileSync('rapor/kontrol3.json', JSON.stringify(out, null, 1));
