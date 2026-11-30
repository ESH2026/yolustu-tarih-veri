// Doğrulanmamış 58 yerin tamamı için ad varyantlarıyla Nominatim + Wikidata araması ve ters adres.
import fs from 'node:fs';
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; konum denetimi)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url) { for (let i = 0; i < 3; i++) { try { const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); console.log('HTTP', r.status); } catch (e) { console.log('HATA', e.message); } await sleep(4000 * (i + 1)); } return null; }
const R = 6371008.8, rad = Math.PI / 180;
const hav = (p, q) => { const x = Math.sin((q[0] - p[0]) * rad / 2) ** 2 + Math.cos(p[0] * rad) * Math.cos(q[0] * rad) * Math.sin((q[1] - p[1]) * rad / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(x))); };
const L = JSON.parse(fs.readFileSync('deneme/kontrol4-girdi.json', 'utf8'));
const out = [];
for (const s of L) {
  const r = { ...s, nom: [], wd: [], rev: null };
  const ek = p => ({ dEski: hav(s.eski, p), dYeni: hav(s.yeni, p) });
  const seen = new Set();
  for (const q of s.q) {
    const j = await get(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=4&countrycodes=tr&q=${encodeURIComponent(q + ', ' + s.il)}`); await sleep(1100);
    for (const x of j || []) { if (seen.has(x.osm_id)) continue; seen.add(x.osm_id); r.nom.push({ q, ad: x.display_name.slice(0, 110), t: x.category + '/' + x.type, lat: +x.lat, lng: +x.lon, ...ek([+x.lat, +x.lon]) }); }
    const w = await get(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=tr&uselang=tr&limit=4&search=${encodeURIComponent(q)}`);
    const ids = ((w && w.search) || []).map(x => x.id).filter(id => !seen.has(id)); ids.forEach(id => seen.add(id));
    if (ids.length) { const e = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels&languages=tr|en&ids=${ids.join('|')}`); for (const id of ids) { const it = e && e.entities[id]; const c = it && it.claims && it.claims.P625 && it.claims.P625[0].mainsnak.datavalue; if (c) { const p = [c.value.latitude, c.value.longitude]; if (hav(s.eski, p) < 60000) r.wd.push({ q, id, ad: (it.labels.tr || it.labels.en || {}).value, lat: p[0], lng: p[1], ...ek(p) }); } } }
  }
  const j = await get(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&lat=${s.yeni[0]}&lon=${s.yeni[1]}`); await sleep(1100);
  r.rev = j && j.display_name ? j.display_name.slice(0, 120) : null;
  r.nom = r.nom.filter(x => x.dEski < 60000);
  out.push(r);
  console.log('\n##', s.id, s.n, '|', s.kontrol, '| eski→yeni', hav(s.eski, s.yeni), 'm | ters:', r.rev);
  for (const x of r.nom) console.log(' NOM', x.dEski, x.dYeni, x.t, x.ad.slice(0, 75));
  for (const x of r.wd) console.log(' WD ', x.dEski, x.dYeni, x.id, x.ad);
}
fs.mkdirSync('rapor', { recursive: true });
fs.writeFileSync('rapor/kontrol4.json', JSON.stringify(out, null, 1));
