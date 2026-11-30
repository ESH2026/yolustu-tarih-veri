// Verilen noktalar için ters adres (il/ilçe).
import fs from 'node:fs';
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; konum denetimi)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const L = JSON.parse(fs.readFileSync('deneme/ters-girdi.json', 'utf8')); const out = [];
for (const s of L) {
  let j = null; for (let i = 0; i < 3 && !j; i++) { try { const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&lat=${s.p[0]}&lon=${s.p[1]}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(30000) }); if (r.ok) j = await r.json(); } catch (e) { } await sleep(1200); }
  const a = (j && j.address) || {}; out.push({ ...s, il: a.province || a.state, ilce: a.town || a.county || a.city_district || a.city, ad: j && j.display_name });
  console.log('TERS', s.id, JSON.stringify(a));
}
fs.mkdirSync('rapor', { recursive: true }); fs.writeFileSync('rapor/ters.json', JSON.stringify(out, null, 1));
