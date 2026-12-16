"use client";
import { useEffect, useRef, useState } from "react";
import Markdown from "@/components/Markdown";

type Citation = {
  n: number;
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

const SUGGESTIONS = [
  "Sınav notuma itiraz etmek için ne kadar sürem var?",
  "Mezun olmak için kaç AKTS ve hangi ortalama gerekiyor?",
  "2026-2027 güz dönemi ekle-sil tarihleri ne zaman?",
  "Dersten çekilme hakkım kaç ders için geçerli?",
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

  async function loadSessions() {
    const r = await fetch("/api/sessions");
    if (r.ok) setSessions((await r.json()).sessions);
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadSessions();
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function openSession(id: string) {
    setSidebar(false);
    setSessionId(id);
    setError(null);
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
    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sessionId, message: q }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Bir hata oluştu");
      if (!sessionId) {
        setSessionId(data.session_id);
        loadSessions();
      }
      setMessages((m) => m.map((x) => (x.id === tempId ? data.message : x)));
    } catch (e) {
      setMessages((m) => m.filter((x) => x.id !== tempId));
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function feedback(id: string, rating: 1 | -1) {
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

          {messages.map((m) =>
            m.role === "user" ? (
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
                              <details key={c.n} className="group">
                                <summary className="cursor-pointer list-none rounded-md bg-red-50 px-2 py-0.5 text-xs text-agu hover:bg-red-100">
                                  📄 {c.doc_title}
                                  {c.article ? ` · ${c.article}` : ""}
                                </summary>
                                <div className="mt-1 max-w-md rounded-md border border-gray-200 bg-white p-2 text-xs text-gray-600">
                                  {c.heading && <div className="font-medium">{c.heading}</div>}
                                  <div className="whitespace-pre-wrap">{c.excerpt}…</div>
                                  {c.source_url && (
                                    <a href={c.source_url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-agu underline">
                                      Resmi belgeyi aç ↗
                                    </a>
                                  )}
                                </div>
                              </details>
                            ))}
                          </div>
                        </div>
                      )}
                      {!m.id.startsWith("tmp") && (
                        <div className="mt-2 flex gap-2 text-xs text-gray-400">
                          <button onClick={() => feedback(m.id, 1)} className="hover:text-green-600" title="Faydalı">👍</button>
                          <button onClick={() => feedback(m.id, -1)} className="hover:text-red-600" title="Hatalı">👎</button>
                        </div>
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
          <button
            disabled={busy || !input.trim()}
            className="rounded-lg bg-agu px-4 py-2 text-sm font-medium text-white hover:bg-agu-dark disabled:opacity-50"
          >
            Gönder
          </button>
        </form>
        <div className="px-3 pb-2 text-center text-[11px] text-gray-400">
          Informational only — the official regulation prevails. Kişisel konular için ilgili birime/danışmana başvurun.
        </div>
      </section>
    </div>
  );
}
