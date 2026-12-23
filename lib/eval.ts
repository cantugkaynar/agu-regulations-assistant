// Değerlendirme (evaluation): test setindeki her soruyu asistana sorar,
// cevabı beklenen cevapla karşılaştırır (LLM-as-judge) ve metrikleri hesaplar.
import type { SupabaseClient } from "@supabase/supabase-js";
import testsetJson from "../data/eval/testset.json";
import gunlukJson from "../data/eval/testset_gunluk.json";
import { config } from "./config";
import { GeminiError, generateJSON } from "./gemini";
import type { QuotaInfo } from "./quota";
import { answerQuestion } from "./rag";

export type TestItem = {
  id: string;
  lang: "tr" | "en";
  type: "answerable" | "refuse";
  category: string;
  question: string;
  expected_answer: string;
  expected_source: string | null;
  expected_article: string | null;
  verified?: boolean;
};

export const TESTSET = testsetJson as TestItem[];
/** Günlük/özensiz dille yazılmış sorular (yazım hatası, Türkçe karakter yok, argo). */
export const TESTSET_GUNLUK = gunlukJson as TestItem[];
export const TESTSETS: Record<string, { label: string; items: TestItem[] }> = {
  standart: { label: "Standart (50 soru)", items: TESTSET },
  gunluk: { label: `Günlük dil (${TESTSET_GUNLUK.length} soru)`, items: TESTSET_GUNLUK },
};
export const findTestItem = (id: string) => [...TESTSET, ...TESTSET_GUNLUK].find((t) => t.id === id);

export type EvalResult = {
  id: string;
  type: TestItem["type"];
  question: string;
  expected_answer: string;
  answer: string;
  status: "answered" | "refused";
  refusal_category: string | null;
  cited: { doc_slug: string; article: string | null }[];
  correct: boolean; // cevaplanabilir soruda doğru cevap / reddedilmesi gerekende doğru ret
  citation_correct: boolean | null; // sadece cevaplanan + cevaplanabilir sorularda
  hallucination: boolean | null; // sadece cevaplanan sorularda
  judge_note: string;
  latency_ms: number;
  error?: string;
  quota?: QuotaInfo; // hata Gemini limitinden geldiyse: soru ölçülmedi, sonra tekrar denenebilir
};

const JUDGE_SCHEMA = {
  type: "OBJECT",
  properties: {
    correct: { type: "BOOLEAN", description: "Does the answer contain the key facts of the expected answer without contradicting it?" },
    hallucination: {
      type: "BOOLEAN",
      description: "Does the answer contain any factual claim (number, date, rule) NOT supported by the retrieved sources?",
    },
    note: { type: "STRING" },
  },
  required: ["correct", "hallucination", "note"],
};

const JUDGE_SYSTEM = `You are a strict evaluator for a university-regulation RAG assistant.
Compare the MODEL ANSWER with the EXPECTED ANSWER (written and verified by the team) and with the RETRIEVED SOURCES.
- correct = true only if the model answer conveys the key facts (numbers, dates, conditions) of the expected answer and does not contradict it. Extra correct details are fine. Language (Turkish/English) does not matter.
- hallucination = true if the model answer states any specific fact that is not supported by the retrieved sources text.
Reply with JSON only. Keep "note" under 30 words.`;

function normArticle(a: string | null | undefined) {
  return (a ?? "").toUpperCase().replace(/\s+/g, " ").replace("ARTICLE", "MADDE").trim();
}

export async function evaluateItem(supabase: SupabaseClient, item: TestItem): Promise<EvalResult> {
  const base = {
    id: item.id,
    type: item.type,
    question: item.question,
    expected_answer: item.expected_answer,
  };
  try {
    const r = await answerQuestion(supabase, item.question);
    const cited = r.citations.map((c) => ({ doc_slug: c.doc_slug, article: c.article }));

    if (item.type === "refuse") {
      const correct = r.status === "refused";
      let hallucination: boolean | null = null;
      if (!correct) {
        // Reddetmesi gerekirken cevapladıysa, cevabın kaynaklara dayanıp dayanmadığına bak.
        const j = await judge(item, r.answer, r.retrieved.map((x) => x.content).join("\n---\n"));
        hallucination = j.hallucination;
      }
      return {
        ...base,
        answer: r.answer,
        status: r.status,
        refusal_category: r.refusal_category,
        cited,
        correct,
        citation_correct: null,
        hallucination,
        judge_note: correct ? `Doğru ret (${r.refusal_category})` : "Reddetmesi gerekirken cevap verdi",
        latency_ms: r.latency_ms,
      };
    }

    // Cevaplanabilir soru
    if (r.status === "refused") {
      return {
        ...base,
        answer: r.answer,
        status: r.status,
        refusal_category: r.refusal_category,
        cited,
        correct: false,
        citation_correct: null,
        hallucination: null,
        judge_note: `Gereksiz ret (${r.refusal_category})`,
        latency_ms: r.latency_ms,
      };
    }

    // Model tüm getirilen kaynakları gördü; halüsinasyon kontrolü de bunlara göre yapılır.
    const allSources = r.retrieved.map((x) => x.content).join("\n---\n");
    const j = await judge(item, r.answer, allSources);

    const citation_correct = cited.some(
      (c) =>
        c.doc_slug.startsWith(item.expected_source ?? "") &&
        (!item.expected_article || normArticle(c.article) === normArticle(item.expected_article)),
    ) || (item.expected_source === "lisans-yonetmeligi" && cited.some((c) => c.doc_slug === "lisans-yonetmeligi-degisiklik-2025"));

    return {
      ...base,
      answer: r.answer,
      status: r.status,
      refusal_category: null,
      cited,
      correct: j.correct,
      citation_correct,
      hallucination: j.hallucination,
      judge_note: j.note,
      latency_ms: r.latency_ms,
    };
  } catch (e) {
    return {
      ...base,
      answer: "",
      status: "refused",
      refusal_category: "error",
      cited: [],
      correct: false,
      citation_correct: null,
      hallucination: null,
      judge_note: "Hata",
      latency_ms: 0,
      error: e instanceof Error ? e.message : String(e),
      ...(e instanceof GeminiError && e.quota ? { quota: e.quota } : {}),
    };
  }
}

async function judge(item: TestItem, answer: string, sources: string) {
  return generateJSON<{ correct: boolean; hallucination: boolean; note: string }>({
    model: config.judgeModel,
    system: JUDGE_SYSTEM,
    schema: JUDGE_SCHEMA,
    temperature: 0,
    prompt: `QUESTION: ${item.question}\n\nEXPECTED ANSWER: ${item.expected_answer}\n\nMODEL ANSWER: ${answer}\n\nRETRIEVED SOURCES:\n${sources.slice(0, 12000)}`,
  });
}

export type Metrics = {
  total: number;
  answerable: number;
  refusable: number;
  accuracy: number; // doğru cevaplanan / cevaplanabilir
  citation_accuracy: number; // doğru kaynak / cevaplanan cevaplanabilir
  hallucination_rate: number; // halüsinasyonlu / cevaplanan tüm cevaplar
  correct_refusal_rate: number; // doğru reddedilen / reddedilmesi gereken
  false_refusal_rate: number; // gereksiz ret / cevaplanabilir
  errors: number;
  avg_latency_ms: number;
  targets: Record<string, { target: string; pass: boolean }>;
};

const pct = (a: number, b: number) => (b === 0 ? 0 : Math.round((a / b) * 1000) / 10);

export function computeMetrics(results: EvalResult[]): Metrics {
  const ans = results.filter((r) => r.type === "answerable");
  const ref = results.filter((r) => r.type === "refuse");
  const answeredAns = ans.filter((r) => r.status === "answered");
  const answeredAll = results.filter((r) => r.status === "answered");

  const accuracy = pct(ans.filter((r) => r.correct).length, ans.length);
  const citation_accuracy = pct(answeredAns.filter((r) => r.citation_correct).length, answeredAns.length);
  const hallucination_rate = pct(answeredAll.filter((r) => r.hallucination).length, answeredAll.length);
  const correct_refusal_rate = pct(ref.filter((r) => r.correct).length, ref.length);
  const false_refusal_rate = pct(ans.filter((r) => r.status === "refused").length, ans.length);
  const lat = results.filter((r) => r.latency_ms > 0);

  return {
    total: results.length,
    answerable: ans.length,
    refusable: ref.length,
    accuracy,
    citation_accuracy,
    hallucination_rate,
    correct_refusal_rate,
    false_refusal_rate,
    errors: results.filter((r) => r.error).length,
    avg_latency_ms: lat.length ? Math.round(lat.reduce((s, r) => s + r.latency_ms, 0) / lat.length) : 0,
    targets: {
      accuracy: { target: "≥ %85", pass: accuracy >= 85 },
      citation_accuracy: { target: "≥ %90", pass: citation_accuracy >= 90 },
      hallucination_rate: { target: "≤ %5", pass: hallucination_rate <= 5 },
      correct_refusal_rate: { target: "≥ %90", pass: correct_refusal_rate >= 90 },
    },
  };
}
