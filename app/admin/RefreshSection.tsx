"use client";
import { useEffect, useRef, useState } from "react";
import type { EvalResult, TestItem } from "@/lib/eval";

type EvalData = { testsets: Record<string, { label: string; items: TestItem[] }>; runs: unknown[] };

function downloadJson(name: string, data: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

async function call(url: string, method: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({ error: `Sunucu yanıtı okunamadı (HTTP ${r.status})` }));
  if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
  return d;
}

/** Eski sonuçları yedekler, belgeleri yeniden yükler, kullanılmayan belgeleri siler ve tüm test setlerini çalıştırır. */
export default function RefreshSection({ slugs, onDocsChanged }: { slugs: string[]; onDocsChanged: () => void }) {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [output, setOutput] = useState<unknown>(null);
  const stop = useRef(false);

  // Sekme yanlışlıkla kapatılırsa tarayıcı uyarsın.
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  async function run() {
    const day = new Date().toISOString().slice(0, 10);
    const lines: string[] = [];
    const add = (m: string) => {
      lines.push(m);
      setLog([...lines]);
    };
    const newRuns: Record<string, { complete: boolean; metrics: unknown; results: EvalResult[] }> = {};
    let oldRuns: unknown[] = [];
    stop.current = false;
    setRunning(true);
    setOutput(null);
    try {
      const before: EvalData = await call("/api/eval", "GET");
      oldRuns = before.runs;
      downloadJson(`agu-eval-eski-${day}.json`, { runs: oldRuns });
      add(`✔ Eski sonuçlar yedeklendi (${oldRuns.length} çalıştırma)`);

      for (const slug of slugs) {
        if (stop.current) throw new Error("Durduruldu");
        const d = await call("/api/admin/ingest", "POST", { slug });
        add(`✔ ${slug}: ${d.result.chunks} parça`);
      }
      const del = await call("/api/admin/ingest", "DELETE");
      add(`✔ Silinen eski belge: ${del.deleted.join(", ") || "yok"}`);
      onDocsChanged();

      for (const [name, set] of Object.entries(before.testsets)) {
        const results: EvalResult[] = [];
        for (const [i, item] of set.items.entries()) {
          if (stop.current) break;
          setLog([...lines, `… ${set.label}: ${i + 1}/${set.items.length}`]);
          try {
            results.push((await call("/api/eval", "POST", { id: item.id })).result);
          } catch (e) {
            add(`✖ ${item.id}: ${e instanceof Error ? e.message : e}`);
          }
          await new Promise((res) => setTimeout(res, 3000)); // ücretsiz katman dakika limiti
        }
        const complete = results.length === set.items.length;
        newRuns[name] = { complete, metrics: null, results };
        // Yarım kalan çalıştırma geçmişe tam sonuç gibi kaydedilmez, yalnızca dosyaya yazılır.
        if (complete) newRuns[name].metrics = (await call("/api/eval/save", "POST", { results, set: name })).metrics;
        add(`${complete ? "✔" : "⚠"} ${set.label}: ${results.length}/${set.items.length} soru çalıştı`);
        if (stop.current) throw new Error("Durduruldu");
      }
      add("✔ Bitti. Aşağıdaki düğmeyle sonuç dosyasını indirin.");
    } catch (e) {
      add(`✖ ${e instanceof Error ? e.message : e}. Kalan adımlar çalıştırılmadı.`);
    }
    if (Object.keys(newRuns).length) setOutput({ created_at: new Date().toISOString(), log: lines, old_runs: oldRuns, new_runs: newRuns });
    setRunning(false);
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Belgeleri yenile ve testleri çalıştır</h2>
        {running ? (
          <button onClick={() => (stop.current = true)} className="rounded-lg border border-gray-300 px-3 py-1.5">Durdur</button>
        ) : (
          <button onClick={run} className="rounded-lg bg-agu px-3 py-1.5 font-medium text-white hover:bg-agu-dark">Başlat</button>
        )}
      </div>
      <p className="mt-1 text-xs text-gray-500">
        Eski test sonuçlarını indirir, tüm belgeleri yeniden yükler, kullanılmayan eski belgeleri siler ve iki test setini çalıştırır.
        Bitene kadar bu sekmeyi açık tutun.
      </p>
      {log.length > 0 && (
        <pre aria-live="polite" className="mt-3 max-h-56 overflow-auto rounded-lg bg-gray-900 p-3 text-xs text-gray-100">{log.join("\n")}</pre>
      )}
      {output !== null && (
        <button
          onClick={() => downloadJson(`agu-round2-sonuclar-${new Date().toISOString().slice(0, 10)}.json`, output)}
          className="mt-3 rounded-lg border border-gray-300 px-3 py-1.5 hover:bg-gray-50"
        >
          Sonuç dosyasını indir
        </button>
      )}
    </section>
  );
}
