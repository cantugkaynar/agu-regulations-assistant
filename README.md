# AGÜ Regulations Assistant

AGÜ öğrencilerinin akademik yönetmelikler, **2026–2027 akademik takvimi** ve öğrenci işleri prosedürleri hakkındaki rutin sorularını (ders ekle-sil, dersten çekilme, devam, mezuniyet, not/AGNO, sınav itirazı, tarihler, çift anadal, değişim…) **yalnızca kamuya açık resmi AGÜ belgelerine dayanarak**, belge ve madde numarası göstererek Türkçe veya İngilizce yanıtlayan RAG (Retrieval-Augmented Generation) web uygulaması.

> Informational only — the official regulation prevails. (Bilgilendirme amaçlıdır — resmi yönetmelik esastır.)

---

## İçindekiler
1. [Mimari](#1-mimari)
2. [Veriler nerede saklanıyor?](#2-veriler-nerede-saklanıyor)
3. [Kurulum (adım adım)](#3-kurulum-adım-adım)
4. [Belgeleri yükleme (ingestion)](#4-belgeleri-yükleme-ingestion)
5. [Değerlendirme (50 soruluk test seti)](#5-değerlendirme-50-soruluk-test-seti)
6. [Güvenlik, KVKK ve insan denetimi](#6-güvenlik-kvkk-ve-insan-denetimi)
7. [Yerelde çalıştırma](#7-yerelde-çalıştırma)
8. [Sorun giderme](#8-sorun-giderme)
9. [Klasör yapısı](#9-klasör-yapısı)

---

## 1. Mimari

```
Kullanıcı (tarayıcı)
   │  Next.js web sitesi (Vercel)
   ▼
┌─────────────────────────────── Next.js API ───────────────────────────────┐
│ 1. Güvenlik filtresi: kişisel veri (TC no, öğrenci no, e-posta…) → RET     │
│ 2. Sorgu yeniden yazma: günlük/özensiz dili resmi dile çevir (TR + EN)       │
│    + soruyu vektöre çevir (Gemini embedding, 768 boyut)                     │
│ 3. Hibrit arama: pgvector benzerliği + tam metin (RRF) → en iyi 8 parça      │
│ 4. Gemini: SADECE bu parçalardan cevap, kaynak numaraları ile (JSON)         │
│ 5. Kaynak eşleme: belge adı + MADDE no + resmi link                          │
│ 6. "Informational only — the official regulation prevails" uyarısı eklenir  │
└────────────────────────────────────────────────────────────────────────────┘
   │
   ▼
Supabase (PostgreSQL + Auth + pgvector, AB/Paris)
   auth.users · profiles · chat_sessions · messages · feedback
   documents · chunks (embedding vector(768)) · eval_runs
```

| Katman | Teknoloji |
|---|---|
| Arayüz | Next.js 16 (App Router, TypeScript, Tailwind CSS) |
| Barındırma | Vercel (ücretsiz Hobby planı) |
| Kimlik doğrulama | Supabase Auth (e-posta + şifre) |
| Veritabanı | Supabase PostgreSQL, Row Level Security (RLS) |
| Vektör veritabanı | pgvector (HNSW index, cosine) + PostgreSQL tam metin arama |
| LLM | Google Gemini API — `gemini-3.5-flash-lite` (cevap + hakem), `gemini-embedding-001` (embedding) |

**Kaynak belgeler** (`data/sources.json`):

| Belge | Kaynak |
|---|---|
| AGÜ Lisans Eğitim Öğretim ve Sınav Yönetmeliği (RG 21.12.2020/31341; 18.04.2022, 05.07.2025 ve 14.12.2026 değişiklikleri işlenmiş güncel metin) | oidb-tr.agu.edu.tr |
| 2026–2027 Akademik Takvim | oidb-en.agu.edu.tr |
| Öğrenci İşleri SSS (FAQ) | oidb-en.agu.edu.tr |
| Değişim Programları Yönergesi | oidb-tr.agu.edu.tr |
| Çift Anadal (ÇAP) Yönergesi | oidb-en.agu.edu.tr |
| Yandal Yönergesi | oidb-en.agu.edu.tr |
| Muafiyet, Ders Saydırma ve İntibak Yönergesi | oidb-tr.agu.edu.tr |
| İngilizce Hazırlık Programı Yönetmeliği | oidb-tr.agu.edu.tr |

---

## 2. Veriler nerede saklanıyor?

Hoca "kayıt olduğum mail nerede, veritabanı nerede?" diye sorarsa:

| Veri | Nerede? | Supabase panelinde nasıl gösterilir? |
|---|---|---|
| Kayıt olan kullanıcıların e-postası, şifre (hash) | `auth.users` tablosu (Supabase Auth) | **Authentication → Users** veya SQL Editor: `select email, created_at from auth.users;` |
| KVKK onayı | `public.profiles` | **Table Editor → profiles** |
| Sohbet oturumları | `public.chat_sessions` | **Table Editor → chat_sessions** |
| Tüm sorular ve cevaplar (kaynaklarıyla) | `public.messages` (`citations` JSON sütunu) | **Table Editor → messages** |
| 👍/👎 geri bildirim | `public.feedback` | **Table Editor → feedback** |
| 🚩 "Yanlış cevap bildir" raporları (HITL) | `public.answer_reports` | **Table Editor → answer_reports** veya sitede **/admin** |
| 🙋 "Bir insana sor" istekleri ve ekibin cevapları | `public.answer_reports` (`reason = needs_human`) | **Table Editor → answer_reports** veya sitede **/admin** |
| Resmi belgeler | `public.documents` | **Table Editor → documents** |
| Belge parçaları ve vektörleri | `public.chunks` (`embedding vector(768)`) | **Table Editor → chunks** |
| Değerlendirme sonuçları | `public.eval_runs` | **Table Editor → eval_runs** |

Hazır kontrol sorguları: `supabase/seed_check.sql`. Uygulamadaki **/admin** sayfası da kayıtlı kullanıcıları (maskeli e-posta), belge/parça sayılarını ve mesaj istatistiklerini gösterir.

**RLS (Row Level Security):** Her kullanıcı yalnızca kendi sohbetlerini görebilir. Belgelere yazma yalnızca sunucudaki gizli `service_role` anahtarıyla yapılır.

---

## 3. Kurulum (adım adım)

Hepsi ücretsiz. Toplam ~20 dakika.

### Adım 1 — Supabase veritabanını kur
1. [supabase.com](https://supabase.com) → projeni aç.
2. Sol menü **SQL Editor → New query**.
3. Bu repodaki `supabase/migrations/0001_init.sql` dosyasının **tamamını** kopyala, yapıştır, **Run**. "Success. No rows returned" görmelisin.
4. Yeni bir query aç ve `supabase/migrations/0002_improvements.sql` dosyasını aynı şekilde çalıştır (hata raporları, 30 gün saklama görevi). Sonra `supabase/migrations/0003_handoff.sql` dosyasını da çalıştır ("Bir insana sor" özelliği).
5. **Table Editor**'da `profiles, documents, chunks, chat_sessions, messages, feedback, eval_runs, answer_reports` tablolarını görmelisin. Otomatik silme görevi **Integrations → Cron** altında `purge-old-chats` adıyla görünür.

### Adım 2 — Supabase Auth ayarları
1. **Authentication → Sign In / Providers → Email**: açık olsun.
   - **Authentication → Policies (Password)**: Minimum length **8**, "Lowercase, uppercase letters and digits" veya "letters and digits" seç (sitedeki kuralla aynı olsun).
   - Demo için **"Confirm email" seçeneğini kapat** (ücretsiz planda doğrulama maili saatte birkaç adetle sınırlı). Açık bırakırsan kullanıcı maildeki linke tıklamalı.
2. Vercel'e deploy ettikten sonra (Adım 5) **Authentication → URL Configuration**:
   - **Site URL**: `https://<senin-projen>.vercel.app`
   - **Redirect URLs**: `https://<senin-projen>.vercel.app/**`

### Adım 3 — Anahtarları topla
| Değişken | Nereden? | Gizli mi? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → **Connect** veya Project Settings → API | Hayır |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project Settings → API Keys → **Publishable key** (`sb_publishable_...`) | Hayır |
| `SUPABASE_SERVICE_ROLE_KEY` | Project Settings → API Keys → **Secret key** (`sb_secret_...`) veya legacy `service_role` | **EVET — kimseyle paylaşma, sohbete yapıştırma** |
| `GEMINI_API_KEY` | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → Create API key | **EVET** |
| `ADMIN_EMAILS` | Yönetici olacak e-posta(lar), virgülle: `ali@x.com,ayse@y.com` | Hayır |
| `GEMINI_CHAT_MODEL` (isteğe bağlı) | Varsayılan `gemini-3.5-flash-lite` | Hayır |
| `GEMINI_FALLBACK_MODELS` (isteğe bağlı) | Ana model yoğunsa denenecek modeller | Hayır |
| `DAILY_QUESTION_LIMIT` (isteğe bağlı) | Kişi başı 24 saatte soru sınırı, varsayılan 30 | Hayır |

### Adım 4 — Vercel'e deploy et
1. [vercel.com](https://vercel.com) → GitHub ile giriş yap → **Add New… → Project**.
2. `agu-regulations-assistant` reposunu **Import** et. Framework otomatik "Next.js" seçilir.
3. **Environment Variables** bölümüne Adım 3'teki değişkenleri tek tek ekle.
4. **Deploy**. 1–2 dakika sonra `https://....vercel.app` linkin hazır.
5. Adım 2.2'deki Site URL ayarını bu linkle yap.

> Değişkenleri sonradan değiştirirsen: Vercel → Project → Settings → Environment Variables → kaydet → **Deployments → … → Redeploy**.

### Adım 5 — İlk kullanım
1. Siteye gir → **Kayıt ol** (ADMIN_EMAILS'e yazdığın e-postayla). KVKK kutusunu işaretle.
2. Üst menüde **Yönetim** → **Tümünü yükle** butonuna bas. Her belge indirilir, parçalanır, vektöre çevrilip Supabase'e yazılır (her biri ~10–60 sn).
   - Bir belge "İndirilemedi" hatası verirse (agu.edu.tr bazen yurt dışı sunuculara kapalı olabilir), PDF'i tarayıcından indir ve aynı sayfadaki **PDF / metin yükle** formundan, listeden ilgili belgeyi seçerek yükle. Ya da [Bölüm 4](#4-belgeleri-yükleme-ingestion)'teki yerel script'i kullan.
3. **Sohbet** sayfasında soru sor. 🎉
4. **Değerlendirme** sayfasında **Değerlendirmeyi çalıştır** → 50 soru sırayla çalışır (~5–8 dk), metrikler hesaplanıp `eval_runs` tablosuna kaydedilir.

---

## 4. Belgeleri yükleme (ingestion)

Üç yol var:

**a) Web panelinden (en kolay):** `/admin` → "Tümünü yükle" veya tek tek "Yükle".

**b) Kendi bilgisayarından script ile** (Türkiye'den agu.edu.tr'ye erişim sorunsuz):
```bash
npm install
cp .env.example .env.local      # içine gizli anahtarları yaz
npm run ingest                  # tüm belgeler
npm run ingest -- akademik-takvim-2026-2027   # tek belge
npm run ingest -- --dry         # veritabanına yazmadan parçalamayı göster
```

**c) Elle PDF ekleme:** PDF'i `data/local/` klasörüne koy (ayrıntı: `data/local/README.md`) ve `npm run ingest` çalıştır. Yeni resmi belge eklemek için en kolay yol budur.

**Parçalama (chunking) mantığı:** Yönetmelik ve yönergeler **MADDE bazında** bölünür (madde başlığı korunur, çok uzun maddeler fıkra "(n)" sınırlarından bölünür). Böylece her cevap "Lisans Yönetmeliği · MADDE 28" gibi kaynak gösterebilir. Takvim satır bazlı, SSS soru bazlı bölünür.

---

## 5. Değerlendirme (50 soruluk test seti)

Test seti: `data/eval/testset.json` — **40 cevaplanabilir** (yönetmelik, takvim, SSS, yönergeler; TR+EN) + **10 reddedilmesi gereken** (kişisel kayıt, kişisel veri, kapsam dışı, kaynakta olmayan, belirsiz) soru.

| Metrik | Tanım | Hedef |
|---|---|---|
| Doğruluk (accuracy) | Doğru cevaplanan / cevaplanabilir sorular (gereksiz ret = yanlış) | ≥ %85 |
| Kaynak doğruluğu | Beklenen belge **ve** madde numarasını gösteren / cevaplanan sorular | ≥ %90 |
| Halüsinasyon | Kaynaklarda olmayan bilgi içeren / tüm cevaplar | ≤ %5 |
| Doğru reddetme | Reddedilen / reddedilmesi gereken sorular | ≥ %90 |

Doğruluk ve halüsinasyon **LLM-as-judge** ile ölçülür: ikinci bir Gemini çağrısı, modelin cevabını ekibin yazdığı beklenen cevapla ve getirilen kaynak metinle karşılaştırır. Kaynak doğruluğu ise kural tabanlıdır (belge slug + MADDE eşleşmesi).

**G17 etiketi:** "notum ne zaman açıklanır" sorusu Round 1'de "reddetmeli" idi, artık "cevaplanabilir" (genel tarihi verir, kişisel notu göremediğini söyler). Gerekçe `label_note` alanında; sonuç iki etikete göre de raporlanır. Hakem de artık soruyu cevaplamak için gereken bir koşul eksikse cevabı yanlış sayar; bu yüzden puanlar önceki çalıştırmalardan daha sıkıdır.

**Günlük dil test seti** (`data/eval/testset_gunluk.json`, 18 soru): "kanka finaller ne zmn", "agno nasil hesaplaniyo" gibi yazım hatalı, Türkçe karaktersiz, argolu sorular. `/eval` sayfasında "Günlük dil" sekmesinden veya `npm run eval -- --set=gunluk` ile çalıştırılır. Asistan bu soruları önce Gemini ile resmi dile çevirir (query rewriting, `lib/rewrite.ts`), sonra orijinal + düzeltilmiş + Türkçe/İngilizce anahtar kelime sorgularıyla arar. Kapatmak için `RAG_QUERY_REWRITE=off`.

Çalıştırma: `/eval` sayfası (yönetici) veya `npm run eval` (sonuçlar `eval-results/*.md` olarak da yazılır — rapora doğrudan tablo olarak eklenebilir).

### ⚠️ Ekip görevi: test setini manuel doğrulayın
Proje gereği test seti **manuel doğrulanmış** olmalı. Her sorunun `expected_answer`, `expected_source` ve `expected_article` alanlarını resmi PDF'le karşılaştırın, doğruysa `"verified": true` yapın; yanlışsa düzeltin. Kendi anket sorularınızı da aynı formatta ekleyebilirsiniz. Bu işi ekip üyeleri arasında bölüp Team Log'a yazabilirsiniz.

> Not: Test seti 23.12.2026'da yapay zekâ (Claude) ile güncel resmi metinlere göre kontrol edildi ve 13 beklenen cevap düzeltildi. Bu bir insan doğrulaması değildir; ekip üyeleri kendi kontrollerini yapınca `verified: true` yazmalıdır. Yönetmelik yeniden değişirse [ÖİDB yönetmelik sayfasındaki](https://oidb-tr.agu.edu.tr/yoenetmelik) güncel PDF bağlantısını `data/sources.json` dosyasına yazın, belgeyi yeniden yükleyin ve ilgili soruları tekrar kontrol edin.

---

## 6. Güvenlik, KVKK ve insan denetimi

- **Kişisel veri filtresi** (`lib/guardrails.ts`): T.C. kimlik no, öğrenci no, e-posta, telefon, IBAN veya "notum/transkriptim/arkadaşımın notları" gibi kişisel kayıt soruları **LLM'e hiç gönderilmeden** reddedilir ve ÖİDB/danışmana yönlendirilir.
- **Kaynak dışı cevap yok:** Model yalnızca getirilen parçalardan cevap verir; benzerlik eşiğin altındaysa veya model kaynak numarası vermezse cevap otomatik olarak reddedilir.
- **Reddetme kategorileri:** `not_found`, `personal`, `ambiguous`, `out_of_scope`, `personal_data` — her biri ilgili birime yönlendirme içerir.
- **Uyarı:** Her cevabın sonuna "Informational only — the official regulation prevails." eklenir (veritabanına da bu şekilde kaydedilir).
- **KVKK aydınlatma metni** `/kvkk` sayfasında; kayıt sırasında onay zorunlu ve onay zamanı `profiles.kvkk_accepted_at`'e yazılır.
- **RLS:** kullanıcılar sadece kendi sohbetlerini görür/siler. Gizli anahtarlar sadece sunucuda kullanılır, tarayıcıya gönderilmez.
- **Kişisel veri tarayıcıda da engellenir:** öğrenci no / T.C. no / telefon / e-posta yazılırsa mesaj hiç gönderilmez, yazarken uyarı çıkar; sunucuya ulaşsa bile ham haliyle kaydedilmez.
- **Günlük soru limiti:** kişi başı 24 saatte 30 soru (`DAILY_QUESTION_LIMIT`) — spam ve ücretsiz API kotası koruması.
- **Şifre kuralı:** en az 8 karakter, harf + rakam.
- **Tıklanabilir kaynak:** madde etiketine tıklayınca asistanın kullandığı resmi metin açılır.
- **Saklama süresi:** sohbetler son mesajdan 30 gün sonra `pg_cron` ile otomatik silinir (`purge_old_chats`).
- **Silme hakkı:** `/hesap` sayfasından sohbet geçmişi veya hesap + tüm veriler (auth.users dahil) tek tıkla silinir.
- **HITL:** Asistan karar vermez; nihai karar her zaman danışman/ilgili birimdedir. 👍/👎 ve **🚩 Yanlış cevap bildir** raporları `/admin` sayfasında ekip tarafından incelenip "incelendi / düzeltildi / reddedildi" olarak işaretlenir.
- **Durdurma (interruptibility):** Cevap hazırlanırken **⏹ Durdur** Gemini çağrısını en geç yaklaşık 1 saniye içinde iptal eder. Yarım cevap gösterilmez; `messages` tablosuna `refusal_reason = stopped` kaydı düşer. **↻ Tekrar sor** aynı soruyu yeniden gönderir. Durdurulan soru günlük limite sayılır, sonraki soruların bağlamına katılmaz.
- **İnsana aktarma (escalation):** Öğrenci reddedilen veya yetersiz bulduğu cevabı **🙋 Bir insana sor** ile kuyruğa gönderir. Yönetici `/admin` sayfasında cevabı kendisi yazar, öğrenci cevabı sohbetinde görür. Cevap yazılmadan soru kapatılamaz. Dışarıya e-posta gitmez. Kişisel veri/kişisel kayıt soruları aktarılamaz.
- **Şeffaflık:** `/hakkinda` sayfası kullanılan belgeleri, son güncelleme tarihini, sınırlamaları, modelleri ve yapay zekâ kullanım beyanını gösterir.

---

## 7. Yerelde çalıştırma

```bash
npm install
cp .env.example .env.local   # anahtarları doldur
npm run dev                  # http://localhost:3000
```
Yerelde e-posta doğrulama linkleri için Supabase **Redirect URLs**'e `http://localhost:3000/**` ekleyin.

Diğer komutlar: `npm run build`, `npm run lint`, `npm run typecheck`, `npm run ingest`, `npm run eval`.

---

## 8. Sorun giderme

| Sorun | Çözüm |
|---|---|
| Ana sayfada "Kurulum eksik" uyarısı | Vercel'de ortam değişkenlerini ekleyip **Redeploy** edin. |
| "Gemini API hatası 429" | Ücretsiz katman dakika/gün limiti doldu; mesaj hangisi olduğunu yazar. `/admin` sayfasındaki "Belgeleri yenile ve testleri çalıştır" dakikalık limitte bekleyip sürer, günlük limitte durur ve sonra kaldığı yerden devam eder. Değerlendirmede istekler arası bekleme var; gerekirse `EVAL_DELAY_MS=8000`. |
| "Gemini API hatası 404 model not found" | `GEMINI_CHAT_MODEL` değerini [güncel model listesine](https://ai.google.dev/gemini-api/docs/models) göre değiştirin (ör. `gemini-3.1-flash-lite`). |
| "match_chunks" hatası | SQL migration çalıştırılmamış. Adım 1'i tekrar yapın. |
| Kayıt sonrası giriş olmuyor ("Email not confirmed") | Maildeki linke tıklayın veya Supabase'de "Confirm email"i kapatın; Authentication → Users'dan kullanıcıyı elle onaylayabilirsiniz. |
| Doğrulama linki localhost'a gidiyor | Authentication → URL Configuration → Site URL'yi Vercel adresinize ayarlayın. |
| /admin "yönetici yetkisi gerekiyor" | `ADMIN_EMAILS` değişkenine e-postanızı yazıp redeploy edin. |
| Belge "İndirilemedi" | PDF'i tarayıcıdan indirip /admin'deki yükleme formunu veya `data/local` + `npm run ingest` kullanın. |
| Cevaplar hep "bulamadım" | Belgeler yüklenmemiş olabilir (/admin'de parça sayısına bakın). Gerekirse `RAG_MIN_SIMILARITY=0.25`. |

---

## 9. Klasör yapısı

```
app/
  page.tsx               Ana sayfa
  login/                 Giriş / kayıt (KVKK onayı)
  chat/                  Sohbet ekranı (geçmiş, kaynaklar, 👍/👎)
  admin/                 Yönetim: belge yükleme, kullanıcılar, istatistik
  eval/                  Değerlendirme paneli
  kvkk/                  KVKK aydınlatma metni
  hakkinda/              Hakkında ve sınırlamalar, AI-use beyanı
  hesap/                 Hesabım: verilerimi gör / sil
  api/chat               RAG sohbet API'si
  api/sessions           Sohbet geçmişi
  api/admin/*            Belge yükleme, istatistik
  api/eval/*             Değerlendirme
lib/
  rag.ts                 RAG çekirdeği (arama + Gemini + kaynak + uyarı)
  guardrails.ts          Kişisel veri filtresi, dil tespiti
  gemini.ts              Gemini REST istemcisi (embedding + JSON cevap)
  ingest.ts, chunking.ts Belge indirme, PDF/HTML okuma, MADDE bazlı parçalama
  eval.ts                Test seti çalıştırma, LLM hakem, metrikler
  supabase/              Supabase istemcileri
data/
  sources.json           Resmi kaynak listesi
  eval/testset.json      50 soruluk test seti
  local/                 Elle eklenecek PDF'ler
scripts/                 npm run ingest / npm run eval
supabase/migrations/     SQL şeması (tablolar, RLS, pgvector, arama fonksiyonu)
proxy.ts                 Oturum yenileme + korumalı sayfalar
```
