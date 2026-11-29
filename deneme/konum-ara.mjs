// Konumu kesinleşmeyen birkaç müze için OpenStreetMap'te çevredeki müzeleri listeler (sonuç yalnız günlüğe yazılır).
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; muze konum kontrolu)';
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const YER = { Kahramankazan: [40.207, 32.683, 7000], Uluborlu: [38.079, 30.449, 3000], Kirsehir: [39.146, 34.160, 3000], Side: [36.770, 31.392, 3000] };
const q = '[out:json][timeout:90];(' + Object.values(YER).map(([la, lo, r]) => `nwr["tourism"="museum"](around:${r},${la},${lo});nwr["name"~"[Mm]üze"](around:${r},${la},${lo});nwr["name"~"15 Temmuz|Ahi|Mansel"](around:${r},${la},${lo});`).join('') + ');out center tags;';
let j = null;
for (const m of MIRRORS) {
  try { const r = await fetch(m, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' } }); console.log(m, r.status); if (r.ok) { j = await r.json(); break; } }
  catch (e) { console.log(m, 'hata', e.message); }
}
for (const e of (j ? j.elements : [])) {
  const t = e.tags || {}, la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon;
  const yer = Object.entries(YER).sort((a, b) => Math.hypot(a[1][0] - la, a[1][1] - lo) - Math.hypot(b[1][0] - la, b[1][1] - lo))[0][0];
  console.log(`ARA | ${yer} | ${t.name || '-'} | ${(+la).toFixed(5)},${(+lo).toFixed(5)} | ${t.tourism || t.historic || t.amenity || t.leisure || t.building || ''} | ${e.type}/${e.id}`);
}
