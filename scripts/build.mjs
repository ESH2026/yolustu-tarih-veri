// Yolüstü Tarih açık verisi — haftalık derleyici (GitHub Actions: .github/workflows/guncelle.yml)
// 1) Bakanlık (DÖSİMM) ücret sayfasından ücret/durum (kapalı vb.) bilgisini yeniler, yeni ören yerlerini ekler.
// 2) Vikipedi "Türkiye'deki antik kentler listesi" ve "List of ancient settlements in Turkey" sayfalarından
//    Bakanlık listesinde olmayan antik kentleri ekler (koordinat: Vikipedi maddesi ya da Vikiveri P625).
// 3) Tüm yerler için OpenStreetMap şarj istasyonu ve otopark verisini derler.
// Çıktılar: dist/sites.json, dist/ev.json, dist/version.json, DEGISIKLIKLER.md
import fs from 'node:fs';
import crypto from 'node:crypto';

const UA = 'YolustuTarih/1.0 (https://github.com/ESH2026/yolustu-tarih; veri derleme)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, opt = {}, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { ...opt, headers: { 'User-Agent': UA, 'Api-User-Agent': UA, ...(opt.headers || {}) }, signal: AbortSignal.timeout(opt.timeout || 120000) });
      if (r.ok) return await r.json();
      last = 'HTTP ' + r.status; console.warn(last, url.slice(0, 140));
    } catch (e) { last = e.message; console.warn('ERR', e.message, url.slice(0, 140)); }
    await sleep(3000 * (i + 1));
  }
  throw new Error(`istek başarısız (${last}): ${url.slice(0, 140)}`);
}

/* ---------- iller ---------- */
const PROV = ['Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Aksaray', 'Amasya', 'Ankara', 'Antalya', 'Ardahan', 'Artvin', 'Aydın', 'Balıkesir', 'Bartın', 'Batman', 'Bayburt', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa', 'Çanakkale', 'Çankırı', 'Çorum', 'Denizli', 'Diyarbakır', 'Düzce', 'Edirne', 'Elazığ', 'Erzincan', 'Erzurum', 'Eskişehir', 'Gaziantep', 'Giresun', 'Gümüşhane', 'Hakkâri', 'Hatay', 'Iğdır', 'Isparta', 'İstanbul', 'İzmir', 'Kahramanmaraş', 'Karabük', 'Karaman', 'Kars', 'Kastamonu', 'Kayseri', 'Kırıkkale', 'Kırklareli', 'Kırşehir', 'Kilis', 'Kocaeli', 'Konya', 'Kütahya', 'Malatya', 'Manisa', 'Mardin', 'Mersin', 'Muğla', 'Muş', 'Nevşehir', 'Niğde', 'Ordu', 'Osmaniye', 'Rize', 'Sakarya', 'Samsun', 'Siirt', 'Sinop', 'Sivas', 'Şanlıurfa', 'Şırnak', 'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli', 'Uşak', 'Van', 'Yalova', 'Yozgat', 'Zonguldak'];
const low = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const PMAP = new Map(PROV.map(p => [low(p), p]));
for (const [a, b] of [['afyon', 'Afyonkarahisar'], ['maras', 'Kahramanmaraş'], ['antep', 'Gaziantep'], ['urfa', 'Şanlıurfa'], ['icel', 'Mersin'], ['hakkari', 'Hakkâri'], ['izmit', 'Kocaeli'], ['adapazari', 'Sakarya'], ['dersim', 'Tunceli'], ['istanbul', 'İstanbul']]) PMAP.set(a, b);
const clean = s => String(s || '').replace(/<[^>]+>/g, '').replace(/'''|''/g, '').replace(/\s*\((il|ilçe|province|district|city|şehir)\)\s*$/i, '').replace(/\s+(province|ili|ilçesi|district)$/i, '').trim();
const provOf = s => { const c = clean(s); return PMAP.get(low(c)) || PMAP.get(low(c.split(',').pop())) || null; };

/* ---------- Vikipedi tablo ayrıştırma ---------- */
async function wikitext(host, title) {
  const j = await getJSON(`https://${host}/w/api.php?action=parse&format=json&formatversion=2&prop=wikitext&redirects=1&page=${encodeURIComponent(title)}`);
  if (!j.parse) throw new Error('sayfa yok: ' + title);
  return j.parse.wikitext;
}
const LINK = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g;
const links = c => [...String(c || '').matchAll(LINK)].map(m => ({ t: m[1].trim(), l: clean(m[2] || m[1]) }));
function parseRows(text) {
  const out = [];
  for (let r of text.split(/\n\|-[^\n]*/).slice(1)) {
    r = r.split(/\n\|\}/)[0];
    const cells = [];
    for (const l of r.split('\n').filter(l => /^\s*[|!]/.test(l) && !/^\s*\|[}+]/.test(l)))
      for (const c of l.replace(/^\s*[|!]/, '').split(/\|\||!!/)) cells.push(c.trim());
    if (!cells.length) continue;
    const first = links(cells[0])[0];
    if (!first || /^(Dosya|File|Image|Resim):/i.test(first.t)) continue;
    out.push({ title: first.t, label: clean(first.l).replace(/\s*\([^)]*\)\s*$/, ''), cells });
  }
  return out;
}
/* Konum hücresinden il/ilçe: bağlantılar ya da düz metin */
function locOf(cells, isEn) {
  const cand = isEn ? cells.slice(1, 3) : [cells[cells.length - 1]];
  for (const cell of cand) {
    const parts = links(cell).map(x => x.l);
    if (!parts.length) parts.push(...clean(cell).split(/[,/]/).map(s => s.trim()).filter(Boolean));
    let il = null, ilce = null;
    for (const p of parts) { const pr = provOf(p); if (pr && !il) il = pr; }
    for (const p of parts) { const c = clean(p).split(',')[0].trim(); if (c && !provOf(c) && !ilce && c.length < 30 && !/^\d/.test(c)) ilce = c; }
    if (il) return { il, ilce: isEn ? '' : (ilce || '') };
  }
  return { il: null, ilce: '' };
}

/* ---------- Vikipedi / Vikiveri sorguları ---------- */
async function resolve(host, titles, otherLang) {
  const res = {};
  for (let i = 0; i < titles.length; i += 50) {
    const chunk = titles.slice(i, i + 50);
    let cont = null;
    do {
      const u = `https://${host}/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=coordinates|pageprops|langlinks&colimit=max&ppprop=wikibase_item&lllang=${otherLang}&lllimit=max&titles=${encodeURIComponent(chunk.join('|'))}` + (cont ? Object.entries(cont).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('') : '');
      const j = await getJSON(u);
      const map = {};
      for (const n of (j.query.normalized || [])) map[n.to] = n.from;
      for (const n of (j.query.redirects || [])) map[n.to] = map[n.from] || n.from;
      for (const p of j.query.pages || []) {
        const key = map[p.title] || p.title, o = res[key] = res[key] || { page: p.title };
        if (p.missing) o.missing = true;
        if (p.coordinates && p.coordinates[0] && !o.c) o.c = [p.coordinates[0].lat, p.coordinates[0].lon];
        if (p.pageprops && p.pageprops.wikibase_item) o.q = p.pageprops.wikibase_item;
        if (p.langlinks && p.langlinks[0]) o.ll = p.langlinks[0].title;
      }
      cont = j.continue || null;
    } while (cont);
  }
  return res;
}
async function wbEntities(ids, props = 'claims|sitelinks|labels') {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const j = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=${props}&languages=tr|en&sitefilter=trwiki|enwiki&ids=${ids.slice(i, i + 50).join('|')}`);
    for (const [id, e] of Object.entries(j.entities || {})) {
      const cl = e.claims || {}, v = p => (cl[p] || []).map(s => s.mainsnak && s.mainsnak.datavalue && s.mainsnak.datavalue.value).filter(Boolean);
      const c = v('P625')[0];
      out[id] = { c: c ? [c.latitude, c.longitude] : null, prec: c ? c.precision : null, p31: v('P31').map(x => x.id), p17: v('P17').map(x => x.id), p131: v('P131').map(x => x.id),
        tr: e.labels && e.labels.tr && e.labels.tr.value, en: e.labels && e.labels.en && e.labels.en.value,
        trw: e.sitelinks && e.sitelinks.trwiki && e.sitelinks.trwiki.title, enw: e.sitelinks && e.sitelinks.enwiki && e.sitelinks.enwiki.title };
    }
    await sleep(200);
  }
  return out;
}

const ARCH = new Set(['Q15661340', 'Q839954', 'Q148837', 'Q15217609', 'Q755017', 'Q22674925', 'Q1584134', 'Q93342462', 'Q57831', 'Q133442', 'Q2745854', 'Q109607', 'Q23413', 'Q34023', 'Q2434238', 'Q1307276']);
const HOYUK = new Set(['Q755017', 'Q1584134']);
const KALE = new Set(['Q57831', 'Q23413']);
const inTR = ([la, lo]) => la > 35.75 && la < 42.15 && lo > 25.6 && lo < 44.85;
const hav = (a, b) => { const R = 6371008.8, r = Math.PI / 180; const dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const r5 = v => Math.round(v * 1e5) / 1e5;
const STOP = /\b(antik kenti?|antik kent kalintilari|oren yeri|orenyeri|arkeolojik alani?|hoyugu|huyugu|kalesi|tiyatrosu|ancient city|archaeological site)\b/g;
const core = s => low(s).replace(STOP, ' ').replace(/\s+/g, ' ').trim();

/* ---------- 1) Bakanlık listesi (DÖSİMM ücret sayfası): ücret, durum (kapalı vb.), yeni yerler ---------- */
const DOSIM_URL = 'https://dosim.ktb.gov.tr/TR-218202/muze-ve-oren-yeri-ucretleri.html';
const BAK_FILE = 'veri/bakanlik.json';
const BASE = JSON.parse(fs.readFileSync(BAK_FILE, 'utf8'));
const MUZE_FILE = 'veri/muzeler.json';
const MUZE = fs.existsSync(MUZE_FILE) ? JSON.parse(fs.readFileSync(MUZE_FILE, 'utf8')) : [];
const today = new Date().toISOString().slice(0, 10);
const CHANGES = [];
const decode = s => String(s || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
const sentence = s => { const t = String(s || '').trim(); if (!t) return ''; const l = t.replace(/\p{Lu}{3,}/gu, w => w.toLocaleLowerCase('tr')); return l.charAt(0).toLocaleUpperCase('tr') + l.slice(1); };
const titleTR = s => String(s || '').toLocaleLowerCase('tr').replace(/(^|[\s(/-])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase('tr')).replace(/\bVe\b/g, 've').replace(/Örenyeri/g, 'Ören Yeri');
const NONMUSEUM = /oren ?yeri|orenyeri|antik kent|kale|yeralti|kilise|manastir|hoyuk|huyuk|tumulus|magara|arkeolojik|tiyatro|sarnic|kaya mezar|anit mezar|mozaik|kervansaray|kulliye|arasta|su kemer/;
const DROP = new Set(['oren', 'yeri', 'orenyeri', 'antik', 'kenti', 'kent', 've', 'muzesi', 'muze', 'alani', 'arkeolojik', 'sehri', 'merkez']);
const ph = w => w.replace(/ph/g, 'f').replace(/x/g, 'ks').replace(/th/g, 't').replace(/y/g, 'i').replace(/c/g, 'k').replace(/(.)\1+/g, '$1');
const toks = (s, il) => new Set(low(s).split(' ').filter(w => w.length > 1 && !DROP.has(w) && w !== low(il)).map(ph));
function lev(a, b) { const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; }
/* aynı ad: eşit, ortak önek (≥5 harf) ya da küçük yazım farkı (Lymra/Limyra, Kibrya/Kibyra, Aizonai/Aizanoi) */
const same = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b) || b.startsWith(a) || lev(a, b) <= (Math.min(a.length, b.length) >= 6 ? 2 : 1)));
function overlap(A, B) {
  if (!A.size || !B.size) return 0;
  let n = 0, ok = false;
  for (const a of A) if ([...B].some(b => same(a, b))) { n++; if (a.length >= 4 || A.size === 1 || B.size === 1) ok = true; }
  if (ok) return n / Math.min(A.size, B.size);
  const aj = [...A].join(''), bj = [...B].join('');
  return aj.length >= 5 && bj.length >= 5 && (aj.includes(bj) || bj.includes(aj)) ? 0.6 : 0;
}
const isSite = name => NONMUSEUM.test(low(name)) && !(/muzesi\b/.test(low(name)) && !/oren/.test(low(name)));
/* durum sütunundan kısa not: kapalı/ücretsiz/tarih bilgisi */
function condense(d) {
  const parts = [];
  for (const p of String(d || '').split(' · ')) {
    const paren = [...p.matchAll(/\(([^)]*)\)?/g)].map(m => m[1].trim()).filter(x => /kapal|acik|ucretsiz|tarih|gunleri/.test(low(x)));
    if (paren.length) parts.push(...paren);
    else if (/kapal|acik|ucretsiz|tarih|gunleri/.test(low(p))) parts.push(p.trim());
  }
  return [...new Set(parts.filter(Boolean).map(x => sentence(x.replace(/[\s.]+$/, ''))))].join(' · ');
}
const closedAll = d => { const l = low(d); return l === 'kapali' || (/ziyarete kapali/.test(l) && !/kismi|kismen|salon|bolum|tiyatro|havuz|kilise|muze/.test(l)); };

async function fetchDosim() {
  const r = await fetch(DOSIM_URL, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error('DÖSİMM HTTP ' + r.status);
  const html = await r.text();
  const rows = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const cells = [...tr.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m => decode(m[1]));
    if (cells.length < 4) continue;
    const il = provOf(cells[0]); if (!il) continue;
    rows.push({ il, name: cells[1], tc: cells[2], yab: cells[3], durum: cells.slice(4).filter(Boolean).join(' · ') });
  }
  if (rows.length < 100) throw new Error('DÖSİMM tablosu okunamadı (' + rows.length + ' satır)');
  return rows;
}
async function photonFind(q, il, tag) {
  try {
    const j = await getJSON(`https://photon.komoot.io/api/?limit=5&bbox=25.5,35.7,45,42.4${tag ? '&osm_tag=' + tag : ''}&q=${encodeURIComponent(q)}`, {}, 2);
    const f = (j.features || []).find(f => low(f.properties.state || '').includes(low(il)) || low(f.properties.county || '').includes(low(il)) || low(f.properties.city || '').includes(low(il)));
    if (f) return [f.geometry.coordinates[1], f.geometry.coordinates[0]];
  } catch (e) { /* bulunamadı */ }
  return null;
}
async function geocodeMuseum(name, il) {
  return (await photonFind(name, il, 'tourism:museum')) || (await sleep(1100), await photonFind(`${name}, ${il}`, il)) || geocode(name, il);
}
async function geocode(name, il) {
  const q = `${name.replace(/\b(Ören Yeri|Antik Kenti|Arkeolojik Alanı)\b/g, '').trim()}, ${il}`;
  /* önce Türkçe Vikipedi maddesinin koordinatı */
  try {
    const j = await getJSON(`https://tr.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrlimit=3&prop=coordinates&gsrsearch=${encodeURIComponent(name + ' ' + il)}`, {}, 2);
    const p = ((j.query && j.query.pages) || []).sort((a, b) => a.index - b.index).find(p => p.coordinates && p.coordinates[0] && overlap(toks(p.title, il), toks(name, il)) >= 0.5);
    if (p) return [p.coordinates[0].lat, p.coordinates[0].lon];
  } catch (e) { /* yok */ }
  try {
    const j = await getJSON(`https://photon.komoot.io/api/?limit=3&bbox=25.5,35.7,45,42.4&q=${encodeURIComponent(q)}`, {}, 2);
    const f = (j.features || []).find(f => low(f.properties.state || '').includes(low(il)) || low(f.properties.county || '').includes(low(il)));
    if (f) return [f.geometry.coordinates[1], f.geometry.coordinates[0]];
  } catch (e) { /* bulunamadı */ }
  return null;
}
let dosimOK = false;
try {
  const rows = await fetchDosim();
  dosimOK = true;
  console.log('DÖSİMM satırı:', rows.length);
  const used = new Set();
  /* önceden eşleşmiş adlar */
  for (const s of BASE) if (s.dn) { const i = rows.findIndex((r, k) => !used.has(k) && r.name === s.dn); if (i >= 0) { used.add(i); s._row = rows[i]; } }
  /* ilk kez: il + ad benzerliği */
  const pairs = [];
  for (const s of BASE) if (!s._row) { const A = toks(s.n, s.il); rows.forEach((r, i) => { if (used.has(i) || r.il !== s.il) return; let sc = overlap(A, toks(r.name, r.il)); if (sc >= 0.5) { if (isSite(r.name)) sc += 0.1; pairs.push([sc, s, i]); } }); }
  pairs.sort((a, b) => b[0] - a[0]);
  for (const [, s, i] of pairs) if (!s._row && !used.has(i)) { used.add(i); s._row = rows[i]; s.dn = rows[i].name; }
  for (const s of BASE) {
    const r = s._row; delete s._row;
    if (!r) { if (s.dn && !s.yok) { s.yok = today; CHANGES.push(`${s.n} (${s.il}): Bakanlık ücret listesinden çıktı`); } continue; }
    if (s.yok) delete s.yok;
    const u = low(r.tc).includes('ucretsiz') ? 'Ücretsiz' : 'MüzeKart';
    if (u !== s.u) { CHANGES.push(`${s.n} (${s.il}): ${s.u} → ${u}`); s.u = u; }
    const durum = condense(r.durum);
    if ((durum || '') !== (s.durum || '')) { CHANGES.push(`${s.n} (${s.il}): ${durum ? `"${durum}"` : 'kapalı/ücret notu kalktı'}`); if (durum) s.durum = durum; else delete s.durum; }
    if (closedAll(durum)) s.kapali = 1; else delete s.kapali;
  }
  /* listede olup uygulamada olmayan ören yeri/kale/kilise vb. */
  let nextId = Math.max(...BASE.map(s => s.id)) + 1;
  for (const [i, r] of rows.entries()) {
    if (used.has(i) || !isSite(r.name)) continue;
    const n = titleTR(r.name.replace(new RegExp('^' + r.il.toLocaleUpperCase('tr') + '[\\s-]+'), ''));
    const c = await geocode(n, r.il); await sleep(1100);
    if (!c) { console.log(`Listede yeni ama konumu bulunamadı: ${r.name} (${r.il})`); continue; }
    const near = BASE.find(x => x.il === r.il && hav([x.lat, x.lng], c) < 3000);
    if (near) { if (!near.dn) near.dn = r.name; console.log(`Yakında zaten var: ${near.n} ← ${r.name}`); continue; }
    const ln = low(r.name);
    const cat = /kale/.test(ln) ? 'kale' : /kilise|manastir|yeralti|magara/.test(ln) ? 'kaya' : 'antik';
    const s = { id: nextId++, n, il: r.il, ilce: '', lat: r5(c[0]), lng: r5(c[1]), c: cat, u: low(r.tc).includes('ucretsiz') ? 'Ücretsiz' : 'MüzeKart', dn: r.name, yeni: today, not: 'Konum otomatik bulundu, doğrulanmadı' };
    const du = condense(r.durum); if (du) s.durum = du; if (closedAll(du)) s.kapali = 1;
    BASE.push(s); CHANGES.push(`YENİ: ${n} (${r.il})`);
  }
  /* müzeler (ve listede olup ören yeri olmayan diğer yapılar): ayrı kayıt, konum bir kez bulunur */
  const firstMuze = MUZE.length === 0, byDn = new Map(MUZE.map(m => [m.dn, m])), seen = new Set();
  let nextM = Math.max(5000, ...MUZE.map(m => m.id)) + 1, addedM = 0;
  for (const [i, r] of rows.entries()) {
    if (used.has(i) || isSite(r.name) || seen.has(r.name)) continue;
    seen.add(r.name);
    const u = low(r.tc).includes('ucretsiz') ? 'Ücretsiz' : 'MüzeKart', du = condense(r.durum);
    let m = byDn.get(r.name);
    if (!m) {
      const n = titleTR(r.name).replace(/\bTbmm\b/g, 'TBMM');
      const c = await geocodeMuseum(n, r.il); await sleep(1100);
      if (!c) { console.log('Müze konumu bulunamadı:', r.name, `(${r.il})`); continue; }
      m = { id: nextM++, n, il: r.il, ilce: '', lat: r5(c[0]), lng: r5(c[1]), c: /muze/.test(low(r.name)) ? 'muze' : 'diger', u, dn: r.name };
      if (!firstMuze) { m.yeni = today; CHANGES.push(`YENİ müze: ${n} (${r.il})`); }
      MUZE.push(m); byDn.set(r.name, m); addedM++;
    } else {
      if (m.yok) delete m.yok;
      if (u !== m.u) { CHANGES.push(`${m.n} (${m.il}): ${m.u} → ${u}`); m.u = u; }
      if ((du || '') !== (m.durum || '')) CHANGES.push(`${m.n} (${m.il}): ${du ? `"${du}"` : 'kapalı/ücret notu kalktı'}`);
    }
    if (du) m.durum = du; else delete m.durum;
    if (closedAll(du)) m.kapali = 1; else delete m.kapali;
  }
  for (const m of MUZE) if (!seen.has(m.dn) && !m.yok) { m.yok = today; CHANGES.push(`${m.n} (${m.il}): Bakanlık listesinden çıktı`); }
  if (firstMuze && addedM) CHANGES.push(`Müzeler eklendi: ${addedM} müze ve tarihi yapı`);
  console.log('Müze kaydı:', MUZE.length, '· yeni:', addedM);
} catch (e) { console.warn('Bakanlık listesi güncellenemedi, eski hâli korunuyor:', e.message); }
fs.writeFileSync(MUZE_FILE, '[\n' + MUZE.map(s => JSON.stringify(s)).join(',\n') + '\n]\n');
fs.writeFileSync(BAK_FILE, '[\n' + BASE.map(s => JSON.stringify(s)).join(',\n') + '\n]\n');

/* ---------- 2) Vikipedi/Vikiveri: Bakanlık listesinde olmayan antik kentler ----------
   KAPALI (29.11.2026): liste yalnız T.C. Kültür ve Turizm Bakanlığı listesine dayanır. Yeniden açmak için WIKI=1. */
let FINAL = null;
if (process.env.WIKI !== '1') { FINAL = []; console.log('Vikipedi listesi kapalı: yalnız Bakanlık listesi kullanılıyor.'); }
else try {
const trRows = parseRows(await wikitext('tr.wikipedia.org', "Türkiye'deki antik kentler listesi"));
const enRows = parseRows(await wikitext('en.wikipedia.org', 'List of ancient settlements in Turkey'));
console.log('Vikipedi satırları: tr', trRows.length, 'en', enRows.length);
const trRes = await resolve('tr.wikipedia.org', [...new Set(trRows.map(r => r.title))], 'en');
const enRes = await resolve('en.wikipedia.org', [...new Set(enRows.map(r => r.title))], 'tr');

/* aday kayıtlar: Vikiveri kimliğine göre tekilleştir */
const C = new Map();
for (const [rows, res, isEn] of [[trRows, trRes, false], [enRows, enRes, true]]) {
  for (const r of rows) {
    const p = res[r.title]; if (!p || p.missing || !p.q) continue;
    const o = C.get(p.q) || { q: p.q, names: [], loc: null, wc: null, trw: null, enw: null };
    o.names.push(isEn ? { en: r.label } : { tr: r.label });
    const loc = locOf(r.cells, isEn); if (loc.il && (!o.loc || (!o.loc.ilce && loc.ilce))) o.loc = loc;
    if (p.c && !o.wc) o.wc = p.c;
    if (isEn) { o.enw = p.page; if (p.ll) o.trw = o.trw || p.ll; } else { o.trw = p.page; if (p.ll) o.enw = o.enw || p.ll; }
    C.set(p.q, o);
  }
}
console.log('Vikiveri kimliği olan aday:', C.size);
const WD = await wbEntities([...C.keys()]);

/* il/ilçe yedeği: P131 zinciri */
const ADM = {};
async function admFetch(ids) { const need = ids.filter(i => !(i in ADM)); if (need.length) Object.assign(ADM, await wbEntities(need, 'claims|labels')); }
async function admOf(p131) {
  let il = null, ilce = null, ids = p131.slice();
  for (let depth = 0; depth < 4 && ids.length && !il; depth++) {
    await admFetch(ids);
    const next = [];
    for (const id of ids) {
      const a = ADM[id]; if (!a) continue;
      const name = clean((a.tr || a.en || '').replace(/\s+(ili|ilçesi|Province|District)$/i, ''));
      if (a.p31.includes('Q48336')) il = il || provOf(name) || name;
      else if (a.p31.includes('Q1147395') && !ilce) ilce = name;
      next.push(...a.p131);
    }
    ids = [...new Set(next)];
  }
  return { il, ilce: ilce || '' };
}

const stats = { modern: 0, noCoord: 0, outside: 0, noIl: 0, dupBase: 0, dupNew: 0, approx: 0 };
const baseCore = BASE.map(b => ({ b, k: core(b.n), w: b.w }));
const OUT = [];
for (const o of C.values()) {
  const w = WD[o.q] || { p31: [], p17: [], p131: [] };
  if (!w.p31.some(t => ARCH.has(t))) { stats.modern++; continue; }
  if (w.p17.length && !w.p17.includes('Q43')) { stats.outside++; continue; }
  const c = o.wc || w.c; if (!c) { stats.noCoord++; continue; }
  if (!inTR(c)) { stats.outside++; continue; }
  let loc = o.loc; if (!loc || !loc.il) loc = await admOf(w.p131);
  else if (!loc.ilce && w.p131.length) { const a = await admOf(w.p131); if (a.il === loc.il && a.ilce) loc.ilce = a.ilce; }
  if (!loc.il) { stats.noIl++; continue; }
  const trName = (o.names.find(n => n.tr) || {}).tr || (w.trw && clean(w.trw).replace(/\s*\([^)]*\)$/, '')) || w.tr;
  const name = trName || (o.names.find(n => n.en) || {}).en || w.en;
  if (!name) continue;
  const enw = w.enw || o.enw || null, trw = w.trw || o.trw || null;
  /* Bakanlık listesinde varsa atla */
  const k = core(name), ke = core(enw || '');
  const dup = baseCore.find(({ b, k: bk, w: bw }) => {
    const d = hav([b.lat, b.lng], c);
    const sim = (x, y) => x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x));
    return d < 1500 || (enw && bw && bw === enw) || (d < 8000 && (sim(bk, k) || sim(bk, ke)));
  });
  if (dup) { stats.dupBase++; continue; }
  const cat = w.p31.some(t => HOYUK.has(t)) || /h[öü]y[üu]k|\btell?\b/i.test(name) ? 'hoyuk' : (w.p31.some(t => KALE.has(t)) && !w.p31.includes('Q15661340')) || /\bkale(si)?\b/i.test(name) ? 'kale' : 'antik';
  const approx = !o.wc && w.prec != null && w.prec >= 0.05;
  if (approx) stats.approx++;
  const rec = { id: 1000000 + Number(o.q.slice(1)), n: name, il: loc.il, ilce: loc.ilce || '', lat: r5(c[0]), lng: r5(c[1]), c: cat, u: '', src: 'w', q: o.q };
  if (enw) rec.w = enw; if (trw) rec.tw = trw; if (approx) rec.k = 'Konum yaklaşık';
  OUT.push(rec);
}
/* yeni kayıtlar arasında aynı yerde iki kayıt kalmasın */
OUT.sort((a, b) => (b.tw ? 1 : 0) + (b.w ? 1 : 0) - (a.tw ? 1 : 0) - (a.w ? 1 : 0));
FINAL = [];
for (const r of OUT) {
  if (FINAL.some(f => hav([f.lat, f.lng], [r.lat, r.lng]) < 250 && (core(f.n) === core(r.n) || hav([f.lat, f.lng], [r.lat, r.lng]) < 60))) { stats.dupNew++; continue; }
  FINAL.push(r);
}
FINAL.sort((a, b) => a.il.localeCompare(b.il, 'tr') || a.n.localeCompare(b.n, 'tr'));
console.log('Eklenecek yer:', FINAL.length, JSON.stringify(stats));
const byCat = {}; for (const r of FINAL) byCat[r.c] = (byCat[r.c] || 0) + 1; console.log('Türlere göre:', JSON.stringify(byCat));

} catch (e) { console.warn('Vikipedi listesi güncellenemedi, eski hâli korunuyor:', e.message); }

/* ---------- 3) OpenStreetMap: şarj istasyonları ve otoparklar ---------- */
const DIST = 'dist';
const readJSON = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const prevSites = readJSON(`${DIST}/sites.json`), prevEv = readJSON(`${DIST}/ev.json`), prevVer = readJSON(`${DIST}/version.json`) || {};
if (!FINAL) FINAL = prevSites && process.env.WIKI === '1' ? prevSites.ek : [];
/* ---------- 2b) küçük resimler: Wikimedia Commons (Vikiveri P18 > Vikipedi sayfa görseli > Commons kategorisi) ---------- */
const IMG_OK = /\.(jpe?g|webp)$/i; /* png/svg çoğunlukla harita ya da çizim */
const IMG_BAD = /\b(map|maps|karte|harita|haritas[ıi]|plan|plano|location|locator|relief|atlas|legend|lageplan|positionskarte|coin|coins|sikke|moneta|munze|münze|münzkabinett|numismatic|cng|nummus|drachm|tetradrachm|stater|obol|satrap|kings|menologion|bc|logo|flag|bayrak|diagram|drawing|circa|seal|stamp|pul|district|districts|ilçeleri|provinces|province)\b/i;
const GEO_OK = /\b(ruin|ruins|ancient|antik|archaeolog\w*|arkeoloj\w*|theat(re|er)|tiyatro\w*|temple|tapınağı|tapınak|agora|necropolis|nekropol\w*|column\w*|sütun\w*|castle|kale\w*|church|kilise\w*|tomb\w*|mezar\w*|amphitheat\w*|stadi\w*|bath\w*|hamam\w*|aqueduct|kemer\w*|höyük\w*|hüyük\w*|mound|excavation|kazı\w*|acropolis|akropol\w*|basilica|bazilika|mosaic|mozaik\w*|fortress|walls|sur|gate|kapı\w*|cistern|sarnıç\w*|monastery|manastır\w*|cave|mağara\w*|museum|müze\w*|muzesi|exhibit\w*|sergi\w*)\b/i;
const imgPath = f => { const n = String(f || '').replace(/^(File|Dosya):/i, '').replace(/ /g, '_'); if (!IMG_OK.test(n) || IMG_BAD.test(n.replace(/[_\-,.()]+/g, ' '))) return null; const h = crypto.createHash('md5').update(n).digest('hex'); return `${h[0]}/${h.slice(0, 2)}/${n}`; };
async function pageInfo(host, titles) {
  const out = {};
  for (let i = 0; i < titles.length; i += 50) {
    const chunk = titles.slice(i, i + 50);
    const j = await getJSON(`https://${host}/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageimages|pageprops&piprop=name&pilicense=free&ppprop=wikibase_item|disambiguation&titles=${encodeURIComponent(chunk.join('|'))}`);
    const map = {}; for (const n of (j.query.normalized || [])) map[n.to] = n.from; for (const n of (j.query.redirects || [])) map[n.to] = map[n.from] || n.from;
    for (const p of j.query.pages || []) {
      const bad = p.missing || p.invalid || (p.pageprops && 'disambiguation' in p.pageprops);
      out[map[p.title] || p.title] = bad ? { bad: true } : { title: p.title, file: p.pageimage || null, q: p.pageprops && p.pageprops.wikibase_item };
    }
    await sleep(150);
  }
  return out;
}
async function searchPage(host, s) {
  const q = s.n.replace(/\b(Ören Yeri|Antik Kenti|Arkeolojik Alanı)\b/g, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  try {
    const j = await getJSON(`https://${host}/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrlimit=3&prop=pageprops|pageimages&piprop=name&pilicense=free&ppprop=wikibase_item|disambiguation&gsrsearch=${encodeURIComponent(q + (host.startsWith('tr') ? ' ' + s.il : ''))}`, {}, 2);
    /* adımızdaki ayırt edici kelimelerin hepsi başlıkta olmalı (ör. "Bergama Asklepion" için yalnız "Asklepion" maddesi olmaz) */
    const mine = [...toks(s.n, s.il)];
    const ok = ((j.query && j.query.pages) || []).sort((a, b) => a.index - b.index).filter(p => {
      if (p.pageprops && 'disambiguation' in p.pageprops) return false;
      const t = [...toks(p.title.replace(/\(([^)]*)\)/g, ' $1 '), s.il)];
      return mine.length && mine.every(m => t.some(x => same(m, x)));
    });
    /* "(antik kent)", "(ören yeri)" ya da il adı geçen başlık önce */
    return ok.find(p => /\((antik|ören|arkeolojik|ancient|archaeological)|\b(antik kent|ören yeri)\b/i.test(p.title) || low(p.title).includes(low(s.il))) || ok[0] || null;
  } catch (e) { return null; }
}
const prevImg = {}; for (const s of (prevSites ? prevSites.bakanlik.concat(prevSites.muze || [], prevSites.ek) : [])) if (s.img) prevImg[s.id] = s.img;
{ const n = {}; for (const v of Object.values(prevImg)) n[v] = (n[v] || 0) + 1; for (const [id, v] of Object.entries(prevImg)) if (n[v] >= 2 || !imgPath(v.split('/').pop())) delete prevImg[id]; }
const fullImg = process.env.EV === '1' || process.env.IMG === '1' || !Object.keys(prevImg).length;
/* Elle düzeltilen Vikipedi/Wikidata eşleşmeleri (veri/wiki-duzeltme.json): { id: { w, tw, q, img } }; boş değer = yok, arama yapılmaz.
   Ör. İstanbul'daki Kız Kulesi'ne Rize'deki Kız Kalesi'nin sayfası ve fotoğrafı eşleşmişti. */
const WFIX = fs.existsSync('veri/wiki-duzeltme.json') ? JSON.parse(fs.readFileSync('veri/wiki-duzeltme.json', 'utf8')) : {};
for (const s of BASE.concat(MUZE)) { const f = WFIX[s.id]; if (!f) continue; s._fix = f; for (const k of ['w', 'tw', 'q']) if (k in f) { if (f[k]) s[k] = f[k]; else delete s[k]; } delete prevImg[s.id]; }
try {
  const ALLS = BASE.concat(MUZE.filter(m => !m.yok && !(m.c !== 'muze' && BASE.some(b => hav([b.lat, b.lng], [m.lat, m.lng]) < 2000))), FINAL);
  const need = fullImg ? ALLS : ALLS.filter(s => !prevImg[s.id]);
  for (const s of ALLS) if (!fullImg && prevImg[s.id]) s.img = prevImg[s.id];
  console.log('Görsel aranacak yer:', need.length, fullImg ? '(tam tarama)' : '(yalnız eksikler)');
  /* İngilizce madde (Bakanlık kayıtlarındaki "w" bazen yanlış: yoksa ya da anlam ayrımıysa aranır) */
  const en = await pageInfo('en.wikipedia.org', [...new Set(need.filter(s => s.w).map(s => s.w))]);
  let fixedW = 0;
  for (const s of need) {
    let p = s.w ? en[s.w] : null;
    if (s.src !== 'w' && !s._fix && (!p || p.bad)) { const f = await searchPage('en.wikipedia.org', s); await sleep(250); if (f) { p = { title: f.title, file: f.pageimage || null, q: f.pageprops && f.pageprops.wikibase_item }; if (s.w !== f.title) fixedW++; s.w = f.title; } else if (p && p.bad) { delete s.w; p = null; } }
    if (!p || p.bad) continue;
    if (!s.q && p.q) s.q = p.q; s._en = p.file;
  }
  /* Türkçe madde: Bakanlık kayıtlarında Vikiveri'den, yoksa aramayla */
  const qs0 = [...new Set(need.filter(s => s.q && !s.tw).map(s => s.q))];
  for (let i = 0; i < qs0.length; i += 50) {
    const j = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=sitelinks&sitefilter=trwiki&ids=${qs0.slice(i, i + 50).join('|')}`);
    for (const s of need) { const e = s.q && j.entities && j.entities[s.q]; if (e && e.sitelinks && e.sitelinks.trwiki && !s.tw && !s._fix) s.tw = e.sitelinks.trwiki.title; }
    await sleep(200);
  }
  for (const s of need.filter(s => s.src !== 'w' && !s.tw && !s._fix)) { const f = await searchPage('tr.wikipedia.org', s); await sleep(250); if (f) { s.tw = f.title; if (!s.q && f.pageprops) s.q = f.pageprops.wikibase_item; } }
  const tr = await pageInfo('tr.wikipedia.org', [...new Set(need.filter(s => s.tw).map(s => s.tw))]);
  for (const s of need) { const p = s.tw && tr[s.tw]; if (!p) continue; if (p.bad) { if (s.src !== 'w') delete s.tw; continue; } if (!s.q && p.q) s.q = p.q; s._tr = p.file; }
  /* Vikiveri: P18 (görsel), P373 (Commons kategorisi) */
  const qs = [...new Set(need.map(s => s.q).filter(Boolean))], wd = {};
  for (let i = 0; i < qs.length; i += 50) {
    const j = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|sitelinks&sitefilter=commonswiki&ids=${qs.slice(i, i + 50).join('|')}`);
    for (const [id, e] of Object.entries(j.entities || {})) {
      const v = p => ((e.claims || {})[p] || []).map(c => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value).filter(Boolean);
      const cw = e.sitelinks && e.sitelinks.commonswiki && e.sitelinks.commonswiki.title;
      wd[id] = { p18: v('P18'), p373: v('P373')[0] || (cw && /^Category:/.test(cw) ? cw.slice(9) : null) };
    }
    await sleep(200);
  }
  /* madde içindeki diğer fotoğraflar (yalnız jpg) */
  async function articleImages(host, list, key) {
    const titles = [...new Set(list.map(s => s[key]).filter(Boolean))], out = {};
    for (let i = 0; i < titles.length; i += 10) {
      let cont = null;
      do {
        const j = await getJSON(`https://${host}/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=images&imlimit=max&titles=${encodeURIComponent(titles.slice(i, i + 10).join('|'))}` + (cont ? '&imcontinue=' + encodeURIComponent(cont.imcontinue) : ''));
        const map = {}; for (const n of (j.query.normalized || [])) map[n.to] = n.from; for (const n of (j.query.redirects || [])) map[n.to] = map[n.from] || n.from;
        for (const p of j.query.pages || []) { const k = map[p.title] || p.title; out[k] = (out[k] || []).concat((p.images || []).map(x => x.title).filter(t => /\.jpe?g$/i.test(t))); }
        cont = j.continue || null;
      } while (cont);
      await sleep(150);
    }
    return out;
  }
  const noMain = need.filter(s => { const w = s.q && wd[s.q]; return ![...(w ? w.p18 : []), s._en, s._tr].map(imgPath).some(Boolean); });
  const aiTr = await articleImages('tr.wikipedia.org', noMain, 'tw'), aiEn = await articleImages('en.wikipedia.org', noMain, 'w');
  console.log('Madde fotoğrafı taranan yer:', noMain.length);
  /* aday görseller; birçok yerde ortak görünen görsel (konum haritası vb.) elenir */
  for (const s of need) { const w = s.q && wd[s.q]; s._p18 = new Set((w ? w.p18 : []).map(imgPath).filter(Boolean)); s._c = [...new Set([...s._p18, s._en, s._tr, ...((s.tw && aiTr[s.tw]) || []), ...((s.w && aiEn[s.w]) || [])].map(x => x && x.includes('/') && /^[0-9a-f]\//.test(x) ? x : imgPath(x)).filter(Boolean))]; s._cat = w && w.p373; }
  const freq = {}; for (const s of ALLS) for (const c of (s._c || (s.img ? [s.img] : []))) freq[c] = (freq[c] || 0) + 1;
  let fromCat = 0, fromGeo = 0;
  for (const s of need) {
    s.img = s._c.find(c => freq[c] < (s._p18.has(c) ? 3 : 2)) || null;
    if (!s.img && s._cat) {
      try {
        const j = await getJSON(`https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&list=categorymembers&cmtype=file&cmlimit=20&cmtitle=${encodeURIComponent('Category:' + s._cat)}`, {}, 2);
        const f = ((j.query && j.query.categorymembers) || []).map(m => imgPath(m.title)).find(c => c && !(freq[c] >= 3));
        if (f) { s.img = f; fromCat++; }
      } catch (e) { /* kategori yok */ }
      await sleep(250);
    }
    /* son çare: yerin 400 m çevresinde çekilmiş Commons fotoğrafları (konumu yaklaşık olanlar hariç) */
    if (!s.img && !/yaklaşık|otomatik/.test((s.k || '') + (s.not || ''))) {
      try {
        const j = await getJSON(`https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&list=geosearch&gsnamespace=6&gsradius=400&gslimit=15&gscoord=${s.lat}|${s.lng}`, {}, 2);
        const f = ((j.query && j.query.geosearch) || []).sort((a, b) => a.dist - b.dist).map(g => g.title).filter(t => /\.jpe?g$/i.test(t) && (GEO_OK.test(t.replace(/[_\-,.()]+/g, ' ')) || [...toks(s.n, s.il)].some(k => k.length >= 4 && ph(low(t)).includes(k)))).map(imgPath).find(c => c && !(freq[c] >= 2));
        if (f) { s.img = f; fromGeo++; }
      } catch (e) { /* yok */ }
      await sleep(200);
    }
    if (!s.img && !fullImg && prevImg[s.id]) s.img = prevImg[s.id];
    if (s._fix && 'img' in s._fix) { if (s._fix.img) s.img = s._fix.img; else delete s.img; }
    if (!s.img) delete s.img;
    delete s._en; delete s._tr; delete s._c; delete s._cat; delete s._p18;
  }
  console.log('Görselli yer:', ALLS.filter(s => s.img).length, '/', ALLS.length, '· kategoriden:', fromCat, '· konumdan:', fromGeo, '· düzeltilen İngilizce madde:', fixedW);
  console.log('Görseli olmayan Bakanlık yerleri:', BASE.filter(s => !s.img).map(s => s.n).join(', '));
} catch (e) { console.warn('Görseller güncellenemedi, eski hâli korunuyor:', e.message); for (const s of BASE.concat(MUZE, FINAL)) { delete s._en; delete s._tr; delete s._c; delete s._cat; delete s._p18; if (!s.img && prevImg[s.id]) s.img = prevImg[s.id]; } }

const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const EV_DEADLINE = Date.now() + 15 * 60 * 1000; /* Overpass için en fazla 15 dakika */
async function overpass(q, rounds = 2) {
  let last;
  for (let round = 0; round < rounds; round++) {
    for (const m of MIRRORS) {
      if (Date.now() > EV_DEADLINE) throw new Error('Overpass süre sınırı doldu');
      try {
        const r = await fetch(m, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(90000) });
        if (r.ok) { const j = await r.json(); if (j.elements) return j; }
        last = m + ' HTTP ' + r.status;
      } catch (e) { last = m + ' ' + e.message; }
      console.warn('Overpass:', last);
    }
    await sleep(15000);
  }
  throw new Error('Overpass kullanılamadı: ' + last);
}
/* Diğer gezilecek yerler: Bakanlık listesinde olmayan, konumu OpenStreetMap ve Wikidata'da tutarlı yerler (veri/diger.json).
   Bakanlık listesine sonradan girenler (500 m içinde) burada tekrar etmesin. */
const DIGER = fs.existsSync('veri/diger.json') ? JSON.parse(fs.readFileSync('veri/diger.json', 'utf8')) : [];
const resmi = BASE.concat(MUZE.filter(m => !m.yok));
const dig = DIGER.filter(d => d.src !== 'osm+wd' || !resmi.some(b => hav([b.lat, b.lng], [d.lat, d.lng]) < 500)) /* adı denetlenmiş (src:'wd') yerler müzenin yanında olsa da kalır */.map(({ wt, kk, ...o }) => wt ? { ...o, tw: wt } : o);
let EV = prevEv;
const doEV = process.env.EV === '1' || !prevEv;
if (!doEV) console.log('Şarj/otopark verisi bu çalıştırmada yenilenmiyor (haftalık).');
else try {
  const ALL = BASE.concat(MUZE.filter(m => !m.yok), FINAL, dig).map(s => [s.id, s.lat, s.lng]);
  const st = await overpass('[out:json][timeout:110];nwr["amenity"="charging_station"](35.7,25.5,42.2,44.9);out center tags;');
  const SC = { type2: 't2', type2_combo: 'c2', chademo: 'ch', type1: 't1', type1_combo: 'c1', type2_cable: 't2k', schuko: 'sc', tesla_supercharger: 'ts' };
  const nrm = s => String(s || '').toLocaleLowerCase('tr').replace(/[^a-z0-9çğıöşü]/g, '');
  let rows = st.elements.map(e => {
    const t = e.tags || {}; const la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon;
    if (la == null || t.access === 'private') return null;
    const sk = []; for (const k in t) { const m = k.match(/^socket:([a-z0-9_]+)$/); if (m && /^\d+$/.test(t[k])) { const o = t[`socket:${m[1]}:output`]; sk.push((SC[m[1]] || m[1]) + ':' + t[k] + (o ? ':' + (parseFloat(o) || '') : '')); } }
    let op = [t.brand, t.operator, t.network].filter(Boolean).filter((v, i, a) => !a.slice(0, i).some(w => nrm(w).includes(nrm(v)) || nrm(v).includes(nrm(w)))).join(' / ');
    const name = t.name || ''; if (name && op && nrm(name).includes(nrm(op.split(' / ')[0]))) op = '';
    return { la: Math.round(la * 1e4) / 1e4, lo: Math.round(lo * 1e4) / 1e4, name, op, sk: sk.join('|'), cap: +t.capacity || 0, cust: t.access === 'customers' };
  }).filter(Boolean);
  rows = rows.filter(r => ALL.some(([, a, b]) => Math.abs(a - r.la) < 0.3 && Math.abs(b - r.lo) < 0.4 && hav([a, b], [r.la, r.lo]) <= 30000));
  const merged = [];
  for (const r of rows) { const key = nrm(r.op || r.name); const m = merged.find(o => hav([o.la, o.lo], [r.la, r.lo]) < 40 && nrm(o.op || o.name) === key); if (m) { m.cap += r.cap; if (!m.sk) m.sk = r.sk; if (!m.name) m.name = r.name; continue; } merged.push({ ...r }); }
  const park = {};
  for (let i = 0; i < ALL.length; i += 60) {
    const chunk = ALL.slice(i, i + 60);
    let pj;
    try { pj = await overpass('[out:json][timeout:80];(' + chunk.map(([, la, lo]) => `nwr["amenity"="parking"](around:500,${la},${lo});`).join('') + ');out center tags;', 1); }
    catch (e) { console.warn('Otopark parçası atlandı, eski veri korunuyor:', e.message); for (const [id] of chunk) if (prevEv && prevEv.p && prevEv.p[id]) park[id] = prevEv.p[id]; continue; }
    const pk = pj.elements.map(e => ({ la: e.lat ?? e.center?.lat, lo: e.lon ?? e.center?.lon, t: e.tags || {} })).filter(p => p.la != null && p.t.access !== 'private');
    for (const [id, la, lo] of chunk) {
      const near = pk.map(p => ({ p, d: hav([la, lo], [p.la, p.lo]) })).filter(x => x.d <= 500).sort((a, b) => a.d - b.d);
      if (near.length) park[id] = [near.length, Math.round(near[0].d), near.some(x => x.p.t.fee === 'no') ? 1 : 0, near.some(x => x.p.t.fee === 'yes') ? 1 : 0];
    }
    await sleep(2000);
  }
  EV = { d: today, s: merged.map(r => { const a = [r.la, r.lo, r.name, r.op, r.sk, r.cap]; if (r.cust) a.push(1); return a; }), p: park };
  console.log('Şarj istasyonu:', EV.s.length, 'otoparklı yer:', Object.keys(park).length);
} catch (e) { console.warn('OpenStreetMap verisi güncellenemedi, eski hâli korunuyor:', e.message); }

/* ---------- 4) çıktı: dist/sites.json, dist/ev.json, dist/version.json, DEGISIKLIKLER.md ---------- */
const hash = o => crypto.createHash('sha1').update(JSON.stringify(o)).digest('hex').slice(0, 12);
const pub = s => { const o = { ...s }; delete o.dn; delete o.yok; delete o.kk; delete o._fix; const k = [o.durum, o.not].filter(Boolean).join(' · '); delete o.durum; delete o.not; if (k) o.k = k; return o; };
const bak = BASE.map(pub);
/* müze olmayan yapılardan Bakanlık ören yeri kaydıyla aynı yerde olanlar (ör. Ahlat Selçuklu Mezarları) tekrar etmesin */
const dupOfBase = m => m.c !== 'muze' && BASE.some(b => hav([b.lat, b.lng], [m.lat, m.lng]) < 2000);
const muz = MUZE.filter(m => !m.yok && !dupOfBase(m)).map(pub);
/* Google yer kimlikleri (veri/google-yer.json, scripts/google-yer.mjs): Google kurallarınca yalnız kimlik saklanır.
   Kimlik, eşleştirildiği nokta bugünkü koordinatın 2 km yakınındaysa eklenir; konum taşındıysa yeniden sorgulanana dek eklenmez. */
const GYER = fs.existsSync('veri/google-yer.json') ? JSON.parse(fs.readFileSync('veri/google-yer.json', 'utf8')) : {};
let gpid = 0;
for (const s of bak.concat(muz, dig)) {
  const g = GYER[s.id];
  if (s.pid || !g || !g.p || !g.k) continue;
  const [la, lo] = g.k.split(',').map(Number);
  if (hav([la, lo], [s.lat, s.lng]) <= 2000) { s.pid = g.p; gpid++; }
}
if (Object.keys(GYER).length) console.log('Google yer kimliği eklenen:', gpid);
const sitesBody = { bakanlik: bak, muze: muz, ek: FINAL, diger: dig };
const hS = hash(sitesBody), hE = hash(EV && { s: EV.s, p: EV.p });
/* Vikipedi tarafındaki değişiklikler */
if (prevSites) {
  const was = new Set(prevSites.ek.map(s => s.id)), now = new Set(FINAL.map(s => s.id));
  const add = FINAL.filter(s => !was.has(s.id)), rem = prevSites.ek.filter(s => !now.has(s.id));
  if (add.length) CHANGES.push(`Vikipedi'den ${add.length} yeni yer: ${add.slice(0, 15).map(s => s.n).join(', ')}${add.length > 15 ? '…' : ''}`);
  if (rem.length) CHANGES.push(`Vikipedi listesinden çıkan ${rem.length} yer: ${rem.slice(0, 15).map(s => s.n).join(', ')}${rem.length > 15 ? '…' : ''}`);
}
fs.mkdirSync(DIST, { recursive: true });
const ver = { ...prevVer };
const now = new Date().toISOString();
if (hS !== prevVer.hS) {
  ver.v = now; ver.hS = hS; ver.tarih = today;
  fs.writeFileSync(`${DIST}/sites.json`, JSON.stringify({ v: now, tarih: today, meta: {
    bakanlik: { kaynak: 'T.C. Kültür ve Turizm Bakanlığı – DÖSİMM müze ve ören yeri listesi', kaynakUrl: DOSIM_URL, tarih: dosimOK ? today : (prevSites && prevSites.meta && prevSites.meta.bakanlik.tarih) || today },
    diger: dig.length ? { kaynak: 'OpenStreetMap katkıcıları (ODbL) ve Wikidata (CC0); Bakanlık listesinde değil', adet: dig.length } : null,
    ek: FINAL.length ? { kaynak: "Vikipedi – Türkiye'deki antik kentler listesi", kaynakUrl: 'https://tr.wikipedia.org/wiki/T%C3%BCrkiye%27deki_antik_kentler_listesi', tarih: today, adet: FINAL.length } : null }, ...sitesBody }));
}
if (EV && hE !== prevVer.hE) { ver.v = now; ver.hE = hE; ver.evTarih = EV.d; fs.writeFileSync(`${DIST}/ev.json`, JSON.stringify(EV)); }
ver.bakanlik = bak.length; ver.muze = muz.length; ver.ek = FINAL.length; ver.diger = dig.length;
if (ver.v !== prevVer.v) {
  ver.ozet = CHANGES.length ? CHANGES.slice(0, 3).join('; ').slice(0, 200) : 'Veri yenilendi';
  fs.writeFileSync(`${DIST}/version.json`, JSON.stringify(ver, null, 1));
  const old = fs.existsSync('DEGISIKLIKLER.md') ? fs.readFileSync('DEGISIKLIKLER.md', 'utf8').split('\n## ').slice(1, 40).map(x => '## ' + x).join('\n') : '';
  const items = !old ? ['İlk sürüm: Bakanlık listesi ' + bak.length + ' yer, Vikipedi listesi ' + FINAL.length + ' yer'] : CHANGES.length ? CHANGES : ['Veri yenilendi (şarj/otopark ya da küçük düzeltmeler)'];
  fs.writeFileSync('DEGISIKLIKLER.md', `# Değişiklikler\n\n## ${today}\n\n${items.map(c => '- ' + c).join('\n')}\n\n${old}`.trimEnd() + '\n');
  if (!old) ver.ozet = items[0];
  console.log('Yeni sürüm:', ver.v, '\n' + CHANGES.join('\n'));
} else console.log('Değişiklik yok');
