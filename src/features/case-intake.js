import { getIstTodayIso, toPaise, paiseToRupees } from "../core/ledger-v16.js";
import { getWebCrypto } from "../core/wasm-engine.js";
export const roles = ["Plaintiff", "Defendant", "Court", "Other", "Review"];
const standard = {
    "Plaint": "plaint", "Prayer": "plaint", "Verification": "auto_plaint_body", "Promissory note": "promissory_note",
    "Form 10": "form10", "Court fee challan": "court_fee_challan", "Demand notice": "demand_notice",
    "Bailiff report": "summons", "Summons": "summons", "Show cause": "show_cause", "Written statement": "ws", "Execution": "darkhast",
    "Order": "roznama_order", "Roznama": "roznama_order", "Salary slip": "auto_salary_slip", "ID proof": "auto_id_cards",
    "Index": "auto_index", "Filing form": "auto_filing_form", "Scrutiny": "auto_scrutiny", "Vakalatnama": "auto_vakalatnama",
    "Address memo": "auto_memo_addr", "List of documents": "auto_doc_list", "Power of attorney": "auto_poa",
    "Licence": "auto_license", "Cash book": "auto_handwritten_ledger", "Ledger": "auto_handwritten_ledger",
    "Postal tracking": "auto_postal_track", "Postal receipt": "auto_postal_track", "Claim statement": "auto_particulars", "Affidavit": "auto_affidavit",
    "Plaint cover": "auto_docket", "Cheque": "cheque_copy", "Cheque return memo": "cheque_return_memo",
    "Garnishee order": "garnishee", "Attachment": "attachment", "Warrant": "warrant", "Bank statement": "bank_statement",
    "Section 138 complaint": "complaint_138", "Judgment": "judgment", "Decree": "decree", "Settlement": "settlement"
};
export function tagToSlot(tag) {
    return standard[tag] || tag.toLowerCase().replace(/ /g, "_");
}
const CNR_COURT_PREFIX = {
    MHCC: "City Civil & Sessions Court, Mumbai", MHMM: "Metropolitan Magistrate Court, Mumbai",
    MHSC: "Small Causes Court, Mumbai", MHHC: "Bombay High Court",
    MHTH: "District & Sessions Court, Thane", MHPL: "District & Sessions Court, Palghar",
    MHPU: "District & Sessions Court, Pune", MHNG: "District & Sessions Court, Nagpur",
    MHNS: "District & Sessions Court, Nashik", MHAU: "District & Sessions Court, Aurangabad",
    MHRG: "District & Sessions Court, Raigad", MHKO: "District & Sessions Court, Kolhapur"
};
const MONTHS = {
    jan: "01", january: "01", feb: "02", february: "02", mar: "03", march: "03", apr: "04", april: "04",
    may: "05", jun: "06", june: "06", jul: "07", july: "07", aug: "08", august: "08", sep: "09", sept: "09", september: "09",
    oct: "10", october: "10", nov: "11", november: "11", dec: "12", december: "12"
};
function flexIso(raw) {
    if (!raw)
        return "";
    const clean = raw.replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/gi, "$1").replace(/,/g, " ").replace(/\s+/g, " ").trim();
    const num = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(clean);
    if (num)
        return iso(`${num[1]}/${num[2]}/${num[3]}`);
    const txt = /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/.exec(clean);
    if (txt) {
        const mm = MONTHS[txt[2].toLowerCase()];
        if (mm)
            return iso(`${txt[1]}/${mm}/${txt[3]}`);
    }
    return "";
}
function wordsToRupees(text) {
    const m = text.match(/(?:rupees|rs\.?)\s+([a-z\s-]+?)(?:\s+only|\.|,|\n|$)/i);
    if (!m || !m[1])
        return 0;
    const small = {
        zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
        ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
        twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90
    };
    let total = 0, cur = 0;
    for (const w of m[1].toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean)) {
        if (w === "and")
            continue;
        if (w in small)
            cur += small[w];
        else if (w === "hundred")
            cur = (cur || 1) * 100;
        else if (w === "thousand") {
            total += (cur || 1) * 1000;
            cur = 0;
        }
        else if (w === "lakh" || w === "lakhs" || w === "lac" || w === "lacs") {
            total += (cur || 1) * 100000;
            cur = 0;
        }
        else if (w === "crore" || w === "crores") {
            total += (cur || 1) * 10000000;
            cur = 0;
        }
    }
    return total + cur;
}
const BAD_PARTY_ROLE = /^(?:plaintiff|defendant|petitioner|respondent|applicant|complainant|appellant|versus|vs\.?|v\/s\.?|ex[- ]?parte|absent|present|advocate|in person|through|above\s*named)\b/i;
function fixOcrMoney(s) {
    return s.replace(/(Rs\.{0,2}|₹)[ \t]*([0-9Il|O][0-9Il|O,'`. \t]{1,16})/gi, (_, cur, num) => {
        const fixed = num.replace(/[Il|]/g, "1").replace(/O/g, "0").replace(/(?<=\d)['`](?=\d)/g, ",").replace(/\.(?=\d{3}\b)/g, ",").replace(/\s+/g, "");
        return (cur.startsWith("₹") ? "₹" : "Rs.") + " " + fixed;
    });
}
function paperRole(tag, text = "", fields = {}) {
    if (["Judgment", "Order", "Decree", "Summons", "Show cause", "Warrant", "Attachment", "Bailiff report", "Roznama", "Scrutiny", "Garnishee order"].includes(tag))
        return "Court";
    const header = text.slice(0, 900);
    const plaintiff = /\b(?:on behalf of|filed by|for the|affidavit of) (?:the )?(?:plaintiff|petitioner|applicant)\b|(?<!प्रति)वादीतर्फे/i.test(header);
    const defendant = /\b(?:on behalf of|filed by|for the|affidavit of) (?:the )?(?:defendant|respondent)\b|प्रतिवादीतर्फे/i.test(header);
    if (plaintiff && defendant)
        return "Review";
    if (plaintiff || defendant)
        return plaintiff ? "Plaintiff" : "Defendant";
    if (["Plaint", "Prayer", "Plaint cover", "Claim statement"].includes(tag))
        return "Plaintiff";
    if (tag === "Written statement")
        return "Defendant";
    if (["Salary slip", "ID proof", "Licence", "Bank statement", "Vakalatnama", "Address memo", "Power of attorney", "Verification", "List of documents"].includes(tag)) {
        const body = nameKey(text);
        const hit = (s) => !!s && s.trim().split(/\s+/).length >= 2 && body.includes(nameKey(s));
        if (hit(fields.plaintiff) !== hit(fields.borrowerName))
            return hit(fields.plaintiff) ? "Plaintiff" : "Defendant";
    }
    return "Review";
}
function describePages(tags, pages, fields) {
    const titles = {}, starts = [];
    const pageRoles = tags.map((tag, i) => {
        const head = pages[i].split("\n").map(x => x.trim()).find(x => x.length >= 4 && x.length <= 75) || "";
        if (tag === "Review" && /^(?:[\p{L}\p{M} -]{2,50} (?:certificate|application|report|receipt|agreement|statement|पत्र|प्रमाणपत्र)|(?:certificate|application) (?:of|for) [\p{L}\p{M} -]{3,45})$/iu.test(head))
            titles[i + 1] = head;
        if (i && tag === tags[i - 1] && (titles[i + 1] || /^(?:summons|show cause notice|notice|receipt|warrant|order|bailiff report) (?:no\.?|number)\s*[:#-]?\s*[A-Z0-9]/i.test(head)))
            starts.push(i + 1);
        return paperRole(tag, pages[i], fields);
    });
    for (let i = 1; i < tags.length; i++) {
        if (tags[i] === "Vakalatnama" && tags[i - 1] === "Vakalatnama" && !/^\s*vakalat[an]*ama/i.test(pages[i]) && !starts.includes(i + 1))
            pageRoles[i] = pageRoles[i - 1];
    }
    for (let i = tags.length - 1; i > 0; i--) {
        if (tags[i] === "Affidavit" && tags[i - 1] === tags[i] && pageRoles[i - 1] === "Review" &&
            !/^affidavit/i.test(pages[i].trim()) && !starts.includes(i + 1))
            pageRoles[i - 1] = pageRoles[i];
    }
    return { roles: pageRoles, titles, starts };
}
export function documentGroups(file) {
    const groups = [];
    const breaks = new Set(file.starts), guesses = new Set(file.inferred);
    for (const [i, tag] of file.tags.entries()) {
        const n = i + 1, last = groups.at(-1);
        const role = file.roles?.[i] || paperRole(tag);
        const sameRole = role === "Review" || last?.role === "Review" || role === last?.role || (!file.roles && role === paperRole(tag));
        if (last && last.tag === tag && !breaks.has(n) && !file.edits?.[n] && (!file.titles?.[n]) && sameRole && tag !== "ID proof" && tag !== "Review") {
            if (last.role === "Review" && role !== "Review")
                last.role = role;
            last.end = n;
            last.suggested ||= guesses.has(n);
            continue;
        }
        const edit = file.edits?.[n];
        const title = edit?.title || file.titles?.[n] || (tag === "Review" ? "Other document · " + n : tag);
        groups.push({ start: n, end: n, tag, slot: tagToSlot(tag), title, role: edit?.role || role, suggested: guesses.has(n) || !!file.titles?.[n] });
    }
    return groups;
}
const headings = [
    ['Cheque return memo', /^(?:cheque return memo|return memo|चेक परतावा)/i],
    ['Cheque', /^(?:cheque (?:copy|no\.)|धनादेश प्रत)/i],
    ['Section 138 complaint', /^complaint (?:under|u\/?s).{0,16}138/i],
    ['Garnishee order', /(?:garnishee order|salary attachment order|order\s+to\s+attach\s+sala[rz]y|under\s+order\s+xxi\s+rule\s+48|पगार जप्ती आदेश)/i],
    ['Attachment', /(?:order of attachment|attachment order|attachment\s+of\s+debt|under\s+order\s+xxi\s+rule\s+46|जप्ती आदेश)/i],
    ['Bank statement', /(?:^(?:bank statement|statement of account|बँक स्टेटमेंट)|constituents\s*are\s*requested|s[b8]\s*c[lr]osing\s*balance|ckyc\s*no|withdrawals\s+deposits\s+balances|uco\s+bank.{0,80}(?:ifsc|pass|branch)|pass\s*book|पासबुक)/i],
    ['Evidence affidavit', /^affidavit (?:in lieu of|of evidence)|^पुराव्याचे प्रतिज्ञापत्र/i],
    ['Cross examination', /^cross[- ]examination|^उलटतपासणी/i],
    ['Written statement', /^written statement|^leave to defend|^लेखी जबाब/i],
    ['Decree', /^(?:preliminary |final )?decree(?:\s|$)|हुकूमनामा/i],
    ['Show cause', /कारणे\s*दाखवा|show[- ]cause\s+notice/i],
    ['Bailiff report', /बेलि?फ\s*(?:रिपोर्ट|अहवाल)|बजावणी अहवाल|^return of service/i],
    ['Summons', /^(?:summons|समन्स)(?:\s|$)/i],
    ['Judgment', /^(?:निकालपत्र|न्यायनिर्णय)|\bjudg[e]?ment\s+delivered/i],
    ['Order', /^order sheet|^आदेश/i],
    ['Execution', /^execution (?:petition|proceedings)|^अंमलबजावणी/i],
    ['Warrant', /^(?:arrest |attachment |possession )?warrant|^वॉरंट/i],
    ['Settlement', /^(?:consent terms|settlement agreement|तडजोड)/i],
    ['Reply', /^(?:reply to|affidavit in reply|जबाब)/i],
    ['Payment receipt', /^(?:receipt of payment|payment receipt|पावती)/i],
    ['Plaint', /^(?:plaint|दावापत्र|फिर्याद)(?:\s|$)|\bplaint under order/i],
    ['Verification', /^verification\b|solemnly\s+declare\s+that\s+what\s+is\s+stated\s+in\s+paragraphs?/i],
    ['Form 10', /\bform\s*[il]?n[o0]\.?\s*10\b.{0,120}(?:rule\s*18|money[- ]?lender)|^form\s*(?:no\.?)?\s*10\b|^नमुना\s*(?:क्र\.?)?\s*10/i],
    ['Licence', /^(?:money lending licen[cs]e|सावकारी अनुज्ञप्ती)/i],
    ['Salary slip', /^(?:pay\s*slip|salary slip)|gross pay.{0,100}net pay/i],
    ['Cash book', /^cash\s*book/i], ['Ledger', /^ledger\b|^खाते उतारा/i],
    ['Promissory note', /^(?:demand )?promissory note|^वचनचिठ्ठी/i],
    ['ID proof', /\b(?:aadhaar|unique identification authority|permanent account number card|income tax department|year of birth\s*[:\-]?\s*\d{4}.{0,20}(?:male|female))\b|आधार कार्ड|ओळखपत्र|शिधापत्रिका/i],
    ['Returned envelope', /returned to sender|return to sender|unclaimed.{0,35}post|परत पाठव/i],
    ['Demand notice', /^(?:demand notice|notice (?:of demand|under section 138))\b/i],
    ['Notice', /^(?:notice(?! to show cause)|नोटीस)(?:\s|$)/i],
    ['Exhibit', /^exhibit\s*[: -]?\w+\s+(?:copy|proof)/i],
    ['Index', /\bI\s*N\s*D\s*[EI]\s*X\b.*(?:PARTICULARS|PAGE\s*NO)/i],
    ['Court fee challan', /CHALLAN.*(?:MTR|GRN)|GRN.*Court Fees Stamps/i],
    ['Bailiff report', /bailiff.{0,20}report|process server.{0,10}report|बेलीफ अहवाल/i],
    ['Show cause', /show\s*cause\s*(?:notice|order)|notice to show cause|कारणे दाखवा/i],
    ['Summons', /^(?:.{0,160} )?summons (?:for|to)|^समन्स/i],
    ['Execution', /execution\s+app[\w,.]{1,12}\s*no\.?|darkhast|दरखास्त/i],
    ['Decree', /^(?:.{0,180} )?(?:final |preliminary )?decree (?:in|no|form)|^डिक्री/i],
    ['Judgment', /^judg[e]?ment\b|^न्यायनिर्णय|date of pronouncement of judgment/i],
    ['Order', /^(?:interim |final )?order\b|^आदेश/i],
    ['Prayer', /gist of prayer/i], ['Vakalatnama', /\bvakalat[an]*ama\b(?![a-z])|do\s+hereby\s+appoint\b.{0,120}\badvocate/i],
    ['Scrutiny', /scrutiny\s*s|registration of p[il]aints/i], ['Filing form', /case type.*name \(full/i],
    ['List of documents', /list\s+[o0]f\s+(?:original\s+)?documents?|documents?\s+r[eh]lied/i],
    ['Address memo', /memo(?:randum)?\s+[o0]f\s+(?:registered\s+)?address|advocates?\s+re[g ]?istered\s+address/i],
    ['Affidavit', /aff[il\]1]davit\s+(?:through|in support|of)|afr[\]il]davit|शपथपत्र/i],
    ['Claim statement', /particulars of claim|exhibi\s*t.{0,12}D\b.*(?:waived|promissory\s*note|grand\s*total)|amount\s+of\s+dishonou?red.{0,30}promissory\s*note/i],
    ['Postal tracking', /track consignment|consignment status|department\s+of\s+posts.{0,140}(?:booked|delivered|ministry\s+of\s+communications)|generated\s+through\s+india\s*pos[tr]|(?:article\s+booked|item\s+bagged|item\s+dispatched|item\s+delivered)/i],
    ['Postal receipt', /(?:^|\n)\s*(?:postal|speed post)\s+receipt\b|ack fee|postal tariff|p\.?m[oa]de\s*:\s*cash|www\.?\s*i[\w~']*diapost|india post.{0,80}(?:counter|wt|weight|amt|rs\.?)/i],
    ['Power of attorney', /to\s+all\s+to\s+w[\w.]{2,5}m.{0,35}shall\s+come|powe[rp`']+\s+of[\s'`!]*a[\w'!]{1,3}torn/i],
    ['Plaint', /summary (?:civil )?suit no.*of\s*mumbai\s+an\s+adult/i],
    ['Licence', /form\s*no\.?\s*3\b.{0,80}(?:see\s*rule|licen[cs]e|money)|money\s*lender.{0,25}licen[cs]e|licen[cs]e\s*nu[mr]+ber/i],
    ['Promissory note', /on demand i\/we|promissory note.{0,28}promise to pay|promise\s*to\s*pay|वचनचिठ्ठी/i],
    ['Demand notice', /(?:^|\n)\s*(?:legal|demand)\s+notice\b(?!\s+dated)|by\s+(?:registered|speed)\s+post|post\s+with\s+a\/[di]|under\s+instructions?\s+and\s+on\s+behalf\s+of\s+my\s+client|within\s+\d+\s+days\s+of\s+receipt\s+of\s+this\s+notice/i],
    ['Roznama', /roznama|rozanama|रोजनामा/i], ['Written statement', /^written statement/i],
    ['Notes', /^notes of arguments|^written arguments/i]
];
export const slots = [...new Set([...headings.map(([s]) => s), 'Form 10', 'Licence', 'Ledger', 'Cash book', 'ID proof', 'Salary slip', 'Returned envelope', 'Plaint cover', 'Verification', 'Exhibit', 'Notice', 'Reply', 'Attachment', 'Warrant', 'Settlement', 'Payment receipt', 'Review'])];
export const cnrKey = (x) => String(x || '').replace(/[\s-]/g, '').toUpperCase();
const fixOcrName = (s) => s.replace(/[lI1|][{<]/g, 'k').replace(/[{}\[\]~`]/g, '').replace(/\s+/g, ' ').trim();
const nameKey = (x) => String(x || '').normalize('NFKC').toLowerCase().replace(/^(mr|mrs|ms|shri|smt)\.?\s+/, '').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
function iso(raw) {
    if (!raw)
        return '';
    const [d, m, y] = raw.split(/[./-]/).map(x => x.padStart(2, '0')), s = [y, m, d].join('-'), dt = new Date(s);
    return Number.isFinite(+dt) && dt.toISOString().slice(0, 10) === s ? s : '';
}
function suggestScans(tags, flat, layouts) {
    const inferred = [];
    const suggest = (i, label) => {
        if (tags[i] === "Review" && layouts[i]) {
            tags[i] = label;
            inferred.push(i + 1);
        }
    };
    const index = flat.filter((_, i) => tags[i] === "Index").join(" ");
    const accounts = /licen[cs]e.{0,45}cash\s*book.{0,30}ledger/i.test(index);
    for (const [i, shape] of layouts.entries()) {
        if (!shape || tags[i] !== "Review")
            continue;
        if (shape.pay)
            suggest(i, "Salary slip");
        else if (shape.licence)
            suggest(i, "Licence");
        else if (shape.identity)
            suggest(i, "ID proof");
        else if (accounts && tags[i + 1] === "Promissory note" && shape.dark > .45 && shape.width > .8)
            suggest(i, "Licence");
        else if (tags[i - 1] === "Power of attorney" && tags[i + 2] === "Promissory note" && accounts && shape.ink > .06 && shape.ink < .3 && shape.width < .7)
            suggest(i, "ID proof");
        else if (tags[i - 1] === "Form 10" && accounts && shape.vertical > .65 && shape.width > .45)
            suggest(i, "Licence");
        else if (tags[i - 1] === "ID proof" && shape.vertical < .5 && shape.ink > .015 && shape.ink < .16 && shape.height < .35 && shape.width < .6)
            suggest(i, "ID proof");
        else if (tags[i - 1] === "Salary slip" && tags[i + 1] === "Demand notice" && shape.ink > .04 && shape.ink < .2 && shape.height < .32 && shape.width < .65)
            suggest(i, "ID proof");
    }
    for (const [i, t] of tags.entries()) {
        if (t === "Licence" && accounts && tags[i - 1] === "Form 10" && tags[i + 3] === "ID proof" &&
            tags[i + 1] === "Review" && tags[i + 2] === "Review" && layouts[i + 1]?.ink > .55 && layouts[i + 1]?.dark < .2 &&
            layouts[i + 2]?.ink > .03 && layouts[i + 2]?.ink < .35) {
            suggest(i + 1, "Cash book");
            suggest(i + 2, "Ledger");
        }
        if (t === "Postal receipt") {
            const end = tags.indexOf("Postal tracking", i + 1);
            if (end > i + 1 && end - i <= 5 && /returned|refused|unclaimed|addressee left/i.test(flat.slice(end, end + 3).join(" "))) {
                for (let j = i + 1; j < end; j++) {
                    const s = layouts[j];
                    if (s && s.height > .8 && s.width > .4 && s.width < .9 && s.ink > .35 && s.ink < .82)
                        suggest(j, "Returned envelope");
                }
            }
        }
    }
    return inferred.sort((a, b) => a - b);
}
export function analyse(input, layouts = []) {
    const pages = input.map(p => fixOcrMoney(p.normalize("NFC").replace(/[\u00AD\u2010-\u2015]/g, "-").replace(/[\u00A0\u202F]/g, " ").replace(/[०-९]/g, d => String(d.charCodeAt(0) - 2406)).replace(/[\u200B-\u200D]/g, "")));
    if (!pages.length)
        throw Error('No pages');
    const first = pages[0], flat = pages.map(p => p.replace(/\s+/g, ' ').trim());
    const ids = flat.map(p => Array.from(p.toUpperCase().matchAll(/\b([A-Z]{4}[\s-]?\d{2}[\s-]?\d{6}[\s-]?\d{4})\b/g), m => cnrKey(m[1])));
    const cnrs = [...new Set(ids.flat())];
    const tags = flat.map(s => headings.find(([t, re]) => re.test(s.slice(0, ['Garnishee order', 'Attachment'].includes(t) ? 1800 : t === 'Demand notice' || t === 'Affidavit' || t === 'Postal tracking' ? 1050 : 560)))?.[0] || 'Review');
    const idxItem = /(?:^|\n|\s)\d{1,2}\s*[.)]\s*(?:exhibit|copy|xerox|affidavit|court\s*fee|docket|memo[a-z.]*andum|list\s*of|particulars|vakalat[an]*ama|plaint|roz[an]*ama|scrutiny|demand|promissory|power\s*of|postal)/gi;
    const idxTerms = /exhibit[- ]?[a-z]|affidavit in support|court fee challan|docket last page|particulars of claim|memorandum of address|list of document|power of attorney|promissory note|demand notice|postal receipt/gi;
    for (const [i, page] of pages.entries()) {
        if (i < 10 && !/^(?:Judgment|Order|Decree|Execution|Show cause|Summons)$/.test(tags[i])) {
            const items = (page.match(idxItem) || []).length;
            const terms = new Set((page.toLowerCase().match(idxTerms) || [])).size;
            if (items >= 2 || (i > 0 && tags[i - 1] === "Index" && terms >= 2 && !/\b(?:versus|grand\s*total)\b/i.test(page))) {
                tags[i] = "Index";
                continue;
            }
        }
        if (tags[i] !== "Review")
            continue;
        const heading = page.split(/\r?\n/, 16).map(x => x.trim().replace(/\s+/g, " ")).find(x => /^(?:judg(?:e)?ment|final decree|decree|summons|plaint|written statement|show cause notice|order|आदेश|न्यायनिर्णय|हुकूमनामा|समन्स|कारणे दाखवा नोटीस)$/i.test(x));
        if (heading)
            tags[i] = headings.find(([, re]) => re.test(heading))?.[0] || "Review";
    }
    for (const [index, text] of pages.entries()) {
        if (tags[index] !== "Index")
            continue;
        for (const line of text.split(/\r?\n/)) {
            const row = line.match(/^\s*(?:\d+[.)]?\s+)?(.{2,80}?)\s+(\d{1,3})\s*[-–—]\s*(\d{1,3})\s*$/);
            if (!row)
                continue;
            const slot = slots.find(x => x.toLowerCase() === row[1].trim().toLowerCase());
            const from = Number(row[2]), to = Number(row[3]);
            if (!slot || from <= index + 1 || to < from || to > pages.length)
                continue;
            if (tags.slice(from - 1, to).every(t => t === "Review" || t === slot))
                tags.fill(slot, from - 1, to);
        }
    }
    const bundle = tags[0] === "Prayer" && tags[1] === "Index";
    if (bundle) {
        const filing = tags.indexOf("Filing form");
        if (filing > 1 && filing <= 8) {
            for (let i = 2; i < filing; i++)
                if (/(?:^|\s)\d+\s*[.)]\s*\w/.test(flat[i].slice(0, 70)) && !/^(?:Judgment|Order|Decree|Execution|Show cause|Summons)$/.test(tags[i]))
                    tags[i] = "Index";
        }
    }
    const multiCap = { Plaint: 20, Vakalatnama: 4, "Power of attorney": 12, Affidavit: 8, "Evidence affidavit": 10, "Demand notice": 5, "Written statement": 20, Reply: 12, Judgment: 25, Order: 15, Decree: 8, "Garnishee order": 6, Attachment: 6, Execution: 8, "Bank statement": 6, "Postal tracking": 6 };
    const strongTop = /^(?:in the .{0,90}court|vakalat[an]*ama|power of attorney|demand promissory note|promissory note|affidavit|plaint|written statement|memo(?:randum)? [o0]f (?:registered )?address|list [o0]f (?:original )?documents?|particulars of claim|form\s*no\.?\s*10|challan|summons|show cause|decree|judg[e]?ment|order|verification|demand notice|legal notice|postal receipt|track consignment|money lending licen[cs]e)/i;
    const looksGarbage = (s) => { const t = s.trim().split(/\s+/).filter(Boolean); if (t.length < 3)
        return true; let r = 0; for (const w of t) {
        const c = w.replace(/^[^A-Za-z0-9\u0900-\u097f]+|[^A-Za-z0-9\u0900-\u097f]+$/g, "");
        if (/^[\u0900-\u097f]{2,}$/.test(c) || (/^(?:[A-Z]{2,}|[A-Z]?[a-z]{2,})$/.test(c) && /[aeiouyAEIOUY]/.test(c)) || /^\d+(?:[.,/-]\d+)*$/.test(c))
            r++;
    } return r < 3 || r / t.length < 0.38; };
    let runTag = "", runLen = 0;
    for (const [i, text] of flat.entries()) {
        const prev = tags[i - 1], prevFlat = i ? flat[i - 1] : "";
        if (i === tags.length - 1 && /sum[m\w]*\s*(?:civil\s*)?suit\s*no\./i.test(text) && (/plain\s*t\b.{0,35}dated/i.test(text) || (/\bplain\s*t\b/i.test(text) && text.length < 700)))
            tags[i] = "Plaint cover";
        const topLine = pages[i].split(/\r?\n/, 4).map(x => x.trim()).find(Boolean) || "";
        const isCustomTitle = /^(?:[\p{L}\p{M} -]{2,50} (?:certificate|application|report|receipt|agreement|statement|पत्र|प्रमाणपत्र)|(?:certificate|application) (?:of|for) [\p{L}\p{M} -]{3,45})$/iu.test(topLine);
        const prevEnded = (prev === "Power of attorney" && /in witness whereof|executant|noted\s*&\s*registered/i.test(prevFlat)) || (prev === "Affidavit" && /solemn affirmation|solemnly affirmed|true and correct as per my knowledge|foregoing paragraphs of aff[il]davit/i.test(prevFlat));
        if (prev === "Power of attorney" && !prevEnded && tags[i] !== "Power of attorney" && !strongTop.test(topLine) && /my (?:said )?attorney|on my behalf|for me and\/or|in witness whereof|said attorney|virtue of power|notar(?:y|ial)|^\s*[-–]\s*\d+\s*[-–]|^\s*\d+\.\s+To\s+/im.test(pages[i])) {
            tags[i] = "Power of attorney";
        }
        if (tags[i] === "Review") {
            if (/^verification/i.test(text))
                tags[i] = "Verification";
            else if (/\bform\s*no\.?\s*10\b/i.test(text) && prev === "Promissory note")
                tags[i] = "Form 10";
            else if (prev === "Scrutiny" && /whether .{0,130}(?:leave|suit|plaint|averment)/i.test(text))
                tags[i] = prev;
            else if (prev === "Power of attorney" && !prevEnded && /my attorney|my said attorney|on my behalf|in witness whereof|said attorney|virtue of power/i.test(text))
                tags[i] = prev;
            else if (prev === "Demand notice" && /my client|receipt of this notice|on behalf of my|constituted attorney|promissory note/i.test(text))
                tags[i] = prev;
            else if (/ack fee|postal tariff|india post.{0,80}counter/i.test(text))
                tags[i] = "Postal receipt";
            else if (prev && !prevEnded && multiCap[prev] && !isCustomTitle && runLen < multiCap[prev] && (!looksGarbage(text) || (prev === "Vakalatnama" && (text.length > 0 || !!layouts[i]?.ink)) || (prev === "Power of attorney" && !!layouts[i]?.ink && runLen < 2))) {
                tags[i] = prev;
            }
        }
        if (tags[i] === runTag)
            runLen++;
        else {
            runTag = tags[i];
            runLen = 1;
        }
    }
    if (bundle) {
        const scrutiny = tags.lastIndexOf("Scrutiny"), plaint = tags.indexOf("Plaint");
        const indexText = flat.filter((_, i) => tags[i] === "Index").join(" ");
        if (scrutiny >= 0 && plaint > scrutiny + 1 && plaint - scrutiny <= 10 && /scrutiny.{0,60}roz(?:ana?m|nama).{0,35}plaint/i.test(indexText)) {
            for (let j = scrutiny + 1; j < plaint; j++)
                if (tags[j] === "Review" && flat[j].length < 30)
                    tags[j] = "Roznama";
        }
        for (const [a, b] of [['Plaint', 'Vakalatnama'], ['Vakalatnama', 'Address memo'], ['Affidavit', 'Court fee challan']]) {
            const start = tags.indexOf(a), end = tags.indexOf(b, start + 1);
            if (start < 0 || end < 0 || end - start > 20)
                continue;
            for (let i = start + 1; i < end; i++) {
                if (tags[i] === "Verification")
                    break;
                const mention = a === "Plaint" && ["Power of attorney", "Promissory note", "Postal receipt"].includes(tags[i]) && /\b(?:plaintiff|defendant)\b/i.test(flat[i]) && !/^(?:power of attorney|promissory note|postal receipt)\s*(?:\n|$)/i.test(pages[i]);
                if ((tags[i] !== "Review" && !mention) || flat[i].length < 80)
                    break;
                tags[i] = a;
            }
        }
    }
    const inferred = suggestScans(tags, flat, layouts);
    const fields = {}, source = {}, conflicts = new Set();
    const STRICT_CONFLICT = new Set(["cnr", "claimAmount", "serviceResult"]);
    const normVal = (k, v) => ["courtName", "advocateName", "borrowerName", "plaintiff"].includes(k) ? v.replace(/\s+/g, " ").replace(/[.,]/g, "").trim().toLowerCase() : v.trim();
    function add(k, v, i = 0) {
        if (!v?.trim() || conflicts.has(k))
            return;
        const clean = v.trim();
        if (fields[k] && normVal(k, fields[k]) !== normVal(k, clean)) {
            if (STRICT_CONFLICT.has(k)) {
                conflicts.add(k);
                delete fields[k];
                delete source[k];
                return;
            }
            if (k === "borrowerName" && clean.length > fields[k].length && normVal(k, clean).includes(normVal(k, fields[k]).split(" ")[0] || "")) {
                fields[k] = clean;
                source[k] = i + 1;
            }
            return;
        }
        if (!fields[k]) {
            fields[k] = clean;
            source[k] = i + 1;
        }
    }
    function addIfEmpty(k, v, i = 0) {
        if (!v?.trim() || fields[k] || conflicts.has(k))
            return;
        fields[k] = v.trim();
        source[k] = i + 1;
    }
    if (cnrs.length === 1)
        add('cnr', cnrs[0], ids.findIndex(a => a.includes(cnrs[0])));
    const cleanParty = (s) => fixOcrName(s?.replace(/(?:\s|\.{2,})+(?:Defendant|Respondent|Accused|Plaintiff|Petitioner|Applicant|of\s*Mumbai|an\s*adult|aged\s*about).*$/i, '').trim().replace(/[,.;:|\/\\]+$/g, '').trim().replace(/\s+[A-Z]$/, '') || '');
    const cleanCourt = (s) => s?.replace(/\bMUMBA\s*Y\b/gi, 'MUMBAI').replace(/\s+/g, ' ').trim() || '';
    const BAD_JUDGE = /^(?:his|her)\s+honour(?:\s+ad-?hoc)?\s+judge\.?$/i;
    const p1Def = cleanParty(first.match(/(?:^|\n)\s*[.\s]*(?:Versus|V\/s\.?|Vs\.?)[.\s]*(?:\n\s*(?:Plaintiff|Complainant|Petitioner|Applicant|Versus|Vs\.?)\s*)*\n+\s*(?:1\)?\s*)?(?:Mr[s]?\.?|Ms\.?|Smt\.?|Shri\.?)?\s*([^\n\]]{3,100})/i)?.[1]);
    if (p1Def && !BAD_PARTY_ROLE.test(p1Def))
        add('borrowerName', p1Def);
    const p1Pl = cleanParty(first.match(/(?:^|\n)\s*[+•*-]?\s*(?:Mrs?\.?|Smt\.?|Shri\.?|SUMMARY CIVIL SUIT NO\..{1,50}\n)\s*([^\n\]]{3,95})/i)?.[1]);
    if (p1Pl && !BAD_PARTY_ROLE.test(p1Pl))
        add('plaintiff', p1Pl);
    add('courtName', cleanCourt(first.match(/(?:^|\n)\s*(?:IN THE |THE )([^\n]{3,95}\bCOURT\b[^\n]{0,55}(?:\n(?:FOR GREATER |AT |(?<=AT\n))[^\n]{2,48})?)/i)?.[1]));
    const suit = flat[0].match(/(?:summary|sum\.?)\s*(?:civil\s*)?suit\s*no\.?\s*(\d+)\s*(?:of|\/)\s*(\d{2,4})/i);
    if (suit)
        add('caseNo', suit[1] + '/' + (suit[2].length === 2 ? '20' + suit[2] : suit[2]));
    for (const [k, label] of Object.entries({ filingDate: '(?:Presented on|Filed on)', registered: 'Registered on', decided: 'Decided on', hearing: 'Next hearing date', service: 'Date of service', issued: 'Date of issue', returnDate: 'Returnable on' })) {
        add(k, iso(flat[0].match(new RegExp(label + '\\s*:?\\s*(\\d{1,2}[./-]\\d{1,2}[./-]\\d{4})', 'i'))?.[1]));
    }
    const events = [];
    for (const [pageIndex, text] of flat.entries()) {
        const facts = {};
        for (const [key, pattern] of [
            ['processNo', /(?:summons|process|notice|warrant)\s*(?:no\.?|number)\s*[:#-]?\s*([A-Z0-9/-]{2,32})/i],
            ['serviceResult', /service status\s*:\s*(not served|served|refused|unserved|pending|returned)\b/i],
            ['reportNo', /(?:bailiff|service) report no\.?\s*[:#-]?\s*([A-Z0-9/-]{2,32})/i],
            ['exhibit', /exhibit\s*:\s*([A-Z0-9/-]{1,12})/i],
            ['replyBy', /(?:reply by|show cause on|appear on)\s*:?\s*(\d\d[./-]\d\d[./-]\d{4})/i]
        ]) {
            const found = text.match(pattern)?.[1];
            const val = key === 'replyBy' ? iso(found) : found;
            if (val) {
                facts[key] = val;
                add(key, val, pageIndex);
            }
        }
        for (const [key, label] of Object.entries({ issued: "Date of issue", service: "Date of service", returnDate: "Returnable on", hearing: "Next hearing date" })) {
            const date = iso(text.match(new RegExp(label + "\\s*:?\\s*(\\d\\d?[./-]\\d\\d?[./-]\\d{4})", "i"))?.[1]);
            if (date) {
                facts[key] = date;
                add(key, date, pageIndex);
            }
        }
        for (const line of pages[pageIndex].split(/\r?\n/)) {
            const pair = line.match(/^\s*(document title|certificate no\.?|registration no\.?|filing no\.?|order date|date of judgment|date of decision|order no\.?|decree no\.?|execution no\.?|bailiff name|process server|receipt no\.?|exhibit no\.?|cheque no\.?|return reason|licen[cs]e no\.?|employer|salary month|advocate for defendant|advocate for respondent|आदेश दिनांक|दस्तऐवज क्रमांक|बेलीफचे नाव|पावती क्रमांक)\s*[:：]\s*(.{1,120})$/i);
            if (pair) {
                const pk = pair[1].toLowerCase(), pv = pair[2].trim();
                facts[pk] = pv;
                if (pk === "advocate for defendant" || pk === "advocate for respondent")
                    addIfEmpty("oppositeAdvocate", pv, pageIndex);
                if (pk === "employer")
                    addIfEmpty("garnisheeEmployer", pv, pageIndex);
                if (pk.startsWith("licen"))
                    addIfEmpty("licenseNo", pv.replace(/\s+/g, "").toUpperCase(), pageIndex);
            }
        }
        if (Object.keys(facts).length)
            events.push({ page: pageIndex + 1, kind: tags[pageIndex], facts });
    }
    for (const [i, page] of pages.entries()) {
        for (const line of page.split(/\r?\n/)) {
            for (const [k, re] of [
                ['borrowerName', /^(?:defendant|respondent|accused|प्रतिवादी|आरोपी)\s*[:\-]\s*(.{2,110})$/i],
                ['plaintiff', /^(?:plaintiff|petitioner|वादी|अर्जदार)\s*[:\-]\s*(.{2,110})$/i],
                ['caseNo', /^(?:case|civil suit|regular civil suit|summary civil suit|execution application|दावा|प्रकरण)\s*(?:no\.?|number|क्र\.?)\s*[:\-]?\s*(\d+\s*\/\s*\d{4})$/i],
                ['courtName', /^(?:court name|न्यायालय)\s*[:\-]\s*(.{3,140})$/i],
                ['judgeName', /^(?:judge|coram|न्यायाधीश)\s*[:\-]\s*(.{3,80})$/i],
                ['advocateName', /^(?:advocate for plaintiff|advocate name)\s*[:\-]\s*(.{3,80})$/i],
                ['filingDate', /^(?:filing date|date of filing|दाखल दिनांक)\s*[:\-]\s*(\d\d?[./-]\d\d?[./-]\d{4})$/i],
                ['hearing', /^(?:next hearing date|पुढील तारीख)\s*[:\-]\s*(\d\d?[./-]\d\d?[./-]\d{4})$/i],
                ['noticeDate', /^(?:notice date|नोटीस दिनांक)\s*[:\-]\s*(\d\d?[./-]\d\d?[./-]\d{4})$/i],
                ['decreeDate', /^date of decree\s*[:\-]\s*(\d\d?[./-]\d\d?[./-]\d{4})$/i],
                ['claimAmount', /^(?:suit amount|claim amount|दावा रक्कम)\s*[:\-]\s*(?:₹|Rs\.?|INR)?\s*([\d,]+(?:\.\d{1,2})?)$/i],
                ['award', /^(?:decretal amount|amount awarded)\s*[:\-]\s*(?:₹|Rs\.?|INR)?\s*([\d,]+(?:\.\d{1,2})?)$/i],
                ['trackingNo', /^(?:consignment no\.?|tracking id)\s*[:\-]\s*([A-Z]{2}\d{9}IN)$/i],
                ['challanGrn', /^GRN\s*[:\-]\s*([A-Z0-9]{10,25})$/i]
            ]) {
                const value = line.trim().match(re)?.[1];
                if (k === "borrowerName" && value && BAD_PARTY_ROLE.test(value))
                    continue;
                if (k === "judgeName" && value && BAD_JUDGE.test(value.trim()))
                    continue;
                if (value)
                    add(k, k.endsWith("Date") || k === "hearing" ? iso(value) : ["claimAmount", "award"].includes(k) ? value.replace(/,/g, "") : value, i);
            }
        }
    }
    const amount = (s) => s?.replace(/,/g, '');
    if (tags[0] === 'Prayer') {
        add('claimAmount', amount(flat[0].match(/sum of (?:to )?Rs\.?\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1]));
        add('claimedPrincipal', amount(flat[0].match(/principal sum of Rs\.?\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1]));
        add('claimedRate', flat[0].match(/rate of ([\d.]+)%/i)?.[1]);
    }
    for (const [i, s] of flat.entries()) {
        if (i < 15) {
            if (!fields.borrowerName) {
                const vs = cleanParty(pages[i].match(/(?:^|\n)\s*[.\s]*(?:Versus|V\/s\.?|Vs\.?)[.\s]*(?:\n\s*(?:Plaintiff|Complainant|Petitioner|Applicant)\s*)?\n+\s*(?:1\)?\s*)?(?:Mr\.?|Mrs\.?|Ms\.?|Smt\.?|Shri\.?|M\/s\.?)?\s*([A-Z\u0900-\u097F][^\n\]]{2,85})/i)?.[1]);
                if (vs && vs.length >= 3 && !BAD_PARTY_ROLE.test(vs))
                    addIfEmpty("borrowerName", vs, i);
            }
            if (!fields.courtName) {
                const ct = cleanCourt(pages[i].match(/(?:^|\n)\s*(?:IN THE |THE )([^\n]{3,95}\bCOURT\b[^\n]{0,55}(?:\n(?:FOR GREATER |AT )[^\n]{2,48})?)/i)?.[1]);
                if (ct)
                    addIfEmpty("courtName", ct, i);
            }
            if (!fields.mobile) {
                const defSec = /(?:Versus|V\/s\.?|Vs\.?)/i.test(pages[i]) ? pages[i].slice(pages[i].search(/(?:Versus|V\/s\.?|Vs\.?)/i)) : (/\bDefendant\b/i.test(pages[i]) && !/\bAdvocate\b/i.test(pages[i]) ? pages[i] : "");
                const dm = defSec.match(/(?:M(?:ob(?:ile)?\.?\s*(?:No\.?)?|-?No\.?))[:\s.-]*(?:\+91[\s-]?)?([6-9]\d{4}\s*\d{5})/i)?.[1]?.replace(/\s+/g, "");
                if (dm && dm !== fields.advocateMobile)
                    addIfEmpty("mobile", dm, i);
            }
            if (!fields.judgeName) {
                const jm = pages[i].match(/CORAM\s*:\s*(?:HIS|HER)\s+HONOUR[^\n]*\n+\s*([A-Z][^\n(]{3,55})/i)?.[1]
                    || pages[i].match(/Na[mN]e\s+o[f:]\s+(?:the\s+)?Judge(?:\s*\([^)]*\))?\s*[:\-]?\s*\n?\s*([A-Za-z.\s]{4,55}?)(?:\n|C\.R\.|\(C\.R\.|Ad-?hoc)/i)?.[1]
                    || pages[i].match(/\(([A-Z][A-Za-z.\s]{4,45})\)\s*\n\s*(?:Ad-?[Hh]oc\s+)?Judge/i)?.[1];
                const jClean = jm?.replace(/\s+/g, " ").replace(/[.,]+$/, "").trim();
                if (jClean && jClean.length >= 4 && !BAD_JUDGE.test(jClean))
                    addIfEmpty("judgeName", jClean, i);
            }
            if (!fields.caseNo) {
                const exIn = s.match(/\b(EXECUTION\s+APP\w*\.?\s*(?:NO\.?)?\s*\d{1,6}\s*(?:OF|\/)\s*\d{4}\s+IN\s+(?:SUMMARY\s+)?SUIT\s*(?:NO\.?)?\s*\d{1,6}\s*(?:OF|\/)\s*\d{4})\b/i)?.[1];
                const cn = exIn || s.match(/\b((?:SUMMARY\s+SUIT|S\.?C\.?C\.?|R\.?C\.?C\.?|R\.?C\.?S\.?|SPL\.?\s*C\.?S\.?|C\.?C\.?|CRI\.?\s*M\.?A\.?|DARKHAST|EXECUTION)\s*(?:NO\.?)?\s*[0-9]{1,6}\s*(?:OF|\/)\s*\d{4})\b/i)?.[1];
                if (cn)
                    addIfEmpty("caseNo", cn.replace(/\s+/g, " "), i);
            }
        }
        if (!fields.claimAmount && !conflicts.has("claimAmount")) {
            const cm = (["Prayer", "Plaint", "Claim statement", "Section 138 complaint", "Execution"].includes(tags[i]) ? (s.match(/Grand\s*total[^\d]{0,25}(?:Rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i)
                || s.match(/(?:principal\s*sum\s*of|sum\s*of\s*(?:to\s*)?|claim\s*amount[^\d]{0,30})(?:Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)) : null)
                || s.match(/(?:suit\s+for\s+recovery\s+o[f:]|suit\s+claim\s+o[f:])\s*(?:Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
            const n = cm?.[1] ? Number(cm[1].replace(/,/g, "")) : 0;
            if (n >= 1000)
                addIfEmpty("claimAmount", cm[1].replace(/,/g, ""), i);
            else {
                const w = wordsToRupees(s);
                if (w >= 1000)
                    addIfEmpty("claimAmount", String(w), i);
            }
        }
        if (!fields.claimedRate && ["Prayer", "Plaint", "Claim statement"].includes(tags[i])) {
            const rm = s.match(/(?:interest[\s\S]{0,45}?(?:@|at\s*(?:the\s*)?rate\s*(?:of\s*)?))(\d{1,2}(?:\.\d{1,2})?)\s*%/i);
            if (rm?.[1] && Number(rm[1]) > 0 && Number(rm[1]) <= 36)
                addIfEmpty("claimedRate", rm[1], i);
        }
        if (tags[i] === 'Court fee challan' || tags[i] === 'Plaint' || /challan|court\s*fees?(?:\s*stamps?)?/i.test(s)) {
            const cf = s.match(/Total Payment Details\s*\/?([\d,]+\.\d{2})/i)
                || s.match(/Court\s*Fees?\s*Stamps?[^\d]{0,20}(?:Rs\.?|₹)?\s*([1-9][\d,]{1,7}(?:\.\d{1,2})?)/i)
                || s.match(/paid\s*(?:Rs\.?|₹)\s*([1-9][\d,]{1,7})(?:\s*\/-)?[\s\S]{0,25}court\s*fee/i)
                || (tags[i] === 'Court fee challan' ? s.match(/\bTotal\s*(?:Rs\.?|₹)?\s*([1-9][\d,]{1,7}\.\d{2})/i) : null);
            if (cf?.[1]) {
                const fn = Number(cf[1].replace(/,/g, ""));
                if (fn >= 50 && fn <= 500000)
                    addIfEmpty("challan", cf[1].replace(/,/g, ""), i);
            }
            const grn = s.match(/\bGRN\s*[:#-]?\s*(MH[A-Z0-9]{10,24}|(?=\S*\d)[A-Z0-9]{10,25})\b/i)?.[1] || s.match(/\b(MH\d{12,20}[A-Z]?)\b/)?.[1];
            if (grn && /\d/.test(grn))
                addIfEmpty("challanGrn", grn.toUpperCase(), i);
            const cin = s.match(/Bank\s*CIN[\s\S]{0,30}?([A-Z0-9]{8,24})/i)?.[1];
            if (cin && /\d/.test(cin))
                addIfEmpty("challanCin", cin.toUpperCase(), i);
            const bank = s.match(/(?:Payment\s*Details|FOR USE IN RECEIVING BANK|Name\s+of\s+Bank(?:\s+Bank-Branch)?)[\s\S]{0,45}?([A-Z][A-Z ,]{2,32}\bBANK(?:\s+OF\s*,?\s*INDIA)?)/)?.[1];
            if (bank)
                addIfEmpty("challanBank", bank.replace(/,/g, "").replace(/\s+/g, " ").trim(), i);
            const cdt = s.match(/[lI]?Date\s*[:.-]?\s*(\d{2}\/\d{2}\/\d{4})[-\s]+\d{2}[:\s]+\d{2}/i)?.[1];
            if (cdt)
                addIfEmpty("challanDate", iso(cdt), i);
        }
        if (!fields.loanDate) {
            const pn = s.match(/promissory\s*note[^.\n]{0,55}?(?:dated|on)\s*[:.-]?\s*([0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}[,.]?\s*\d{4}|\d{1,2}[./-]\d{1,2}[./-]\d{4})/i)?.[1]
                || s.match(/\bon\s+(\d{1,2}[./-]\d{1,2}[./-]\d{4})[^.\n]{0,55}?promissory\s+note/i)?.[1];
            const dt = flexIso(pn);
            if (dt)
                addIfEmpty("loanDate", dt, i);
        }
        if (!fields.noticeDate) {
            const nd = s.match(/(?:(?:notice\s*of\s*demand|demand\s*notice|legal\s*notice)[\s\S]{0,30}?(?:dated|dt\.?))[\s:-]*([0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}[,.]?\s*\d{4}|\d{1,2}[./-]\d{1,2}[./-]\d{4})/i)?.[1]
                || s.match(/\bon\s+(\d{1,2}[./-]\d{1,2}[./-]\d{4})[\s\S]{0,45}?(?:demand\s+|legal\s+)?notice/i)?.[1]
                || (tags[i] === "Demand notice" ? (s.match(/\b[lI]?Date\s*[:.-]\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i)?.[1] || s.match(/(\d{1,2}[./-]\d{1,2}[./-]\d{4})\s*[lI]?Date\s*:/i)?.[1]) : undefined);
            const dt = flexIso(nd);
            if (dt)
                addIfEmpty("noticeDate", dt, i);
        }
        if (!fields.service) {
            const sv = s.match(/summons\s+was\s+served\s+(?:upon|on)\s+(?:the\s+)?defendant\s+on\s+(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i)?.[1];
            if (sv)
                addIfEmpty("service", flexIso(sv), i);
        }
        if (!fields.licenseNo) {
            const lic = s.match(/licen[cs]e\s*no\.?\s*[:#-]?\s*([A-Z]{2,10}(?:\s*\d+\/[A-Z0-9-]+\/\d{4}\/\d{2,6}|[-\/]\d{2,8}))/i)?.[1];
            if (lic)
                addIfEmpty("licenseNo", lic.replace(/\s+/g, " ").toUpperCase(), i);
        }
        if (!fields.chequeBounceDate) {
            const cb = s.match(/(?:return\s*memo|dishonour(?:ed)?|bounce(?:d)?)[\s\S]{0,35}?(?:dated|dt\.?|on)\s*[:.-]?\s*([0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}[,.]?\s*\d{4}|\d{1,2}[./-]\d{1,2}[./-]\d{4})/i)?.[1];
            const dt = flexIso(cb);
            if (dt)
                addIfEmpty("chequeBounceDate", dt, i);
        }
        if (!fields.trackingNo) {
            const tr = s.match(/\b([A-Z]{2}\d{9}IN)\b/)?.[1];
            if (tr)
                addIfEmpty("trackingNo", tr, i);
        }
        if (!fields.advocateName) {
            const am = pages[i].match(/(?:do\s*hereby\s*appoint\s*(?:Mr\.?|Adv\.?)\s*([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){1,2})|Advocates?\s*registered\s*address\s*\n+\s*(?:Mr\.?|Adv\.?)\s*([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){1,2})|(?:^|\n)\s*(?:Mr\.?|Mrs\.?|Ms\.?|Adv\.?)\s+([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){1,2})(?:,\s*|\s*\n+\s*)Advocate\s+for\s+(?:the\s+)?plaintif|Ld\.?\s*Adv\.?\s+([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){1,2})\s+for\s+(?:the\s+)?plaintif)/i);
            const av = am?.[1] || am?.[2] || am?.[3] || am?.[4];
            if (av)
                addIfEmpty("advocateName", av.replace(/\s+Advocate$/i, "").replace(/\s+/g, " ").trim(), i);
        }
        if (!fields.advocateMobile) {
            const mob = s.match(/Advocate[\s\S]{0,180}?Mob(?:ile)?\.?\s*(?:No\.?)?[:\s.-]*(?:\+91[\s-]?)?([6-9]\d{4}\s*\d{5})/i)?.[1];
            if (mob)
                addIfEmpty("advocateMobile", mob.replace(/\s+/g, ""), i);
        }
        if (!fields.advocateBarReg || fields.advocateBarReg.startsWith("MAN/")) {
            const bar = s.match(/Reg\.?\s*No\.?\s*[:#-]?\s*([A-Z]{2,5}\/\d{2,6}\/\d{4})/i)?.[1]?.toUpperCase();
            if (bar && (!fields.advocateBarReg || bar.startsWith("MAH/"))) {
                fields.advocateBarReg = bar;
                source.advocateBarReg = i + 1;
            }
        }
        if (!fields.advocateEmail && ["Vakalatnama", "Address memo", "Demand notice"].includes(tags[i])) {
            const em = s.match(/([a-zA-Z][a-zA-Z0-9._%+-]{3,}@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/)?.[1];
            if (em)
                addIfEmpty("advocateEmail", em.toLowerCase(), i);
        }
        if (!fields.defendantResidenceAddr && (tags[i] === "Plaint" || /his\s+residence/i.test(s))) {
            const defPart = /\bVersus\b/i.test(s) ? s.slice(s.search(/\bVersus\b/i)) : (/\bplaintiff\b/i.test(s) && !/\bdefendant\b/i.test(s) ? "" : s);
            const ra = defPart.match(/(?:his\s+)?residence\s*add(?:ress)?\s*:?\s*at\s+((?:[^.\n]|\.(?=\s*\d)){10,130})/i)?.[1];
            if (ra)
                addIfEmpty("defendantResidenceAddr", ra.replace(/\s+/g, " ").trim().slice(0, 140), i);
        }
        if (!fields.defendantOfficeAddr) {
            const oa = s.match(/of[frt][il]ce\s*address\s*at\s+([^.]{10,130})/i)?.[1];
            if (oa && !looksGarbage(oa)) {
                addIfEmpty("defendantOfficeAddr", oa.slice(0, 140), i);
                addIfEmpty("garnisheeEmployer", oa.slice(0, 90), i);
            }
        }
        if (!fields.defendantEmpId) {
            const eid = s.match(/(?:Emp(?:loyee)?\s*Id|E\.?C\.?\s*No\.?|[!I]d\.?\s*No\.?|Employee\s*Name\s*:?\s*\()\s*[:#-]?\s*([A-Z]{2,8}\d[A-Z0-9]{2,12})\b/i)?.[1];
            if (eid)
                addIfEmpty("defendantEmpId", eid.toUpperCase(), i);
        }
        if (!fields.constitutedAttorney) {
            const ca = s.match(/constituted\s*attorney\s+(?:Mr\.?|Mrs\.?|Ms\.?|Shri\.?)?\s*([A-Z][A-Za-z. ]{4,42}?)(?:\s+of\s+Mumbai|\s+Plaintiff|\s+Versus)/i)?.[1];
            if (ca)
                addIfEmpty("constitutedAttorney", ca, i);
        }
        if (tags[i] === "Salary slip" && !fields.garnisheeNetSalary) {
            const ns = s.match(/(?:net\s*(?:pay|salary|payable)|take\s*home)[^\d]{0,20}(?:rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1];
            if (ns) {
                const nv = Number(ns.replace(/,/g, ""));
                if (nv > 0)
                    addIfEmpty("garnisheeNetSalary", ns.replace(/,/g, ""), i);
            }
        }
        const ordMatch = /(?:\bO\s*R\s*D\s*E\s*R\b)/.exec(s);
        if (ordMatch && (['Judgment', 'Order', 'Decree'].includes(tags[i]) || /pass(?:ing)?\s+(?:the\s+)?following\s+order|:\s*O\s*R\s*D\s*E\s*R\s*:|\bORDER\b\s*1[.)]/i.test(s)) && /(?:shall|do)\s+pay/i.test(s.slice(ordMatch.index))) {
            const order = s.slice(ordMatch.index);
            const aw = order.match(/(?:shall\s+pay(?:\s+to\s+the\s+plaintif+s?)?(?:\s+(?:the\s+|an\s+)?amount\s+o[f:])?|do\s+pay\s+(?:on\s+|an\s+|the\s+)?amount\s+o[f:])\s*(?:Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1];
            if (aw)
                addIfEmpty('award', amount(aw), i);
            const dp = order.match(/principal\s+(?:balance\s+)?amount\s+o[f:]\s*(?:Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1] || aw;
            if (dp)
                addIfEmpty('decreePrincipal', amount(dp), i);
            const rate = order.match(/interest\s+at\s+(?:the\s+)?rate\s+o[f:]\s*(\d+(?:\.\d+)?)%\s*(?:p\.?a\.?|per\s+annu[mN])/i);
            if (rate?.[1])
                addIfEmpty('courtInterestPct', rate[1], i);
            const startDt = order.match(/from\s+(?:the\s+date\s+o[f:]\s+(?:f?i?ling\s+o[f:]\s+)?(?:the\s+)?suit\s+i\.?e\.?\s*)?(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i)?.[1];
            if (startDt)
                addIfEmpty('courtInterestStartDate', flexIso(startDt), i);
            else if (/(?:from|:roN)\s+the\s+date\s+o[f:]\s+(?:f?i?ling\s+o[f:]\s+)?(?:the\s+)?suit/i.test(order) && fields.filingDate)
                addIfEmpty('courtInterestStartDate', fields.filingDate, i);
        }
        if (['Attachment', 'Garnishee order', 'Execution', 'Decree'].includes(tags[i])) {
            if (!fields.award) {
                const aw = s.match(/(?:amount\s+of\s+decree[\s\S]{0,40}?|to\s+the\s+extent[\s\S]{0,25}?)(?:Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1];
                if (aw && Number(aw.replace(/,/g, "")) >= 1000)
                    addIfEmpty("award", amount(aw), i);
            }
            if (!fields.decreePrincipal) {
                const dp = s.match(/(?:upon\s+the\s+sum\s+of|principal\s+sum\s+of|the\s+sum\s+of)[\s\S]{0,35}?(?:Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1];
                if (dp && Number(dp.replace(/,/g, "")) >= 1000)
                    addIfEmpty("decreePrincipal", amount(dp), i);
            }
            if (!fields.courtInterestPct) {
                const ci = s.match(/(?:simple\s+int\.?|interest)[\s\S]{0,45}?(?:@|at\s+the\s+rate\s+of)\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/i)?.[1];
                if (ci && Number(ci) > 0 && Number(ci) <= 36)
                    addIfEmpty("courtInterestPct", ci, i);
            }
            if (!fields.courtInterestStartDate) {
                const cs = s.match(/from\s+the\s+date[\s\S]{0,65}?i\.?e\.?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i)?.[1];
                if (cs)
                    addIfEmpty("courtInterestStartDate", flexIso(cs), i);
            }
            if (!fields.decreeDate) {
                const dd = s.match(/decree\s+(?:dated|passed[\s\S]{0,30}?on)\s+([0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}[,.]?\s*\d{4}|\d{1,2}[./-]\d{1,2}[./-]\d{4})/i)?.[1];
                if (dd)
                    addIfEmpty("decreeDate", flexIso(dd), i);
            }
        }
    }
    if (!fields.courtName && fields.cnr) {
        const decoded = CNR_COURT_PREFIX[fields.cnr.slice(0, 4)];
        if (decoded)
            addIfEmpty("courtName", decoded, source.cnr ? source.cnr - 1 : 0);
    }
    const pageTexts = flat.map(t => t.slice(0, 320));
    return { ...describePages(tags, pages, fields), fields, source, tags, inferred, cnrs, events, pageTexts, conflicts: [...conflicts] };
}
const coreCaseNos = (x) => {
    const out = new Set();
    for (const m of String(x || "").matchAll(/(\d{1,6})\s*(?:of|\/)\s*(\d{2,4})/gi)) {
        out.add(m[1] + "/" + (m[2].length === 2 ? "20" + m[2] : m[2]));
    }
    return [...out];
};
const nameTokens = (x) => String(x || "").normalize("NFKC").toLowerCase().replace(/^(?:mr|mrs|ms|shri|smt|dr)\.?\s+/, "").replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(t => t.length >= 2);
const editDist = (a, b) => {
    if (Math.abs(a.length - b.length) > 2)
        return 3;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++)
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = cur;
    }
    return prev[b.length];
};
const tokNear = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && editDist(a, b) <= 2);
const samePerson = (a, b) => {
    const ka = nameKey(fixOcrName(a || "")), kb = nameKey(fixOcrName(b || ""));
    if (!ka || !kb)
        return false;
    if (ka === kb)
        return true;
    if (ka.length >= 10 && kb.length >= 10 && editDist(ka, kb) <= 2)
        return true;
    const ta = nameTokens(fixOcrName(a || "")), tb = nameTokens(fixOcrName(b || ""));
    return ta.length >= 2 && tb.length >= 2 && tokNear(ta[0], tb[0]) && tokNear(ta[ta.length - 1], tb[tb.length - 1]);
};
export function matchCases(cases, { fields, cnrs }) {
    if (cnrs.length > 1)
        return { blocked: true, candidates: [] };
    const exact = fields.cnr ? cases.filter(c => cnrKey(c.cnr) === fields.cnr) : [];
    if (exact.length)
        return { blocked: exact.length > 1, candidates: exact, exact: exact.length === 1 };
    const fNos = coreCaseNos(fields.caseNo);
    const candidates = cases.filter(c => {
        if (!compatible(c, fields))
            return false;
        if (samePerson(c.borrowerName, fields.borrowerName))
            return true;
        const cNos = coreCaseNos(c.caseNo);
        return fNos.length > 0 && cNos.length > 0 && fNos.some(n => cNos.includes(n));
    });
    const same = candidates.filter(c => {
        const cNos = coreCaseNos(c.caseNo);
        return fNos.length > 0 && cNos.length > 0 && fNos.some(n => cNos.includes(n));
    });
    const [one] = candidates;
    const suggested = same.length === 1 ? same[0] : candidates.length === 1 && (!fields.caseNo || !one.caseNo) && one.caseType !== "execution" ? one : undefined;
    return { candidates, suggested };
}
export function compatible(c, f) { return !c.cnr || !f.cnr || cnrKey(c.cnr) === cnrKey(f.cnr); }
export const hash = async (data) => { const wc = await getWebCrypto(); return Array.from(new Uint8Array(await wc.subtle.digest('SHA-256', data)), x => x.toString(16).padStart(2, '0')).join(''); };
export async function storeFile(file, write, staged) {
    const chunk = 450000;
    for (let offset = 0; offset < file.size; offset += chunk) {
        const wc = await getWebCrypto();
        const id = wc.randomUUID(), bytes = new Uint8Array(await file.slice(offset, offset + chunk).arrayBuffer());
        let s = '';
        for (let i = 0; i < bytes.length; i += 8192)
            s += String.fromCharCode(...bytes.subarray(i, i + 8192));
        staged.push(id);
        if (!await write(id, 'data:application/octet-stream;base64,' + btoa(s)))
            throw Error('Upload failed');
    }
}
export async function restoreFile(record, read) {
    const chunks = [];
    for (let i = 0; i < record.pageSubDocIds.length; i += 4) {
        const parts = await Promise.all(record.pageSubDocIds.slice(i, i + 4).map(id => read(id)));
        for (const url of parts) {
            if (!url.startsWith('data:application/octet-stream;base64,'))
                throw Error('Invalid chunk');
            chunks.push(Uint8Array.from(atob(url.split(',')[1]), ch => ch.charCodeAt(0)));
        }
    }
    const mime = record.mime;
    const blob = new Blob(chunks, { type: mime === "image/png" || mime === "image/jpeg" || mime === "image/webp" ? mime : "application/pdf" });
    if (await hash(await blob.arrayBuffer()) !== record.sha256)
        throw Error('PDF checksum mismatch');
    return blob;
}
function validateReviewedFields(c, fields) {
    if (!compatible(c, fields))
        throw Error('CNR conflict');
    if (fields.cnr && !/^[A-Z0-9]{16}$/.test(fields.cnr))
        throw Error("Invalid CNR");
    for (const [k, v] of Object.entries(fields)) {
        if ((k.endsWith("Date") || ["registered", "decided", "issued", "service", "hearing", "replyBy"].includes(k)) &&
            (!/^\d{4}-\d\d-\d\d$/.test(v) || iso(v.split("-").reverse().join("/")) !== v))
            throw Error("Check date " + k);
        if (["claimAmount", "claimedPrincipal", "award", "decreePrincipal", "challan", "courtInterestPct", "claimedRate", "garnisheeNetSalary"].includes(k) && !/^\d{1,12}(?:\.\d{1,2})?$/.test(v))
            throw Error("Review " + k);
    }
}
function applyFields(next, fields, borrowers, sha, overwrite = false) {
    const canSet = (cur) => overwrite || !cur || cur === "TBD" || cur === "-";
    for (const key of ['cnr', 'caseNo', 'mobile', 'filingDate', 'claimAmount', 'decreePrincipal', 'courtInterestPct', 'courtInterestStartDate', 'courtName', 'judgeName', 'advocateName', 'advocateMobile', 'oppositeAdvocate', 'decreeDate', 'noticeDate', 'challanGrn', 'loanDate', 'chequeBounceDate', 'garnisheeEmployer']) {
        if (!fields[key] || !canSet(next[key]))
            continue;
        let value = fields[key];
        if (['claimAmount', 'decreePrincipal', 'courtInterestPct'].includes(key)) {
            if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(value))
                throw Error('Review ' + key);
            value = paiseToRupees(toPaise(value));
            if (key === 'courtInterestPct' && value > 100)
                throw Error('Review interest');
        }
        Object.assign(next, { [key]: value });
    }
    const fbClaim = fields.award || fields.decreePrincipal || fields.claimedPrincipal;
    if (!fields.claimAmount && fbClaim && canSet(next.claimAmount) && /^\d{1,12}(?:\.\d{1,2})?$/.test(fbClaim))
        next.claimAmount = paiseToRupees(toPaise(fbClaim));
    if (!fields.decreePrincipal && fields.award && canSet(next.decreePrincipal) && /^\d{1,12}(?:\.\d{1,2})?$/.test(fields.award))
        next.decreePrincipal = paiseToRupees(toPaise(fields.award));
    if (!fields.decreeDate && fields.decided && canSet(next.decreeDate))
        next.decreeDate = fields.decided;
    if ((fields.decreeDate || fields.decided) && next.caseType !== "execution" && next.status === "active") {
        next.status = "closed";
        if (!next.stage || next.stage === "केस दाखल")
            next.stage = "निकाली / डिक्री";
    }
    if (fields.borrowerName && !BAD_PARTY_ROLE.test(fields.borrowerName) && overwrite && (!next.borrowerName || next.borrowerName.length < 3 || next.borrowerName !== fields.borrowerName))
        next.borrowerName = fields.borrowerName;
    if (fields.challan && canSet(next.courtFeePaid)) {
        const fee = paiseToRupees(toPaise(fields.challan));
        if (fee > 0) {
            next.courtFeePaid = fee;
            if (sha) {
                const ph = sha + ":court_fee", entries = [...(next.ledgerEntries || [])], ei = entries.findIndex(e => e.proofHash === ph);
                const ent = { id: "cf_" + sha.slice(0, 8), date: fields.challanDate || fields.filingDate || getIstTodayIso(0), kind: "expense", category: "Court Fee", amount: fee, receiptRef: fields.challanGrn || "", proofHash: ph, note: "कोर्ट फी चलन" + (fields.challanGrn ? " GRN " + fields.challanGrn : "") };
                if (ei >= 0) {
                    if (overwrite)
                        entries[ei] = ent;
                }
                else
                    entries.push(ent);
                next.ledgerEntries = entries;
                next.expensesTotal = paiseToRupees(entries.filter(e => e.kind === "expense").reduce((t, e) => t + toPaise(e.amount || 0), 0n));
            }
        }
    }
    if (fields.garnisheeNetSalary && canSet(next.garnisheeNetSalary)) {
        const sal = paiseToRupees(toPaise(fields.garnisheeNetSalary));
        if (sal > 0)
            next.garnisheeNetSalary = sal;
    }
    if (fields.trackingNo && canSet(next.noticeRpadNo))
        next.noticeRpadNo = fields.trackingNo;
    if (fields.serviceResult && canSet(next.summonsStatus))
        next.summonsStatus = fields.serviceResult;
    const meta = { ...(next.legalMeta || {}) };
    let mc = false;
    const setM = (mk, v) => { if (v !== undefined && v !== "" && canSet(meta[mk])) {
        meta[mk] = v;
        mc = true;
    } };
    for (const [mk, fk] of [['plaintiffName', 'plaintiff'], ['constitutedAttorney', 'constitutedAttorney'], ['defendantResidenceAddr', 'defendantResidenceAddr'], ['defendantOfficeAddr', 'defendantOfficeAddr'], ['defendantEmpId', 'defendantEmpId'], ['licenseNo', 'licenseNo'], ['advocateBarReg', 'advocateBarReg'], ['advocateEmail', 'advocateEmail'], ['challanCin', 'challanCin'], ['challanBank', 'challanBank'], ['challanDate', 'challanDate'], ['noticeRpadOffice', 'trackingNo']])
        setM(mk, fields[fk]);
    if (fields.claimedRate) {
        const cr = Number(fields.claimedRate);
        if (Number.isFinite(cr) && cr > 0 && cr <= 36)
            setM("claimedInterestPct", cr);
    }
    if (mc)
        next.legalMeta = meta;
    if (fields.hearing && next.status === "active" && canSet(next.nextHearingDate))
        next.nextHearingDate = fields.hearing;
    const hrs = [...(next.hearings || [])];
    for (const [fk, stg, nt] of [['loanDate', 'कर्ज / वचनचिठ्ठी', 'PDF मधून नोंदवलेली कर्ज तारीख'], ['noticeDate', 'डिमांड नोटीस', 'PDF नोटीस तारीख'], ['chequeBounceDate', 'चेक बाऊन्स', 'PDF चेक परतावा तारीख'], ['filingDate', 'दावा दाखल', 'PDF दाखल तारीख'], ['registered', 'नोंदणी', 'PDF नोंदणी तारीख'], ['issued', 'समन्स जारी', 'PDF समन्स जारी'], ['service', 'बजावणी', 'PDF बजावणी तारीख'], ['returnDate', 'समन्स परत तारीख', 'PDF परत तारीख'], ['replyBy', 'जबाब मुदत', 'PDF जबाब तारीख'], ['hearing', 'पुढील सुनावणी', 'PDF सुनावणी तारीख'], ['decided', 'निकाल', 'PDF निकाल तारीख'], ['decreeDate', 'हुकूमनामा', 'PDF हुकूमनामा तारीख']]) {
        const dt = fields[fk];
        if (dt && !hrs.some(h => h.date === dt && h.stage === stg))
            hrs.push({ date: dt, stage: stg, orderNote: nt });
    }
    if (hrs.length !== (next.hearings?.length || 0))
        next.hearings = hrs.sort((a, b) => a.date.localeCompare(b.date));
    if ((!next.borrowerId || overwrite) && borrowers?.length && next.borrowerName) {
        const nk = nameKey(next.borrowerName), hits = borrowers.filter(b => nameKey(b.name) === nk);
        if (hits.length === 1) {
            next.borrowerId = hits[0].id;
            if (canSet(next.mobile) && hits[0].mobile)
                next.mobile = hits[0].mobile;
        }
    }
    return next;
}
export function reviewedCase(c, fields, record, apply, borrowers, overwrite = false) {
    if (apply && record.verified !== true)
        throw Error("Confirm extracted fields before applying");
    validateReviewedFields(c, fields);
    if (c.caseFiles?.some(x => x.sha256 === record.sha256))
        throw Error('Already filed');
    const next = { ...c, caseFiles: [...(c.caseFiles || []), record] };
    return apply ? applyFields(next, fields, borrowers, record.sha256, overwrite) : next;
}
export function refillFromExistingFile(c, fields, record, apply, borrowers, overwrite = false) {
    if (apply && record.verified !== true)
        throw Error("Confirm extracted fields before applying");
    validateReviewedFields(c, fields);
    const files = [...(c.caseFiles || [])];
    const idx = files.findIndex(x => x.sha256 === record.sha256);
    if (idx < 0)
        throw Error('Original file not found');
    const prev = files[idx];
    files[idx] = { ...prev, ...record, pageSubDocIds: prev.pageSubDocIds, uploadedAt: prev.uploadedAt };
    const next = { ...c, caseFiles: files };
    return apply ? applyFields(next, fields, borrowers, record.sha256, overwrite) : next;
}
export function readIndex(doc, sha256, count) {
    if (doc?.version !== 1 || doc.sha256 !== sha256 || !Array.isArray(doc.groups) || doc.groups.length > count)
        throw Error('Index does not match this PDF');
    const tags = [];
    for (const { from, to, slot } of doc.groups) {
        if (from !== tags.length + 1 || !Number.isInteger(to) || to < from || to > count || !slots.includes(slot))
            throw Error('Invalid page index');
        while (tags.length < to)
            tags.push(slot);
    }
    if (tags.length !== count)
        throw Error('Incomplete index');
    return tags;
}
