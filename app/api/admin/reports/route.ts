import { NextResponse } from "next/server";
import { requireAdmin, jsonError } from "@/lib/api";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { HANDOFF_CLOSED, HANDOFF_REASON } from "@/lib/hitl";

export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const { data, error } = await createSupabaseAdmin()
    .from("answer_reports")
    .select("id, question, answer, citations, reason, comment, status, reviewer_note, reviewed_at, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return jsonError(error.message + " — 0002_improvements.sql çalıştırıldı mı?", 500);
  return NextResponse.json({ reports: data });
}

/** Raporu incele: { id, status, reviewer_note } */
export async function PATCH(req: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  if (!body.id || !["open", "reviewed", "fixed", "rejected"].includes(body.status)) return jsonError("Geçersiz istek.");
  const admin = createSupabaseAdmin();
  const note = String(body.reviewer_note ?? "").trim() || null;
  if (HANDOFF_CLOSED.includes(body.status) && !note) {
    const { data: row } = await admin.from("answer_reports").select("reason").eq("id", body.id).maybeSingle();
    if (row?.reason === HANDOFF_REASON) return jsonError("Soruyu kapatmadan önce öğrenciye bir cevap yazın.");
  }
  const { error } = await admin
    .from("answer_reports")
    .update({
      status: body.status,
      reviewer_note: note,
      reviewed_at: body.status === "open" ? null : new Date().toISOString(),
    })
    .eq("id", body.id);
  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ ok: true });
}
