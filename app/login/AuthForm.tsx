"use client";
import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createSupabaseBrowser } from "@/lib/supabase/client";

/** Kayıt şifre kuralı: en az 8 karakter, en az bir harf ve bir rakam. */
function checkPassword(pw: string): string | null {
  if (pw.length < 8) return "Şifre en az 8 karakter olmalı.";
  if (!/\p{L}/u.test(pw)) return "Şifre en az bir harf içermeli.";
  if (!/\d/.test(pw)) return "Şifre en az bir rakam içermeli.";
  return null;
}

export default function AuthForm() {
  const params = useSearchParams();
  const [mode, setMode] = useState<"login" | "signup">(
    params.get("mode") === "signup" && !params.get("kayit") ? "signup" : "login",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [kvkk, setKvkk] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(params.get("error") ? "E-posta doğrulaması başarısız oldu, tekrar deneyin." : null);
  const [info, setInfo] = useState<string | null>(
    params.get("kayit") === "ok"
      ? "✅ Kaydınız tamamlandı. Şimdi e-posta ve şifrenizle giriş yapabilirsiniz."
      : params.get("kayit") === "dogrula"
        ? "✅ Kaydınız tamamlandı. E-postanızdaki doğrulama linkine tıkladıktan sonra giriş yapabilirsiniz."
        : null,
  );
  const next = params.get("next") || "/chat";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (mode === "signup" && !kvkk) return setError("Devam etmek için KVKK aydınlatma metnini onaylamalısınız.");
    if (mode === "signup") {
      const pwError = checkPassword(password);
      if (pwError) return setError(pwError);
    } else if (password.length < 6) {
      return setError("Şifre en az 6 karakter olmalı.");
    }
    setLoading(true);
    const supabase = createSupabaseBrowser();
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { kvkk_accepted: true },
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
          },
        });
        if (error) throw error;
        // Supabase, zaten kayıtlı bir e-posta için hata yerine boş "identities" döndürür.
        if (data.user && data.user.identities?.length === 0) {
          throw new Error("already registered");
        }
        if (!data.session) {
          // Supabase'de "Confirm email" açıksa oturum açılmaz: önce maili doğrulamak gerekir.
          setInfo("✅ Kaydınız tamamlandı! E-postanıza gelen doğrulama linkine tıklayın, ardından giriş yapabilirsiniz.");
          setMode("login");
          setLoading(false);
          return;
        }
        setInfo("✅ Kaydınız tamamlandı! Sohbet ekranına yönlendiriliyorsunuz…");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      // Tam sayfa geçişi: başlık (giriş durumu) ve sayfa önbelleği her seferinde tazelenir.
      window.location.assign(next.startsWith("/") && !next.startsWith("//") ? next : "/chat");
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(
        msg.includes("Invalid login credentials")
          ? "E-posta veya şifre hatalı."
          : msg.includes("Email not confirmed")
            ? "E-posta adresiniz henüz doğrulanmadı. Gelen kutunuzu kontrol edin."
            : msg.includes("already registered")
              ? "Bu e-posta ile zaten kayıt var, giriş yapın."
              : msg,
      );
      setLoading(false);
    }
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="mb-6 grid grid-cols-2 rounded-lg bg-gray-100 p-1 text-sm">
        {(["login", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`rounded-md py-2 font-medium ${mode === m ? "bg-white shadow-sm" : "text-gray-500"}`}
          >
            {m === "login" ? "Giriş yap" : "Kayıt ol"}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="mb-1 block text-sm font-medium">E-posta</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-agu"
            placeholder="ornek@agu.edu.tr"
          />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">Şifre</label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-agu"
            placeholder={mode === "signup" ? "En az 8 karakter, harf ve rakam" : "Şifreniz"}
          />
          {mode === "signup" && (
            <ul className="mt-1.5 space-y-0.5 text-xs">
              {[
                ["En az 8 karakter", password.length >= 8],
                ["En az bir harf", /\p{L}/u.test(password)],
                ["En az bir rakam", /\d/.test(password)],
              ].map(([label, ok]) => (
                <li key={label as string} className={ok ? "text-green-600" : "text-gray-400"}>
                  {ok ? "✔" : "○"} {label}
                </li>
              ))}
            </ul>
          )}
        </div>
        {mode === "signup" && (
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={kvkk} onChange={(e) => setKvkk(e.target.checked)} className="mt-1" />
            <span>
              <Link href="/kvkk" target="_blank" className="text-agu underline">KVKK Aydınlatma Metni</Link>&apos;ni okudum.
              Sisteme kişisel, hassas veya üçüncü kişilere ait veri girmeyeceğimi kabul ediyorum.
            </span>
          </label>
        )}
        {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {info && <div className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{info}</div>}
        <button
          disabled={loading}
          className="w-full rounded-lg bg-agu py-2.5 font-medium text-white hover:bg-agu-dark disabled:opacity-60"
        >
          {loading ? "Lütfen bekleyin..." : mode === "login" ? "Giriş yap" : "Kayıt ol"}
        </button>
      </form>
      <p className="mt-4 text-xs text-gray-500">
        Hesap bilgileriniz (e-posta ve şifrenin şifrelenmiş hali) Supabase Auth veritabanında saklanır; şifreniz düz metin
        olarak tutulmaz.
      </p>
    </div>
  );
}
