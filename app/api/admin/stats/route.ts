import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api";
import { SOURCES, displayUrl } from "@/lib/ingest";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/** Yönetim paneli: belgeler, kullanıcılar ve kullanım sayıları. */
export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const admin = createSupabaseAdmin();
  // Yedek temizlik: pg_cron çalışmasa bile 30 günden eski sohbetler panel açıldığında silinir.
  await admin.rpc("purge_old_chats", { retention_days: 30 }).then(
    () => undefined,
    () => undefined,
  );

  const [docs, profiles, sessions, messages, feedback] = await Promise.all([
    admin.from("documents").select("slug, title, doc_type, language, chunk_count, char_count, ingested_at, source_url"),
    admin.from("profiles").select("id, email, kvkk_accepted_at, created_at").order("created_at", { ascending: false }).limit(200),
    admin.from("chat_sessions").select("id", { count: "exact", head: true }),
    admin.from("messages").select("id", { count: "exact", head: true }),
    admin.from("feedback").select("rating"),
  ]);

  // E-postaları maskele (KVKK): ekranda tamamı gösterilmez, tamamı Supabase auth.users tablosunda.
  const mask = (e: string) => {
    const [u, d] = e.split("@");
    return `${u.slice(0, 2)}${"*".repeat(Math.max(1, u.length - 2))}@${d}`;
  };

  return NextResponse.json({
    sources: SOURCES.map((s) => ({ slug: s.slug, title: s.title, url: displayUrl(s), doc_type: s.doc_type })),
    documents: docs.data ?? [],
    users: (profiles.data ?? []).map((p) => ({ ...p, email: mask(p.email) })),
    counts: {
      users: profiles.data?.length ?? 0,
      sessions: sessions.count ?? 0,
      messages: messages.count ?? 0,
      thumbs_up: (feedback.data ?? []).filter((f) => f.rating === 1).length,
      thumbs_down: (feedback.data ?? []).filter((f) => f.rating === -1).length,
    },
    errors: [docs.error, profiles.error, sessions.error, messages.error].filter(Boolean).map((e) => e!.message),
  });
}
