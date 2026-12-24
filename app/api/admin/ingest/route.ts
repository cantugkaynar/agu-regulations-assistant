import { NextResponse } from "next/server";
import { requireAdmin, jsonError } from "@/lib/api";
import { DownloadError, SOURCES, findStoredCopy, ingestSource } from "@/lib/ingest";
import { GeminiError } from "@/lib/gemini";
import { RETIRED_SLUGS } from "@/lib/sources";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

export const maxDuration = 300;

/** Bir resmi belgeyi kaynağından indirip yükler: { slug } */
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const { slug } = await req.json().catch(() => ({}));
  const source = SOURCES.find((s) => s.slug === slug);
  if (!source) return jsonError("Bilinmeyen belge: " + slug, 404);
  const logs: string[] = [];
  try {
    const result = await ingestSource(createSupabaseAdmin(), source, (m) => logs.push(m));
    return NextResponse.json({ ok: true, result, logs });
  } catch (e) {
    if (e instanceof GeminiError && e.quota) {
      return NextResponse.json({ ok: false, error: e.message, quota: e.quota, logs }, { status: 429 });
    }
    // Site geçici olarak kapalıysa ve aynı bağlantıdan yüklenmiş kopya duruyorsa bunu da bildir.
    const kept = e instanceof DownloadError && e.temporary ? await findStoredCopy(createSupabaseAdmin(), source) : null;
    return NextResponse.json(
      {
        ok: false,
        kept,
        error: e instanceof Error ? e.message : String(e),
        hint: "Sunucu siteye erişemiyorsa PDF'i indirip aşağıdaki 'PDF yükle' bölümünden yükleyin.",
        logs,
      },
      { status: 502 },
    );
  }
}

/** sources.json'da enabled:false olan eski belgeleri (ve parçalarını) veritabanından siler. Başka belgeye dokunmaz. */
export async function DELETE() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  if (!RETIRED_SLUGS.length) return NextResponse.json({ ok: true, deleted: [] });
  const { data, error } = await createSupabaseAdmin().from("documents").delete().in("slug", RETIRED_SLUGS).select("slug");
  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ ok: true, deleted: (data ?? []).map((d) => d.slug) });
}
