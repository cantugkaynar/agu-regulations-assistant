import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api";

const REASONS = ["wrong_info", "wrong_source", "should_refuse", "should_answer", "outdated", "other"];

/** "Yanlış cevap bildir": rapor insan incelemesi için yönetim paneline düşer. */
export async function POST(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const body = await req.json().catch(() => ({}));
  if (!body.message_id || !REASONS.includes(body.reason)) return jsonError("Geçersiz rapor.");

  const { data: msg } = await supabase
    .from("messages")
    .select("id, session_id, content, citations, created_at")
    .eq("id", body.message_id)
    .eq("role", "assistant")
    .single();
  if (!msg) return jsonError("Mesaj bulunamadı.", 404);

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
    comment: String(body.comment ?? "").slice(0, 1000) || null,
  });
  if (error) return jsonError("Rapor kaydedilemedi: " + error.message, 500);
  return NextResponse.json({ ok: true });
}
