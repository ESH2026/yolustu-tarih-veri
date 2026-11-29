// 1) Konumu bulunamayan birkaç müze için OpenStreetMap/Wikidata'da adla arama (sonuç günlükte).
// 2) deneme/diger-aday.csv → veri/diger.json: il/ilçe (Nominatim ters arama), görsel ve Vikipedi başlığı (Wikidata).
import fs from 'node:fs';
import crypto from 'node:crypto';
const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; diger gezilecek yerler)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, opt = {}, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { ...opt, headers: { 'User-Agent': UA, Accept: 'application/json', 'Accept-Language': 'tr', ...(opt.headers || {}) } }); if (r.ok) return await r.json(); console.log('HTTP', r.status, url.slice(0, 70)); }
    catch (e) { console.log('hata', e.message); }
    await sleep(4000 * (i + 1));
  }
  return null;
}
/* 1) müze aramaları */
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const ARA = ['Kahramankazan', 'Uluborlu', 'Ahilik', 'Ahi Evran', 'Tokat Müzesi', 'Arastalı Bedesten', 'Arif Müfid', 'Mansel', 'Hacı Bektaş', 'Hacıbektaş', 'Akdamar', 'Ahtamar', 'Kahramanmaraş Müzesi', 'Kahramanmaraş Arkeoloji'];
const oq = '[out:json][timeout:120];area["ISO3166-1"="TR"][admin_level=2]->.tr;(' + ARA.map(a => `nwr["name"~"${a}",i](area.tr);`).join('') + ');out center tags;';
let oj = null; for (const m of MIRRORS) { oj = await getJSON(m, { method: 'POST', body: 'data=' + encodeURIComponent(oq), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 1); if (oj && oj.elements) break; }
for (const e of (oj ? oj.elements : [])) { const t = e.tags || {}; if (!/müze|museum|kilise|church|bedesten|külliye|türbe|dergah|tekke|ada|island/i.test((t.name || '') + ' ' + (t.tourism || '') + ' ' + (t.historic || '') + ' ' + (t.place || '') + ' ' + (t.amenity || ''))) continue; console.log(`ARA-OSM | ${t.name} | ${e.lat ?? e.center?.lat},${e.lon ?? e.center?.lon} | ${t.tourism || t.historic || t.amenity || t.place || ''} | ${e.type}/${e.id}`); }
for (const q of ['Kahramankazan 15 Temmuz', 'Uluborlu Müzesi', 'Ahilik Müzesi', 'Tokat Müzesi', 'Arif Müfid Mansel', 'Hacıbektaş Müzesi', 'Hacı Bektaş Veli Külliyesi', 'Akdamar Kilisesi', 'Kahramanmaraş Arkeoloji Müzesi']) {
  const s = await getJSON(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=tr&uselang=tr&limit=5&search=${encodeURIComponent(q)}`);
  const ids = (s && s.search || []).map(x => x.id); if (!ids.length) { console.log('ARA-WD | ' + q + ' | yok'); continue; }
  const e = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels|claims&languages=tr|en&ids=${ids.join('|')}`);
  for (const id of ids) { const it = e && e.entities[id]; const c = it && it.claims && it.claims.P625 && it.claims.P625[0].mainsnak.datavalue; console.log(`ARA-WD | ${q} | ${id} ${(it.labels.tr || it.labels.en || {}).value} | ${c ? c.value.latitude + ',' + c.value.longitude : '-'}`); }
  await sleep(500);
}
/* 2) diğer gezilecek yerler */
const lines = fs.readFileSync('deneme/diger-aday.csv', 'utf8').trim().split('\n');
const hdr = lines.shift().split(',');
const parse = l => { const o = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(cur); cur = ''; } else cur += ch; } o.push(cur); return o; };
const rows = lines.map(l => Object.fromEntries(parse(l).map((v, i) => [hdr[i], v])));
const ents = {};
for (let i = 0; i < rows.length; i += 50) {
  const ids = rows.slice(i, i + 50).map(r => r.wikidata).join('|');
  const e = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|sitelinks|labels&languages=tr|en&sitefilter=trwiki|enwiki&ids=${ids}`);
  Object.assign(ents, e ? e.entities : {}); await sleep(500);
}
const imgPath = f => { const n = f.replace(/ /g, '_'); const h = crypto.createHash('md5').update(n).digest('hex'); return `${h[0]}/${h.slice(0, 2)}/${n}`; };
const out = []; let id = 8001;
for (const r of rows) {
  const lat = +(+r.enlem).toFixed(5), lng = +(+r.boylam).toFixed(5);
  const a = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&addressdetails=1&lat=${lat}&lon=${lng}`, {}, 2); await sleep(1100);
  const ad = (a && a.address) || {};
  const il = (ad.province || ad.state || '').replace(/ İli$/, ''), ilce = ad.county || ad.town || ad.city_district || ad.municipality || '';
  if (ad.country_code && ad.country_code !== 'tr') { console.log('Türkiye dışı, atlandı:', r.ad); continue; }
  const e = ents[r.wikidata] || {}, cl = e.claims || {};
  const p18 = cl.P18 && cl.P18[0].mainsnak.datavalue ? cl.P18[0].mainsnak.datavalue.value : '';
  const s = { id: id++, n: (e.labels && e.labels.tr && e.labels.tr.value) || r.ad, il, ilce, lat, lng, c: 'ek', src: 'osm+wd', q: r.wikidata, osm: r.osm };
  if (e.sitelinks && e.sitelinks.enwiki) s.w = e.sitelinks.enwiki.title;
  if (e.sitelinks && e.sitelinks.trwiki) s.wt = e.sitelinks.trwiki.title;
  if (p18 && /\.(jpe?g|png|webp)$/i.test(p18)) s.img = imgPath(p18);
  out.push(s);
}
fs.writeFileSync('veri/diger.json', JSON.stringify(out, null, 0).replace(/\},\{/g, '},\n{'));
console.log('diger.json:', out.length, '· ili bulunan:', out.filter(s => s.il).length, '· görselli:', out.filter(s => s.img).length, '· vikipedili:', out.filter(s => s.w || s.wt).length);
