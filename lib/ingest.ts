// Resmi AGÜ belgelerini indirir, metne çevirir, parçalar, vektöre çevirir ve Supabase'e yazar.
// Hem `npm run ingest` script'i hem de /admin sayfasındaki buton bu dosyayı kullanır.
import type { SupabaseClient } from "@supabase/supabase-js";
import { parse as parseHtml } from "node-html-parser";
import { chunkByArticles, chunkFaq, chunkGeneric, cleanText, type Chunk } from "./chunking";
import { embedTexts } from "./gemini";
import { sourceUrl, displayUrl, type Source } from "./sources";

export { SOURCES, sourceUrl, displayUrl, type Source } from "./sources";

/** Belgenin sitesi yanıt vermedi. `temporary`: site geçici olarak kapalı/meşgul (404 gibi "belge taşınmış" durumları değil). */
export class DownloadError extends Error {
  constructor(
    message: string,
    public temporary: boolean,
  ) {
    super(message);
  }
}

async function download(url: string): Promise<Response> {
  const headers = { "User-Agent": "Mozilla/5.0 (AGU-Regulations-Assistant; student project)" };
  let res: Response;
  try {
    res = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    throw new DownloadError(`İndirilemedi (bağlantı kurulamadı: ${e instanceof Error ? e.message : e}): ${url}`, true);
  }
  if (res.status === 404) {
    // Türkçe karakterli dosya adları sunucuda farklı Unicode biçiminde (NFC/NFD) olabilir.
    const decoded = decodeURI(url);
    for (const form of ["NFD", "NFC"] as const) {
      const alt = encodeURI(decoded.normalize(form));
      if (alt !== url) {
        res = await fetch(alt, { headers, redirect: "follow" });
        if (res.ok) break;
      }
    }
  }
  if (!res.ok) throw new DownloadError(`İndirilemedi (${res.status}): ${url}`, res.status === 429 || res.status >= 500);
  return res;
}

export async function pdfToText(data: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(data);
  const { text } = await extractText(pdf, { mergePages: false });
  return (text as string[]).join("\n");
}

export function htmlToText(html: string): string {
  const root = parseHtml(html, { blockTextElements: { script: false, style: false, noscript: false } });
  root.querySelectorAll("script,style,noscript,nav,header,footer,form,iframe").forEach((n) => n.remove());
  const main =
    root.querySelector("main") ||
    root.querySelector("article") ||
    root.querySelector(".content") ||
    root.querySelector("#content") ||
    root.querySelector("body") ||
    root;
  // Blok elemanlarından sonra satır sonu ekle
  main.querySelectorAll("p,div,li,h1,h2,h3,h4,h5,h6,tr,br,section").forEach((n) => {
    n.insertAdjacentHTML("afterend", "\n");
  });
  return main.textContent.replace(/&nbsp;/g, " ");
}

export async function fetchSourceText(s: Source): Promise<string> {
  const res = await download(sourceUrl(s));
  if (s.format === "pdf") return pdfToText(new Uint8Array(await res.arrayBuffer()));
  const body = await res.text();
  return s.format === "html" ? htmlToText(body) : body;
}

export function chunkSource(s: Source, text: string): Chunk[] {
  const clean = cleanText(text);
  if (s.doc_type === "faq") return chunkFaq(clean);
  if (s.doc_type === "calendar") return chunkGeneric(clean, 1200, 2);
  return chunkByArticles(clean);
}

export type IngestResult = { slug: string; title: string; chunks: number; chars: number };

// Dakika limiti dolarsa beklemeye ayrılan süre (route'larda maxDuration 300 sn; indirme ve yazma için pay bırakır).
const EMBED_BUDGET_MS = 200_000;

/**
 * Bir belgeyi baştan yükler. Vektörler veritabanına dokunmadan önce hesaplanır ve eski parçalar
 * ancak yenileri yazıldıktan sonra silinir; yarıda kalan yükleme canlı belgeyi boş bırakmaz.
 */
export async function ingestText(
  admin: SupabaseClient,
  s: Source,
  text: string,
  log: (m: string) => void = () => {},
): Promise<IngestResult> {
  const chunks = chunkSource(s, text).filter((c) => c.content.trim().length > 30);
  if (!chunks.length) throw new Error(`${s.slug}: metin çıkarılamadı (PDF taranmış görsel olabilir).`);
  log(`${s.slug}: ${chunks.length} parça, embedding hesaplanıyor...`);

  // Embedding'e belge adı + madde bilgisini de ekle: arama isabeti artar.
  const embedInputs = chunks.map(
    (c) => `${s.title}${c.article ? ` — ${c.article}` : ""}${c.heading && c.heading !== c.article ? ` (${c.heading})` : ""}\n${c.content}`,
  );
  const vectors = await embedTexts(embedInputs, "RETRIEVAL_DOCUMENT", {
    maxAttempts: 6,
    deadline: Date.now() + EMBED_BUDGET_MS,
  });
  if (vectors.length !== chunks.length) throw new Error(`${s.slug}: ${chunks.length} parça için ${vectors.length} vektör döndü.`);

  const { data: doc, error: docErr } = await admin
    .from("documents")
    .upsert(
      {
        slug: s.slug,
        title: s.title,
        source_url: displayUrl(s) || null,
        doc_type: s.doc_type,
        language: s.language,
        published_at: s.published_at ?? null,
        char_count: text.length,
        chunk_count: chunks.length,
        ingested_at: new Date().toISOString(),
      },
      { onConflict: "slug" },
    )
    .select("id")
    .single();
  if (docErr) throw new Error(`documents yazılamadı: ${docErr.message}`);

  const rows = chunks.map((c, i) => ({
    document_id: doc.id,
    chunk_index: i,
    article: c.article,
    heading: c.heading,
    content: c.content,
    embedding: JSON.stringify(vectors[i]),
  }));
  const newIds: number[] = [];
  for (let i = 0; i < rows.length; i += 200) {
    const { data, error } = await admin.from("chunks").insert(rows.slice(i, i + 200)).select("id");
    if (error) {
      if (newIds.length) await admin.from("chunks").delete().in("id", newIds);
      throw new Error(`chunks yazılamadı: ${error.message}`);
    }
    newIds.push(...data.map((d) => d.id));
  }
  // Parça id'leri artan sırada verilir: bu yüklemeden küçük id'li olanlar eski sürümdür.
  const { error: delErr } = await admin.from("chunks").delete().eq("document_id", doc.id).lt("id", Math.min(...newIds));
  if (delErr) throw new Error(`eski parçalar silinemedi: ${delErr.message}`);
  log(`${s.slug}: tamam ✔`);
  return { slug: s.slug, title: s.title, chunks: chunks.length, chars: text.length };
}

export type KeptCopy = { ingested_at: string; chunks: number };

/**
 * Site geçici olarak kapalıyken kullanılabilecek kayıtlı kopya. Kopya başka bir bağlantıdan (ör. eski sürümden)
 * yüklenmişse null döner: eski sürüm fark edilmeden kullanılmasın.
 */
export async function findStoredCopy(admin: SupabaseClient, s: Source): Promise<KeptCopy | null> {
  const { data: doc } = await admin.from("documents").select("id, source_url, ingested_at").eq("slug", s.slug).maybeSingle();
  if (!doc || doc.source_url !== displayUrl(s)) return null;
  const { count } = await admin.from("chunks").select("id", { count: "exact", head: true }).eq("document_id", doc.id);
  return count ? { ingested_at: doc.ingested_at, chunks: count } : null;
}

export async function ingestSource(admin: SupabaseClient, s: Source, log?: (m: string) => void) {
  log?.(`${s.slug}: indiriliyor → ${displayUrl(s)}`);
  const text = await fetchSourceText(s);
  return ingestText(admin, s, text, log);
}
