import { NextResponse } from "next/server";
import { requireAdmin, requireUser, jsonError } from "@/lib/api";
import { TESTSETS, evaluateItem, findTestItem } from "@/lib/eval";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

export const maxDuration = 120;

/** Test seti + geçmiş değerlendirme sonuçları (giriş yapmış herkes görebilir). */
export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { data } = await auth.supabase
    .from("eval_runs")
    .select("id, model, total, metrics, results, created_at")
    .order("created_at", { ascending: false })
    .limit(10);
  return NextResponse.json({
    testsets: Object.fromEntries(Object.entries(TESTSETS).map(([k, v]) => [k, { label: v.label, items: v.items }])),
    runs: data ?? [],
  });
}

/** Tek bir test sorusunu çalıştırır: { id }. Sayfa soruları sırayla çağırır (zaman aşımı olmasın diye). */
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const { id } = await req.json().catch(() => ({}));
  const item = findTestItem(id);
  if (!item) return jsonError("Bilinmeyen soru: " + id, 404);
  const result = await evaluateItem(createSupabaseAdmin(), item);
  return NextResponse.json({ result });
}
