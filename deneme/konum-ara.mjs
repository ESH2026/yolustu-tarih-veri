// Konumu kesinleşmeyen birkaç müze için OpenStreetMap'te çevredeki müzeleri listeler (sonuç yalnız günlüğe yazılır).
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; muze konum kontrolu)';
const MIRRORS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const YER = { Kahramankazan: [40.207, 32.683, 7000], Uluborlu: [38.079, 30.449, 3000], Kirsehir: [39.146, 34.160, 3000], Side: [36.770, 31.392, 3000] };
const q = '[out:json][timeout:90];(' + Object.values(YER).map(([la, lo, r]) => `nwr["tourism"="museum"](around:${r},${la},${lo});nwr["name"~"[Mm]üze"](around:${r},${la},${lo});nwr["name"~"15 Temmuz|Ahi|Mansel"](around:${r},${la},${lo});`).join('') + ');out center tags;';
let j = null;
for (const m of MIRRORS) {
  try { const r = await fetch(m, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' } }); console.log(m, r.status); if (r.ok) { j = await r.json(); console.log('öğe:', j.elements.length, j.remark || ''); if (j.elements.length) break; } }
  catch (e) { console.log(m, 'hata', e.message); }
}
for (const e of (j ? j.elements : [])) {
  const t = e.tags || {}, la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon;
  const yer = Object.entries(YER).sort((a, b) => Math.hypot(a[1][0] - la, a[1][1] - lo) - Math.hypot(b[1][0] - la, b[1][1] - lo))[0][0];
  console.log(`ARA | ${yer} | ${t.name || '-'} | ${(+la).toFixed(5)},${(+lo).toFixed(5)} | ${t.tourism || t.historic || t.amenity || t.leisure || t.building || ''} | ${e.type}/${e.id}`);
}
for (const [q, la, lo] of [['15 Temmuz Şehitleri ve Demokrasi Müzesi', 40.207, 32.683], ['Uluborlu Müzesi', 38.079, 30.449], ['Ahilik Müzesi', 39.146, 34.160], ['Kırşehir Müzesi', 39.146, 34.160], ['Arif Müfid Mansel Arkeoloji Müzesi', 36.77, 31.39]]) {
  try { const r = await fetch(`https://photon.komoot.io/api/?limit=4&lang=default&lat=${la}&lon=${lo}&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': UA } }); const g = r.ok ? await r.json() : { features: [] };
    for (const f of g.features) { const p = f.properties; const [x, y] = f.geometry.coordinates; console.log(`PHOTON | ${q} | ${p.name} | ${y.toFixed(5)},${x.toFixed(5)} | ${p.osm_key}=${p.osm_value} | ${p.city || p.county || ''}`); } }
  catch (e) { console.log('PHOTON | ' + q + ' | hata ' + e.message); }
  await new Promise(r => setTimeout(r, 1200));
}
