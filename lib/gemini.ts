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

const TRY_NEXT_MODEL = [404, 429, 500, 502, 503, 504];

/**
 * Modelleri sırayla dener, ilk başarılı yanıtı döndürür. `hedgeMs` verilirse yanıt o sürede gelmediğinde
 * beklemeye devam ederken sıradaki modeli de başlatır (aynı anda en fazla iki); kaybeden çağrı iptal edilir.
 */
function firstAnswer<R>(
  models: string[],
  call: (model: string, signal: AbortSignal) => Promise<R>,
  opts: { deadline: number; hedgeMs?: number },
): Promise<{ data: R; model: string }> {
  return new Promise((resolve, reject) => {
    const controllers: AbortController[] = [];
    let next = 0;
    let running = 0;
    let done = false;
    let lastErr: unknown;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (settle: () => void) => {
      done = true;
      clearTimeout(timer);
      settle();
      controllers.forEach((c) => c.abort());
    };
    const start = () => {
      clearTimeout(timer);
      if (next >= models.length || Date.now() > opts.deadline - 3000) {
        if (!running) finish(() => reject(lastErr ?? new Error("Gemini yanıt vermedi")));
        return;
      }
      const model = models[next++];
      const controller = new AbortController();
      controllers.push(controller);
      running++;
      if (opts.hedgeMs && running < 2) timer = setTimeout(start, opts.hedgeMs);
      call(model, controller.signal).then(
        (data) => {
          if (!done) finish(() => resolve({ data, model }));
        },
        (e) => {
          running--;
          if (done) return;
          const status = e instanceof GeminiError ? e.status : 0;
          if (e instanceof StoppedError) return finish(() => reject(e));
          lastErr = e;
          if (!TRY_NEXT_MODEL.includes(status)) {
            // Beklenmeyen hata: diğer çağrı hâlâ sürüyorsa onun yanıtı beklenir.
            next = models.length;
            if (!running) finish(() => reject(e));
            return;
          }
          console.warn(`Gemini modeli ${model} başarısız (${status}), sıradaki deneniyor`);
          start();
        },
      );
    };
    start();
  });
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
  hedgeMs?: number; // yanıt bu sürede gelmezse sıradaki model de başlatılır (öğrenci beklerken)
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
  // Öğrenci beklerken aynı modeli bekleyip tekrar denemek yerine hemen sıradakine geçilir; en sonda ana model bir kez daha denenir.
  const { data, model } = await firstAnswer(
    opts.hedgeMs ? [...models, models[0]] : models,
    (m, lost) =>
      callGemini(`models/${m}:generateContent`, body, {
        maxAttempts: opts.hedgeMs ? 1 : 2,
        deadline,
        signal: opts.signal ? AbortSignal.any([opts.signal, lost]) : lost,
      }),
    { deadline, hedgeMs: opts.hedgeMs },
  );
  opts.onModel?.(model);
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
