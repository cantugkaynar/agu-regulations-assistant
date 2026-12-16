// Kullanım:
//   npm run ingest                 → data/sources.json'daki tüm resmi belgeler + data/local klasörü
//   npm run ingest -- lisans-yonetmeligi   → sadece belirtilen belge(ler)
//   npm run ingest -- --dry        → veritabanına yazmadan sadece parçalamayı göster
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });
loadEnv();

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, extname, basename } from "node:path";

async function main() {
  const { SOURCES, fetchSourceText, ingestText, chunkSource, pdfToText } = await import("../lib/ingest");
  const { createSupabaseAdmin } = await import("../lib/supabase/admin");
  type Source = (typeof SOURCES)[number];

  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const only = args.filter((a) => !a.startsWith("--"));

  const jobs: { source: Source; getText: () => Promise<string> }[] = SOURCES.filter(
    (s) => !only.length || only.includes(s.slug),
  ).map((s) => ({ source: s, getText: () => fetchSourceText(s) }));

  // data/local klasöründeki dosyalar
  const localDir = join(process.cwd(), "data", "local");
  if (existsSync(localDir)) {
    for (const f of readdirSync(localDir)) {
      const ext = extname(f).toLowerCase();
      if (![".pdf", ".txt", ".md"].includes(ext) || f.toLowerCase() === "readme.md") continue;
      const slug = basename(f, ext);
      if (only.length && !only.includes(slug)) continue;
      const metaPath = join(localDir, `${slug}.json`);
      const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, "utf8")) : {};
      const source: Source = {
        slug,
        title: meta.title ?? slug,
        url: meta.url,
        format: ext === ".pdf" ? "pdf" : "text",
        doc_type: meta.doc_type ?? "regulation",
        language: meta.language ?? "tr",
        published_at: meta.published_at,
      };
      const path = join(localDir, f);
      jobs.push({
        source,
        getText: async () => (ext === ".pdf" ? pdfToText(new Uint8Array(readFileSync(path))) : readFileSync(path, "utf8")),
      });
    }
  }

  if (!jobs.length) {
    console.log("Yüklenecek belge bulunamadı.");
    return;
  }

  const admin = dry ? null : createSupabaseAdmin();
  let ok = 0;
  for (const job of jobs) {
    try {
      console.log(`\n▶ ${job.source.title}`);
      const text = await job.getText();
      if (dry) {
        const chunks = chunkSource(job.source, text);
        console.log(`  ${text.length} karakter → ${chunks.length} parça`);
        for (const c of chunks.slice(0, 5)) console.log(`  - [${c.article ?? "-"}] ${c.heading ?? ""} :: ${c.content.slice(0, 90).replace(/\n/g, " ")}`);
      } else {
        const r = await ingestText(admin!, job.source, text, (m) => console.log("  " + m));
        console.log(`  ✔ ${r.chunks} parça yüklendi`);
      }
      ok++;
    } catch (e) {
      console.error(`  ✖ HATA: ${e instanceof Error ? e.message : e}`);
      console.error("    İpucu: Site erişilemiyorsa PDF'i tarayıcıdan indirip data/local klasörüne koyun ve tekrar çalıştırın.");
    }
  }
  console.log(`\nBitti: ${ok}/${jobs.length} belge.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
