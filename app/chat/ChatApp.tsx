"use client";
import { useEffect, useRef, useState } from "react";
import Markdown from "@/components/Markdown";
import { checkGuardrails } from "@/lib/guardrails";
import { HANDOFF_REASON, HANDOFF_STATUS_LABELS, STOPPED, STOPPED_TEXT, canEscalate, type Handoff } from "@/lib/hitl";

type Citation = {
  n: number;
  chunk_id?: number;
  doc_slug: string;
  doc_title: string;
  article: string | null;
  heading: string | null;
  source_url: string | null;
  excerpt: string;
};
type Msg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  refused?: boolean;
  refusal_reason?: string | null;
  pending?: boolean;
};
type Session = { id: string; title: string; updated_at: string };
type SourceView = {
  title: string;
  article: string | null;
  heading: string | null;
  content: string;
  source_url: string | null;
  published_at?: string | null;
  loading?: boolean;
  note?: string;
};

const REPORT_REASONS: [string, string][] = [
  ["wrong_info", "Bilgi yanlış"],
  ["wrong_source", "Kaynak / madde yanlış"],
  ["outdated", "Güncel değil"],
  ["should_answer", "Cevap vermesi gerekirdi"],
  ["should_refuse", "Cevap vermemesi gerekirdi"],
  ["other", "Diğer"],
];

const PII_WARNING =
  "⚠️ Mesajında kişisel veri var gibi görünüyor (öğrenci no, T.C. kimlik no, telefon, e-posta, IBAN). KVKK gereği mesaj gönderilmedi. Lütfen kişisel bilgileri çıkarıp tekrar yaz.";

const SUGGESTIONS = [
  "Sınav notuma itiraz etmek için ne kadar sürem var?",
  "Mezun olmak için kaç AKTS ve hangi ortalama gerekiyor?",
  "2026-2027 güz dönemi ekle-sil tarihleri ne zaman?",
  "Dersten çekilme hakkım kaç ders için geçerli?",
  "Sağlık raporumu kaç gün içinde teslim etmeliyim?",
  "Çift anadala başvurmak için ortalama kaç olmalı?",
  "How is the GPA calculated?",
  "When do Spring 2027 classes start?",
];

export default function ChatApp() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sidebar, setSidebar] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const tmpCounter = useRef(0);
  const [source, setSource] = useState<SourceView | null>(null);
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [handoffFor, setHandoffFor] = useState<string | null>(null);
  const [handoffs, setHandoffs] = useState<Handoff[]>([]);
  // Üretilmekte olan cevap; "Durdur" bunu kullanır.
  const running = useRef<{ controller: AbortController; ids: Record<string, string> } | null>(null);
  const [stopping, setStopping] = useState(false);
  const [reported, setReported] = useState<Record<string, boolean>>({});
  const [voted, setVoted] = useState<Record<string, 1 | -1>>({});
  const [remaining, setRemaining] = useState<number | null>(null);
  const liveGuard = input.trim().length > 5 ? checkGuardrails(input) : null;
  const piiLive = !!liveGuard && !liveGuard.ok && liveGuard.category === "personal_data";

  async function loadSessions() {
    const r = await fetch("/api/sessions");
    if (r.ok) setSessions((await r.json()).sessions);
  }
  async function loadHandoffs() {
    const r = await fetch("/api/handoffs");
    if (r.ok) setHandoffs((await r.json()).handoffs);
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadSessions();
    loadHandoffs();
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function openSession(id: string) {
    setSidebar(false);
    setSessionId(id);
    setError(null);
    loadHandoffs();
    const r = await fetch(`/api/sessions/${id}`);
    if (r.ok) setMessages((await r.json()).messages);
  }

  function newChat() {
    setSessionId(null);
    setMessages([]);
    setError(null);
    setSidebar(false);
  }

  async function deleteSession(id: string) {
    if (!confirm("Bu sohbet kalıcı olarak silinsin mi?")) return;
    await fetch(`/api/sessions/${id}`, { method: "DELETE" });
    if (id === sessionId) newChat();
    loadSessions();
  }

  async function send(text?: string) {
    const q = (text ?? input).trim();
    if (!q || busy) return;
    // Kişisel veri içeren mesaj tarayıcıdan hiç gönderilmez (KVKK).
    const g = checkGuardrails(q);
    if (!g.ok && g.category === "personal_data") {
      setError(PII_WARNING);
      return;
    }
    setInput("");
    setError(null);
    setBusy(true);
    tmpCounter.current += 1;
    const tempId = `tmp-${tmpCounter.current}`;
    setMessages((m) => [
      ...m,
      { id: tempId + "u", role: "user", content: q },
      { id: tempId, role: "assistant", content: "", pending: true },
    ]);
    const controller = new AbortController();
    const ids = {
      session_id: sessionId ?? crypto.randomUUID(),
      question_id: crypto.randomUUID(),
      answer_id: crypto.randomUUID(),
    };
    running.current = { controller, ids };
    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          new_session_id: ids.session_id,
          question_id: ids.question_id,
          answer_id: ids.answer_id,
          message: q,
        }),
        signal: controller.signal,
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Bir hata oluştu");
      if (!sessionId) {
        setSessionId(data.session_id);
        loadSessions();
      }
      setMessages((m) => m.map((x) => (x.id === tempId ? data.message : x)));
      if (typeof data.remaining_today === "number") setRemaining(data.remaining_today);
    } catch (e) {
      if (controller.signal.aborted) {
        await recordStop(ids, tempId);
      } else {
        setMessages((m) => m.filter((x) => x.id !== tempId));
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      running.current = null;
      setStopping(false);
      setBusy(false);
    }
  }

  function stop() {
    if (!running.current) return;
    setStopping(true);
    running.current.controller.abort();
  }

  /** Durdurmayı sunucuya bildirir. Cevap o anda zaten hazırsa sunucu hazır cevabı döndürür, o gösterilir. */
  async function recordStop(ids: Record<string, string>, tempId: string) {
    let message: Msg = { id: tempId, role: "assistant", content: STOPPED_TEXT, refusal_reason: STOPPED };
    try {
      const r = await fetch("/api/chat/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ids),
        signal: AbortSignal.timeout(10_000),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      message = d.message;
      if (!sessionId) {
        setSessionId(ids.session_id);
        loadSessions();
      }
    } catch {
      setError("Cevap ekranda durduruldu ama sunucuya bildirilemedi. Cevap sohbet geçmişinde yine de görünebilir.");
    }
    setMessages((m) => m.map((x) => (x.id === tempId ? message : x)));
  }

  async function sendHandoff(e: React.FormEvent<HTMLFormElement>, messageId: string) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    const r = await fetch("/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message_id: messageId, reason: HANDOFF_REASON, comment: f.get("comment") }),
    });
    if (r.ok) {
      setHandoffFor(null);
      loadHandoffs();
    } else {
      const d = await r.json().catch(() => ({}));
      setError(d.error ?? "Soru ekibe iletilemedi");
    }
  }

  async function openSource(c: Citation) {
    const base = {
      title: c.doc_title,
      article: c.article,
      heading: c.heading,
      source_url: c.source_url,
    };
    if (!c.chunk_id) {
      setSource({ ...base, content: c.excerpt, note: "Kısa alıntı gösteriliyor." });
      return;
    }
    setSource({ ...base, content: "", loading: true });
    const r = await fetch(`/api/chunks/${c.chunk_id}`);
    const d = await r.json().catch(() => null);
    if (!r.ok || !d) {
      setSource({ ...base, content: c.excerpt, note: d?.error ?? "Tam metin alınamadı, kısa alıntı gösteriliyor." });
      return;
    }
    setSource({
      ...base,
      content: d.content,
      article: d.article,
      heading: d.heading,
      source_url: d.document?.source_url ?? c.source_url,
      published_at: d.document?.published_at,
    });
  }

  async function sendReport(e: React.FormEvent<HTMLFormElement>, messageId: string) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await fetch("/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message_id: messageId, reason: f.get("reason"), comment: f.get("comment") }),
    });
    if (r.ok) {
      setReported((x) => ({ ...x, [messageId]: true }));
      setReportFor(null);
    } else {
      const d = await r.json().catch(() => ({}));
      setError(d.error ?? "Rapor gönderilemedi");
    }
  }

  async function feedback(id: string, rating: 1 | -1) {
    setVoted((v) => ({ ...v, [id]: rating }));
    await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message_id: id, rating }),
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 gap-4 px-2 py-4 md:px-4" style={{ height: "calc(100vh - 110px)" }}>
      {/* Kenar çubuğu: sohbet geçmişi (Supabase'den) */}
      <aside
        className={`${sidebar ? "fixed inset-0 z-20 block bg-white p-4" : "hidden"} w-full shrink-0 overflow-y-auto rounded-xl border border-gray-200 bg-white p-3 md:static md:block md:w-64`}
      >
        <div className="mb-3 flex items-center justify-between">
          <button onClick={newChat} className="w-full rounded-lg bg-agu py-2 text-sm font-medium text-white hover:bg-agu-dark">
            + Yeni sohbet
          </button>
          {sidebar && (
            <button onClick={() => setSidebar(false)} className="ml-2 px-2 text-xl md:hidden">×</button>
          )}
        </div>
        <div className="text-xs font-medium uppercase text-gray-400">Geçmiş</div>
        <ul className="mt-2 space-y-1">
          {sessions.map((s) => (
            <li key={s.id} className="group flex items-center gap-1">
              <button
                onClick={() => openSession(s.id)}
                className={`flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-gray-100 ${s.id === sessionId ? "bg-gray-100 font-medium" : ""}`}
                title={s.title}
              >
                {s.title}
              </button>
              <button
                onClick={() => deleteSession(s.id)}
                className="px-1 text-gray-400 opacity-0 hover:text-red-600 group-hover:opacity-100"
                title="Sil"
              >
                🗑
              </button>
            </li>
          ))}
          {!sessions.length && <li className="px-2 text-sm text-gray-400">Henüz sohbet yok</li>}
        </ul>
        {!!handoffs.length && (
          <>
            <div className="mt-4 text-xs font-medium uppercase text-gray-400">Ekibe sorduklarım</div>
            <ul className="mt-2 space-y-1">
              {handoffs.map((h) => (
                <li key={h.id}>
                  <details className="rounded-md px-2 py-1.5 text-sm hover:bg-gray-50">
                    <summary className="cursor-pointer">
                      <span className="text-xs">{HANDOFF_STATUS_LABELS[h.status]}</span>
                      <span className="block truncate" title={h.question ?? ""}>{h.question ?? "Soru"}</span>
                    </summary>
                    <div className="mt-1 whitespace-pre-wrap break-words text-xs text-gray-700">
                      {h.reply ?? "Ekip henüz cevap yazmadı."}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>

      {/* Sohbet alanı */}
      <section className="flex min-w-0 flex-1 flex-col rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2 md:hidden">
          <button onClick={() => setSidebar(true)} className="text-sm text-gray-600">☰ Geçmiş</button>
          <button onClick={newChat} className="text-sm text-agu">+ Yeni</button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {!messages.length && (
            <div className="mx-auto max-w-xl py-8 text-center">
              <h2 className="text-xl font-semibold">Merhaba! 👋</h2>
              <p className="mt-2 text-sm text-gray-600">
                AGÜ yönetmelikleri, 2026–2027 akademik takvim ve öğrenci işleri prosedürleri hakkında sorabilirsin.
                Türkçe veya İngilizce yazabilirsin. Lütfen kişisel bilgi (öğrenci no, T.C. no, not vb.) yazma.
              </p>
              <div className="mt-6 grid gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    className="rounded-lg border border-gray-200 px-3 py-2 text-left text-sm hover:border-agu hover:bg-red-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) =>
            m.refusal_reason === STOPPED ? (
              <div key={m.id} className="flex items-center gap-3 text-sm text-gray-500">
                <span>{STOPPED_TEXT}</span>
                {messages[i - 1]?.role === "user" && (
                  <button
                    onClick={() => send(messages[i - 1].content)}
                    disabled={busy}
                    className="rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50 disabled:opacity-50"
                  >
                    ↻ Tekrar sor
                  </button>
                )}
              </div>
            ) : m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-agu px-4 py-2 text-sm text-white whitespace-pre-wrap">
                  {m.content}
                </div>
              </div>
            ) : (
              <div key={m.id} className="flex justify-start">
                <div
                  className={`max-w-[90%] rounded-2xl rounded-bl-sm border px-4 py-3 text-sm ${m.refused ? "border-amber-200 bg-amber-50" : "border-gray-200 bg-gray-50"}`}
                >
                  {m.pending ? (
                    <span className="animate-pulse text-gray-500">Resmi belgelerde aranıyor…</span>
                  ) : (
                    <>
                      {m.refused && (
                        <div className="mb-1 text-xs font-medium text-amber-700">⚠️ Yanıt verilemedi / yönlendirme</div>
                      )}
                      <Markdown text={m.content} />
                      {!!m.citations?.length && (
                        <div className="mt-3 border-t border-gray-200 pt-2">
                          <div className="mb-1 text-xs font-medium text-gray-500">Kaynaklar</div>
                          <div className="flex flex-wrap gap-1.5">
                            {m.citations.map((c) => (
                              <button
                                key={c.n}
                                onClick={() => openSource(c)}
                                className="rounded-md bg-red-50 px-2 py-0.5 text-left text-xs text-agu hover:bg-red-100"
                                title="Madde metnini aç"
                              >
                                📄 {c.doc_title}
                                {c.article ? ` · ${c.article}` : ""} ↗
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {!m.id.startsWith("tmp") && (
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-gray-400">
                          <button
                            onClick={() => feedback(m.id, 1)}
                            className={voted[m.id] === 1 ? "text-green-600" : "hover:text-green-600"}
                            title="Faydalı"
                          >
                            👍
                          </button>
                          <button
                            onClick={() => feedback(m.id, -1)}
                            className={voted[m.id] === -1 ? "text-red-600" : "hover:text-red-600"}
                            title="Faydalı değil"
                          >
                            👎
                          </button>
                          {reported[m.id] ? (
                            <span className="text-green-600">✔ Bildirildi, ekip inceleyecek</span>
                          ) : (
                            <button
                              onClick={() => setReportFor(reportFor === m.id ? null : m.id)}
                              className="hover:text-agu"
                            >
                              🚩 Yanlış cevap bildir
                            </button>
                          )}
                          {canEscalate(m.refusal_reason) && !handoffs.some((h) => h.message_id === m.id) && (
                            <button
                              onClick={() => setHandoffFor(handoffFor === m.id ? null : m.id)}
                              className={m.refused ? "rounded border border-amber-300 bg-white px-2 py-1 font-medium text-amber-800 hover:bg-amber-100" : "hover:text-agu"}
                            >
                              🙋 Bir insana sor
                            </button>
                          )}
                        </div>
                      )}
                      {handoffs
                        .filter((h) => h.message_id === m.id)
                        .map((h) => (
                          <div key={h.id} className="mt-2 rounded-lg border border-blue-200 bg-blue-50 p-2 text-xs text-blue-900">
                            <div className="font-medium">🙋 Ekibe iletildi · {HANDOFF_STATUS_LABELS[h.status]}</div>
                            <div className="mt-1 whitespace-pre-wrap">
                              {h.reply ?? "Ekipten biri inceleyecek. Cevap burada ve sol menüdeki “Ekibe sorduklarım” altında görünecek."}
                            </div>
                          </div>
                        ))}
                      {handoffFor === m.id && (
                        <form
                          onSubmit={(e) => sendHandoff(e, m.id)}
                          className="mt-2 space-y-2 rounded-lg border border-gray-200 bg-white p-2 text-xs"
                        >
                          <div className="font-medium text-gray-700">Bu soruyu proje ekibinden bir kişiye ilet</div>
                          <textarea
                            name="comment"
                            maxLength={1000}
                            rows={2}
                            aria-label="Ekibe not"
                            placeholder="İsteğe bağlı: neyi öğrenmek istiyorsun? (kişisel bilgi yazma)"
                            className="w-full rounded border border-gray-300 px-2 py-1"
                          />
                          <div className="flex gap-2">
                            <button className="rounded bg-agu px-3 py-1 text-white">Ekibe ilet</button>
                            <button type="button" onClick={() => setHandoffFor(null)} className="rounded border border-gray-300 px-3 py-1">
                              Vazgeç
                            </button>
                          </div>
                          <div className="text-gray-400">
                            Soru, asistanın cevabı ve notun ekibe gider. Ekip Öğrenci İşleri değildir; resmi işlem için ilgili birime başvur.
                          </div>
                        </form>
                      )}
                      {reportFor === m.id && (
                        <form
                          onSubmit={(e) => sendReport(e, m.id)}
                          className="mt-2 space-y-2 rounded-lg border border-gray-200 bg-white p-2 text-xs"
                        >
                          <div className="font-medium text-gray-700">Bu cevapta ne yanlış?</div>
                          <select name="reason" className="w-full rounded border border-gray-300 px-2 py-1" defaultValue="wrong_info">
                            {REPORT_REASONS.map(([v, l]) => (
                              <option key={v} value={v}>{l}</option>
                            ))}
                          </select>
                          <textarea
                            name="comment"
                            maxLength={1000}
                            rows={2}
                            placeholder="İsteğe bağlı açıklama (kişisel bilgi yazmayın)"
                            className="w-full rounded border border-gray-300 px-2 py-1"
                          />
                          <div className="flex gap-2">
                            <button className="rounded bg-agu px-3 py-1 text-white">Gönder</button>
                            <button type="button" onClick={() => setReportFor(null)} className="rounded border border-gray-300 px-3 py-1">
                              Vazgeç
                            </button>
                          </div>
                          <div className="text-gray-400">Raporlar ekip tarafından incelenir (insan denetimi).</div>
                        </form>
                      )}
                    </>
                  )}
                </div>
              </div>
            ),
          )}
          {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          <div ref={bottom} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className="flex gap-2 border-t border-gray-100 p-3"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Sorunu yaz… (ör. Yaz okulu ne zaman başlıyor?)"
            maxLength={1500}
            className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-agu"
          />
          {busy ? (
            <button
              key="stop"
              type="button"
              onClick={stop}
              disabled={stopping}
              className="rounded-lg border border-agu px-4 py-2 text-sm font-medium text-agu hover:bg-red-50 disabled:opacity-50"
            >
              {stopping ? "Durduruluyor…" : "⏹ Durdur"}
            </button>
          ) : (
            <button
              key="send"
              disabled={!input.trim()}
              className="rounded-lg bg-agu px-4 py-2 text-sm font-medium text-white hover:bg-agu-dark disabled:opacity-50"
            >
              Gönder
            </button>
          )}
        </form>
        {piiLive && (
          <div className="mx-3 mb-2 rounded-md bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
            ⚠️ Kişisel veri (öğrenci no, T.C. no, telefon, e-posta) yazmayın, bu mesaj gönderilmeyecek.
          </div>
        )}
        <div className="px-3 pb-2 text-center text-[11px] text-gray-400">
          {remaining !== null && <span className="mr-1">Bugün kalan soru hakkı: {remaining} ·</span>}
          Informational only — the official regulation prevails. Kişisel konular için ilgili birime/danışmana başvurun.
        </div>
      </section>

      {/* Kaynak metni penceresi */}
      {source && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-3" onClick={() => setSource(null)}>
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 p-4">
              <div>
                <div className="text-xs text-gray-500">{source.title}{source.published_at ? ` · ${source.published_at}` : ""}</div>
                <div className="font-semibold">
                  {source.article ?? "Kaynak metin"}
                  {source.heading && source.heading !== source.article ? ` — ${source.heading}` : ""}
                </div>
              </div>
              <button onClick={() => setSource(null)} className="text-2xl leading-none text-gray-400 hover:text-gray-700">×</button>
            </div>
            <div className="overflow-y-auto whitespace-pre-wrap p-4 text-sm leading-6 text-gray-800">
              {source.loading ? <span className="animate-pulse text-gray-500">Yükleniyor…</span> : source.content}
              {source.note && <div className="mt-2 text-xs text-gray-400">{source.note}</div>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 p-3 text-xs text-gray-500">
              <span>Bu metin asistanın cevabı oluştururken kullandığı resmi belge parçasıdır.</span>
              {source.source_url && (
                <a href={source.source_url} target="_blank" rel="noreferrer" className="rounded bg-agu px-3 py-1.5 text-white">
                  Resmi belgenin tamamı ↗
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
