import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api";
import { answerQuestion } from "@/lib/rag";
import { config } from "@/lib/config";
import { checkGuardrails } from "@/lib/guardrails";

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

  // Günlük soru limiti (spam ve ücretsiz API kotası koruması)
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count: usedToday } = await supabase
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("role", "user")
    .gte("created_at", since);
  if ((usedToday ?? 0) >= config.dailyQuestionLimit) {
    return jsonError(
      `Günlük soru limitine ulaştınız (24 saatte ${config.dailyQuestionLimit} soru). Lütfen daha sonra tekrar deneyin.`,
      429,
    );
  }

  // Kişisel veri içeren mesaj veritabanına ham haliyle KAYDEDİLMEZ (KVKK).
  const guard = checkGuardrails(message);
  const storedMessage =
    !guard.ok && guard.category === "personal_data"
      ? "[Kişisel veri içerdiği için mesaj kaydedilmedi]"
      : message;

  // Oturum yoksa oluştur
  if (!sessionId) {
    const { data, error } = await supabase
      .from("chat_sessions")
      .insert({ user_id: user.id, title: storedMessage.slice(0, 60) })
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
    .insert({ session_id: sessionId, user_id: user.id, role: "user", content: storedMessage });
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

  return NextResponse.json({
    session_id: sessionId,
    message: saved,
    remaining_today: Math.max(0, config.dailyQuestionLimit - (usedToday ?? 0) - 1),
  });
}
