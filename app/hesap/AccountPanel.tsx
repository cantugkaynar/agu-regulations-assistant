"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

type Account = { email: string; created_at: string; kvkk_accepted_at: string | null; sessions: number; messages: number };

export default function AccountPanel() {
  const [acc, setAcc] = useState<Account | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const r = await fetch("/api/account");
    if (r.ok) setAcc(await r.json());
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  async function deleteChats() {
    if (!window.confirm("Tüm sohbet geçmişiniz kalıcı olarak silinsin mi?")) return;
    setBusy(true);
    const r = await fetch("/api/account?scope=chats", { method: "DELETE" });
    setBusy(false);
    if (r.ok) {
      setMsg("✅ Sohbet geçmişiniz silindi.");
      load();
    } else setError((await r.json().catch(() => ({}))).error ?? "Silinemedi");
  }

  async function deleteAccount() {
    setBusy(true);
    const r = await fetch("/api/account", { method: "DELETE" });
    if (r.ok) {
      // Tam sayfa geçişi: silinen oturumun önbelleği temizlensin.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/?hesap=silindi");
      return;
    }
    setBusy(false);
    setError((await r.json().catch(() => ({}))).error ?? "Hesap silinemedi");
  }

  if (!acc) return <div className="p-6 text-gray-500">Yükleniyor…</div>;
  const fmt = (d: string | null) => (d ? new Date(d).toLocaleString("tr-TR") : "—");

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold">Hesabım ve verilerim</h1>

      <section className="rounded-xl border border-gray-200 bg-white p-5 text-sm">
        <h2 className="mb-3 font-semibold">Hakkınızda saklanan veriler</h2>
        <dl className="grid grid-cols-[160px_1fr] gap-y-2">
          <dt className="text-gray-500">E-posta</dt>
          <dd>{acc.email}</dd>
          <dt className="text-gray-500">Kayıt tarihi</dt>
          <dd>{fmt(acc.created_at)}</dd>
          <dt className="text-gray-500">KVKK onayı</dt>
          <dd>{fmt(acc.kvkk_accepted_at)}</dd>
          <dt className="text-gray-500">Sohbet / mesaj</dt>
          <dd>
            {acc.sessions} sohbet, {acc.messages} mesaj
          </dd>
        </dl>
        <p className="mt-3 text-xs text-gray-500">
          Sohbetler son mesajdan <b>30 gün</b> sonra otomatik olarak silinir. Ayrıntılar için{" "}
          <Link href="/kvkk" className="underline">KVKK Aydınlatma Metni</Link>.
        </p>
      </section>

      {msg && <div className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{msg}</div>}
      {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      <section className="rounded-xl border border-gray-200 bg-white p-5 text-sm">
        <h2 className="font-semibold">Sohbet geçmişimi sil</h2>
        <p className="mt-1 text-gray-600">Hesabınız kalır, tüm sorularınız ve cevaplar kalıcı olarak silinir.</p>
        <button
          onClick={deleteChats}
          disabled={busy}
          className="mt-3 rounded-lg border border-gray-300 px-4 py-2 hover:bg-gray-50 disabled:opacity-50"
        >
          Sohbet geçmişimi sil
        </button>
      </section>

      <section className="rounded-xl border border-red-200 bg-red-50/40 p-5 text-sm">
        <h2 className="font-semibold text-red-700">Hesabımı ve tüm verilerimi sil (KVKK m.11)</h2>
        <p className="mt-1 text-gray-700">
          E-posta adresiniz Supabase Auth&apos;tan (<code>auth.users</code>), profiliniz, tüm sohbetleriniz, geri
          bildirimleriniz ve raporlarınız kalıcı olarak silinir. Bu işlem geri alınamaz.
        </p>
        <label className="mt-3 block text-gray-700">
          Onaylamak için <b>SİL</b> yazın:
          <input
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className="mt-1 block w-40 rounded border border-gray-300 px-2 py-1"
          />
        </label>
        <button
          onClick={deleteAccount}
          disabled={busy || confirm.trim().toLocaleUpperCase("tr-TR") !== "SİL"}
          className="mt-3 rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700 disabled:opacity-40"
        >
          Hesabımı kalıcı olarak sil
        </button>
      </section>
    </div>
  );
}
