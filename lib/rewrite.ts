// Sorgu yeniden yazma (query rewriting): günlük/özensiz dille yazılmış soruyu
// ("hocam finaller ne zmn", "devamsizlik kac olcak", "ekle sil ne zamandı ya")
// resmi yönetmelik diline çevirir. Arama bu temiz sorguyla + orijinal soruyla yapılır.
import { config } from "./config";
import { generateJSON, StoppedError } from "./gemini";

export type Rewrite = {
  language: "tr" | "en";
  normalized: string; // düzgün yazılmış tam soru (kullanıcının dilinde)
  search_tr: string; // yönetmelik terimleriyle Türkçe arama sorgusu
  search_en: string; // akademik takvim/SSS İngilizce olduğu için İngilizce arama sorgusu
};

const SYSTEM = `You normalize student questions for a search engine over Abdullah Gül University (AGÜ) regulations,
the 2026-2027 academic calendar (in English) and the student affairs FAQ (in English).
Students often write casually: typos, missing Turkish characters (i/ı, s/ş, g/ğ, c/ç, o/ö, u/ü), slang, abbreviations
(ort, agno, gno, akts, but, final, vize, ekle sil, cap, yandal, erasmus, devamsızlık, hoca, kanka, ya, abi, zmn, nbr, slm).
Your job:
- "language": the language the student wrote in ("tr" or "en"). Casual Turkish without Turkish characters is still "tr".
- "normalized": the same question rewritten as a clear, correctly spelled, complete question in the student's language.
  Keep the meaning exactly; drop greetings/slang/filler. Do NOT answer it. Do NOT add facts.
  If the student asks about a GENERAL rule using "I/my/ben/benim" ("kaydımı dondursam ne olur", "can I transfer
  with my gpa"), rewrite it as a general rule question
  ("Kaydını donduran öğrencinin durumu ne olur?", "What are the GPA conditions for transfer?").
  Keep it personal ONLY if it needs the student's own record (their actual grade/GPA value/transcript) or a judgement on their case.
  If a previous question is given and the new one is a short follow-up ("peki baharda?", "ya yazın?"), merge them into one full question.
- "search_tr": a short Turkish keyword query using official regulation terms
  (e.g. "ders yükü AKTS", "dersten çekilme W notu", "sınav sonuçlarına itiraz süresi", "genel not ortalaması hesaplama",
  "mazeret sağlık raporu teslim süresi", "devam zorunluluğu NA", "mezuniyet koşulları AKTS", "sınamalı öğrenci", "çift anadal başvuru koşulları").
- "search_en": the same as an English keyword query using academic-calendar/FAQ terms
  (e.g. "add-drop dates fall 2026", "final exams spring 2027", "course withdrawal", "tuition payment", "make-up exam").
Mapping hints: vize=midterm/ara sınav, final=final exam, bütünleme/büt = make-up/resit, ekle-sil=add-drop,
agno/gno/ort = genel not ortalaması (GPA), çekilme=withdrawal, kayıt yenileme=course registration renewal,
güz=fall, bahar=spring, yaz okulu=summer school, devamsızlık=attendance, rapor=medical report, itiraz=objection.
Personal data must never be added. Reply with JSON only.`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    language: { type: "STRING", enum: ["tr", "en"] },
    normalized: { type: "STRING" },
    search_tr: { type: "STRING" },
    search_en: { type: "STRING" },
  },
  required: ["language", "normalized", "search_tr", "search_en"],
};

export async function rewriteQuery(question: string, previousQuestion?: string, signal?: AbortSignal): Promise<Rewrite | null> {
  if (process.env.RAG_QUERY_REWRITE === "off") return null;
  try {
    const r = await generateJSON<Rewrite>({
      system: SYSTEM,
      schema: SCHEMA,
      temperature: 0,
      timeoutMs: 15_000,
      hedgeMs: 3_500,
      model: config.chatModel,
      signal,
      prompt: `${previousQuestion ? `PREVIOUS QUESTION: ${previousQuestion.slice(0, 500)}\n` : ""}STUDENT QUESTION: ${question}`,
    });
    if (!r?.normalized?.trim()) return null;
    return {
      language: r.language === "en" ? "en" : "tr",
      normalized: r.normalized.trim().slice(0, 500),
      search_tr: (r.search_tr ?? "").trim().slice(0, 300),
      search_en: (r.search_en ?? "").trim().slice(0, 300),
    };
  } catch (e) {
    if (e instanceof StoppedError) throw e;
    // Yeniden yazma başarısız olursa orijinal soruyla devam edilir; sohbet asla bunun yüzünden düşmez.
    console.warn("Sorgu yeniden yazılamadı:", e instanceof Error ? e.message.slice(0, 150) : e);
    return null;
  }
}
