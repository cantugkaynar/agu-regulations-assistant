"use client";
import { useEffect, useRef, useState } from "react";
import type { EvalResult, TestItem } from "@/lib/eval";
import type { KeptCopy } from "@/lib/ingest";
import { quotaText, type QuotaInfo } from "@/lib/quota";

type EvalData = { testsets: Record<string, { label: string; items: TestItem[] }>; runs: unknown[] };
type Source = { slug: string; url: string };

/** Tarayıcıda saklanan ilerleme: limit dolunca veya sekme kapanınca kaldığı yerden sürer. */
type Progress = {
  key: string; // belgeler veya test seti değiştiyse eski ilerleme kullanılmaz
  started_at: string;
  old_runs: unknown[];
  docs: string[];
  docs_kept?: Record<string, KeptCopy & { reason: string }>; // yenilenemeyen, kayıtlı kopyası kullanılan belgeler
  retired_deleted: boolean;
  results: Record<string, EvalResult[]>;
  metrics: Record<string, unknown>;
  finished: boolean;
};

const STORE = "agu-refresh-v1";
// Ücretsiz katman (AI Studio, Aralık 2026): Flash Lite dakikada 15, embedding dakikada 100 istek (her parça ayrı sayılır).
const ITEM_INTERVAL_MS = 13_000; // soru başına en çok 3 Flash Lite isteği → dakikada ~14
const CHUNK_INTERVAL_MS = 700; // parça başına bekleme → dakikada ~85 embedding
const MAX_WAITS = 5; // aynı adımda art arda bu kadar bekleme işe yaramazsa dur

class QuotaStop extends Error {}

function loadProgress(): Progress | null {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "null");
  } catch {
    return null;
  }
}

function saveProgress(p: Progress) {
  try {
    localStorage.setItem(STORE, JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
}

function downloadJson(name: string, data: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Limit hatasında (`quota`) ve kayıtlı kopya varken (`kept`) istisna atmaz; diğer hatalarda istisna atar. */
async function call(url: string, method: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({ error: `Sunucu yanıtı okunamadı (HTTP ${r.status})` }));
  if (!r.ok && !d.quota && !d.kept) throw new Error(d.error ?? `HTTP ${r.status}`);
  return d;
}

/** Eski sonuçları yedekler, belgeleri yeniden yükler, kullanılmayan belgeleri siler ve tüm test setlerini çalıştırır. */
export default function RefreshSection({ sources, onDocsChanged }: { sources: Source[]; onDocsChanged: () => void }) {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  // Bu bölüm yalnızca panel verisi tarayıcıda yüklendikten sonra çizilir; localStorage burada okunabilir.
  const [progress, setProgress] = useState<Progress | null>(loadProgress);
  const stop = useRef(false);
  const canResume = progress !== null && !progress.finished;
  const hasResults = progress !== null && Object.values(progress.results).some((r) => r.length > 0);

  // Sekme yanlışlıkla kapatılırsa tarayıcı uyarsın.
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  async function run(resume: boolean) {
    const lines: string[] = [];
    const add = (m: string) => {
      lines.push(m);
      setLog([...lines]);
    };
    const status = (m: string) => setLog([...lines, m]);
    const checkStop = () => {
      if (stop.current) throw new Error("Durduruldu");
    };
    const pause = async (ms: number, label?: (left: number) => string) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        checkStop();
        if (label) status(label(Math.ceil((end - Date.now()) / 1000)));
        await new Promise((res) => setTimeout(res, Math.min(1000, end - Date.now())));
      }
    };
    /** Adımı çalıştırır; dakikalık limitte bekleyip tekrar dener, günlük limitte durur. */
    async function withQuota<T extends { quota?: QuotaInfo }>(name: string, step: () => Promise<T>): Promise<T> {
      for (let waits = 0; ; waits++) {
        checkStop();
        const d = await step();
        if (!d.quota) return d;
        const text = quotaText(d.quota);
        if (d.quota.kind === "day" || d.quota.kind === "none" || waits >= MAX_WAITS) throw new QuotaStop(`${name}: ${text}`);
        await pause(((d.quota.retry_after_s ?? 60) + 5) * 1000, (left) => `⏳ ${name}: ${text}. ${left} sn sonra kendiliğinden devam edecek`);
      }
    }

    stop.current = false;
    setRunning(true);
    setLog([]);
    try {
      const before: EvalData = await call("/api/eval", "GET");
      const key = JSON.stringify([sources.map((s) => [s.slug, s.url]), before.testsets]);
      const saved = resume ? loadProgress() : null;
      if (saved && saved.key !== key) throw new Error("Belgeler veya test seti değişmiş; \"Baştan başlat\" düğmesini kullanın");
      const p: Progress = saved ?? {
        key,
        started_at: new Date().toISOString(),
        old_runs: before.runs,
        docs: [],
        retired_deleted: false,
        results: {},
        metrics: {},
        finished: false,
      };
      let warned = false;
      const keep = () => {
        if (!saveProgress(p) && !warned) {
          warned = true;
          add("⚠ Tarayıcı ilerlemeyi saklayamadı; sekmeyi kapatırsanız baştan başlamak gerekir");
        }
        setProgress({ ...p });
      };
      if (saved) {
        const count = Object.values(p.results).reduce((n, r) => n + r.length, 0);
        add(`↻ Kaldığı yerden sürüyor: ${p.docs.length} belge ve ${count} soru hazır`);
      } else {
        downloadJson(`agu-eval-eski-${p.started_at.slice(0, 10)}.json`, { runs: p.old_runs });
        add(`✔ Eski sonuçlar yedeklendi (${p.old_runs.length} çalıştırma)`);
        keep();
      }

      for (const { slug } of sources) {
        if (p.docs.includes(slug)) continue;
        status(`… ${slug} yükleniyor`);
        const d = await withQuota(slug, () => call("/api/admin/ingest", "POST", { slug }));
        p.docs.push(slug);
        if (d.kept) {
          p.docs_kept = { ...p.docs_kept, [slug]: { ...d.kept, reason: d.error } };
          keep();
          add(`⚠ ${slug}: YENİLENEMEDİ, ${new Date(d.kept.ingested_at).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })} tarihli kayıtlı kopya kullanılıyor (${d.kept.chunks} parça). ${d.error}`);
          continue;
        }
        keep();
        add(`✔ ${slug}: ${d.result.chunks} parça`);
        await pause(d.result.chunks * CHUNK_INTERVAL_MS, (left) => `… dakika limitini aşmamak için ${left} sn bekleniyor`);
      }
      if (!p.retired_deleted) {
        checkStop();
        const del = await call("/api/admin/ingest", "DELETE");
        p.retired_deleted = true;
        keep();
        add(`✔ Silinen eski belge: ${del.deleted.join(", ") || "yok"}`);
        onDocsChanged();
      }

      let missing = 0;
      for (const [name, set] of Object.entries(before.testsets)) {
        const results = (p.results[name] ??= []);
        for (const item of set.items) {
          if (results.some((r) => r.id === item.id)) continue;
          const started = Date.now();
          status(`… ${set.label}: ${results.length + 1}/${set.items.length}`);
          try {
            const d = await withQuota(item.id, async () => {
              const r = await call("/api/eval", "POST", { id: item.id });
              return { result: r.result as EvalResult, quota: (r.quota ?? r.result?.quota) as QuotaInfo | undefined };
            });
            results.push(d.result);
            keep();
          } catch (e) {
            if (e instanceof QuotaStop || stop.current) throw e;
            add(`✖ ${item.id}: ${e instanceof Error ? e.message : e}`);
          }
          await pause(ITEM_INTERVAL_MS - (Date.now() - started));
        }
        const complete = results.length === set.items.length;
        if (!complete) missing += set.items.length - results.length;
        // Yarım kalan çalıştırma geçmişe tam sonuç gibi kaydedilmez, yalnızca dosyaya yazılır.
        if (complete && !p.metrics[name]) {
          p.metrics[name] = (await call("/api/eval/save", "POST", { results, set: name })).metrics;
          keep();
        }
        add(`${complete ? "✔" : "⚠"} ${set.label}: ${results.length}/${set.items.length} soru çalıştı`);
      }
      if (missing) throw new Error(`${missing} soru çalışmadı`);
      p.finished = true;
      keep();
      const kept = Object.keys(p.docs_kept ?? {});
      if (kept.length) add(`⚠ Yenilenemeyen belgeler: ${kept.join(", ")}`);
      add("✔ Bitti. Aşağıdaki düğmeyle sonuç dosyasını indirin.");
    } catch (e) {
      add(`${e instanceof QuotaStop ? "⏸" : "✖"} ${e instanceof Error ? e.message : e}.`);
      add("Yapılanlar bu tarayıcıda saklandı; \"Devam et\" kaldığı yerden sürdürür.");
    }
    setRunning(false);
  }

  function downloadResults() {
    if (!progress) return;
    const testsets = (JSON.parse(progress.key) as [unknown, EvalData["testsets"]])[1];
    const new_runs = Object.fromEntries(
      Object.entries(progress.results).map(([name, results]) => [
        name,
        { complete: results.length === testsets[name].items.length, metrics: progress.metrics[name] ?? null, results },
      ]),
    );
    downloadJson(`agu-round2-sonuclar-${new Date().toISOString().slice(0, 10)}.json`, {
      created_at: new Date().toISOString(),
      started_at: progress.started_at,
      docs_loaded: progress.docs.filter((s) => !progress.docs_kept?.[s]),
      docs_not_refreshed: progress.docs_kept ?? {},
      log,
      old_runs: progress.old_runs,
      new_runs,
    });
  }

  const primary = "rounded-lg bg-agu px-3 py-1.5 font-medium text-white hover:bg-agu-dark";
  const secondary = "rounded-lg border border-gray-300 px-3 py-1.5 hover:bg-gray-50";
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Belgeleri yenile ve testleri çalıştır</h2>
        <div className="flex gap-2">
          {running && <button onClick={() => (stop.current = true)} className={secondary}>Durdur</button>}
          {!running && canResume && <button onClick={() => run(true)} className={primary}>Devam et</button>}
          {!running && <button onClick={() => run(false)} className={canResume ? secondary : primary}>{progress ? "Baştan başlat" : "Başlat"}</button>}
        </div>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        Eski test sonuçlarını indirir, tüm belgeleri yeniden yükler, kullanılmayan eski belgeleri siler ve iki test setini çalıştırır.
        Dakikalık Gemini limitinde bekleyip sürer; bir belgenin sitesi kapalıysa kayıtlı kopyayla sürer ve bunu yazar; günlük limitte durur, ertesi gün aynı tarayıcıda &quot;Devam et&quot; ile kaldığı yerden sürer.
        Çalışırken bu sekmeyi açık tutun.
      </p>
      {log.length > 0 && (
        <pre aria-live="polite" className="mt-3 max-h-56 overflow-auto rounded-lg bg-gray-900 p-3 text-xs whitespace-pre-wrap text-gray-100">{log.join("\n")}</pre>
      )}
      {!running && hasResults && (
        <button onClick={downloadResults} className={`mt-3 ${secondary}`}>
          Sonuç dosyasını indir
        </button>
      )}
    </section>
  );
}
