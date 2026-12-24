export const metadata = { title: "KVKK Aydınlatma Metni · AGÜ Regulations Assistant" };

export default function KvkkPage() {
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-10 text-[15px] leading-7 text-gray-800">
      <h1 className="text-2xl font-bold">KVKK Aydınlatma Metni</h1>
      <p className="mt-1 text-sm text-gray-500">
        6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) kapsamında bilgilendirme
      </p>

      <h2 className="mt-6 font-semibold">1. Veri sorumlusu ve projenin niteliği</h2>
      <p>
        AGÜ Regulations Assistant, &quot;Thinking with AI&quot; dersi kapsamında öğrenci ekibi tarafından geliştirilmiş bir
        <b> eğitim prototipidir</b>. Abdullah Gül Üniversitesi&apos;nin resmi bir hizmeti değildir; akademik danışman veya
        Öğrenci İşleri Daire Başkanlığı&apos;nın yerine geçmez.
      </p>

      <h2 className="mt-6 font-semibold">2. Hangi veriler işlenir?</h2>
      <ul className="list-disc pl-6">
        <li><b>Hesap verisi:</b> e-posta adresi ve şifrenin tek yönlü şifrelenmiş (hash) hali — giriş yapabilmeniz için.</li>
        <li><b>Sohbet verisi:</b> yazdığınız sorular, asistanın cevapları, isteğe bağlı 👍/👎 geri bildiriminiz.</li>
        <li><b>Hata bildirimleri:</b> &quot;Yanlış cevap bildir&quot; ile gönderdiğiniz rapor (soru, cevap, seçtiğiniz neden ve açıklamanız).</li>
        <li><b>Ekibe ilettiğiniz sorular:</b> &quot;Bir insana sor&quot; ile gönderdiğiniz soru, asistanın cevabı, notunuz ve ekibin yazdığı cevap. Bunları yalnızca siz ve proje ekibi görür.</li>
        <li><b>KVKK onay zamanı:</b> bu metni onayladığınız tarih.</li>
      </ul>
      <p className="mt-2">
        T.C. kimlik numarası, öğrenci numarası, not/transkript, sağlık bilgisi gibi kişisel veya hassas veriler{" "}
        <b>istenmez</b>; mesajda bu tür veri tespit edilirse soru işlenmeden reddedilir. Sisteme üçüncü kişilere ait veri
        girmeyiniz. Kişisel veri içeren mesajlar tarayıcınızda engellenir ve sunucuya ulaşsa bile ham haliyle kaydedilmez.
        Asistanın öğrenci bilgi sistemine veya öğrenci kayıtlarına <b>erişimi yoktur</b>.
      </p>

      <h2 className="mt-6 font-semibold">3. İşleme amacı ve hukuki sebep</h2>
      <p>
        Veriler; hesabınızı oluşturmak, sohbet geçmişinizi size göstermek ve sistemin kalitesini anonim/toplu olarak
        ölçmek amacıyla, açık rızanıza (KVKK m.5/1) ve sözleşmenin ifası için zorunlu olmasına (m.5/2-c) dayanarak işlenir.
      </p>

      <h2 className="mt-6 font-semibold">4. Saklama yeri ve aktarım</h2>
      <p>
        Veriler Supabase (PostgreSQL) veritabanında, AB (Paris, eu-west-3) bölgesindeki sunucularda saklanır. Satır
        düzeyinde güvenlik (RLS) ile her kullanıcı yalnızca kendi sohbetlerini görebilir. Sorularınız, cevap üretmek için
        Google Gemini API&apos;sine gönderilir (yurt dışına aktarım); bu nedenle sorularınıza kişisel veri yazmayınız.
      </p>
      <h2 className="mt-6 font-semibold">5. Saklama süresi</h2>
      <ul className="list-disc pl-6">
        <li><b>Sohbetler:</b> son mesajdan itibaren <b>30 gün</b> sonra otomatik olarak silinir (her gece çalışan temizlik görevi).</li>
        <li><b>Hata bildirimleri ve ekibe iletilen sorular:</b> ekip incelemesi için proje süresince (en geç dönem sonu) saklanır.</li>
        <li><b>Hesap verisi:</b> siz silene kadar veya en geç proje bitiminde silinir.</li>
      </ul>

      <h2 className="mt-6 font-semibold">6. Haklarınız (KVKK m.11)</h2>
      <p>
        Verilerinizin işlenip işlenmediğini öğrenme, düzeltilmesini veya silinmesini isteme haklarına sahipsiniz.{" "}
        <a href="/hesap" className="text-agu underline">Hesabım</a> sayfasından hakkınızda saklanan verileri görebilir,
        sohbet geçmişinizi silebilir veya <b>hesabınızı ve tüm verilerinizi tek tıkla kalıcı olarak silebilirsiniz</b>.
      </p>

      <h2 className="mt-6 font-semibold">7. Sorumluluk reddi</h2>
      <p>
        Asistanın cevapları yalnızca bilgilendirme amaçlıdır. <i>Informational only — the official regulation prevails.</i>{" "}
        Nihai kararlar her zaman ilgili birim ve danışmandadır (insan denetimi / HITL).
      </p>
    </article>
  );
}
