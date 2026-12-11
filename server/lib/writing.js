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
];

export const STYLE_RULES = `Write like one busy professional emailing another. Rules:
- Plain text only. No emojis, no markdown, no bullet points, no bold.
- 60 to 110 words in the body. Short sentences. Everyday words.
- Open with one specific detail about the reader or their company taken from the research notes. Never invent facts that are not in the notes.
- One clear reason this is relevant to them, then one small, low-pressure ask (a short call or a yes/no reply).
- No greetings like "I hope this finds you well". No flattery. No hype words such as leverage, seamless, robust, cutting-edge, revolutionize, unlock, elevate, synergy.
- Do not use dashes as punctuation and do not use exclamation marks.
- Subject line: 2 to 6 words, lowercase except names, no clickbait, no punctuation at the end.
- Sign off with the sender's first name only. Do not add a signature block or an unsubscribe line; the system adds that.`;

// Finds phrases that make a message sound machine written, so they can be rewritten.
export function findStyleProblems(text) {
  const lower = String(text || '').toLowerCase();
  const problems = BANNED_PHRASES.filter((p) => lower.includes(p));
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(text)) problems.push('emoji');
  if (/!/.test(text)) problems.push('exclamation mark');
  if (/\s[—–]\s|\s--\s/.test(text)) problems.push('dash used as punctuation');
  return problems;
}

export function optOutLine() {
  return 'If this is not relevant to you, reply "no thanks" and I will not email you again.';
}

export function wordCount(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}
