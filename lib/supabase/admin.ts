import { createClient } from "@supabase/supabase-js";
import { config } from "../config";

/** Service role istemcisi: RLS'i atlar. SADECE sunucuda / script'lerde kullanılır. */
export function createSupabaseAdmin() {
  if (!config.supabaseUrl) throw new Error("NEXT_PUBLIC_SUPABASE_URL tanımlı değil.");
  if (!config.supabaseServiceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY tanımlı değil.");
  return createClient(config.supabaseUrl, config.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
