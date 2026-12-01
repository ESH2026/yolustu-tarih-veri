// Google yer kimliği (place ID) eşleştirmesi → veri/google-yer.json
//
// Google Haritalar Platformu kurallarına göre Google verilerinden yalnız yer kimliği süresiz saklanabilir.
// Bu yüzden Google'ın döndürdüğü ad ve koordinat yalnız o anki eşleşme denetiminde kullanılır; hiçbir dosyaya
// ya da günlüğe yazılmaz. Uygulama kimliği yalnız "Yol tarifi / Haritada aç" bağlantılarında ve açık/kapalı
// bilgisinde kullanır; listedeki koordinatlar OpenStreetMap / Wikidata / Bakanlık kaynaklı kalır.
//
// Anahtar: GOOGLE_PLACES_KEY (depo sırrı; Places API (New) açık, uygulama kısıtlaması olmayan anahtar).
// Yalnız kimliği olmayan ya da koordinatı son sorgudan beri değişen yerler sorgulanır.
// Google günlük sorgu sınırına takılınca durur, bulunanları kaydeder; kalanlar sonraki günlük çalıştırmada sorgulanır.
// Ortam: LIMIT (en çok kaç sorgu, varsayılan 1000), ONLY (virgülle kimlik listesi), FORCE=1 (eşleşmeyenleri yeniden dene).
import fs from 'node:fs';

const KEY = process.env.GOOGLE_PLACES_KEY;
const OUT = 'veri/google-yer.json';
const R = 6371008.8, rad = Math.PI / 180;
export const hav = (a, b) => { const x = Math.sin((b[0] - a[0]) * rad / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };

/* ---------- ad karşılaştırma ---------- */
export const norm = s => (s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['ve', 'ile', 'st', 'the', 'of']);
/* Yer türünü anlatan genel sözcükler (ilk 5 harfle karşılaştırılır): tek başına eşleşme için yetmez */
const GENEL = ['muze', 'kale', 'cami', 'kilis', 'antik', 'kent', 'oren', 'yeri', 'tarih', 'turbe', 'kopru', 'han', 'hani', 'kerva', 'medre', 'kulli',
  'manas', 'magar', 'evi', 'evler', 'anit', 'etnog', 'arkeo', 'aziz', 'acik', 'hava', 'alani', 'alan', 'harab', 'hamam', 'sehir', 'yeral', 'kaya',
  'mezar', 'sapel', 'ulu', 'buyuk', 'kucuk', 'eski', 'yeni', 'kervan', 'sarayi', 'saray', 'kosk', 'konak', 'kule', 'surla', 'sur', 'hoyuk', 'tumul',
  'zaviy', 'mesci', 'cesme', 'bedes', 'carsi', 'kemer', 'su', 'vadis', 'koyu', 'mahal', 'tepe', 'tepes', 'ataturk', 'kultu', 'merke', 'ana', 'sanat', 'resim',
  'tabia', 'doga', 'bilim', 'ii', 'i'];
const p5 = t => t.slice(0, 5);
const genel = t => GENEL.some(g => g.length >= 4 ? t.startsWith(g) || p5(t) === p5(g) : t === g);
const tok = (s, skip) => norm(s).split(' ').filter(t => t.length >= 2 && !STOP.has(t) && !skip.has(t));
const ed1 = (a, b) => { /* en çok bir harf farkı (Clandras ~ Klandras) */
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, f = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++f > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return f + (a.length - i) + (b.length - j) <= 1;
};
const same = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a) || p5(a) === p5(b))) || (Math.min(a.length, b.length) >= 6 && ed1(a, b));
/* yapı türü aileleri: ikisi de tür söylüyor ve hiç örtüşmüyorsa (türbe ↔ cami) eşleşme reddedilir; müze ve külliye her türü kapsar */
const AILE = [['muze', 'muze'], ['kale', 'kale'], ['hisar', 'kale'], ['cami', 'cami'], ['mesci', 'cami'], ['kilis', 'kilise'], ['manas', 'kilise'], ['sapel', 'kilise'],
  ['turbe', 'turbe'], ['kumbe', 'turbe'], ['kopru', 'kopru'], ['kerva', 'han'], ['medre', 'medrese'], ['kulli', 'kulliye'], ['magar', 'magara'], ['hamam', 'hamam'],
  ['kosk', 'kosk'], ['konak', 'kosk'], ['antik', 'oren'], ['oren', 'oren'], ['harab', 'oren'], ['hoyuk', 'oren'], ['tumul', 'oren'], ['cesme', 'cesme'], ['carsi', 'carsi'], ['bedes', 'carsi']];
const aile = T => new Set(T.flatMap(t => AILE.filter(([k]) => t.startsWith(k)).map(([, f]) => f)).concat(T.filter(t => t === 'han' || t === 'hani').map(() => 'han')));
const celisir = (A, B) => { const a = aile(A), b = aile(B); if (!a.size || !b.size) return false; for (const w of ['muze', 'kulliye']) if (a.has(w) || b.has(w)) return false; return ![...a].some(f => b.has(f)); };

/** Bizim kaydımız (s) ile Google adayının adı ve uzaklığı → kabul / uzak / yok */
export function judge(s, gName, d) {
  const skip = new Set(tok((s.il || '') + ' ' + (s.ilce || ''), new Set()));
  let A = tok(s.n, skip), B = tok(gName, skip);
  if (!A.length) { A = tok(s.n, new Set()); B = tok(gName, new Set()); } /* ad yalnız il/ilçe adından oluşuyor (Karkamış) */
  if (!A.length || !B.length || celisir(A, B)) return { ok: false };
  const D = A.filter(t => !genel(t));
  const ortak = A.filter(t => B.some(u => same(t, u))).length;
  const ortakD = D.filter(t => B.some(u => same(t, u))).length;
  const oran = ortak / A.length, oranB = B.filter(u => A.some(t => same(t, u))).length / B.length;
  /* yalnız genel sözcüklerden oluşan adlar (Amasya Müzesi ~ Amasya Arkeoloji Müzesi): hepsi geçiyor ve 300 m içinde */
  const adUyar = ortakD >= 1 || (D.length === 0 && oran >= 0.6 && oranB >= 0.6) || (D.length === 0 && oran === 1 && d <= 300 && B.every(genel));
  if (adUyar && d <= 2000) return { ok: true, puan: ortakD * 10 + oran + oranB - d / 1e5 };
  if (adUyar && d <= 30000) return { ok: false, uzak: true };
  return { ok: false };
}

async function search(s) {
  const q = norm(s.n).includes(norm(s.il)) ? s.n : `${s.n}, ${s.ilce ? s.ilce + ', ' : ''}${s.il}`;
  const body = { textQuery: q, languageCode: 'tr', regionCode: 'TR', pageSize: 5, locationBias: { circle: { center: { latitude: s.lat, longitude: s.lng }, radius: 5000 } } };
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST', signal: AbortSignal.timeout(30000),
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': 'places.id,places.displayName,places.location' },
        body: JSON.stringify(body)
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j.places || [];
      const msg = (j.error && (j.error.status + ': ' + j.error.message)) || ('HTTP ' + r.status);
      if (r.status === 429 && /RESOURCE_EXHAUSTED/.test(msg)) throw Object.assign(new Error(msg), { fatal: true, kota: true });
      if (r.status === 400 || r.status === 403) throw Object.assign(new Error(msg), { fatal: true });
      console.warn('Google:', msg);
    } catch (e) { if (e.fatal) throw e; console.warn('Google:', e.message); }
    await new Promise(r => setTimeout(r, 3000 * (i + 1)));
  }
  return null;
}

async function main() {
  if (!KEY) {
    console.log('GOOGLE_PLACES_KEY sırrı tanımlı değil: GitHub → Settings → Secrets and variables → Actions → New repository secret.');
    process.exit(process.env.GITHUB_EVENT_NAME === 'schedule' ? 0 : 1);
  }
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
  const S = JSON.parse(fs.readFileSync('dist/sites.json', 'utf8'));
  const all = [].concat(S.bakanlik, S.muze || [], S.diger || []);
  const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',').map(Number)) : null;
  const LIMIT = +process.env.LIMIT || 1000, FORCE = process.env.FORCE === '1';
  const kOf = s => `${s.lat},${s.lng}`;
  const todo = all.filter(s => {
    if (ONLY) return ONLY.has(s.id);
    if (s.pid) return false;
    const g = prev[s.id];
    if (!g) return true;
    const [la, lo] = g.k.split(',').map(Number);
    if (hav([la, lo], [s.lat, s.lng]) > 50) return true; /* konum değişti */
    return FORCE && !g.p;
  }).slice(0, LIMIT);
  console.log(`Sorgulanacak ${todo.length} yer (toplam ${all.length}, kayıtlı kimlik ${Object.values(prev).filter(g => g.p).length})`);
  const today = new Date().toISOString().slice(0, 10);
  const say = { ok: 0, uzak: 0, yok: 0 };
  const save = () => fs.writeFileSync(OUT, '{\n' + Object.entries(prev).sort((a, b) => a[0] - b[0]).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n');
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { save(); process.exit(1); }); /* iptal edilse de bulunanlar kalsın */
  let n = 0;
  for (const s of todo) {
    let res;
    try { res = await search(s); }
    catch (e) { if (!e.kota) { save(); throw e; } console.log('Google günlük sorgu sınırı doldu; kalan yerler bir sonraki çalıştırmada sorgulanacak.'); break; }
    if (++n % 10 === 0) save();
    if (res === null) { console.log(`HATA ${s.id} ${s.n}`); continue; }
    let best = null, uzak = null;
    for (const p of res) {
      if (!p.location) continue;
      const d = hav([s.lat, s.lng], [p.location.latitude, p.location.longitude]);
      const v = judge(s, p.displayName && p.displayName.text, d);
      if (v.ok && (!best || v.puan > best.puan)) best = { id: p.id, d, puan: v.puan };
      else if (v.uzak && (!uzak || d < uzak)) uzak = d;
    }
    prev[s.id] = { p: best ? best.id : null, k: kOf(s), t: today };
    if (best) { say.ok++; console.log(`TAMAM ${s.id} ${Math.round(best.d)} m · ${s.n}${best.d > 500 ? ' — 500 m üstü: konumumuzu OSM/Wikidata ile denetle' : ''}`); }
    else if (uzak) { say.uzak++; prev[s.id].u = 1; console.log(`UZAK ${s.id} ${(uzak / 1000).toFixed(1)} km · ${s.n} (${s.il}) — konumumuzu OSM/Wikidata ile yeniden denetle`); }
    else { say.yok++; console.log(`YOK ${s.id} · ${s.n} (${s.il})`); }
    await new Promise(r => setTimeout(r, 120));
  }
  save();
  console.log(`Sonuç: ${say.ok} eşleşti, ${say.uzak} uzakta benzer ad (kimlik yazılmadı), ${say.yok} bulunamadı.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exit(1); });
