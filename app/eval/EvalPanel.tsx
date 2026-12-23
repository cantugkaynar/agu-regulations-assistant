"use client";
import { useEffect, useRef, useState } from "react";
import type { EvalResult, Metrics, TestItem } from "@/lib/eval";

type Run = { id: string; model: string; total: number; metrics: Metrics; results: EvalResult[]; created_at: string };

function computeClient(results: EvalResult[]) {
  const ans = results.filter((r) => r.type === "answerable");
  const ref = results.filter((r) => r.type === "refuse");
  const answered = ans.filter((r) => r.status === "answered");
  const all = results.filter((r) => r.status === "answered");
  const p = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return {
    accuracy: p(ans.filter((r) => r.correct).length, ans.length),
    citation_accuracy: p(answered.filter((r) => r.citation_correct).length, answered.length),
    hallucination_rate: p(all.filter((r) => r.hallucination).length, all.length),
    correct_refusal_rate: p(ref.filter((r) => r.correct).length, ref.length),
  };
}

const LABELS: [keyof ReturnType<typeof computeClient>, string, string, (v: number) => boolean][] = [
  ["accuracy", "Doğruluk", "≥ %85", (v) => v >= 85],
  ["citation_accuracy", "Kaynak doğruluğu", "≥ %90", (v) => v >= 90],
  ["hallucination_rate", "Halüsinasyon", "≤ %5", (v) => v <= 5],
  ["correct_refusal_rate", "Doğru reddetme", "≥ %90", (v) => v >= 90],
];

/** Bu test setine ait (soru kimlikleri eşleşen) en son kaydedilmiş çalıştırmanın sonuçları. */
function latestFor(runs: Run[], items: TestItem[]): EvalResult[] {
  const ids = new Set(items.map((t) => t.id));
  const run = runs.find((r) => r.results?.some((x) => ids.has(x.id)));
  return run ? run.results.filter((x) => ids.has(x.id)) : [];
}

export default function EvalPanel({ canRun }: { canRun: boolean }) {
  const [sets, setSets] = useState<Record<string, { label: string; items: TestItem[] }>>({});
  const [setName, setSetName] = useState("standart");
  const testset = sets[setName]?.items ?? [];
  const setNameRef = useRef("standart");
  const [runs, setRuns] = useState<Run[]>([]);
  const [results, setResults] = useState<EvalResult[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const stop = useRef(false);

  async function load() {
    const r = await fetch("/api/eval");
    if (!r.ok) return;
    const d = await r.json();
    setSets(d.testsets);
    setRuns(d.runs);
    setResults(latestFor(d.runs, d.testsets?.[setNameRef.current]?.items ?? []));
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  async function run() {
    stop.current = false;
    setRunning(true);
    setResults([]);
    setMsg(null);
    const out: EvalResult[] = [];
    for (const [i, item] of testset.entries()) {
      if (stop.current) break;
      setProgress(i);
      const r = await fetch("/api/eval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      const d = await r.json().catch(() => null);
      if (d?.result) {
        out.push(d.result);
        setResults([...out]);
      }
      await new Promise((res) => setTimeout(res, 3000)); // ücretsiz katman dakika limiti
    }
    setProgress(testset.length);
    if (out.length) {
      const s = await fetch("/api/eval/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ results: out, set: setName }),
      });
      setMsg(s.ok ? "Sonuçlar Supabase'e (eval_runs) kaydedildi ✔" : "Kaydedilemedi");
      load();
    }
    setRunning(false);
  }

  function download() {
    const blob = new Blob([JSON.stringify({ metrics: computeClient(results), results }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `agu-eval-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  }

  const ids = new Set(testset.map((t) => t.id));
  const m = computeClient(results.filter((r) => ids.has(r.id)));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Değerlendirme</h1>
          <div className="mt-2 flex flex-wrap gap-1 text-sm">
            {Object.entries(sets).map(([k, v]) => (
              <button
                key={k}
                disabled={running}
                onClick={() => {
                  setSetName(k);
                  setNameRef.current = k;
                  setResults(latestFor(runs, v.items));
                }}
                className={`rounded-md px-3 py-1 ${setName === k ? "bg-gray-800 text-white" : "border border-gray-300"}`}
              >
                {v.label}
              </button>
            ))}
          </div>
          <p className="text-sm text-gray-500">
            {testset.filter((t) => t.type === "answerable").length} cevaplanabilir +{" "}
            {testset.filter((t) => t.type === "refuse").length} reddedilmesi gereken soru. Cevaplar LLM hakem (LLM-as-judge)
            ile beklenen cevaplara göre puanlanır. Ekip üyelerinin elle onayladığı beklenen cevap:{" "}
            {testset.filter((t) => t.verified).length}/{testset.length}.
          </p>
        </div>
        <div className="flex gap-2">
          {canRun && (
            running ? (
              <button onClick={() => (stop.current = true)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm">
                Durdur ({progress}/{testset.length})
              </button>
            ) : (
              <button onClick={run} className="rounded-lg bg-agu px-4 py-2 text-sm font-medium text-white hover:bg-agu-dark">
                Değerlendirmeyi çalıştır
              </button>
            )
          )}
          {results.length > 0 && (
            <button onClick={download} className="rounded-lg border border-gray-300 px-4 py-2 text-sm">JSON indir</button>
          )}
        </div>
      </div>
      {!canRun && <p className="text-xs text-gray-500">Çalıştırma yetkisi yalnızca yöneticilerde (ADMIN_EMAILS). Son sonuçlar aşağıda.</p>}
      {msg && <div className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{msg}</div>}
      {running && (
        <div className="h-2 w-full overflow-hidden rounded bg-gray-200">
          <div className="h-full bg-agu transition-all" style={{ width: `${(progress / Math.max(1, testset.length)) * 100}%` }} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {LABELS.map(([k, label, target, pass]) => (
          <div key={k} className="rounded-xl border border-gray-200 bg-white p-4">
            <div className="text-xs text-gray-500">{label}</div>
            <div className="text-3xl font-semibold">%{m[k]}</div>
            <div className={`text-xs ${results.length ? (pass(m[k]) ? "text-green-600" : "text-red-600") : "text-gray-400"}`}>
              Hedef {target} {results.length ? (pass(m[k]) ? "✔" : "✖") : ""}
            </div>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500">
            <tr>
              <th className="p-2">ID</th>
              <th className="p-2">Soru</th>
              <th className="p-2">Tür</th>
              <th className="p-2">Durum</th>
              <th className="p-2">Doğru</th>
              <th className="p-2">Kaynak</th>
              <th className="p-2">Halüs.</th>
              <th className="p-2">Not</th>
            </tr>
          </thead>
          <tbody>
            {testset.map((t) => {
              const r = results.find((x) => x.id === t.id);
              return (
                <tr key={t.id} className="border-t border-gray-100 align-top">
                  <td className="p-2 text-xs text-gray-500">{t.id}</td>
                  <td className="p-2">
                    <details>
                      <summary className="cursor-pointer">{t.question}</summary>
                      <div className="mt-1 text-xs text-gray-500"><b>Beklenen:</b> {t.expected_answer}</div>
                      {r && <div className="mt-1 whitespace-pre-wrap text-xs text-gray-700"><b>Cevap:</b> {r.answer}</div>}
                    </details>
                  </td>
                  <td className="p-2 text-xs">{t.type === "answerable" ? "cevap" : "ret"}</td>
                  <td className="p-2 text-xs">{r ? r.status : "—"}</td>
                  <td className="p-2">{r ? (r.correct ? "✅" : "❌") : ""}</td>
                  <td className="p-2">{r?.citation_correct == null ? "—" : r.citation_correct ? "✅" : "❌"}</td>
                  <td className="p-2">{r?.hallucination == null ? "—" : r.hallucination ? "⚠️" : "—"}</td>
                  <td className="p-2 text-xs text-gray-500">{r ? (r.error ?? r.judge_note) : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!running && results.length > 0 && (
        <p className="text-xs text-gray-500">
          Gösterilen: Supabase&apos;e kaydedilmiş son çalıştırma ({results.length} soru). &quot;JSON indir&quot; bu sonuçları indirir.
        </p>
      )}
      {runs.length > 0 && (
        <section>
          <h2 className="font-semibold">Geçmiş çalıştırmalar</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {runs.map((r) => (
              <li key={r.id}>
                <button onClick={() => setResults(r.results)} className="text-agu hover:underline">
                  {new Date(r.created_at).toLocaleString("tr-TR")}
                </button>{" "}
                · {r.model} · doğruluk %{r.metrics.accuracy} · kaynak %{r.metrics.citation_accuracy} · halüs. %
                {r.metrics.hallucination_rate} · ret %{r.metrics.correct_refusal_rate}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
