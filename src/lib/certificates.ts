// Student certificate wording in English and Urdu. The office prints them; parents and teachers ask for them.
import { rupees } from "@/lib/format";

export const CERT_KINDS = ["character", "leaving", "fee", "bonafide", "achievement"] as const;
export type CertKind = (typeof CERT_KINDS)[number];

export const CERT_TITLE: Record<CertKind, string> = {
  character: "Character Certificate", leaving: "School Leaving Certificate", fee: "Fee Clearance Certificate",
  bonafide: "Bonafide Student Certificate", achievement: "Certificate of Achievement",
};
export const CERT_TITLE_UR: Record<CertKind, string> = {
  character: "کریکٹر سرٹیفکیٹ", leaving: "سکول چھوڑنے کا سرٹیفکیٹ", fee: "فیس کلیئرنس سرٹیفکیٹ",
  bonafide: "تصدیقِ طالب علم سرٹیفکیٹ", achievement: "سرٹیفکیٹ برائے اعزاز",
};
// What a parent may ask for (achievements come from teachers or the office).
export const PARENT_KINDS: CertKind[] = ["character", "leaving", "bonafide", "fee"];
export const REQ_STATUS: Record<string, [string, string]> = { pending: ["Waiting", "pill-orange"], issued: ["Ready", "pill-green"], refused: ["Refused", "pill-red"] };

// full date with the year, e.g. 14 December 2026
export const fullDate = (x: string) => new Date(x.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export const isCertKind = (k: string): k is CertKind => (CERT_KINDS as readonly string[]).includes(k);

export type CertFacts = {
  kind: CertKind; name: string; father: string | null; admissionNo: string | null; cls: string; studying: boolean;
  admittedOn: string | null; until: string; dob: string | null; owed: number; today: string; title?: string | null; remark?: string | null;
};

export function certText(f: CertFacts, lang: "en" | "ur"): string[] {
  const d = (x: string | null) => (x ? fullDate(x) : "—");
  if (lang === "ur") {
    const who = `${f.name}${f.father ? `، والد کا نام ${f.father}،` : ""} (داخلہ نمبر ${f.admissionNo ?? "—"})`;
    const dob = f.dob ? ` سکول ریکارڈ کے مطابق تاریخِ پیدائش ${d(f.dob)} ہے۔` : "";
    const main = f.kind === "character"
      ? `تصدیق کی جاتی ہے کہ ${who} ${f.studying ? `${d(f.admittedOn)} سے اس سکول کا طالب علم ہے اور اس وقت جماعت ${f.cls} میں زیرِ تعلیم ہے` : `${d(f.admittedOn)} سے ${d(f.until)} تک اس سکول کا طالب علم رہا، آخری جماعت ${f.cls}`}۔ ہماری معلومات کے مطابق طالب علم اچھے اخلاق کا مالک ہے اور سکول کے نظم و ضبط کے خلاف کسی سرگرمی میں شامل نہیں رہا۔`
      : f.kind === "bonafide"
      ? `تصدیق کی جاتی ہے کہ ${who} اس سکول کا باقاعدہ طالب علم ہے اور ${d(f.admittedOn)} سے زیرِ تعلیم ہے، اس وقت جماعت ${f.cls} میں۔${dob} یہ سرٹیفکیٹ درخواست پر جاری کیا گیا ہے۔`
      : f.kind === "leaving"
      ? `تصدیق کی جاتی ہے کہ ${who} ${d(f.admittedOn)} سے ${d(f.until)} تک اس سکول کا طالب علم رہا اور سکول چھوڑتے وقت جماعت ${f.cls} میں زیرِ تعلیم تھا۔${dob} ${f.owed > 0 ? `واجبات باقی: ${rupees(f.owed)}۔` : "تمام واجبات ادا کر دیے گئے ہیں۔"} ہم طالب علم کی کامیابی کے لیے دعا گو ہیں۔`
      : f.kind === "achievement"
      ? `یہ سرٹیفکیٹ ${f.name}، جماعت ${f.cls}، کو "${f.title ?? ""}" پر شاندار کارکردگی کے اعتراف میں دیا جاتا ہے۔ ہم مبارکباد دیتے ہیں اور مزید کامیابیوں کے لیے دعا گو ہیں۔`
      : f.owed > 0 ? `${who} کے خاندان کے ذمے سکول کے ${rupees(f.owed)} واجب الادا ہیں۔ ادائیگی کے بعد فیس کلیئرنس سرٹیفکیٹ جاری ہو سکتا ہے۔`
      : `تصدیق کی جاتی ہے کہ ${who}، جماعت ${f.cls}، نے ${d(f.today)} تک سکول کی تمام فیس ادا کر دی ہے۔ کوئی رقم باقی نہیں۔`;
    return [main, ...(f.remark ? [`کلاس ٹیچر کی رائے: "${f.remark}"`] : [])];
  }
  const who = `${f.name}${f.father ? `, child of ${f.father},` : ""} (admission no. ${f.admissionNo ?? "—"})`;
  const dob = f.dob ? ` Date of birth as per school record: ${d(f.dob)}.` : "";
  const main = f.kind === "character"
    ? `This is to certify that ${who} ${f.studying ? `has been a student of this school since ${d(f.admittedOn)} and is presently in class ${f.cls}` : `was a student of this school from ${d(f.admittedOn)} to ${d(f.until)}, last in class ${f.cls}`}. To the best of our knowledge, the student bears a good moral character and has not taken part in any activity against the discipline of the school.`
    : f.kind === "bonafide"
    ? `This is to certify that ${who} is a bonafide student of this school, studying in class ${f.cls} since ${d(f.admittedOn)}.${dob} This certificate is issued on request for whatever purpose it may serve.`
    : f.kind === "leaving"
    ? `This is to certify that ${who} was a student of this school from ${d(f.admittedOn)} to ${d(f.until)}, and was studying in class ${f.cls} at the time of leaving.${dob} ${f.owed > 0 ? `Dues outstanding: ${rupees(f.owed)}.` : "All dues have been cleared."} We wish the student success.`
    : f.kind === "achievement"
    ? `This certificate is proudly awarded to ${f.name}, class ${f.cls}, for ${f.title ?? ""}. We congratulate the student and wish many more successes.`
    : f.owed > 0 ? `The family of ${who} still owes ${rupees(f.owed)} to the school. A fee clearance certificate can be issued once this is paid.`
    : `This is to certify that ${who}, class ${f.cls}, has paid all fees due to the school up to ${d(f.today)}. Nothing is outstanding.`;
  return [main, ...(f.remark ? [`Class teacher's remark: "${f.remark}"`] : [])];
}
