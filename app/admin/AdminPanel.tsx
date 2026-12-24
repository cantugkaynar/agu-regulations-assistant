"use client";
import { useEffect, useState } from "react";
import RefreshSection from "./RefreshSection";
import { HANDOFF_REASON, HANDOFF_STATUS_LABELS } from "@/lib/hitl";

type Stats = {
  sources: { slug: string; title: string; url: string; doc_type: string }[];
  documents: { slug: string; title: string; chunk_count: number; char_count: number; ingested_at: string; source_url: string | null }[];
  users: { id: string; email: string; kvkk_accepted_at: string | null; created_at: string }[];
  counts: { users: number; sessions: number; messages: number; thumbs_up: number; thumbs_down: number };
  errors: string[];
};

type Report = {
  id: string;
  question: string | null;
  answer: string | null;
  citations: { doc_title: string; article: string | null }[];
  reason: string;
  comment: string | null;
  status: "open" | "reviewed" | "fixed" | "rejected";
  reviewer_note: string | null;
  created_at: string;
};

const REASON_LABELS: Record<string, string> = {
  wrong_info: "Bilgi yanlış",
  wrong_source: "Kaynak yanlış",
  outdated: "Güncel değil",
  should_answer: "Cevap vermeliydi",
  should_refuse: "Reddetmeliydi",
  other: "Diğer",
};
const STATUS_LABELS: Record<Report["status"], string> = {
  open: "🟡 Açık",
  reviewed: "🔵 İncelendi",
  fixed: "🟢 Düzeltildi",
  rejected: "⚪ Reddedildi",
};

/** Tek listeden iki bölüm: öğrencilerin insana aktardığı sorular ve yanlış cevap raporları. */
function ReviewSections() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const r = await fetch("/api/admin/reports");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(d.error ?? "Raporlar alınamadı");
    setReports(d.reports);
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  async function update(id: string, status: Report["status"], reviewer_note: string | null) {
    setError(null);
    const r = await fetch("/api/admin/reports", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, reviewer_note }),
    });
    if (!r.ok) return setError((await r.json().catch(() => ({}))).error ?? "Kaydedilemedi");
    load();
  }

  return (
    <>
      {error && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{error}</div>}
      <ReviewList
        title="🙋 İnsana aktarılan sorular"
        hint="Öğrencilerin ekipten cevap istediği sorular. Yazdığınız cevabı öğrenci kendi sohbetinde görür; dışarıya e-posta gitmez."
        reports={reports?.filter((r) => r.reason === HANDOFF_REASON) ?? null}
        onUpdate={update}
      />
      <ReviewList
        title="🚩 Yanlış cevap raporları (insan incelemesi)"
        hint="Kullanıcıların bildirdiği cevaplar burada incelenir. Hatalı bulunanlar belge/test seti güncellenerek düzeltilir."
        reports={reports?.filter((r) => r.reason !== HANDOFF_REASON) ?? null}
        onUpdate={update}
      />
    </>
  );
}

type OnUpdate = (id: string, s: Report["status"], n: string | null) => void;

function ReviewList({ title, hint, reports, onUpdate }: { title: string; hint: string; reports: Report[] | null; onUpdate: OnUpdate }) {
  const [filter, setFilter] = useState<"open" | "all">("open");
  // "İnceleniyor" durumundaki aktarılan soru hâlâ cevap bekliyor, bu yüzden açık sayılır.
  const isOpen = (r: Report) => r.status === "open" || (r.reason === HANDOFF_REASON && r.status === "reviewed");
  const shown = (reports ?? []).filter((r) => filter === "all" || isOpen(r));
  const openCount = (reports ?? []).filter(isOpen).length;

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">
          {title}{" "}
          {openCount > 0 && <span className="ml-1 rounded-full bg-agu px-2 py-0.5 text-xs text-white">{openCount} açık</span>}
        </h2>
        <div className="flex gap-1 text-xs">
          {(["open", "all"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-md px-2 py-1 ${filter === f ? "bg-gray-800 text-white" : "border border-gray-300"}`}
            >
              {f === "open" ? "Açık olanlar" : "Tümü"}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        {hint}
      </p>
      {reports && !shown.length && <div className="mt-3 text-sm text-gray-400">Gösterilecek kayıt yok.</div>}
      <div className="mt-3 space-y-3">
        {shown.map((r) => (
          <ReportCard key={r.id} r={r} onUpdate={onUpdate} />
        ))}
      </div>
    </section>
  );
}

function ReportCard({ r, onUpdate }: { r: Report; onUpdate: OnUpdate }) {
  const isHandoff = r.reason === HANDOFF_REASON;
  const labels = isHandoff ? HANDOFF_STATUS_LABELS : STATUS_LABELS;
  const [note, setNote] = useState(r.reviewer_note ?? "");
  return (
    <div className="rounded-lg border border-gray-200 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
        <span>
          {labels[r.status]} · {!isHandoff && <><b>{REASON_LABELS[r.reason] ?? r.reason}</b> · </>}{new Date(r.created_at).toLocaleString("tr-TR")}
        </span>
      </div>
      {r.question && <div className="mt-2"><b>Soru:</b> {r.question}</div>}
      <details className="mt-1">
        <summary className="cursor-pointer text-gray-600">{isHandoff ? "Asistanın cevabını göster" : "Cevabı göster"}</summary>
        <div className="mt-1 whitespace-pre-wrap rounded bg-gray-50 p-2 text-xs">{r.answer}</div>
        {!!r.citations?.length && (
          <div className="mt-1 text-xs text-gray-500">
            Kaynaklar: {r.citations.map((c) => `${c.doc_title}${c.article ? " " + c.article : ""}`).join(", ")}
          </div>
        )}
      </details>
      {r.comment && <div className="mt-1 text-gray-700"><b>Kullanıcı notu:</b> {r.comment}</div>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {isHandoff ? (
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={2000}
            aria-label="Öğrenciye cevap"
            placeholder="Öğrenciye cevabınız (öğrenci bunu görecek). Dayandığınız belge ve maddeyi yazın; emin değilseniz ilgili birime yönlendirin."
            className="w-full rounded border border-gray-300 px-2 py-1 text-xs"
          />
        ) : (
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="İnceleme notu (ör. 'Takvim PDF'i güncellendi')"
            className="min-w-48 flex-1 rounded border border-gray-300 px-2 py-1 text-xs"
          />
        )}
        {(["reviewed", "fixed", "rejected", "open"] as const).map((s) => (
          <button
            key={s}
            onClick={() => onUpdate(r.id, s, note || null)}
            className={`rounded border px-2 py-1 text-xs ${r.status === s ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 hover:bg-gray-50"}`}
          >
            {labels[s]}
          </button>
        ))}
      </div>
    </div>
  );
}

type Diag = {
  vercel_env: string;
  deployment: string | null;
  gemini_key: { set: boolean; prefix: string; length: number; had_whitespace_or_quotes: boolean; looks_like: string };
  gemini_test: { ok: boolean; status?: number; message: string };
  supabase_test: { ok: boolean; message: string };
  supabase_secret: { set: boolean; prefix: string; length: number; looks_like: string };
  chat_model: string;
};

function DiagnosticsSection() {
  const [d, setD] = useState<Diag | null>(null);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const r = await fetch("/api/admin/diagnostics");
    setD(await r.json().catch(() => null));
    setBusy(false);
  }
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">🔧 Bağlantı testi</h2>
        <button onClick={run} disabled={busy} className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs hover:bg-gray-50">
          {busy ? "Test ediliyor…" : "Anahtarları test et"}
        </button>
      </div>
      {d && (
        <div className="mt-3 space-y-1 text-xs">
          <div className={d.gemini_test.ok ? "font-medium text-green-700" : "font-medium text-red-700"}>
            Gemini: {d.gemini_test.ok ? "✔ " : "✖ "}
            {d.gemini_test.message}
            {d.gemini_test.status ? ` (HTTP ${d.gemini_test.status})` : ""}
          </div>
          <div className={d.supabase_test.ok ? "font-medium text-green-700" : "font-medium text-red-700"}>
            Supabase: {d.supabase_test.ok ? "✔ " : "✖ "}
            {d.supabase_test.message}
          </div>
          <div className="text-gray-600">
            GEMINI_API_KEY: {d.gemini_key.set ? `"${d.gemini_key.prefix}…" · ${d.gemini_key.length} karakter · ${d.gemini_key.looks_like}` : "TANIMLI DEĞİL"}
            {d.gemini_key.had_whitespace_or_quotes && " · (boşluk/tırnak temizlendi)"}
          </div>
          <div className="text-gray-600">
            SUPABASE_SERVICE_ROLE_KEY: {d.supabase_secret.set ? `"${d.supabase_secret.prefix}…" · ${d.supabase_secret.length} karakter · ${d.supabase_secret.looks_like}` : "TANIMLI DEĞİL"}
          </div>
          <div className="text-gray-400">
            Ortam: {d.vercel_env} · deploy {d.deployment ?? "-"} · model {d.chat_model}
          </div>
        </div>
      )}
    </section>
  );
}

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

      <RefreshSection sources={stats.sources} onDocsChanged={load} />

      <DiagnosticsSection />

      <ReviewSections />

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
