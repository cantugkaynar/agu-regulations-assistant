// Google Gemini API (REST) — embedding ve metin üretimi.
// Resmi REST uç noktası kullanılır, ekstra SDK gerekmez.
import { config } from "./config";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callGemini(path: string, body: unknown, attempt = 0): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!config.geminiApiKey) throw new Error("GEMINI_API_KEY tanımlı değil (.env.local veya Vercel ortam değişkeni).");
  const res = await fetch(`${BASE}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": config.geminiApiKey },
    body: JSON.stringify(body),
  });
  if (res.ok) return res.json();

  const text = await res.text();
  // Ücretsiz katmanda dakikalık limit aşılırsa (429) veya geçici hata (5xx) olursa bekleyip tekrar dene.
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    let waitMs = 2000 * 2 ** attempt;
    const m = text.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/);
    if (m) waitMs = Math.min(Math.ceil(Number(m[1]) * 1000) + 500, 60_000);
    await sleep(waitMs);
    return callGemini(path, body, attempt + 1);
  }
  throw new Error(`Gemini API hatası ${res.status}: ${text.slice(0, 500)}`);
}

/** Metinleri vektöre çevirir (toplu, 100'erli gruplar halinde). */
export async function embedTexts(texts: string[], taskType: TaskType): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 100) {
    const batch = texts.slice(i, i + 100);
    const data = await callGemini(`models/${config.embeddingModel}:batchEmbedContents`, {
      requests: batch.map((t) => ({
        model: `models/${config.embeddingModel}`,
        content: { parts: [{ text: t.slice(0, 8000) }] },
        taskType,
        outputDimensionality: config.embeddingDim,
      })),
    });
    for (const e of data.embeddings ?? []) out.push(normalize(e.values));
  }
  return out;
}

export async function embedQuery(text: string) {
  const [v] = await embedTexts([text], "RETRIEVAL_QUERY");
  return v;
}

function normalize(v: number[]) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

/** JSON şemasına uygun yanıt üretir. */
export async function generateJSON<T>(opts: {
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  model?: string;
  temperature?: number;
  history?: { role: "user" | "model"; text: string }[];
}): Promise<T> {
  const contents = [
    ...(opts.history ?? []).map((h) => ({ role: h.role, parts: [{ text: h.text }] })),
    { role: "user", parts: [{ text: opts.prompt }] },
  ];
  const data = await callGemini(`models/${opts.model ?? config.chatModel}:generateContent`, {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents,
    generationConfig: {
      temperature: opts.temperature ?? 0.1,
      responseMimeType: "application/json",
      responseSchema: opts.schema,
    },
  });
  const text: string =
    data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
  if (!text) {
    const reason = data.candidates?.[0]?.finishReason ?? data.promptFeedback?.blockReason ?? "bilinmiyor";
    throw new Error(`Gemini boş yanıt döndürdü (sebep: ${reason})`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]) as T;
    throw new Error("Gemini yanıtı JSON olarak okunamadı: " + text.slice(0, 200));
  }
}
