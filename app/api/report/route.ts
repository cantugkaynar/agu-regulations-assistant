import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api";
import { checkGuardrails } from "@/lib/guardrails";
import { HANDOFF_REASON, canEscalate } from "@/lib/hitl";

const REASONS = ["wrong_info", "wrong_source", "should_refuse", "should_answer", "outdated", "other", HANDOFF_REASON];

/** "Yanlış cevap bildir" ve "Bir insana sor": kayıt insan incelemesi için yönetim paneline düşer. */
export async function POST(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const body = await req.json().catch(() => ({}));
  if (!body.message_id || !REASONS.includes(body.reason)) return jsonError("Geçersiz rapor.");
  const isHandoff = body.reason === HANDOFF_REASON;
  const comment = String(body.comment ?? "").trim().slice(0, 1000);
  const guard = checkGuardrails(comment);
  if (!guard.ok && guard.category === "personal_data")
    return jsonError("Açıklamada kişisel veri var gibi görünüyor (öğrenci no, telefon, e-posta…). Çıkarıp tekrar gönderin.");

  const { data: msg } = await supabase
    .from("messages")
    .select("id, session_id, content, citations, refusal_reason, created_at")
    .eq("id", body.message_id)
    .eq("role", "assistant")
    .single();
  if (!msg) return jsonError("Mesaj bulunamadı.", 404);
  if (isHandoff && !canEscalate(msg.refusal_reason))
    return jsonError("Bu soru ekibe iletilemez. Kişisel durumlar için Öğrenci İşleri'ne veya danışmanınıza başvurun.");

  // Cevaptan hemen önceki kullanıcı sorusu
  const { data: q } = await supabase
    .from("messages")
    .select("content")
    .eq("session_id", msg.session_id)
    .eq("role", "user")
    .lte("created_at", msg.created_at)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("answer_reports").insert({
    message_id: msg.id,
    user_id: user.id,
    question: q?.content ?? null,
    answer: msg.content,
    citations: msg.citations,
    reason: body.reason,
    comment: comment || null,
  });
  if (isHandoff && error?.code === "23505") return NextResponse.json({ ok: true }); // daha önce iletilmiş
  if (isHandoff && error?.code === "23514")
    return jsonError("Ekibe iletme özelliği henüz açılmadı (0003_handoff.sql çalıştırılmalı).", 503);
  if (error) return jsonError("Rapor kaydedilemedi: " + error.message, 500);
  return NextResponse.json({ ok: true });
}
