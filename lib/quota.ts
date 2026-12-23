// Gemini ücretsiz katman limiti (429) bilgisi. Hem sunucu hem tarayıcı kullanır.

export type QuotaInfo = {
  /** minute: beklemek yeter · day: yarın devam · none: bu model için ücretsiz kota yok · unknown: Google söylemedi */
  kind: "minute" | "day" | "none" | "unknown";
  id: string | null; // Google'ın limit adı (quotaId)
  model: string;
  limit: number | null;
  retry_after_s: number | null;
};

/** Google'ın 429 yanıtından hangi limitin dolduğunu ve ne kadar beklemek gerektiğini çıkarır. */
export function parseQuota(body: string, model: string): QuotaInfo {
  type Detail = { violations?: { quotaId?: string; quotaValue?: string }[]; retryDelay?: string };
  let details: Detail[] = [];
  let message = body;
  try {
    const parsed = JSON.parse(body);
    const error = (Array.isArray(parsed) ? parsed[0] : parsed)?.error;
    details = error?.details ?? [];
    message = error?.message ?? body;
  } catch {
    // JSON değilse aşağıda düz metinden okunur
  }
  const violations = details.flatMap((d) => d.violations ?? []);
  // Birden fazla limit dolduysa en uzun süreni (günlük) esas al.
  const v = violations.find((x) => /PerDay/i.test(x.quotaId ?? "")) ?? violations[0];
  const id = v?.quotaId ?? null;
  const limitText = v?.quotaValue ?? message.match(/limit:\s*(\d+)/)?.[1];
  const limit = limitText === undefined ? null : Number(limitText);
  const delay = details.find((d) => d.retryDelay)?.retryDelay ?? message.match(/retry in ([\d.]+)s/i)?.[1];
  const retry = delay === undefined ? NaN : parseFloat(delay);
  return {
    kind: limit === 0 ? "none" : /PerDay/i.test(id ?? "") ? "day" : /PerMinute/i.test(id ?? "") ? "minute" : "unknown",
    id,
    model,
    limit,
    retry_after_s: Number.isFinite(retry) ? Math.ceil(retry) : null,
  };
}

/** Günlük limitler Pasifik saatiyle gece yarısı sıfırlanır; o anı Türkiye saatiyle yazar. */
export function dailyResetText(now = new Date()): string {
  const pacific = new Date(now.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const next = new Date(pacific);
  next.setHours(24, 0, 0, 0);
  const reset = new Date(now.getTime() + (next.getTime() - pacific.getTime()));
  return reset.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

/** Limit bilgisini sade Türkçeyle anlatır. */
export function quotaText(q: QuotaInfo): string {
  const what = `${q.model}${q.limit !== null ? `, limit ${q.limit}` : ""}${q.id ? `, ${q.id}` : ""}`;
  if (q.kind === "day") return `Günlük ücretsiz Gemini limiti doldu (${what}). ${dailyResetText()} itibarıyla (Türkiye saati) sıfırlanması bekleniyor`;
  if (q.kind === "none") return `Bu model için ücretsiz kota 0 görünüyor, beklemek çözmez (${what})`;
  const wait = q.retry_after_s !== null ? `; Google ${q.retry_after_s} sn beklemeyi öneriyor` : "";
  if (q.kind === "minute") return `Dakikalık ücretsiz Gemini limiti doldu (${what})${wait}`;
  return `Gemini limiti doldu; Google dakikalık mı günlük mü olduğunu belirtmedi (${what})${wait}`;
}
