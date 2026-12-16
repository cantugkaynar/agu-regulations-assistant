import { NextResponse } from "next/server";
import { requireAdmin, jsonError } from "@/lib/api";
import { SOURCES, ingestText, pdfToText, htmlToText, type Source } from "@/lib/ingest";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

export const maxDuration = 300;

/** Elle PDF / metin dosyası yükleme (multipart form). */
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError("Dosya seçilmedi.");
  if (file.size > 4 * 1024 * 1024) return jsonError("Dosya 4 MB'tan büyük olamaz.");

  const slugInput = String(form.get("slug") ?? "").trim();
  const known = SOURCES.find((s) => s.slug === slugInput);
  const slug = (slugInput || file.name.replace(/\.[^.]+$/, ""))
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const source: Source = known ?? {
    slug,
    title: String(form.get("title") || file.name),
    url: String(form.get("url") || "") || undefined,
    format: "text",
    doc_type: (String(form.get("doc_type") || "regulation") as Source["doc_type"]),
    language: (String(form.get("language") || "tr") as Source["language"]),
    published_at: String(form.get("published_at") || "") || undefined,
  };

  const buf = new Uint8Array(await file.arrayBuffer());
  const name = file.name.toLowerCase();
  let text: string;
  if (name.endsWith(".pdf")) text = await pdfToText(buf);
  else if (name.endsWith(".html") || name.endsWith(".htm")) text = htmlToText(new TextDecoder().decode(buf));
  else text = new TextDecoder().decode(buf);

  const logs: string[] = [];
  try {
    const result = await ingestText(createSupabaseAdmin(), source, text, (m) => logs.push(m));
    return NextResponse.json({ ok: true, result, logs });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e), logs }, { status: 500 });
  }
}
