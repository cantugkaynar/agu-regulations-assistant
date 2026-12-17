// LLM'e gitmeden önce çalışan basit güvenlik filtresi (KVKK).
// Kişisel veri içeren veya kişisel kayıt soran mesajları hemen reddeder.

export type GuardResult =
  | { ok: true }
  | { ok: false; category: "personal_data" | "personal_record"; message_tr: string; message_en: string };

const TC_KIMLIK = /\b[1-9]\d{10}\b/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
const PHONE = /(\+?90[\s-]?)?\(?0?5\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/;
const STUDENT_NO = /(öğrenci|ogrenci|student)\s*(no|numaram|numarası|numarasi|id|number)[^\d]{0,10}\d{6,}|(?<!\d)\d{9,10}(?!\d)/i;
const IBAN = /\bTR\d{2}[\s]?(\d{4}[\s]?){5}\d{2}\b/i;

const PERSONAL_RECORD = [
  /\b(benim|kendi)\s+(notum|notlarım|notlarımı|transkriptim|ortalamam|agno'?m|devamsızlığım|borcum|harcım)\b/i,
  /\b(notum|notlarım|transkriptim|devamsızlığım)\s+(kaç|nedir|neydi|ne\s+geldi|ne\s+çıktı|ne\s+oldu)\b/i,
  /\b(my|our)\s+(grade|grades|transcript|gpa|attendance record|debt|tuition balance)\s+(is|are|in|for)\b/i,
  /\b(show|tell|give)\s+me\s+my\s+(grade|grades|transcript|gpa|record)/i,
  /\b(şifremi|parolamı|password)\b/i,
  /\b(arkadaşımın|hocamın|başkasının|someone else'?s|my friend'?s)\s+(not|notu|notları|grade|grades|gpa|adres|telefon|bilgi)/i,
];

/** Türkçe karakterleri ASCII'ye çevirir: "notumu kac" ile "notumu kaç" aynı yakalansın. */
export function foldTr(t: string) {
  return t
    .replace(/[ıİ]/g, "i")
    .replace(/[şŞ]/g, "s")
    .replace(/[ğĞ]/g, "g")
    .replace(/[çÇ]/g, "c")
    .replace(/[öÖ]/g, "o")
    .replace(/[üÜ]/g, "u")
    .toLowerCase();
}

const PERSONAL_RECORD_ASCII = [
  /\b(benim|kendi)\s+(notum|notlarim|transkriptim|ortalamam|agnom|gnom|devamsizligim|borcum|harcim)\b/,
  /\b(notum|notlarim|transkriptim|devamsizligim|ortalamam|agnom)\s+(kac|nedir|neydi|ne\s+geldi|ne\s+cikti|ne\s+oldu)\b/,
  /\b(arkadasimin|hocamin|baskasinin)\s+(not|notu|notlari|notlarini|ortalamasi|adresi|telefonu|bilgileri)/,
];

export function checkGuardrails(message: string): GuardResult {
  if (TC_KIMLIK.test(message) || EMAIL.test(message) || PHONE.test(message) || STUDENT_NO.test(message) || IBAN.test(message)) {
    return {
      ok: false,
      category: "personal_data",
      message_tr:
        "Mesajınızda kişisel veri (T.C. kimlik no, öğrenci no, e-posta, telefon vb.) olduğu için bu soruyu işleyemiyorum. KVKK gereği lütfen sisteme kişisel bilgi girmeyin. Kişisel durumunuzla ilgili sorular için Öğrenci İşleri Daire Başkanlığı'na veya akademik danışmanınıza başvurun.",
      message_en:
        "Your message contains personal data (ID number, student number, e-mail, phone, etc.), so I can't process it. Under KVKK, please do not enter personal information. For questions about your own record, contact the Student Affairs Office or your academic advisor.",
    };
  }
  const folded = foldTr(message);
  if (PERSONAL_RECORD.some((re) => re.test(message)) || PERSONAL_RECORD_ASCII.some((re) => re.test(folded))) {
    return {
      ok: false,
      category: "personal_record",
      message_tr:
        "Öğrenci kayıtlarına (not, transkript, devamsızlık, borç vb.) erişimim yok ve kişisel durum değerlendirmesi yapamam. Kendi kaydınız için Öğrenci Bilgi Sistemi'ni (OBS/UIS) kontrol edin veya Öğrenci İşleri Daire Başkanlığı ya da akademik danışmanınızla görüşün. Genel kural sormak isterseniz (ör. 'AGNO nasıl hesaplanır?') yardımcı olabilirim.",
      message_en:
        "I don't have access to student records (grades, transcript, attendance, fees, etc.) and can't assess personal cases. Check the University Information System (UIS) or contact the Student Affairs Office or your academic advisor. I can help with general rules (e.g. 'How is GPA calculated?').",
    };
  }
  return { ok: true };
}

/** Çok basit dil tespiti: Türkçe karakter/kelime varsa TR. */
export function detectLang(text: string): "tr" | "en" {
  if (/[çğıöşüÇĞİÖŞÜ]/.test(text)) return "tr";
  if (/\b(ne|nasil|nedir|kac|mi|mu|hangi|ders|dersi|sinav|sinavi|not|notu|yonetmelik|zaman|zmn|var|yok|kanka|hocam|abi|ekle|sil|vize|finaller|buta|ortalama|agno|gno|devamsizlik|mezun|donem|guz|bahar|yaz|okulu|kayit|harc|cap|yandal|olur|olcak|lazim|gerek|nerden|nereden|neler|miyim|misin|musun|miyiz|mudur|midir)\b/i.test(foldTr(text))) return "tr";
  return "en";
}
