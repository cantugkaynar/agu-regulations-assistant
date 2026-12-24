import { NextResponse } from "next/server";
import { requireUser, jsonError, isUuid } from "@/lib/api";
import { STOPPED, STOPPED_TEXT } from "@/lib/hitl";

const COLUMNS = "id, role, content, citations, refused, refusal_reason, created_at";

/**
 * Üretilmekte olan cevabı durdurur: { session_id, question_id, answer_id }.
 * Cevabın kimliğiyle "durduruldu" kaydı yazar; /api/chat bu kaydı görünce üretimi keser.
 * Cevap daha önce kaydedildiyse kimlik çakışır ve hazır cevap döndürülür.
 */
export async function POST(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const body = await req.json().catch(() => ({}));
  if (!isUuid(body.session_id) || !isUuid(body.question_id) || !isUuid(body.answer_id)) return jsonError("Geçersiz istek.");

  // Çok hızlı basılırsa soru henüz kaydedilmemiş olabilir; kısa süre bekle.
  let found = false;
  for (let i = 0; i < 8 && !found; i++) {
    if (i) await new Promise((r) => setTimeout(r, 500));
    const { data } = await supabase
      .from("messages")
      .select("id")
      .eq("id", body.question_id)
      .eq("session_id", body.session_id)
      .maybeSingle();
    found = !!data;
  }
  if (!found) return jsonError("Durdurulacak soru bulunamadı.", 404);

  const { data: marker, error } = await supabase
    .from("messages")
    .insert({
      id: body.answer_id,
      session_id: body.session_id,
      user_id: user.id,
      role: "assistant",
      content: STOPPED_TEXT,
      refusal_reason: STOPPED,
    })
    .select(COLUMNS)
    .single();
  if (!error) return NextResponse.json({ message: marker });

  if (error.code === "23505") {
    const { data: ready } = await supabase.from("messages").select(COLUMNS).eq("id", body.answer_id).maybeSingle();
    if (ready) return NextResponse.json({ message: ready });
  }
  return jsonError("Cevap durdurulamadı: " + error.message, 500);
}
