// Reads new replies from the outreach Gmail inbox over IMAP.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import config from './config.js';
import { getState, setState } from './db.js';
import { friendlyMailError } from './mailer.js';

let testInbox = null;
export function setTestInbox(fn) {
  testInbox = fn;
}

function imapClient() {
  return new ImapFlow({
    host: config.mail.imapHost,
    port: config.mail.imapPort,
    secure: true,
    auth: { user: config.mail.user, pass: config.mail.appPassword },
    logger: false,
  });
}

/** Checks the Gmail login for reading replies. */
export async function verifyReading() {
  if (!config.mail.user || !config.mail.appPassword) return { ok: false, error: 'Add GMAIL_ADDRESS and GMAIL_APP_PASSWORD first.' };
  const client = imapClient();
  try {
    await client.connect();
    await client.logout();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: friendlyMailError(err).message };
  }
}

/**
 * Returns messages that arrived since the last check.
 * Each item: { messageId, inReplyTo, references[], from, fromName, subject, text, date, autoSubmitted }
 */
export async function fetchNewMail({ max = 50 } = {}) {
  if (testInbox) return testInbox();
  if (!config.mail.user || !config.mail.appPassword) return [];

  const client = imapClient();
  const state = (await getState('imap_cursor')) || {};
  const results = [];
  try {
    await client.connect();
  } catch (err) {
    throw friendlyMailError(err);
  }
  const lock = await client.getMailboxLock('INBOX');
  try {
    const mailbox = client.mailbox;
    const sameBox = state.uidValidity && String(state.uidValidity) === String(mailbox.uidValidity);
    let range;
    if (sameBox && state.lastUid) {
      range = `${state.lastUid + 1}:*`;
    } else {
      // First run: only look at the last three days so old mail is not treated as replies.
      const since = new Date(Date.now() - 3 * 24 * 3600 * 1000);
      const uids = await client.search({ since }, { uid: true });
      range = uids.length ? uids.join(',') : null;
    }
    let lastUid = state.lastUid || 0;
    if (range) {
      for await (const msg of client.fetch(range, { uid: true, source: true }, { uid: true })) {
        if (msg.uid <= (sameBox ? state.lastUid || 0 : 0)) continue;
        lastUid = Math.max(lastUid, msg.uid);
        const parsed = await simpleParser(msg.source);
        const from = parsed.from?.value?.[0] || {};
        results.push({
          messageId: parsed.messageId || '',
          inReplyTo: parsed.inReplyTo || '',
          references: [].concat(parsed.references || []),
          from: (from.address || '').toLowerCase(),
          fromName: from.name || '',
          subject: parsed.subject || '',
          text: stripQuoted(parsed.text || ''),
          date: (parsed.date || new Date()).toISOString(),
          autoSubmitted: isAutomatic(parsed.headers),
        });
        if (results.length >= max) break;
      }
    }
    if (!sameBox && !lastUid) {
      const status = await client.status('INBOX', { uidNext: true });
      lastUid = (status.uidNext || 1) - 1;
    }
    await setState('imap_cursor', { uidValidity: String(mailbox.uidValidity), lastUid });
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }
  return results;
}

function isAutomatic(headers) {
  const auto = String(headers.get('auto-submitted') || '').toLowerCase();
  const precedence = String(headers.get('precedence') || '').toLowerCase();
  return (auto && auto !== 'no') || ['auto_reply', 'bulk', 'junk'].includes(precedence) || headers.has('x-autoreply') || headers.has('x-autorespond');
}

// Keeps only the new part of a reply, dropping the quoted earlier email.
export function stripQuoted(text) {
  const lines = String(text).split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Gmail often wraps the "On <date>, <name> <email> wrote:" line over two or three lines.
    const joined = lines.slice(i, i + 3).map((l) => l.trim()).join(' ');
    if (/^On .{5,250}? wrote:/.test(joined) && /^On\s/.test(line.trim())) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(line.trim())) break;
    if (/^From: .+/.test(line.trim()) && out.length) break;
    if (line.trim().startsWith('>')) continue;
    out.push(line);
  }
  return out.join('\n').trim().slice(0, 4000);
}
