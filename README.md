# Antik Rota – açık veri

[Antik Rota](https://github.com/ESH2026) Android uygulamasının kullandığı veri. Uygulama açılınca günde en fazla bir kez buradaki `dist/version.json` dosyasına bakar; yeni sürüm varsa listeyi indirir.

## Dosyalar

| Dosya | İçerik |
|---|---|
| `dist/sites.json` | `bakanlik`: T.C. Kültür ve Turizm Bakanlığı listesindeki ören yerleri, kaleler, kaya kiliseleri vb. (ücret, kapalı/açık durumu). `muze`: aynı listedeki müzeler ve diğer tarihi yapılar (konumları OpenStreetMap/Vikipedi'den otomatik bulundu). `ek`: Bakanlık listesinde olmayan antik kentler ve höyükler (Vikipedi/Vikiveri). |
| `dist/ev.json` | Yerlerin 30 km çevresindeki elektrikli araç şarj istasyonları ve 500 m içindeki otoparklar (OpenStreetMap). |
| `dist/version.json` | Sürüm, tarih ve son değişikliklerin özeti. |
| `veri/bakanlik.json` | Bakanlık listesinin ana kaydı (Google yer kimliği, elle eklenen notlar). |
| `veri/muzeler.json` | Müzelerin ana kaydı (Bakanlık listesindeki adı `dn`, bulunan konum). Konumu yanlışsa buradan düzeltilebilir. |
| `DEGISIKLIKLER.md` | Her güncellemede neyin değiştiği. |

Yer alanları: `id`, `n` ad, `il`, `ilce`, `lat`, `lng`, `c` tür (`antik`, `kaya`, `kale`, `hoyuk`, `muze`, `diger`), `u` giriş (`MüzeKart` / `Ücretsiz`; Vikipedi kaynaklılarda boş), `k` not (kapalı, konum yaklaşık vb.), `w` İngilizce Vikipedi maddesi, `tw` Türkçe Vikipedi maddesi, `q` Vikiveri kimliği, `pid` Google yer kimliği, `src: "w"` Vikipedi kaynaklı, `img` Wikimedia Commons görselinin yolu (küçük resim: `https://upload.wikimedia.org/wikipedia/commons/thumb/<img>/250px-<dosya adı>`; yazar ve lisans Commons sayfasında).

## Güncelleme

`.github/workflows/guncelle.yml` her gün çalışır: Bakanlığın [müze ve ören yeri ücretleri](https://dosim.ktb.gov.tr/TR-218202/muze-ve-oren-yeri-ucretleri.html) sayfasından ücret ve durum (ör. "ziyarete kapalıdır") bilgisini, Vikipedi listelerinden yeni antik kentleri alır. Şarj ve otopark verisi pazartesileri yenilenir. Bakanlık listesine yeni eklenen ören yerlerinin konumu otomatik bulunur ve "doğrulanmadı" notuyla işaretlenir.

## Kaynaklar ve lisanslar

- Bakanlık listesi: T.C. Kültür ve Turizm Bakanlığı, DÖSİMM.
- Antik kent listesi ve koordinatlar: Vikipedi (CC BY-SA 4.0) ve Vikiveri (CC0).
- Görseller: Wikimedia Commons; her görselin yazarı ve lisansı kendi Commons sayfasındadır (uygulamada yer ayrıntısında gösterilir).
- Şarj istasyonları ve otoparklar: © OpenStreetMap katkıcıları, [ODbL 1.0](https://www.openstreetmap.org/copyright). `dist/ev.json` ODbL ile paylaşılır.
- Konumlar yer yer yaklaşıktır; gitmeden önce Google Haritalar'da kontrol edin.
