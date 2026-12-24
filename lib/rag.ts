// RAG (Retrieval-Augmented Generation) çekirdeği:
// 1) Güvenlik filtresi  2) Soru embedding  3) Hibrit arama (pgvector + tam metin)
// 4) Gemini ile SADECE bulunan kaynaklardan cevap  5) Kaynak (belge + madde) eşleme  6) Uyarı metni
import type { SupabaseClient } from "@supabase/supabase-js";
import { config, DISCLAIMER } from "./config";
import { embedTexts, generateJSON } from "./gemini";
import { rewriteQuery, type Rewrite } from "./rewrite";
import { checkGuardrails, detectLang } from "./guardrails";

export type Citation = {
  n: number;
  chunk_id?: number;
  doc_slug: string;
  doc_title: string;
  article: string | null;
  heading: string | null;
  source_url: string | null;
  excerpt: string;
};

export type RetrievedChunk = {
  id: number;
  document_id?: string;
  doc_slug: string;
  doc_title: string;
  source_url: string | null;
  article: string | null;
  heading: string | null;
  content: string;
  similarity: number;
  score: number;
};

export type RagAnswer = {
  answer: string; // uyarı metni dahil, ekranda gösterilecek nihai metin
  status: "answered" | "refused";
  refusal_category: string | null;
  redirect_to: string | null;
  citations: Citation[];
  language: "tr" | "en";
  retrieved: RetrievedChunk[];
  latency_ms: number;
  rewritten?: Rewrite | null;
  model?: string; // cevabı üreten model (yedek modele düşülmüş olabilir)
  governing_rules?: string[]; // modelin cevaptan önce çıkardığı koşullar (değerlendirme kaydı için)
};

const SYSTEM_PROMPT = `You are "AGÜ Regulations Assistant", an information assistant for Abdullah Gül University (AGÜ, Kayseri) students.
You answer routine questions about AGÜ academic regulations, the 2026–2027 academic calendar and student-affairs procedures
(add/drop, withdrawal, attendance, graduation, grades/GPA (AGNO), exam objections, dates, double major, minor, exchange, exemptions, etc.).

STRICT RULES
1. Use ONLY the numbered SOURCES given in the user turn. Never use outside knowledge, never guess, never invent numbers, dates or article numbers.
   Write an article number only as it appears in the header of the source you are using ("| MADDE n").
   The academic calendar and the FAQ have no article numbers: cite them by name only (in Turkish answers call the FAQ "Sıkça Sorulan Sorular").
2. Every factual sentence must be supported by at least one source; put the source numbers you used in "cited_sources".
   In the answer text, mention the document and article naturally, e.g. "(Lisans Yönetmeliği, MADDE 19)" or "(2026–2027 Academic Calendar)".
3. Answer in the SAME LANGUAGE as the question (Turkish question → Turkish answer, English question → English answer).
   Keep it short and clear: 2–6 sentences or a short bullet list.
   Answer the exact question first. Before writing the answer, fill "governing_rules" with every condition, limit, number,
   exception and calculation step found in the clause(s) that decide the question, including the clause's introductory
   sentence. The answer must then cover EVERY entry of "governing_rules": a student who reads only your answer must not miss
   a condition that applies to what they asked. Do not add rules that are unrelated to the question.
   Rules that belong together: every limit on the same action (per semester, in total, by date, by approval), every item of
   a cumulative list of conditions together with its alternatives, and every step of a calculation.
   Write each "governing_rules" entry as one complete rule that a student can read on its own, in the answer language, with
   its numbers and its exceptions in the same sentence. Never write about the answer or the sources there.
   After writing the answer, put into "left_out" the numbers (1 = first) of the entries the answer does not state, or whose
   exception it leaves out. The system shows exactly those entries to the student.
4. If a source is a later amendment ("Değişiklik") to a regulation and it changes an article, the amendment prevails; say so.
5. REFUSE (status="refused") when:
   - "not_found": the sources do not contain the answer (say clearly that it is not in the official documents you have).
     Judge by meaning, not by wording: students and documents often use different words for the same thing. If a source
     settles the question in other words, or through a broader rule that clearly includes the case, ANSWER from it, state the
     rule as the source puts it and say to whom it applies;
   - "personal": ONLY when answering would require the student's own or another person's RECORD/DATA (their actual grades,
     GPA value, transcript, attendance, fees owed) or a decision about their specific case that the rules alone cannot settle.
     IMPORTANT: questions that merely use "I / my / ben / benim" but ask about a GENERAL rule are NOT personal and MUST be answered
     from the sources, e.g. "Kaydımı dondurabilir miyim?", "Can I transfer to another department with my GPA?".
     If the question touches the student's own record but the sources give a general rule or date that helps, answer with that
     general rule or date and set "own_record" to true; the system then adds that personal records are not visible to you;
   - "ambiguous": the question is too vague to answer reliably — ask them to clarify;
   - "out_of_scope": the question is unrelated to AGÜ academic rules/calendar/student affairs (e.g. general chat, other universities, homework, medical/legal advice).
     Fill "asks_about" first, from the question alone and before looking at the sources. If the student wants to know the rule,
     date or procedure of ANOTHER institution, it is "other_institution": refuse, and never give AGÜ's rule in its place. How AGÜ
     treats a student who comes from, goes to or has courses from another institution is still "agu". So is a question that
     names no institution;
   When refusing, set "redirect_to" to the relevant unit, e.g. "Öğrenci İşleri Daire Başkanlığı (ÖİDB)", "Akademik danışman",
   "Bölüm başkanlığı", "Değişim Programları Ofisi / Uluslararası Ofis", "Yabancı Diller Yüksekokulu (YDYO)", "Sağlık, Kültür ve Spor Daire Başkanlığı".
6. Do not add the disclaimer yourself; the system adds it. Never ask for or repeat personal data.
7. Students often write casually (typos, missing Turkish characters, slang like "kanka/hocam/ya", abbreviations like
   "agno", "büt", "ekle sil", "vize"). Use the INTERPRETED QUESTION to understand them and answer normally and directly.
   Decide whether a question is "personal" from the INTERPRETED QUESTION, not from words like "I/my/ben/benim".
   Informal wording is NOT a reason to refuse or to call a question "ambiguous". Use "ambiguous" only when, even after
   interpretation, you genuinely cannot tell what is being asked (e.g. "peki o nasıl?" with no context).
   Reply in correct, friendly, plain language (Turkish with proper Turkish characters for Turkish questions).
8. TODAY'S DATE is given in the user turn. When the question is about a date and names no semester, give the next upcoming
   date first and say which semester it belongs to; mention other semesters' dates only briefly. If a date the student asks
   about has already passed, say so.`;

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  // Model önce ilgili kuralları çıkarır, sonra cevabı yazar; böylece koşul atlama azalır.
  propertyOrdering: [
    "asks_about", "governing_rules", "status", "answer", "left_out", "own_record", "cited_sources", "refusal_category", "redirect_to",
  ],
  properties: {
    asks_about: {
      type: "STRING",
      enum: ["agu", "other_institution", "unrelated"],
      description: "Whose rules, dates or procedures the question asks for. 'agu' if no institution is named.",
    },
    governing_rules: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "Every condition, limit, exception and number in the clause(s) that decide the question, each a complete rule sentence in the answer language. Empty if none.",
    },
    status: { type: "STRING", enum: ["answered", "refused"] },
    answer: { type: "STRING", description: "Answer or polite refusal text, in the user's language." },
    left_out: {
      type: "ARRAY",
      items: { type: "INTEGER" },
      description: "Numbers (1 = first) of the governing_rules entries that the answer does not fully state. Empty if the answer covers all.",
    },
    own_record: {
      type: "BOOLEAN",
      description: "True only if the student also wants something from their own record (their grade, result, balance, application status). False for general rules asked with 'I' or 'my'.",
    },
    cited_sources: { type: "ARRAY", items: { type: "INTEGER" } },
    refusal_category: {
      type: "STRING",
      enum: ["none", "not_found", "personal", "ambiguous", "out_of_scope"],
    },
    redirect_to: { type: "STRING" },
  },
  required: ["asks_about", "governing_rules", "status", "answer", "left_out", "own_record", "cited_sources", "refusal_category"],
};

type ModelOut = {
  asks_about?: "agu" | "other_institution" | "unrelated";
  governing_rules?: string[];
  left_out?: number[]; // governing_rules sıra numaraları (1'den başlar)
  own_record?: boolean;
  status: "answered" | "refused";
  answer: string;
  cited_sources: number[];
  refusal_category: string;
  redirect_to?: string;
};

const MAX_LEFT_OUT = 5;
const plain = (t: string) => t.toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Kuralı değil cevabın kendisini anlatan notlar ("... cevapta detaylandırılmamıştır") öğrenciye gösterilmez.
const ABOUT_ANSWER_RE =
  /cevapta|cevabım|bu cevap|yanıtta|bu yanıt|detaylandırıl|değinilme|bahsedilme|belirtilmemiş|\b(the|this|my) (answer|response)\b|not (mentioned|detailed|covered) (here|above|in the answer)/i;

const TENS = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
const ONES = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];

/** Kuraldaki sayılar kaynakta rakamla veya yazıyla ("on beş gün") geçmeli. Tek basamaklılar çok yaygın olduğu için aranmaz. */
function numbersInSources(rule: string, sources: string) {
  const nums = (t: string) => (t.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", ".").replace(/^0+(?=\d)/, ""));
  const known = new Set(nums(sources));
  const words = ` ${plain(sources)} `;
  return nums(rule).every((n) => {
    if (n.length < 2 || known.has(n)) return true;
    return /^\d\d$/.test(n) && words.includes(` ${`${TENS[+n[0]]} ${ONES[+n[1]]}`.trim()} `);
  });
}

/**
 * Modelin çıkardığı ama cevapta yazmadığını bildirdiği kuralları ve "kişisel kayıt" notunu cevaba ekler.
 * Model burada serbest metin yazamaz, yalnızca kural numarası verir; şüpheli kural hiç gösterilmez.
 */
export function completeAnswer(
  answer: string,
  out: { governing_rules?: string[]; left_out?: number[]; own_record?: boolean },
  sources: string,
  lang: "tr" | "en",
) {
  let text = answer.trim();
  const said = plain(text);
  const rules = (out.left_out ?? []).map((n) => out.governing_rules?.[n - 1]?.trim().replace(/^(?:[-•*]|\d+[.)])\s+/, "") ?? "");
  const extra = Array.from(new Set(rules))
    .filter((s) => plain(s) && !said.includes(plain(s)) && !ABOUT_ANSWER_RE.test(s) && numbersInSources(s, sources))
    .slice(0, MAX_LEFT_OUT);
  if (extra.length) text += `\n\n${lang === "tr" ? "Ayrıca:" : "Also:"}\n${extra.map((s) => `• ${s}`).join("\n")}`;
  if (out.own_record) {
    text += lang === "tr"
      ? "\n\nKişisel kayıtlarını (notların, başvuruların, ödemelerin) göremiyorum; bu genel kuraldır."
      : "\n\nI cannot see your personal records (grades, applications, payments); this is the general rule.";
  }
  return text;
}

export function withDisclaimer(text: string, lang: "tr" | "en") {
  const note = lang === "tr" ? `ℹ️ ${DISCLAIMER} (Bilgilendirme amaçlıdır — resmi yönetmelik esastır.)` : `ℹ️ ${DISCLAIMER}`;
  return `${text.trim()}\n\n${note}`;
}

const toKeywords = (t: string) => t.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

/**
 * Birden fazla sorguyla (orijinal + yeniden yazılmış TR/EN) arar ve sonuçları birleştirir.
 * Tüm sorgular tek embedding isteğinde vektöre çevrilir.
 */
export async function retrieve(supabase: SupabaseClient, queries: string | string[], signal?: AbortSignal): Promise<RetrievedChunk[]> {
  const list = Array.from(new Set((Array.isArray(queries) ? queries : [queries]).map((q) => q.trim()).filter(Boolean)));
  const embeddings = await embedTexts(list, "RETRIEVAL_QUERY", { signal });
  const results = await Promise.all(
    list.map(async (q, i) => {
      const { data, error } = await supabase.rpc("match_chunks", {
        query_embedding: JSON.stringify(embeddings[i]),
        query_text: toKeywords(q),
        match_count: config.matchCount,
      });
      if (error) throw new Error("Arama hatası (match_chunks): " + error.message);
      return (data ?? []) as RetrievedChunk[];
    }),
  );
  // Birleştir: aynı parça birden çok sorguda çıkarsa puanları toplanır (çok sorgulu RRF).
  const merged = new Map<number, RetrievedChunk>();
  for (const rows of results) {
    for (const r of rows) {
      const prev = merged.get(r.id);
      if (prev) {
        prev.score += r.score;
        prev.similarity = Math.max(prev.similarity, r.similarity);
      } else merged.set(r.id, { ...r });
    }
  }
  const top = [...merged.values()].sort((a, b) => b.score - a.score).slice(0, config.matchCount);
  return expandArticles(supabase, top);
}

/**
 * Uzun maddeler birden fazla parçaya bölünmüş olabilir (ör. ÇAP Yönergesi MADDE 7: ortalama şartı + ilk %20 şartı).
 * İlk sıralardaki parçaların aynı maddeye ait diğer parçalarını da ekler ki koşullar eksik kalmasın.
 */
async function expandArticles(supabase: SupabaseClient, rows: RetrievedChunk[]): Promise<RetrievedChunk[]> {
  const targets = rows.slice(0, 5).filter((r) => r.article && r.document_id);
  if (!targets.length) return rows;
  try {
    const out = rows.map((r) => ({ ...r }));
    const merged = new Set<string>();
    await Promise.all(
      targets.map(async (t) => {
        const { data } = await supabase
          .from("chunks")
          .select("id, chunk_index, content")
          .eq("document_id", t.document_id!)
          .eq("article", t.article!)
          .order("chunk_index")
          .limit(6);
        if (!data || data.length < 2) return;
        const full = data.map((d) => d.content).join("\n");
        const target = out.find((o) => o.id === t.id);
        if (target && full.length <= 6000) {
          target.content = full;
          merged.add(`${t.document_id}|${t.article}`);
        }
      }),
    );
    // Birleştirilen maddenin parçaları ayrı satır olarak da geldiyse tekrarları at (birleşmeyenler kalır).
    const seen = new Set<string>();
    return out.filter((r) => {
      if (!r.article || !r.document_id) return true;
      const key = `${r.document_id}|${r.article}`;
      if (!merged.has(key)) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  } catch {
    return rows;
  }
}

export async function answerQuestion(
  supabase: SupabaseClient,
  question: string,
  history: { role: "user" | "assistant"; content: string }[] = [],
  signal?: AbortSignal, // kullanıcı "Durdur"a basarsa Gemini çağrıları iptal edilir
): Promise<RagAnswer> {
  const t0 = Date.now();
  let lang = detectLang(question);
  const base = { citations: [] as Citation[], language: lang, retrieved: [] as RetrievedChunk[] };

  // 1) Kişisel veri filtresi
  const guard = checkGuardrails(question);
  if (!guard.ok) {
    return {
      ...base,
      status: "refused",
      refusal_category: guard.category,
      redirect_to: "Öğrenci İşleri Daire Başkanlığı / Akademik danışman",
      answer: withDisclaimer(lang === "tr" ? guard.message_tr : guard.message_en, lang),
      latency_ms: Date.now() - t0,
    };
  }

  // 2) Günlük/özensiz dili resmi dile çevir (query rewriting). Takip sorularında önceki soru da verilir.
  const lastUser = [...history].reverse().find((h) => h.role === "user")?.content;
  const rw = await rewriteQuery(question, lastUser, signal);
  if (rw) lang = rw.language;

  // 3) Arama: orijinal soru + düzeltilmiş soru + TR ve EN anahtar kelime sorguları.
  const searchText = question.length < 60 && lastUser ? `${lastUser}\n${question}` : question;
  const queries = rw ? [rw.normalized, rw.search_tr, rw.search_en, searchText] : [searchText];
  const retrieved = await retrieve(supabase, queries, signal);
  const best = Math.max(0, ...retrieved.map((r) => r.similarity));

  if (!retrieved.length || best < config.minSimilarity) {
    const msg =
      lang === "tr"
        ? "Bu sorunun cevabını elimdeki resmi AGÜ belgelerinde (yönetmelik, akademik takvim, öğrenci işleri SSS ve yönergeler) bulamadım. Lütfen Öğrenci İşleri Daire Başkanlığı'na veya akademik danışmanınıza danışın."
        : "I couldn't find the answer to this question in the official AGÜ documents I have (regulations, academic calendar, student affairs FAQ and directives). Please contact the Student Affairs Office or your academic advisor.";
    return {
      ...base,
      language: lang,
      retrieved,
      rewritten: rw,
      status: "refused",
      refusal_category: "not_found",
      redirect_to: "Öğrenci İşleri Daire Başkanlığı",
      answer: withDisclaimer(msg, lang),
      latency_ms: Date.now() - t0,
    };
  }

  // 4) Kaynakları numaralandırıp modele ver
  const sourcesBlock = retrieved
    .map(
      (r, i) =>
        `[${i + 1}] Document: ${r.doc_title}${r.article ? ` | ${r.article}` : ""}${r.heading && r.heading !== r.article ? ` (${r.heading})` : ""}\n${r.content}`,
    )
    .join("\n\n---\n\n");

  const prompt =
    `SOURCES:\n\n${sourcesBlock}\n\n=====\n` +
    `ORIGINAL QUESTION (as the student typed it, may be informal): ${question}\n` +
    (rw ? `INTERPRETED QUESTION: ${rw.normalized}\n` : "") +
    `TODAY'S DATE: ${new Date().toLocaleDateString("en-GB", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric" })}\n` +
    `ANSWER LANGUAGE (mandatory, even if the sources are in another language): ${lang === "tr" ? "Turkish" : "English"}`;
  let model: string | undefined;
  const out = await generateJSON<ModelOut>({
    onModel: (m) => (model = m),
    signal,
    system: SYSTEM_PROMPT,
    prompt,
    schema: RESPONSE_SCHEMA,
    history: history.slice(-4).map((h) => ({ role: h.role === "assistant" ? "model" : "user", text: h.content.slice(0, 1500) })),
  });

  // Başka bir kurumun kuralı sorulduysa AGÜ kuralı onun yerine verilmez; model yine de cevapladıysa ret'e çevrilir.
  if (out.asks_about === "other_institution" && out.status === "answered") {
    out.status = "refused";
    out.refusal_category = "out_of_scope";
    out.redirect_to = undefined;
    out.answer = lang === "tr"
      ? "Bu soru başka bir kurumun kurallarıyla ilgili. Ben yalnızca AGÜ'nün resmi belgelerine göre cevap verebiliyorum. Lütfen o kurumun öğrenci işleri birimine danış."
      : "This question is about another institution's rules. I can only answer from AGÜ's official documents. Please ask that institution's student affairs office.";
  }

  // 5) Kaynak eşleme (model sadece numara verir; belge/madde bilgisini veritabanından biz ekleriz)
  const used = Array.from(new Set((out.cited_sources ?? []).filter((n) => n >= 1 && n <= retrieved.length)));
  const citations: Citation[] = out.status === "answered"
    ? used.map((n) => {
        const r = retrieved[n - 1];
        return {
          n,
          chunk_id: r.id,
          doc_slug: r.doc_slug,
          doc_title: r.doc_title,
          article: r.article,
          heading: r.heading,
          source_url: r.source_url,
          excerpt: r.content.slice(0, 400),
        };
      })
    : [];

  // Cevap verdi ama hiç kaynak göstermediyse güvenli tarafta kal: halüsinasyon riskini azalt.
  let status = out.status;
  let answer = out.status === "answered" ? completeAnswer(out.answer, out, sourcesBlock, lang) : out.answer;
  let category = out.status === "refused" ? out.refusal_category : null;
  if (status === "answered" && citations.length === 0) {
    status = "refused";
    category = "not_found";
    answer =
      lang === "tr"
        ? "Bu soruya resmi belgelerden kaynak gösterebileceğim bir cevap bulamadım. Lütfen Öğrenci İşleri Daire Başkanlığı'na veya akademik danışmanınıza danışın."
        : "I couldn't find an answer I can cite from the official documents. Please contact the Student Affairs Office or your academic advisor.";
  }
  if (status === "refused" && out.redirect_to && !answer.includes(out.redirect_to)) {
    answer += lang === "tr" ? `\n\n➡️ Yönlendirme: ${out.redirect_to}` : `\n\n➡️ Please contact: ${out.redirect_to}`;
  }

  return {
    status,
    answer: withDisclaimer(answer, lang),
    refusal_category: category === "none" ? null : category,
    redirect_to: out.redirect_to || null,
    citations,
    language: lang,
    retrieved,
    latency_ms: Date.now() - t0,
    rewritten: rw,
    model,
    governing_rules: out.governing_rules,
  };
}
