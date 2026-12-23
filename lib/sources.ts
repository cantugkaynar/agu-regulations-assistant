import sourcesJson from "../data/sources.json";

export type Source = {
  slug: string;
  title: string;
  url?: string;
  url_encoded?: string;
  format: "pdf" | "html" | "text";
  doc_type: "regulation" | "directive" | "calendar" | "faq";
  language: "tr" | "en";
  published_at?: string;
  enabled?: boolean;
  note?: string;
};

export const SOURCES = (sourcesJson as Source[]).filter((s) => s.enabled !== false);

/** Artık kullanılmayan belgeler (enabled: false); veritabanında kaldıysa silinebilir. */
export const RETIRED_SLUGS = (sourcesJson as Source[]).filter((s) => s.enabled === false).map((s) => s.slug);

export function sourceUrl(s: Source): string {
  if (s.url_encoded) return s.url_encoded;
  return encodeURI(s.url ?? "");
}

export function displayUrl(s: Source): string {
  if (s.url) return s.url;
  try {
    return decodeURI(s.url_encoded ?? "").normalize("NFC");
  } catch {
    return s.url_encoded ?? "";
  }
}

