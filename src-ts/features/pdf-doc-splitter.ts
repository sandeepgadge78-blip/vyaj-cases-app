// Vyaj Cases Pro — Multi-Document Bilingual (Marathi + English) PDF Auto-Splitter
export type SplitDocKind =
  | "Plaint"
  | "WrittenStatement"
  | "Vakalatnama"
  | "Affidavit"
  | "LegalNotice"
  | "Summons"
  | "Roznama"
  | "Judgment"
  | "Decree"
  | "SalarySlip"
  | "eCourts"
  | "General";

export interface PageClassification {
  kind: SplitDocKind;
  labelMr: string;
  confidence: number;
  isNewDocHeader: boolean;
}

export interface SplitPdfSegment {
  index: number;
  kind: SplitDocKind;
  labelMr: string;
  startPage: number;
  endPage: number;
  pageCount: number;
  preview: string;
}

interface DocRule {
  kind: SplitDocKind;
  labelMr: string;
  headerRe: RegExp;
  bodyRe: RegExp;
}

const DOC_RULES: DocRule[] = [
  { kind: "Vakalatnama", labelMr: "वकीलपत्र (Vakalatnama)", headerRe: /\b(?:vakalatnama|vakalat\s*patra)\b|वकीलपत्र|वकालातनामा/i, bodyRe: /\b(?:appoint|advocate|pleader|accept(?:ed)?\s+by)\b|वकील\s*नेमले/i },
  { kind: "Affidavit", labelMr: "शपथपत्र (Affidavit)", headerRe: /\b(?:affidavit(?:\s+of)?|solemn\s+affirmation)\b|शपथपत्र|प्रतिज्ञापत्र/i, bodyRe: /\b(?:solemnly\s+affirm|deponent|state\s+on\s+oath|verification)\b|शपथेवर\s*कथन/i },
  { kind: "WrittenStatement", labelMr: "लेखी जबाब (Written Statement)", headerRe: /\b(?:written\s+statement|say\s+of\s+defendant)\b|लेखी\s*जबाब|प्रतिवादीचे\s*कथन/i, bodyRe: /\b(?:defendant\s+submits|para[\s-]*wise\s+reply)\b/i },
  { kind: "LegalNotice", labelMr: "कायदेशीर नोटीस (Legal Notice)", headerRe: /\b(?:legal\s+notice|demand\s+notice|statutory\s+notice|notice\s+u\/s\s*138)\b|कायदेशीर\s*नोटीस|मागणी\s*नोटीस/i, bodyRe: /\b(?:within\s+15\s+days|dishonou?r\s+of\s+cheque|call\s+upon\s+you)\b/i },
  { kind: "Summons", labelMr: "समन्स (Summons)", headerRe: /\b(?:summons\s+for\s+settlement|summons\s+to\s+defendant|court\s+summons)\b|समन्स|न्यायालयाचे\s*समन्स/i, bodyRe: /\b(?:appear\s+in\s+person|bailiff\s+report|order\s+v)\b|हजर\s*राहावे/i },
  { kind: "Roznama", labelMr: "रोजनामा (Roznama)", headerRe: /\b(?:roznama|daily\s+order\s+sheet|order\s+sheet)\b|रोजनामा|दैनिक\s*कामकाज/i, bodyRe: /\b(?:adjourned\s+to|next\s+date|exh(?:ibit)?\.?\s*\d+|put\s+up\s+on)\b|पुढील\s*तारीख/i },
  { kind: "Decree", labelMr: "हुकूमनामा (Decree)", headerRe: /\b(?:decree\s+in\s+original\s+suit|final\s+decree|preliminary\s+decree|darkhast|execution\s+petition)\b|हुकूमनामा|डिक्री|दरखास्त/i, bodyRe: /\b(?:it\s+is\s+ordered\s+and\s+decreed|costs\s+of\s+suit|order\s+xxi)\b/i },
  { kind: "Judgment", labelMr: "निकालपत्र (Judgment)", headerRe: /\b(?:judg?ment|final\s+order)\b|निकालपत्र|अंतिम\s*आदेश/i, bodyRe: /\b(?:points\s+for\s+determination|reasons|operative\s+order|suit\s+is\s+decreed)\b/i },
  { kind: "SalarySlip", labelMr: "वेतन पत्रक (Salary Slip)", headerRe: /\b(?:salary\s+slip|pay\s*slip|pay\s+bill|monthly\s+salary)\b|वेतन\s*पत्रक|पगार\s*पावती/i, bodyRe: /\b(?:basic\s+pay|gross\s+pay|net\s+salary|deductions|gpf|nps|hra|da)\b|मूळ\s*वेतन|निव्वळ\s*पगार/i },
  { kind: "eCourts", labelMr: "eCourts स्थिती", headerRe: /\b(?:ecourts\s+services|case\s+status|cnr\s+number)\b/i, bodyRe: /\b(?:filing\s+number|registration\s+number|case\s+history|business\s+on\s+date)\b/i },
  { kind: "Plaint", labelMr: "दावा अर्ज (Plaint)", headerRe: /\b(?:plaint|in\s+the\s+court\s+of|special\s+civil\s+suit|regular\s+civil\s+suit|summary\s+suit|complaint\s+u\/s\s*138)\b|दावा\s*अर्ज|दिवाणी\s*दावा/i, bodyRe: /\b(?:plaintiff|versus|v\/s|cause\s+of\s+action|prayer|particulars\s+of\s+claim)\b|वादी|प्रतिवादी/i }
];

export function classifyLegalPage(pageText: string): PageClassification {
  const clean = String(pageText || "").replace(/\s+/g, " ").trim();
  if (clean.length < 15) return { kind: "General", labelMr: "इतर दस्तऐवज (General)", confidence: 0, isNewDocHeader: false };
  const topSlice = clean.slice(0, 320);

  let best: PageClassification = { kind: "General", labelMr: "इतर दस्तऐवज (General)", confidence: 0, isNewDocHeader: false };
  for (const rule of DOC_RULES) {
    const headerHit = rule.headerRe.test(topSlice);
    const anyHeaderHit = headerHit || rule.headerRe.test(clean);
    const bodyHit = rule.bodyRe.test(clean);
    let score = 0;
    if (headerHit) score += 70;
    else if (anyHeaderHit) score += 45;
    if (bodyHit) score += 25;
    if (score > best.confidence) {
      best = { kind: rule.kind, labelMr: rule.labelMr, confidence: Math.min(98, score), isNewDocHeader: headerHit };
    }
  }
  return best;
}

export function splitMultiDocPdfPages(pages: string[]): SplitPdfSegment[] {
  if (!Array.isArray(pages) || !pages.length) return [];
  const segments: SplitPdfSegment[] = [];
  let cur: SplitPdfSegment | null = null;

  for (let i = 0; i < pages.length; i++) {
    const pageNo = i + 1;
    const text = String(pages[i] || "").replace(/\s+/g, " ").trim();
    const cls = classifyLegalPage(text);

    const startsNew =
      !cur ||
      (cls.kind !== "General" && cls.kind !== cur.kind && cls.confidence >= 45) ||
      (cls.kind !== "General" && cls.kind === cur.kind && cls.isNewDocHeader && cur.kind === "SalarySlip");

    if (startsNew) {
      cur = {
        index: segments.length + 1,
        kind: cls.kind,
        labelMr: cls.labelMr,
        startPage: pageNo,
        endPage: pageNo,
        pageCount: 1,
        preview: text.slice(0, 120)
      };
      segments.push(cur);
    } else if (cur) {
      cur.endPage = pageNo;
      cur.pageCount = cur.endPage - cur.startPage + 1;
      if (!cur.preview && text) cur.preview = text.slice(0, 120);
    }
  }
  return segments;
}
