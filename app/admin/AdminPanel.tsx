"use client";
import { useEffect, useState } from "react";

type Stats = {
  sources: { slug: string; title: string; url: string; doc_type: string }[];
  documents: { slug: string; title: string; chunk_count: number; char_count: number; ingested_at: string; source_url: string | null }[];
  users: { id: string; email: string; kvkk_accepted_at: string | null; created_at: string }[];
  counts: { users: number; sessions: number; messages: number; thumbs_up: number; thumbs_down: number };
  errors: string[];
};

export default function AdminPanel() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);

  async function load() {
    const r = await fetch("/api/admin/stats");
    const d = await r.json();
    if (!r.ok) return setError(d.error);
    setStats(d);
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  const addLog = (m: string) => setLog((l) => [...l, m]);

  async function ingest(slug: string) {
    setBusy(slug);
    addLog(`▶ ${slug} yükleniyor...`);
    const r = await fetch("/api/admin/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug }),
    });
    const d = await r.json().catch(() => ({ error: "Sunucu yanıtı okunamadı (zaman aşımı olabilir)" }));
    (d.logs ?? []).forEach(addLog);
    addLog(d.ok ? `✔ ${slug}: ${d.result.chunks} parça` : `✖ ${slug}: ${d.error}${d.hint ? " — " + d.hint : ""}`);
    setBusy(null);
    load();
  }

  async function ingestAll() {
    for (const s of stats?.sources ?? []) await ingest(s.slug);
  }

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy("upload");
    addLog(`▶ Dosya yükleniyor: ${(form.get("file") as File)?.name}`);
    const r = await fetch("/api/admin/upload", { method: "POST", body: form });
    const d = await r.json().catch(() => ({ error: "Sunucu yanıtı okunamadı" }));
    (d.logs ?? []).forEach(addLog);
    addLog(d.ok ? `✔ ${d.result.slug}: ${d.result.chunks} parça` : `✖ ${d.error}`);
    setBusy(null);
    load();
  }

  if (error) return <div className="mx-auto max-w-3xl p-6 text-red-700">{error}</div>;
  if (!stats) return <div className="p-6 text-gray-500">Yükleniyor…</div>;
  const docMap = new Map(stats.documents.map((d) => [d.slug, d]));
  const extraDocs = stats.documents.filter((d) => !stats.sources.some((s) => s.slug === d.slug));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6">
      <h1 className="text-2xl font-bold">Yönetim paneli</h1>
      {stats.errors.length > 0 && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          Veritabanı uyarısı: {stats.errors.join(" · ")} — SQL migration çalıştırıldı mı?
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ["Kayıtlı kullanıcı", stats.counts.users],
          ["Sohbet", stats.counts.sessions],
          ["Mesaj", stats.counts.messages],
          ["👍", stats.counts.thumbs_up],
          ["👎", stats.counts.thumbs_down],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-gray-200 bg-white p-4">
            <div className="text-xs text-gray-500">{k}</div>
            <div className="text-2xl font-semibold">{v}</div>
          </div>
        ))}
      </div>

      <section className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Bilgi tabanı (resmi belgeler → pgvector)</h2>
          <button
            onClick={ingestAll}
            disabled={!!busy}
            className="rounded-lg bg-agu px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
          >
            Tümünü yükle
          </button>
        </div>
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-gray-500">
            <tr>
              <th className="py-1">Belge</th>
              <th>Parça</th>
              <th>Son yükleme</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {stats.sources.map((s) => {
              const d = docMap.get(s.slug);
              return (
                <tr key={s.slug} className="border-t border-gray-100">
                  <td className="py-2">
                    <a href={s.url} target="_blank" rel="noreferrer" className="hover:underline">{s.title}</a>
                    <div className="text-xs text-gray-400">{s.slug}</div>
                  </td>
                  <td>{d?.chunk_count ?? <span className="text-gray-400">—</span>}</td>
                  <td className="text-xs text-gray-500">{d ? new Date(d.ingested_at).toLocaleString("tr-TR") : "yüklenmedi"}</td>
                  <td className="text-right">
                    <button
                      onClick={() => ingest(s.slug)}
                      disabled={!!busy}
                      className="rounded-md border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50 disabled:opacity-50"
                    >
                      {busy === s.slug ? "..." : d ? "Yeniden yükle" : "Yükle"}
                    </button>
                  </td>
                </tr>
              );
            })}
            {extraDocs.map((d) => (
              <tr key={d.slug} className="border-t border-gray-100">
                <td className="py-2">{d.title}<div className="text-xs text-gray-400">{d.slug} (elle yüklendi)</div></td>
                <td>{d.chunk_count}</td>
                <td className="text-xs text-gray-500">{new Date(d.ingested_at).toLocaleString("tr-TR")}</td>
                <td></td>
              </tr>
            ))}
          </tbody>
        </table>

        <form onSubmit={upload} className="mt-4 grid gap-2 rounded-lg bg-gray-50 p-3 text-sm md:grid-cols-6">
          <div className="md:col-span-6 font-medium">PDF / metin yükle (sunucu siteye erişemezse veya yeni belge eklemek için)</div>
          <input name="file" type="file" accept=".pdf,.txt,.md,.html" required className="md:col-span-2" />
          <select name="slug" className="rounded border border-gray-300 px-2 py-1 md:col-span-2" defaultValue="">
            <option value="">Yeni belge (başlığı aşağıya yaz)</option>
            {stats.sources.map((s) => (
              <option key={s.slug} value={s.slug}>{s.title}</option>
            ))}
          </select>
          <select name="doc_type" className="rounded border border-gray-300 px-2 py-1" defaultValue="regulation">
            <option value="regulation">Yönetmelik</option>
            <option value="directive">Yönerge</option>
            <option value="calendar">Takvim</option>
            <option value="faq">SSS</option>
          </select>
          <select name="language" className="rounded border border-gray-300 px-2 py-1" defaultValue="tr">
            <option value="tr">TR</option>
            <option value="en">EN</option>
          </select>
          <input name="title" placeholder="Belge başlığı (yeni belge için)" className="rounded border border-gray-300 px-2 py-1 md:col-span-3" />
          <input name="url" placeholder="Resmi kaynak linki (https://...agu.edu.tr/...)" className="rounded border border-gray-300 px-2 py-1 md:col-span-2" />
          <button disabled={!!busy} className="rounded bg-gray-800 px-3 py-1 text-white disabled:opacity-50">Yükle</button>
        </form>

        {log.length > 0 && (
          <pre className="mt-3 max-h-56 overflow-auto rounded-lg bg-gray-900 p-3 text-xs text-gray-100">{log.join("\n")}</pre>
        )}
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-4">
        <h2 className="font-semibold">Kayıtlı kullanıcılar</h2>
        <p className="mt-1 text-xs text-gray-500">
          E-postalar burada KVKK gereği maskelenmiştir. Tam kayıtlar Supabase panelinde <b>Authentication → Users</b> (
          <code>auth.users</code> tablosu) ve <code>public.profiles</code> tablosunda tutulur.
        </p>
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-gray-500">
            <tr><th className="py-1">E-posta</th><th>Kayıt</th><th>KVKK onayı</th></tr>
          </thead>
          <tbody>
            {stats.users.map((u) => (
              <tr key={u.id} className="border-t border-gray-100">
                <td className="py-1.5">{u.email}</td>
                <td className="text-xs text-gray-500">{new Date(u.created_at).toLocaleString("tr-TR")}</td>
                <td className="text-xs">{u.kvkk_accepted_at ? "✔ " + new Date(u.kvkk_accepted_at).toLocaleDateString("tr-TR") : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
