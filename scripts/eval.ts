// Kullanım:
//   npm run eval                → 50 soruluk test setinin tamamını çalıştırır
//   npm run eval -- Q01 Q02     → sadece seçilen sorular
//   npm run eval -- --set=gunluk → günlük/özensiz dil test seti
// Sonuçlar eval-results/ klasörüne (JSON + Markdown) yazılır ve Supabase eval_runs tablosuna kaydedilir.
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });
loadEnv();

import { mkdirSync, writeFileSync } from "node:fs";

async function main() {
  const { TESTSETS, evaluateItem, computeMetrics } = await import("../lib/eval");
  const { createSupabaseAdmin } = await import("../lib/supabase/admin");
  const { config } = await import("../lib/config");

  const setName = process.argv.find((a) => a.startsWith("--set="))?.slice(6) ?? "standart";
  const set = TESTSETS[setName];
  if (!set) throw new Error(`Bilinmeyen test seti: ${setName} (seçenekler: ${Object.keys(TESTSETS).join(", ")})`);
  const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const items = set.items.filter((t) => !only.length || only.includes(t.id));
  const admin = createSupabaseAdmin();
  const delayMs = Number(process.env.EVAL_DELAY_MS || 4000); // ücretsiz katman dakika limiti için

  const results = [];
  for (const [i, item] of items.entries()) {
    const r = await evaluateItem(admin, item);
    results.push(r);
    const mark = r.error ? "⚠" : r.correct ? "✔" : "✖";
    console.log(`${mark} [${i + 1}/${items.length}] ${item.id} (${item.type}) ${item.question.slice(0, 70)}${r.error ? " → " + r.error.slice(0, 120) : ""}`);
    if (i < items.length - 1) await new Promise((res) => setTimeout(res, delayMs));
  }

  const m = computeMetrics(results);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  mkdirSync("eval-results", { recursive: true });
  writeFileSync(`eval-results/eval-${stamp}.json`, JSON.stringify({ metrics: m, results }, null, 2));

  const md = [
    `# Değerlendirme Sonucu — ${new Date().toLocaleString("tr-TR")}`,
    ``,
    `Model: ${config.chatModel} · Soru sayısı: ${m.total} (cevaplanabilir ${m.answerable}, reddedilmesi gereken ${m.refusable})`,
    ``,
    `| Metrik | Sonuç | Hedef | Durum |`,
    `|---|---|---|---|`,
    `| Doğruluk (accuracy) | %${m.accuracy} | ${m.targets.accuracy.target} | ${m.targets.accuracy.pass ? "✅" : "❌"} |`,
    `| Kaynak doğruluğu (citation accuracy) | %${m.citation_accuracy} | ${m.targets.citation_accuracy.target} | ${m.targets.citation_accuracy.pass ? "✅" : "❌"} |`,
    `| Halüsinasyon oranı | %${m.hallucination_rate} | ${m.targets.hallucination_rate.target} | ${m.targets.hallucination_rate.pass ? "✅" : "❌"} |`,
    `| Doğru reddetme | %${m.correct_refusal_rate} | ${m.targets.correct_refusal_rate.target} | ${m.targets.correct_refusal_rate.pass ? "✅" : "❌"} |`,
    `| Gereksiz ret | %${m.false_refusal_rate} | — | |`,
    `| Ortalama yanıt süresi | ${m.avg_latency_ms} ms | — | |`,
    ``,
    `| ID | Tür | Soru | Durum | Doğru | Kaynak | Halüs. | Not |`,
    `|---|---|---|---|---|---|---|---|`,
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.type} | ${r.question.replace(/\|/g, "/")} | ${r.status} | ${r.correct ? "✔" : "✖"} | ${r.citation_correct === null ? "—" : r.citation_correct ? "✔" : "✖"} | ${r.hallucination === null ? "—" : r.hallucination ? "⚠" : "—"} | ${(r.error ?? r.judge_note).replace(/\|/g, "/").slice(0, 80)} |`,
    ),
  ].join("\n");
  writeFileSync(`eval-results/eval-${stamp}.md`, md);

  const { error } = await admin.from("eval_runs").insert({ model: config.chatModel, total: m.total, metrics: m, results });
  if (error) console.warn("eval_runs tablosuna yazılamadı:", error.message);

  console.log("\n" + md.split("\n").slice(0, 13).join("\n"));
  console.log(`\nDetaylı rapor: eval-results/eval-${stamp}.md`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
