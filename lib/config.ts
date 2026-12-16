// Tüm ayarlar ortam değişkenlerinden (.env.local veya Vercel > Settings > Environment Variables) okunur.

export const DISCLAIMER = "Informational only — the official regulation prevails.";

// Ortam değişkenindeki kopyala-yapıştır hatalarını temizle: boşluk, satır sonu, tırnak, "KEY=" öneki.
function cleanSecret(v: string | undefined): string {
  let s = (v ?? "").trim().replace(/^["'`]+|["'`]+$/g, "").trim();
  s = s.replace(/^[A-Z_]+=/, ""); // ör. "GEMINI_API_KEY=AIza..." yapıştırıldıysa
  return s.replace(/\s+/g, "");
}

export const config = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  // Sadece sunucuda kullanılır; asla tarayıcıya gönderilmez.
  supabaseServiceKey: cleanSecret(process.env.SUPABASE_SERVICE_ROLE_KEY),
  geminiApiKey: cleanSecret(process.env.GEMINI_API_KEY),
  chatModel: process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite",
  judgeModel: process.env.GEMINI_JUDGE_MODEL || process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite",
  // Ana model yoğun/limitli olduğunda sırayla denenecek yedek modeller (virgülle)
  fallbackModels: (process.env.GEMINI_FALLBACK_MODELS || "gemini-3.1-flash-lite,gemini-3.6-flash,gemini-3-flash-preview")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean),
  embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001",
  embeddingDim: 768, // SQL şemasındaki vector(768) ile aynı olmalı
  matchCount: Number(process.env.RAG_MATCH_COUNT || 8),
  // Bu benzerliğin altında kalan sorular "kaynakta yok" diye reddedilir.
  minSimilarity: Number(process.env.RAG_MIN_SIMILARITY || 0.35),
  // Kişi başı 24 saatte sorulabilecek en fazla soru (spam / kota koruması)
  dailyQuestionLimit: Number(process.env.DAILY_QUESTION_LIMIT || 30),
  // Sohbetlerin saklanma süresi (gün) — SQL'deki purge_old_chats ile aynı olmalı
  retentionDays: 30,
  adminEmails: (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
};

export function isAdminEmail(email?: string | null) {
  if (!email) return false;
  return config.adminEmails.includes(email.toLowerCase());
}

export function missingServerEnv(): string[] {
  const missing: string[] = [];
  if (!config.supabaseUrl) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!config.supabaseAnonKey) missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!config.supabaseServiceKey) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!config.geminiApiKey) missing.push("GEMINI_API_KEY");
  return missing;
}

/** Gizli anahtarı göstermeden teşhis bilgisi (yönetim paneli için). */
export function describeSecret(raw: string | undefined, cleaned: string, kind: "gemini" | "supabase") {
  const r = raw ?? "";
  const isGoogle = cleaned.startsWith("AIza") || cleaned.startsWith("AQ.");
  const isSupabase = cleaned.startsWith("sb_secret_") || cleaned.startsWith("eyJ");
  let looks_like = cleaned ? "Tanınmayan biçim" : "Boş";
  if (isGoogle) looks_like = kind === "gemini" ? "Google AI Studio anahtarı ✔" : "⚠️ Google anahtarı — yanlış değişkene girilmiş!";
  if (cleaned.startsWith("sb_publishable_")) looks_like = "⚠️ Publishable (anon) key — buraya SECRET key girilmeli!";
  else if (isSupabase) looks_like = kind === "supabase" ? "Supabase secret key ✔" : "⚠️ Supabase anahtarı — yanlış değişkene girilmiş!";
  return { set: cleaned.length > 0, prefix: cleaned.slice(0, 4), length: cleaned.length, had_whitespace_or_quotes: r !== cleaned, looks_like };
}
