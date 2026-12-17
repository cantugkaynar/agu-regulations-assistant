import { NextResponse } from "next/server";
import { requireAdmin, jsonError } from "@/lib/api";
import { computeMetrics, type EvalResult } from "@/lib/eval";
import { config } from "@/lib/config";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/** Tamamlanan değerlendirmenin metriklerini hesaplayıp kaydeder. */
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const { results, set } = (await req.json().catch(() => ({}))) as { results?: EvalResult[]; set?: string };
  if (!Array.isArray(results) || !results.length) return jsonError("Sonuç yok.");
  const metrics = computeMetrics(results);
  const { data, error } = await createSupabaseAdmin()
    .from("eval_runs")
    .insert({ created_by: auth.user.id, model: `${config.chatModel}${set && set !== "standart" ? ` · ${set}` : ""}`, total: results.length, metrics, results })
    .select("id, created_at")
    .single();
  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ ok: true, run: data, metrics });
}
