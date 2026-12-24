import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api";
import { HANDOFF_REASON } from "@/lib/hitl";

/** Kullanıcının ekibe ilettiği sorular ve gelen cevaplar. */
export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { data, error } = await auth.supabase
    .from("answer_reports")
    .select("id, message_id, question, comment, status, reply:reviewer_note, created_at, reviewed_at")
    .eq("user_id", auth.user.id)
    .eq("reason", HANDOFF_REASON)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ handoffs: data });
}
