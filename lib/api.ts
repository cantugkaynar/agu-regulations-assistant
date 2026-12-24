import { NextResponse } from "next/server";
import { isAdminEmail, missingServerEnv } from "./config";
import { getUser } from "./supabase/server";

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
}

/** Giriş yapmış kullanıcıyı döndürür; yoksa 401 yanıtı. */
export async function requireUser() {
  const missing = missingServerEnv();
  if (missing.length) return { error: jsonError(`Sunucu yapılandırması eksik: ${missing.join(", ")}`, 500) } as const;
  const { supabase, user } = await getUser();
  if (!user) return { error: jsonError("Giriş yapmanız gerekiyor.", 401) } as const;
  return { supabase, user } as const;
}

/** Sadece ADMIN_EMAILS listesindeki kullanıcılar. */
export async function requireAdmin() {
  const r = await requireUser();
  if ("error" in r) return r;
  if (!isAdminEmail(r.user.email)) return { error: jsonError("Bu işlem için yönetici yetkisi gerekiyor (ADMIN_EMAILS).", 403) } as const;
  return r;
}
