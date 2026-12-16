import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/** Hesap bilgisi ve kullanım özeti */
export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const [{ data: profile }, { count: sessions }, { count: messages }] = await Promise.all([
    supabase.from("profiles").select("kvkk_accepted_at, created_at").eq("id", user.id).maybeSingle(),
    supabase.from("chat_sessions").select("id", { count: "exact", head: true }),
    supabase.from("messages").select("id", { count: "exact", head: true }),
  ]);
  return NextResponse.json({
    email: user.email,
    created_at: user.created_at,
    kvkk_accepted_at: profile?.kvkk_accepted_at ?? null,
    sessions: sessions ?? 0,
    messages: messages ?? 0,
  });
}

/**
 * KVKK m.11 silme hakkı.
 * ?scope=chats → sadece sohbet geçmişi; varsayılan → hesap + tüm veriler (auth.users dahil).
 */
export async function DELETE(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const scope = new URL(req.url).searchParams.get("scope");

  if (scope === "chats") {
    const { error } = await supabase.from("chat_sessions").delete().eq("user_id", user.id);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ ok: true, deleted: "chats" });
  }

  // auth.users kaydı silinince profiles, chat_sessions, messages, feedback, answer_reports
  // tabloları "on delete cascade" ile otomatik silinir.
  const { error } = await createSupabaseAdmin().auth.admin.deleteUser(user.id);
  if (error) return jsonError("Hesap silinemedi: " + error.message, 500);
  await supabase.auth.signOut();
  return NextResponse.json({ ok: true, deleted: "account" });
}
