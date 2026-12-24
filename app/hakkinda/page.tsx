import Link from "next/link";
import { config } from "@/lib/config";
import { SOURCES, displayUrl } from "@/lib/sources";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

export const metadata = { title: "Hakkında ve Sınırlamalar · AGÜ Regulations Assistant" };

async function loadDocs() {
  try {
    const { data } = await createSupabaseAdmin().from("documents").select("slug, chunk_count, ingested_at");
    return new Map((data ?? []).map((d) => [d.slug, d]));
  } catch {
    return new Map<string, { slug: string; chunk_count: number; ingested_at: string }>();
  }
}

export default async function AboutPage() {
  const docs = await loadDocs();
  const last = [...docs.values()].map((d) => d.ingested_at).sort().at(-1);

  return (
    <article className="mx-auto w-full max-w-4xl space-y-8 px-4 py-10 text-[15px] leading-7 text-gray-800">
      <header>
        <h1 className="text-2xl font-bold">Hakkında ve Sınırlamalar</h1>
        <p className="mt-2 text-gray-600">
          AGÜ Regulations Assistant, &quot;Thinking with AI&quot; dersi kapsamında geliştirilmiş bir öğrenci projesidir.
          Abdullah Gül Üniversitesi&apos;nin resmi bir hizmeti <b>değildir</b>; akademik danışman veya Öğrenci İşleri&apos;nin
          yerine geçmez.
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold">Nasıl çalışır?</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-6">
          <li>Sorunuz önce kişisel veri filtresinden geçer. Kişisel veri varsa soru işlenmez.</li>
          <li>Soru vektöre çevrilir ve Supabase (pgvector) üzerindeki resmi belge parçaları arasında anlamsal + anahtar kelime araması yapılır.</li>
          <li>En ilgili 8 parça yapay zekâ modeline verilir. Model <b>yalnızca bu parçalardan</b> cevap üretir ve kullandığı kaynakları numarayla belirtir.</li>
          <li>Kaynaklar belge adı ve madde numarasıyla gösterilir. Etikete tıklayarak maddenin tam metnini görebilirsiniz.</li>
          <li>Kaynaklarda cevap yoksa ya da soru kişisel/belirsiz/kapsam dışıysa asistan cevap vermez ve sizi ilgili birime yönlendirir.</li>
        </ol>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Kullanılan resmi belgeler</h2>
        <p className="text-sm text-gray-500">Bilgi tabanının son güncellenmesi: {last ? new Date(last).toLocaleString("tr-TR") : "—"}</p>
        <div className="mt-2 overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500">
              <tr>
                <th className="p-2">Belge</th>
                <th className="p-2">Yürürlük / yayın</th>
                <th className="p-2">Parça</th>
                <th className="p-2">Yüklenme</th>
              </tr>
            </thead>
            <tbody>
              {SOURCES.map((s) => {
                const d = docs.get(s.slug);
                return (
                  <tr key={s.slug} className="border-t border-gray-100">
                    <td className="p-2">
                      <a href={displayUrl(s)} target="_blank" rel="noreferrer" className="text-agu hover:underline">{s.title} ↗</a>
                    </td>
                    <td className="p-2 text-xs text-gray-600">{s.published_at ?? "—"}</td>
                    <td className="p-2">{d?.chunk_count ?? "—"}</td>
                    <td className="p-2 text-xs text-gray-600">{d ? new Date(d.ingested_at).toLocaleDateString("tr-TR") : "yüklenmedi"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Neleri cevaplamaz?</h2>
        <ul className="mt-2 list-disc space-y-1 pl-6">
          <li><b>Kişisel kayıtlar:</b> notunuz, transkriptiniz, devamsızlığınız, borcunuz. Asistanın öğrenci bilgi sistemine erişimi yoktur → Öğrenci Bilgi Sistemi / Öğrenci İşleri.</li>
          <li><b>Kişisel durum değerlendirmesi:</b> &quot;Ben mezun olabilir miyim?&quot; gibi kararlar → akademik danışman / bölüm.</li>
          <li><b>Belgelerde olmayan bilgiler:</b> yemekhane menüsü, yurt ücreti, duyurular, güncel değişiklikler.</li>
          <li><b>Kapsam dışı sorular:</b> başka üniversiteler, ödev yazımı, genel sohbet, sağlık/hukuk tavsiyesi.</li>
          <li><b>Belirsiz sorular:</b> &quot;Ne zaman?&quot; gibi bağlamı olmayan sorularda açıklama ister.</li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Bilinen sınırlamalar</h2>
        <ul className="mt-2 list-disc space-y-1 pl-6">
          <li>Bilgi tabanı yalnızca yukarıdaki belgelerin yüklendiği tarihteki halini içerir. Sonradan yapılan değişiklikleri bilmez.</li>
          <li>PDF&apos;ten metin çıkarırken tablo ve biçimlendirme bozulabilir. Özellikle akademik takvim tarihlerini resmi PDF&apos;ten teyit edin.</li>
          <li>Yapay zekâ modelleri hata yapabilir. Ölçülen doğruluk oranı %100 değildir (bkz. <Link href="/eval" className="text-agu underline">Değerlendirme</Link>).</li>
          <li>Kişi başı günde {config.dailyQuestionLimit} soru sınırı vardır (ücretsiz API kotası ve kötüye kullanım koruması).</li>
          <li>
            <b>Informational only — the official regulation prevails.</b> Nihai karar her zaman ilgili birim ve danışmandadır.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Teknoloji ve yapay zekâ kullanım beyanı (AI-use disclosure)</h2>
        <ul className="mt-2 list-disc space-y-1 pl-6">
          <li><b>Cevap modeli:</b> Google Gemini <code>{config.chatModel}</code>. Model yoğunsa yedekler: {config.fallbackModels.map((m) => <code key={m} className="mr-1">{m}</code>)}</li>
          <li><b>Embedding modeli:</b> <code>{config.embeddingModel}</code> (768 boyut)</li>
          <li><b>Veritabanı:</b> Supabase PostgreSQL + pgvector (AB, Paris), Supabase Auth, satır düzeyi güvenlik (RLS)</li>
          <li><b>Arayüz ve barındırma:</b> Next.js, Vercel</li>
          <li>
            <b>Geliştirme sürecinde yapay zekâ kullanımı:</b> Uygulamanın kodu ekip tarafından yapay zekâ kodlama asistanı
            (Claude) desteğiyle yazılmıştır. Test seti yapay zekâ ile hazırlanmış ve resmi belgelerle karşılaştırılmıştır; ekip
            üyelerinin elle onayı ayrıca kaydedilir. Tüm nihai kararlar ekip üyelerine aittir.
          </li>
          <li>
            Sorularınız cevap üretmek için Google Gemini API&apos;sine gönderilir. Bu yüzden kişisel veri yazmayınız (
            <Link href="/kvkk" className="text-agu underline">KVKK</Link>).
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold">İnsan denetimi (HITL)</h2>
        <p className="mt-2">
          Her cevabın altında 👍/👎 ve <b>🚩 Yanlış cevap bildir</b> butonları vardır. Bildirimler Supabase&apos;e kaydedilir,
          ekip tarafından yönetim panelinde incelenir ve gerekirse belgeler veya test seti güncellenir.
        </p>
        <p className="mt-2">
          Cevap hazırlanırken <b>⏹ Durdur</b> ile üretimi kesebilir, cevap yetersizse <b>🙋 Bir insana sor</b> ile soruyu proje
          ekibine iletebilirsiniz. Ekibin yazdığı cevap aynı sohbette görünür. Kişisel kayıtla ilgili sorular ekibe iletilemez;
          bunlar için Öğrenci İşleri&apos;ne veya danışmanınıza başvurun.
        </p>
      </section>
    </article>
  );
}
