import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api";
import { config, describeSecret } from "@/lib/config";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/** Anahtarları göstermeden yapılandırmayı ve Gemini bağlantısını test eder. */
export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  const gemini = describeSecret(process.env.GEMINI_API_KEY, config.geminiApiKey, "gemini");
  const supabaseSecret = describeSecret(process.env.SUPABASE_SERVICE_ROLE_KEY, config.supabaseServiceKey, "supabase");

  let geminiTest: { ok: boolean; status?: number; message: string } = { ok: false, message: "Anahtar yok" };
  if (config.geminiApiKey) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${config.embeddingModel}`, {
        headers: { "x-goog-api-key": config.geminiApiKey },
      });
      const body = await res.text();
      geminiTest = res.ok
        ? { ok: true, status: res.status, message: "Gemini anahtarı geçerli ✔" }
        : { ok: false, status: res.status, message: body.match(/"message":\s*"([^"]+)"/)?.[1] ?? body.slice(0, 200) };
    } catch (e) {
      geminiTest = { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }

  let supabaseTest: { ok: boolean; message: string } = { ok: false, message: "Anahtar yok" };
  if (config.supabaseServiceKey) {
    try {
      const { count, error } = await createSupabaseAdmin().from("chunks").select("id", { count: "exact", head: true });
      supabaseTest = error
        ? { ok: false, message: error.message }
        : { ok: true, message: `Supabase secret key geçerli ✔ (${count ?? 0} belge parçası)` };
    } catch (e) {
      supabaseTest = { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }

  return NextResponse.json({
    supabase_test: supabaseTest,
    vercel_env: process.env.VERCEL_ENV ?? "local",
    deployment: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
    gemini_key: gemini,
    gemini_test: geminiTest,
    supabase_secret: supabaseSecret,
    chat_model: config.chatModel,
    fallback_models: config.fallbackModels,
    embedding_model: config.embeddingModel,
  });
}
