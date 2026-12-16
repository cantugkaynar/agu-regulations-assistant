import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api";

/** Kaynak etiketine tıklanınca: ilgili maddenin tam metni (aynı maddenin tüm parçaları). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase } = auth;

  const { data: chunk, error } = await supabase
    .from("chunks")
    .select("id, document_id, chunk_index, article, heading, content, documents(slug, title, source_url, published_at)")
    .eq("id", Number(id))
    .single();
  if (error || !chunk) return jsonError("Kaynak bulunamadı (belge yeniden yüklenmiş olabilir).", 404);

  let parts = [chunk];
  if (chunk.article) {
    const { data } = await supabase
      .from("chunks")
      .select("id, document_id, chunk_index, article, heading, content, documents(slug, title, source_url, published_at)")
      .eq("document_id", chunk.document_id)
      .eq("article", chunk.article)
      .order("chunk_index");
    if (data?.length) parts = data;
  }
  const doc = Array.isArray(chunk.documents) ? chunk.documents[0] : chunk.documents;
  return NextResponse.json({
    article: chunk.article,
    heading: chunk.heading,
    document: doc,
    content: parts.map((p) => p.content).join("\n"),
  });
}
