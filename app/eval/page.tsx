import EvalPanel from "./EvalPanel";
import { isAdminEmail } from "@/lib/config";
import { getUser } from "@/lib/supabase/server";

export const metadata = { title: "Değerlendirme · AGÜ Regulations Assistant" };

export default async function EvalPage() {
  const { user } = await getUser();
  return <EvalPanel canRun={isAdminEmail(user?.email)} />;
}
