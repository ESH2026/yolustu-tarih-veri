// Konumu kesinleşmeyen birkaç müze için OpenStreetMap Nominatim araması (sonuç yalnız günlüğe yazılır).
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; muze konum kontrolu)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const Q = ['Arastalı Bedesten, Tokat', 'Tokat Müzesi', 'Sulu Han, Tokat', '15 Temmuz Şehitleri ve Demokrasi Müzesi, Kahramankazan', 'Enver Paşa Sokak, Kahramankazan', 'Ova Çayı Millet Bahçesi, Kahramankazan',
  'Uluborlu Müzesi', 'müze, Uluborlu', 'Uluborlu, Isparta', 'Ahilik Müzesi, Kırşehir', 'Ahi Evran Külliyesi, Kırşehir', 'Ahi Evran Camii, Kırşehir',
  'Side Müzesi, Manavgat', 'Arif Müfid Mansel, Side', 'Side Arkeoloji Müzesi', 'Kahramanmaraş Müzesi', 'Kahramanmaraş Arkeoloji Müzesi', 'Hacıbektaş Müzesi', 'Hacı Bektaş Veli Müzesi, Hacıbektaş',
  'Aşık Veysel Müzesi, Şarkışla', 'Sivrialan, Şarkışla', 'Akdamar Adası, Gevaş'];
for (const q of Q) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=4&countrycodes=tr&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' } });
    const j = r.ok ? await r.json() : [];
    if (!j.length) console.log(`ARA | ${q} | sonuç yok`);
    for (const x of j) console.log(`ARA | ${q} | ${(+x.lat).toFixed(5)},${(+x.lon).toFixed(5)} | ${x.category}/${x.type} | ${x.display_name.slice(0, 110)}`);
  } catch (e) { console.log('ARA | ' + q + ' | hata ' + e.message); }
  await sleep(1300);
}
