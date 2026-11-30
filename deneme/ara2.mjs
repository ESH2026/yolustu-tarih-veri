// OpenStreetMap/Wikidata'da eşi bulunamayan Bakanlık kayıtları için adla arama (Nominatim + Wikidata) ve mesafe.
import fs from 'node:fs';
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; konum denetimi)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url) { for (let i = 0; i < 3; i++) { try { const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(40000) }); if (r.ok) return await r.json(); } catch (e) { } await sleep(3000 * (i + 1)); } return null; }
const R = 6371008.8, rad = Math.PI / 180;
const hav = (a, b, c, d) => { const x = Math.sin((c - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin((d - b) * rad / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const L = JSON.parse(fs.readFileSync('deneme/dogrulanamayan.json', 'utf8'));
const out = [];
for (const s of L) {
  const ad = s.n.replace(new RegExp('^' + s.il + '\\s+'), '');
  const res = { ...s, nom: [], wd: [] };
  for (const q of [`${ad}, ${s.il}`, ad]) {
    const j = await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=3&countrycodes=tr&q=${encodeURIComponent(q)}`); await sleep(1100);
    for (const x of j || []) res.nom.push({ q, name: x.display_name.slice(0, 110), t: x.category + '/' + x.type, lat: +x.lat, lng: +x.lon, d: Math.round(hav(s.lat, s.lng, +x.lat, +x.lon)) });
    if (res.nom.length) break;
  }
  const w = await getJSON(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=tr&uselang=tr&limit=4&search=${encodeURIComponent(ad)}`);
  const ids = ((w && w.search) || []).map(x => x.id);
  if (ids.length) { const e = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels&languages=tr|en&ids=${ids.join('|')}`); for (const id of ids) { const it = e && e.entities[id]; const c = it && it.claims && it.claims.P625 && it.claims.P625[0].mainsnak.datavalue; if (c) res.wd.push({ q: id, name: (it.labels.tr || it.labels.en || {}).value, lat: c.value.latitude, lng: c.value.longitude, d: Math.round(hav(s.lat, s.lng, c.value.latitude, c.value.longitude)) }); } }
  await sleep(400);
  out.push(res);
  console.log('ARA', s.id, s.n, '| nom:', res.nom.map(x => `${x.d}m ${x.t} ${x.name.slice(0, 45)}`).join(' ; '), '| wd:', res.wd.map(x => `${x.d}m ${x.name}`).join(' ; '));
}
fs.mkdirSync('rapor', { recursive: true });
fs.writeFileSync('rapor/ara2.json', JSON.stringify(out, null, 1));
