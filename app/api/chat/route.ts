import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api";
import { answerQuestion } from "@/lib/rag";

export const maxDuration = 120;

export async function POST(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  const body = await req.json().catch(() => ({}));
  const message = String(body.message ?? "").trim();
  let sessionId: string | null = body.session_id ?? null;
  if (!message) return jsonError("Mesaj boş olamaz.");
  if (message.length > 1500) return jsonError("Mesaj çok uzun (en fazla 1500 karakter).");

  // Oturum yoksa oluştur
  if (!sessionId) {
    const { data, error } = await supabase
      .from("chat_sessions")
      .insert({ user_id: user.id, title: message.slice(0, 60) })
      .select("id")
      .single();
    if (error) return jsonError("Sohbet oluşturulamadı: " + error.message, 500);
    sessionId = data.id;
  }

  // Önceki mesajlar (takip soruları için bağlam)
  const { data: prev } = await supabase
    .from("messages")
    .select("role, content")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(6);
  const history = (prev ?? []).reverse() as { role: "user" | "assistant"; content: string }[];

  const { error: userMsgErr } = await supabase
    .from("messages")
    .insert({ session_id: sessionId, user_id: user.id, role: "user", content: message });
  if (userMsgErr) return jsonError("Mesaj kaydedilemedi: " + userMsgErr.message, 500);

  let result;
  try {
    result = await answerQuestion(supabase, message, history);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("RAG hatası:", msg);
    return jsonError(
      msg.includes("429")
        ? "Yapay zekâ servisinin ücretsiz kullanım limiti doldu, lütfen biraz sonra tekrar deneyin."
        : /50[234]/.test(msg)
          ? "Yapay zekâ servisi (Gemini) şu an yoğun ya da yanıt vermiyor. Lütfen birkaç saniye sonra tekrar deneyin."
          : "Cevap oluşturulurken bir hata oluştu: " + msg.slice(0, 200),
      502,
    );
  }

  const { data: saved, error: saveErr } = await supabase
    .from("messages")
    .insert({
      session_id: sessionId,
      user_id: user.id,
      role: "assistant",
      content: result.answer,
      citations: result.citations,
      refused: result.status === "refused",
      refusal_reason: result.refusal_category,
      latency_ms: result.latency_ms,
    })
    .select("id, role, content, citations, refused, refusal_reason, created_at")
    .single();
  if (saveErr) return jsonError("Cevap kaydedilemedi: " + saveErr.message, 500);

  await supabase.from("chat_sessions").update({ updated_at: new Date().toISOString() }).eq("id", sessionId);

  return NextResponse.json({ session_id: sessionId, message: saved });
}
