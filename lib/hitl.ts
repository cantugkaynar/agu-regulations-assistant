// İnsan denetimi (HITL) için ortak sabitler: durdurma ve insana aktarma. Hem sunucu hem tarayıcı kullanır.

/** Kullanıcının durdurduğu cevabın messages.refusal_reason değeri. */
export const STOPPED = "stopped";
export const STOPPED_TEXT = "⏹ Cevap durduruldu.";

/** Ekibe iletilen soruların answer_reports.reason değeri (0003_handoff.sql gerekir). */
export const HANDOFF_REASON = "needs_human";

export type HandoffStatus = "open" | "reviewed" | "fixed" | "rejected";
export type Handoff = {
  id: string;
  message_id: string | null;
  question: string | null;
  comment: string | null;
  status: HandoffStatus;
  reply: string | null;
  created_at: string;
  reviewed_at: string | null;
};

export const HANDOFF_STATUS_LABELS: Record<HandoffStatus, string> = {
  open: "🟡 Bekliyor",
  reviewed: "🔵 İnceleniyor",
  fixed: "🟢 Cevaplandı",
  rejected: "⚪ İlgili birime yönlendirildi",
};

/** Bu durumlarda soru kapanır; öğrenciye yazılmış bir cevap zorunludur. */
export const HANDOFF_CLOSED: HandoffStatus[] = ["fixed", "rejected"];

/** Kişisel kayıt / kişisel veri sorularını ekip de cevaplayamaz (KVKK); durdurulan cevapta aktarılacak bir şey yoktur. */
const NOT_ESCALATABLE = ["personal", "personal_data", "personal_record", STOPPED];

export function canEscalate(refusalReason: string | null | undefined) {
  return !refusalReason || !NOT_ESCALATABLE.includes(refusalReason);
}

type HistoryRow = { role: "user" | "assistant"; content: string; refusal_reason?: string | null };

/** Durdurulan cevabı ve ona ait soruyu sohbet bağlamından çıkarır. */
export function withoutStopped<T extends HistoryRow>(rows: T[]): T[] {
  return rows.filter((r, i) => {
    if (r.refusal_reason === STOPPED) return false;
    return !(r.role === "user" && rows[i + 1]?.refusal_reason === STOPPED);
  });
}
