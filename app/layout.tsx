import type { Metadata } from "next";
import "./globals.css";
import Header from "@/components/Header";

// Oturum bilgisi her istekte okunduğu için sayfalar dinamik render edilir.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AGÜ Regulations Assistant",
  description:
    "AGÜ yönetmelikleri, 2026–2027 akademik takvimi ve öğrenci işleri prosedürleri hakkında resmi kaynaklara dayalı RAG asistanı.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <Header />
        <main className="flex-1 flex flex-col">{children}</main>
        <footer className="border-t border-gray-200 bg-white py-3 text-center text-xs text-gray-500">
          Bilgilendirme amaçlıdır — resmi yönetmelik esastır. · Informational only — the official regulation prevails. ·{" "}
          <a href="/kvkk" className="underline">KVKK Aydınlatma Metni</a>
        </footer>
      </body>
    </html>
  );
}
