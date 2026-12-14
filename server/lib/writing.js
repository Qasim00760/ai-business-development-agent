// Shared writing rules for every message the agents write in the owner's name.
export const BANNED_PHRASES = [
  'i hope this email finds you well',
  'i hope this finds you well',
  'i hope you are doing well',
  'just wanted to',
  'just following up',
  'touch base',
  'circle back',
  'reach out',
  'leverage',
  'seamless',
  'seamlessly',
  'robust',
  'cutting-edge',
  'cutting edge',
  'revolutionize',
  'game-changer',
  'game changer',
  'synergy',
  'unlock',
  'elevate',
  'delve',
  'in today\'s fast-paced',
  'at your earliest convenience',
  'i came across your profile',
  'let me know',
  'higher value',
  'game plan',
];

export const STYLE_RULES = `Write like one busy professional emailing another. Rules:
- Plain text only. No emojis, no markdown, no bullet points, no bold.
- 60 to 110 words in the body. Short sentences. Everyday words.
- Open with one specific detail about the reader or their company taken from the research notes. Pick a detail that relates to the reader's role and to what we offer (their products, stores, customers, online sales, hiring). Skip news about other parts of a larger group, such as energy or textile mills for a clothing brand. Never invent facts that are not in the notes.
- One clear reason this is relevant to them, then one small, low-pressure ask (a short call or a yes/no reply).
- No greetings like "I hope this finds you well". No flattery. No hype words such as leverage, seamless, robust, cutting-edge, revolutionize, unlock, elevate, synergy.
- Do not use dashes as punctuation, do not join words with hyphens (write "pre IPO" as "before the IPO"), and do not use exclamation marks.
- Do not guess what the reader needs or feels ("you will likely need", "I know how busy"). Say what you do and why it could fit them.
- Do not mention money matters about the company such as funding amounts, IPOs or share prices, even if they are in the notes.
- Subject line: 2 to 6 words, lowercase except company names, people's names and acronyms such as AI or UK, which keep their normal spelling. No clickbait, no punctuation at the end.
- End with one ask only. Do not add your own line about not being interested; the system adds an opt out line.
- Sign off with the sender's first name only. Do not add a signature block or an unsubscribe line; the system adds that.`;

// Company money matters the emails must not bring up.
export const MONEY_TALK = /\b(ipo|initial public offering|funding round|raised \$|series [a-d]\b|valuation|stock exchange|share price|listing on|go(?:ing)? public)\b/i;

// Finds phrases that make a message sound machine written, so they can be rewritten.
export function findStyleProblems(text) {
  const lower = String(text || '').toLowerCase();
  const problems = BANNED_PHRASES.filter((p) => lower.includes(p));
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(text)) problems.push('emoji');
  if (/!/.test(text)) problems.push('exclamation mark');
  if (/\s[—–]\s|\s--\s/.test(text)) problems.push('dash used as punctuation');
  if (/[A-Za-z0-9][\u2010\u2011-][A-Za-z0-9]/.test(text)) problems.push('hyphenated word');
  if (MONEY_TALK.test(text)) problems.push('mentions company money matters (IPO, funding, shares)');
  return problems;
}

const ACRONYMS = ['AI', 'UK', 'USA', 'UAE', 'KSA', 'CRM', 'SEO', 'ERP', 'API', 'B2B', 'B2C'];

// Keeps the subject in lowercase style but restores the spelling of names and acronyms,
// and starts it with a capital letter ("ai tools for khaadi" -> "AI tools for Khaadi").
export function fixSubjectCase(subject, names = []) {
  let text = String(subject || '').trim();
  if (!text) return text;
  const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const proper = [...names.filter(Boolean).map((n) => String(n).trim()).filter((n) => n.length > 1), ...ACRONYMS]
    .sort((a, b) => b.length - a.length);
  for (const word of proper) {
    text = text.replace(new RegExp(`(^|[^A-Za-z0-9])${escape(word)}(?=$|[^A-Za-z0-9])`, 'gi'), (m, pre) => `${pre}${word}`);
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Turns any hyphen joined words left after the rewrite into two words ("15-minute" -> "15 minute").
// Lines with a web address or email are left alone.
export function removeHyphens(text) {
  return String(text || '')
    .split('\n')
    .map((line) => (/https?:\/\/|@/.test(line) ? line : line
      .replace(/\b([Ee])[\u2010\u2011-](commerce|mail)\b/g, '$1$2')
      .replace(/([A-Za-z0-9])[\u2010\u2011-]([A-Za-z0-9])/g, '$1 $2')))
    .join('\n');
}

// Makes sure the email ends with the sender's first name.
export function ensureSignOff(body, senderName) {
  const first = String(senderName || '').trim().split(/\s+/)[0];
  const text = String(body || '').trim();
  if (!first) return text;
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const last = (lines[lines.length - 1] || '').replace(/[.,]$/, '');
  if (last.toLowerCase() === first.toLowerCase() || last.toLowerCase().endsWith(` ${first.toLowerCase()}`)) return text;
  return `${text}\n\n${first}`;
}

export function optOutLine() {
  return 'If this is not relevant to you, reply "no thanks" and I will not email you again.';
}

export function wordCount(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}
