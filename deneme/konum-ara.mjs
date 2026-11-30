// Birkaç kaydın konumu için OpenStreetMap Nominatim araması (sonuç yalnız günlüğe yazılır).
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; muze konum kontrolu)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const Q = ['Aziz Nikolaos Kilisesi, Demre', 'Noel Baba Kilisesi, Demre', 'St. Nicholas Church, Demre', 'Cehennemağzı Mağaraları, Ereğli', 'Arif Müfid Mansel, Side', 'Kırşehir Arkeoloji Müzesi', 'müze, Kırşehir', 'Karacasu Etnografya Müzesi', 'müze, Karacasu'];
for (const q of Q) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=4&countrycodes=tr&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' } });
    const j = r.ok ? await r.json() : [];
    if (!j.length) console.log(`ARA | ${q} | sonuç yok`);
    for (const x of j) console.log(`ARA | ${q} | ${(+x.lat).toFixed(5)},${(+x.lon).toFixed(5)} | ${x.category}/${x.type} | ${x.display_name.slice(0, 110)}`);
  } catch (e) { console.log('ARA | ' + q + ' | hata ' + e.message); }
  await sleep(1300);
}
