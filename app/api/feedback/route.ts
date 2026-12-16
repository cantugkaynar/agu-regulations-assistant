import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api";

export async function POST(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const rating = Number(body.rating);
  if (!body.message_id || ![1, -1].includes(rating)) return jsonError("Geçersiz geri bildirim.");
  const { error } = await auth.supabase
    .from("feedback")
    .upsert(
      { message_id: body.message_id, user_id: auth.user.id, rating, comment: body.comment ?? null },
      { onConflict: "message_id,user_id" },
    );
  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ ok: true });
}
