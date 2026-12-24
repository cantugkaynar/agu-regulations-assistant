// Google Gemini API (REST) — embedding ve metin üretimi.
// Resmi REST uç noktası kullanılır, ekstra SDK gerekmez.
import { config } from "./config";
import { parseQuota, quotaText, type QuotaInfo } from "./quota";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Kullanıcı "Durdur"a bastığında atılır; tekrar denenmez, yedek modele geçilmez. */
export class StoppedError extends Error {
  constructor() {
    super("Kullanıcı cevabı durdurdu");
  }
}

function throwIfStopped(signal?: AbortSignal) {
  if (signal?.aborted) throw new StoppedError();
}

export class GeminiError extends Error {
  constructor(
    public status: number,
    message: string,
    public quota?: QuotaInfo, // yalnızca 429'da dolu
  ) {
    super(message);
  }
}

/**
 * Gemini REST çağrısı. Geçici hatalarda (429/500/503) kısa beklemelerle tekrar dener.
 * `maxAttempts` ve `deadline` ile toplam süre sınırlanır (Vercel zaman aşımına düşmemek için).
 */
async function callGemini(
  path: string,
  body: unknown,
  opts: { maxAttempts?: number; deadline?: number; signal?: AbortSignal } = {},
): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!config.geminiApiKey) throw new Error("GEMINI_API_KEY tanımlı değil (.env.local veya Vercel ortam değişkeni).");
  const maxAttempts = opts.maxAttempts ?? 4;
  const deadline = opts.deadline ?? Date.now() + 45_000;
  for (let attempt = 0; ; attempt++) {
    throwIfStopped(opts.signal);
    const controller = new AbortController();
    // Tek denemeyi en fazla 20 sn bekle: takılan istek iptal edilip tekrar / yedek modelle denenir.
    const timer = setTimeout(() => controller.abort(), Math.max(1000, Math.min(20_000, deadline - Date.now())));
    let res: Response;
    try {
      res = await fetch(`${BASE}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": config.geminiApiKey },
        body: JSON.stringify(body),
        signal: opts.signal ? AbortSignal.any([controller.signal, opts.signal]) : controller.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      throwIfStopped(opts.signal);
      if (attempt + 1 < maxAttempts && Date.now() < deadline - 5000) continue; // zaman aşımı → tekrar dene
      throw new GeminiError(504, `Gemini isteği zaman aşımına uğradı (${e instanceof Error ? e.message : e})`);
    }
    clearTimeout(timer);
    if (res.ok) return res.json();

    const text = await res.text();
    const quota = res.status === 429 ? parseQuota(text, path.replace(/^models\/|:.*$/g, "")) : undefined;
    // Günlük limit dolduysa tekrar denemek işe yaramaz.
    const retryable = quota ? quota.kind === "minute" || quota.kind === "unknown" : res.status >= 500;
    const waitMs = quota?.retry_after_s != null ? quota.retry_after_s * 1000 + 300 : 1500 * 2 ** attempt;
    if (!retryable || attempt + 1 >= maxAttempts || Date.now() + waitMs > deadline - 3000) {
      throw new GeminiError(res.status, `Gemini API hatası ${res.status}: ${quota ? quotaText(quota) : text.slice(0, 300)}`, quota);
    }
    await sleep(waitMs);
  }
}

/**
 * Metinleri vektöre çevirir (toplu, 25'erli gruplar halinde: tek istek ücretsiz dakika limitini tek başına doldurmasın).
 * `deadline` verilirse dakika limiti dolduğunda o ana kadar bekleyip devam eder.
 */
export async function embedTexts(
  texts: string[],
  taskType: TaskType,
  opts: { maxAttempts?: number; deadline?: number; signal?: AbortSignal } = {},
): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 25) {
    const batch = texts.slice(i, i + 25);
    const data = await callGemini(`models/${config.embeddingModel}:batchEmbedContents`, {
      requests: batch.map((t) => ({
        model: `models/${config.embeddingModel}`,
        content: { parts: [{ text: t.slice(0, 8000) }] },
        taskType,
        outputDimensionality: config.embeddingDim,
      })),
    }, opts);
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
  timeoutMs?: number;
  onModel?: (model: string) => void; // yanıtı veren modeli bildirir
  signal?: AbortSignal; // kullanıcı durdurursa çağrı iptal edilir
}): Promise<T> {
  const contents = [
    ...(opts.history ?? []).map((h) => ({ role: h.role, parts: [{ text: h.text }] })),
    { role: "user", parts: [{ text: opts.prompt }] },
  ];
  const body = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents,
    generationConfig: {
      temperature: opts.temperature ?? 0.1,
      responseMimeType: "application/json",
      responseSchema: opts.schema,
    },
  };
  // Model yoğunsa (503), limit dolduysa (429) veya bulunamadıysa (404) sıradaki modele geç.
  const models = Array.from(new Set([opts.model ?? config.chatModel, ...config.fallbackModels]));
  const deadline = Date.now() + (opts.timeoutMs ?? 50_000);
  let data: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  let lastErr: unknown;
  for (const model of models) {
    if (Date.now() > deadline - 3000) break;
    try {
      data = await callGemini(`models/${model}:generateContent`, body, { maxAttempts: 2, deadline, signal: opts.signal });
      opts.onModel?.(model);
      break;
    } catch (e) {
      if (e instanceof StoppedError) throw e;
      lastErr = e;
      const status = e instanceof GeminiError ? e.status : 0;
      console.warn(`Gemini modeli ${model} başarısız (${status}), sıradaki deneniyor`);
      if (![404, 429, 500, 502, 503, 504].includes(status)) throw e;
    }
  }
  if (!data) throw lastErr ?? new Error("Gemini yanıt vermedi");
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
