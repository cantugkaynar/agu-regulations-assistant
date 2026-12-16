import Link from "next/link";
import { config, isAdminEmail } from "@/lib/config";
import { getUser } from "@/lib/supabase/server";

export default async function Header() {
  let email: string | null = null;
  if (config.supabaseUrl && config.supabaseAnonKey) {
    try {
      const { user } = await getUser();
      email = user?.email ?? null;
    } catch {
      email = null;
    }
  }
  const admin = isAdminEmail(email);

  return (
    <header className="border-b border-gray-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <span className="grid h-8 w-8 place-items-center rounded-md bg-agu text-sm font-bold text-white">AGÜ</span>
          <span className="hidden sm:inline">Regulations Assistant</span>
        </Link>
        <nav className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-sm">
          {email ? (
            <>
              <Link href="/chat" className="hover:text-agu">Sohbet</Link>
              <Link href="/eval" className="hover:text-agu">Değerlendirme</Link>
              {admin && <Link href="/admin" className="hover:text-agu">Yönetim</Link>}
              <Link href="/hakkinda" className="hidden hover:text-agu sm:inline">Hakkında</Link>
              <Link href="/hesap" className="hover:text-agu" title={email}>Hesabım</Link>
              <form action="/auth/signout" method="post">
                <button className="rounded-md border border-gray-300 px-3 py-1 hover:bg-gray-50">Çıkış</button>
              </form>
            </>
          ) : (
            <>
              <Link href="/hakkinda" className="hover:text-agu">Hakkında</Link>
              <Link href="/kvkk" className="hover:text-agu">KVKK</Link>
              <Link href="/login" className="rounded-md bg-agu px-3 py-1.5 font-medium text-white hover:bg-agu-dark">
                Giriş / Kayıt
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
