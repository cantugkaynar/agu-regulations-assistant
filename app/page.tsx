import Link from "next/link";
import { missingServerEnv } from "@/lib/config";
import { SOURCES, displayUrl } from "@/lib/sources";

export default async function Home({ searchParams }: { searchParams: Promise<{ kayit?: string; hesap?: string }> }) {
  const { kayit, hesap } = await searchParams;
  const missing = missingServerEnv();
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10">
      {hesap === "silindi" && (
        <div className="mb-6 rounded-lg border border-green-300 bg-green-50 p-4 text-sm text-green-900">
          ✅ Hesabınız ve tüm verileriniz kalıcı olarak silindi.
        </div>
      )}
      {kayit === "ok" && (
        <div className="mb-6 rounded-lg border border-green-300 bg-green-50 p-4 text-sm text-green-900">
          ✅ Kaydınız tamamlandı ve giriş yaptınız. Hemen <Link href="/chat" className="font-medium underline">soru sormaya başlayabilirsiniz</Link>.
        </div>
      )}
      {kayit === "dogrula" && (
        <div className="mb-6 rounded-lg border border-green-300 bg-green-50 p-4 text-sm text-green-900">
          ✅ Kaydınız alındı! E-posta adresinize gelen doğrulama linkine tıkladıktan sonra <Link href="/login" className="font-medium underline">giriş yapabilirsiniz</Link>.
        </div>
      )}
      {missing.length > 0 && (
        <div className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <b>Kurulum eksik:</b> şu ortam değişkenleri tanımlı değil: {missing.join(", ")}. README&apos;deki adımları izleyin.
        </div>
      )}

      <section className="grid items-center gap-8 md:grid-cols-2">
        <div>
          <h1 className="text-3xl font-bold leading-tight md:text-4xl">
            AGÜ yönetmelikleri hakkında <span className="text-agu">kaynak gösteren</span> asistan
          </h1>
          <p className="mt-4 text-gray-600">
            Ders ekle-sil, dersten çekilme, devam, mezuniyet, not/AGNO, sınav itirazı ve 2026–2027 akademik takvim
            tarihleri gibi rutin sorularınızı <b>yalnızca kamuya açık resmi AGÜ belgelerine</b> dayanarak, belge ve madde
            numarası göstererek Türkçe veya İngilizce yanıtlar.
          </p>
          <div className="mt-6 flex gap-3">
            <Link href="/chat" className="rounded-lg bg-agu px-5 py-2.5 font-medium text-white hover:bg-agu-dark">
              Soru sor
            </Link>
            <Link href="/login?mode=signup" className="rounded-lg border border-gray-300 bg-white px-5 py-2.5 font-medium hover:bg-gray-50">
              Kayıt ol
            </Link>
          </div>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="text-xs uppercase tracking-wide text-gray-400">Örnek</div>
          <div className="mt-2 rounded-lg bg-gray-100 p-3 text-sm">Sınav notuma itiraz etmek için ne kadar sürem var?</div>
          <div className="mt-3 rounded-lg border border-gray-200 p-3 text-sm">
            Not ilanından itibaren <b>5 iş günü</b> içinde itiraz edebilirsiniz; itiraz üç kişilik bir komisyonca
            değerlendirilir.
            <div className="mt-2 flex flex-wrap gap-1">
              <span className="rounded bg-red-50 px-2 py-0.5 text-xs text-agu">Lisans Yönetmeliği · MADDE 28</span>
            </div>
            <div className="mt-2 text-xs text-gray-500">ℹ️ Informational only — the official regulation prevails.</div>
          </div>
        </div>
      </section>

      <section className="mt-12 grid gap-4 md:grid-cols-3">
        {[
          ["📚 Kapalı bilgi tabanı", "Sadece resmi AGÜ yönetmelik, yönerge, akademik takvim ve öğrenci işleri SSS belgeleri kullanılır (Supabase pgvector)."],
          ["🔒 KVKK & insan denetimi", "Kişisel veri istenmez, öğrenci kayıtlarına erişilmez. Kişisel/belirsiz sorular reddedilip ilgili birime yönlendirilir."],
          ["📊 Ölçülebilir kalite", "50 soruluk test setiyle doğruluk, kaynak doğruluğu, halüsinasyon ve doğru reddetme oranları ölçülür."],
        ].map(([t, d]) => (
          <div key={t} className="rounded-xl border border-gray-200 bg-white p-5">
            <div className="font-semibold">{t}</div>
            <p className="mt-2 text-sm text-gray-600">{d}</p>
          </div>
        ))}
      </section>

      <section className="mt-12">
        <h2 className="text-lg font-semibold">Kaynak belgeler</h2>
        <ul className="mt-3 divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white text-sm">
          {SOURCES.map((s) => (
            <li key={s.slug} className="flex items-center justify-between gap-4 px-4 py-2.5">
              <span>{s.title}</span>
              <a href={displayUrl(s)} target="_blank" rel="noreferrer" className="shrink-0 text-agu hover:underline">
                kaynak ↗
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
