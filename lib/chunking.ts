// Belgeleri anlamlı parçalara (chunk) böler.
// Yönetmelik/yönergeler "MADDE n" bazında bölünür; böylece her cevap madde numarasıyla kaynak gösterebilir.

export type Chunk = { article: string | null; heading: string | null; content: string };

const MAX_CHARS = 2200;

export function cleanText(raw: string): string {
  return raw
    .replace(/\r/g, "")
    .replace(/­/g, "") // yumuşak tire
    .replace(/[ \t ]+/g, " ")
    .replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2") // satır sonu heceleme
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .trim();
}

const ARTICLE_RE = /^(MADDE|Madde|ARTICLE|Article)\s+(\d+[A-Za-z]?)\b\s*[-–—:]?/;
const GEÇİCİ_RE = /^(GEÇİCİ MADDE|Geçici Madde)\s+(\d+)\b/;

/** Madde (article) bazında bölme. Madde bulunamazsa genel bölmeye düşer. */
export function chunkByArticles(text: string): Chunk[] {
  // PDF'ten çıkan metinde "MADDE n –" satır ortasında kalmışsa yeni satıra al.
  text = text.replace(/([^\n])[ ]+((?:GEÇİCİ )?MADDE\s+\d+[A-Za-z]?\s*[-–—])/g, "$1\n$2");
  const lines = text.split("\n");
  const sections: { article: string; heading: string | null; lines: string[] }[] = [];
  const preamble: string[] = [];
  let current: { article: string; heading: string | null; lines: string[] } | null = null;
  let lastLines: string[] = [];

  for (const line of lines) {
    const m = line.match(GEÇİCİ_RE) || line.match(ARTICLE_RE);
    if (m) {
      // Madde başlığı genelde "MADDE n" satırından hemen önceki kısa satırdır.
      let heading: string | null = null;
      const prev = lastLines[lastLines.length - 1];
      if (prev && prev.length > 2 && prev.length < 90 && !/[.;:]$/.test(prev) && !ARTICLE_RE.test(prev)) {
        heading = prev;
        const owner = current ? current.lines : preamble;
        if (owner[owner.length - 1] === prev) owner.pop();
      }
      const label = m[1].toUpperCase().startsWith("GEÇ")
        ? `GEÇİCİ MADDE ${m[2]}`
        : `${m[1].toUpperCase() === "ARTICLE" ? "ARTICLE" : "MADDE"} ${m[2]}`;
      current = { article: label, heading, lines: [line] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    } else {
      preamble.push(line);
    }
    if (line) lastLines = [...lastLines.slice(-2), line];
  }

  if (sections.length < 3) return chunkGeneric(text);

  const chunks: Chunk[] = [];
  const pre = preamble.join("\n").trim();
  if (pre.length > 40) chunks.push(...splitLong({ article: null, heading: "Giriş / Başlık", content: pre }));
  for (const s of sections) {
    chunks.push(...splitLong({ article: s.article, heading: s.heading, content: s.lines.join("\n").trim() }));
  }
  return chunks;
}

/** Çok uzun maddeleri fıkra "(n)" sınırlarından böler; madde etiketi korunur. */
function splitLong(c: Chunk): Chunk[] {
  if (c.content.length <= MAX_CHARS) return [c];
  const parts = c.content.split(/\n(?=\(\d+\))/);
  const out: Chunk[] = [];
  let buf = "";
  for (const p of parts) {
    if ((buf + "\n" + p).length > MAX_CHARS && buf) {
      out.push({ ...c, content: buf.trim() });
      buf = "";
    }
    buf += (buf ? "\n" : "") + p;
  }
  if (buf.trim()) out.push({ ...c, content: buf.trim() });
  // Hâlâ çok uzun parça varsa kaba bölme
  return out.flatMap((x) =>
    x.content.length <= MAX_CHARS * 1.5
      ? [x]
      : chunkGeneric(x.content).map((g) => ({ ...x, content: g.content })),
  );
}

// Dönem başlığı: satırda dönem adından başka bir şey yok ("FALL SEMESTER", "2026-2027 GÜZ YARIYILI").
// "Fall Semester Final Exams ... 11 January 2027" gibi olay satırları başlık değildir, bulundukları dönemde kalır.
const TERM_HEADER_RE =
  /^(?:20\d\d\s*[-–/]\s*(?:20)?\d\d\s+)?(?:FALL|SPRING|SUMMER|GÜZ|BAHAR|YAZ)\s+(?:SEMESTER|TERM|SCHOOL|YAR[Iı]Y[Iı]L[Iı]|DÖNEM[İi]|OKULU)(?:\s+20\d\d(?:\s*[-–/]\s*(?:20)?\d\d)?)?\s*:?$/i;

/** Takvim, SSS gibi madde içermeyen belgeler için satır bazlı bölme (örtüşmeli). */
export function chunkGeneric(text: string, size = 1400, overlapLines = 2): Chunk[] {
  const lines = text.split("\n").filter((l) => l.trim());
  const chunks: Chunk[] = [];
  let buf: string[] = [];
  let section: string | null = null;
  let bufSection: string | null = null;

  const flush = () => {
    if (!buf.length) return;
    chunks.push({ article: bufSection, heading: bufSection, content: buf.join("\n") });
    buf = buf.slice(-overlapLines);
  };

  for (const line of lines) {
    if (TERM_HEADER_RE.test(line.trim())) {
      flush();
      buf = [];
      section = line;
    }
    if (!buf.length) bufSection = section;
    buf.push(line);
    if (buf.join("\n").length >= size) flush();
  }
  if (buf.length > overlapLines || !chunks.length) {
    chunks.push({ article: bufSection, heading: bufSection, content: buf.join("\n") });
  }
  return chunks;
}

/** SSS sayfaları: her soru (soru işaretiyle biten satır) ayrı parça olur. */
export function chunkFaq(text: string): Chunk[] {
  const lines = text.split("\n").filter((l) => l.trim());
  const chunks: Chunk[] = [];
  let q: string | null = null;
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) chunks.push({ article: q ? `SSS: ${q.slice(0, 120)}` : null, heading: q, content: buf.join("\n") });
    buf = [];
  };
  for (const line of lines) {
    if (line.endsWith("?") && line.length < 250) {
      flush();
      q = line;
    }
    buf.push(line);
    if (buf.join("\n").length > MAX_CHARS) flush();
  }
  flush();
  return chunks.length >= 3 ? chunks : chunkGeneric(text);
}
