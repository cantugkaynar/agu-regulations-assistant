# Yerel belgeler

Bu klasöre `.pdf`, `.txt` veya `.md` uzantılı resmi AGÜ belgelerini koyabilirsiniz.
`npm run ingest` çalıştırıldığında `sources.json` listesine ek olarak bunlar da yüklenir.

Dosya adı belge kimliği (slug) olarak kullanılır. Başlık ve kaynak linki vermek için
aynı adla bir `.json` dosyası ekleyin, örneğin `ekle-sil-yonergesi.pdf` için `ekle-sil-yonergesi.json`:

```json
{ "title": "AGÜ Ders Ekle-Sil Yönergesi", "url": "https://...", "doc_type": "directive", "language": "tr" }
```

Sadece kamuya açık resmi belgeleri koyun. Kişisel veri içeren hiçbir belge eklemeyin (KVKK).
