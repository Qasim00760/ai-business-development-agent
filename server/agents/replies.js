// Reply agent: reads new email, matches it to a lead and decides what kind of reply it is.
import db from '../lib/db.js';
import { askJson } from '../lib/llm.js';
import { writeReplyBody } from '../lib/replyWriter.js';
import { fetchNewMail } from '../lib/mailbox.js';
import { logEvent } from '../lib/log.js';
import { removeHyphens, ensureSignOff } from '../lib/writing.js';
import { handleQualificationReply, sendQualifyingQuestions } from './qualification.js';
import { handleSchedulingReply } from './scheduling.js';

export const REPLY_TYPES = ['interested', 'not_interested', 'question', 'out_of_office', 'auto_reply', 'unsubscribe', 'other'];

const SYSTEM = `You sort replies to a sales email. Read the reply and return JSON:
{"type": one of ${REPLY_TYPES.map((t) => `"${t}"`).join(', ')}, "note": one short sentence for the sales team, "question": the question they asked or ""}
Meanings:
- interested: they want to talk, learn more, see pricing, or say yes in any form.
- not_interested: a clear no, not now, wrong person without a referral, or already have a solution.
- question: they ask something that needs an answer before they decide, without saying yes or no.
- out_of_office: an automatic away or vacation message.
- auto_reply: any other automatic message such as a ticket receipt or delivery notice.
- unsubscribe: they ask to be removed or to stop emailing.
- other: anything else, such as a referral to another person.`;

export async function classifyReply(text, { subject = '', automatic = false } = {}) {
  if (automatic) {
    const ooo = /out of (the )?office|on (annual |sick )?leave|vacation|away until|returning on/i.test(`${subject} ${text}`);
    return { type: ooo ? 'out_of_office' : 'auto_reply', note: 'Automatic message, not counted as a reply.', question: '' };
  }
  if (/\b(unsubscribe|remove me|stop emailing|take me off)\b/i.test(text) || /^\s*no thanks\.?\s*$/i.test(text)) {
    return { type: /no thanks/i.test(text) ? 'not_interested' : 'unsubscribe', note: 'Asked not to be contacted again.', question: '' };
  }
  const { data } = await askJson({ system: SYSTEM, user: `Subject: ${subject}\n\nReply:\n${text.slice(0, 3000)}`, temperature: 0 });
  const type = REPLY_TYPES.includes(data.type) ? data.type : 'other';
  return { type, note: String(data.note || ''), question: String(data.question || '') };
}

async function matchLead(mail) {
  const ids = [mail.inReplyTo, ...(mail.references || [])].filter(Boolean);
  for (const id of ids.reverse()) {
    const [msg] = await db.messages.find({ message_id: id });
    if (msg) return db.leads.get(msg.lead_id);
  }
  if (mail.from) {
    const candidates = await db.leads.find({ email: mail.from }, { order: 'updated_at', ascending: false, limit: 1 });
    if (candidates[0]) return candidates[0];
  }
  return null;
}

const ACTIVE_FOR_CLASSIFY = ['queued', 'contacted', 'followup_scheduled', 'followed_up', 'no_reply', 'question', 'interested'];

/** Handles one incoming email. Exported so it can be tested without a mailbox. */
export async function handleIncoming(mail) {
  if (mail.messageId) {
    const [dup] = await db.messages.find({ message_id: mail.messageId });
    if (dup) return { skipped: 'duplicate' };
  }
  const lead = await matchLead(mail);
  if (!lead) return { skipped: 'no matching lead' };

  const [inbound] = await db.messages.insert({
    campaign_id: lead.campaign_id,
    lead_id: lead.id,
    direction: 'in',
    kind: 'reply',
    status: 'received',
    subject: mail.subject,
    body: mail.text,
    message_id: mail.messageId || null,
    in_reply_to: mail.inReplyTo || null,
  });

  if (lead.status === 'qualifying' && !mail.autoSubmitted) {
    await db.messages.update(inbound.id, { classification: 'qualification_answer' });
    return handleQualificationReply(lead, inbound);
  }
  if (lead.status === 'scheduling' && !mail.autoSubmitted) {
    await db.messages.update(inbound.id, { classification: 'scheduling_answer' });
    return handleSchedulingReply(lead, inbound);
  }

  const result = await classifyReply(mail.text, { subject: mail.subject, automatic: mail.autoSubmitted });
  await db.messages.update(inbound.id, { classification: result.type, classification_note: result.note });
  const base = { campaignId: lead.campaign_id, leadId: lead.id, agent: 'replies' };

  switch (result.type) {
    case 'interested':
      await db.leads.update(lead.id, { status: 'interested', replied_at: mail.date });
      await cancelScheduled(lead.id);
      await logEvent({ ...base, action: 'reply_interested', detail: result.note });
      await sendQualifyingQuestions(lead.id, inbound);
      break;
    case 'question':
      await db.leads.update(lead.id, { status: 'question', replied_at: mail.date });
      await cancelScheduled(lead.id);
      await logEvent({ ...base, action: 'reply_question', detail: result.question || result.note });
      await draftAnswer(lead.id, inbound, result.question);
      break;
    case 'not_interested':
      await db.leads.update(lead.id, { status: 'not_interested', replied_at: mail.date });
      await cancelScheduled(lead.id);
      await logEvent({ ...base, action: 'reply_not_interested', detail: result.note });
      break;
    case 'unsubscribe':
      await db.leads.update(lead.id, { status: 'unsubscribed', replied_at: mail.date });
      await cancelScheduled(lead.id);
      await logEvent({ ...base, action: 'unsubscribed', detail: 'Lead asked to stop. No more emails will be sent.' });
      break;
    case 'out_of_office':
      await logEvent({ ...base, action: 'out_of_office', detail: 'Away message. The follow up stays on schedule.' });
      break;
    case 'auto_reply':
      await logEvent({ ...base, action: 'auto_reply_ignored', detail: 'Automatic message ignored.' });
      break;
    default:
      await db.messages.update(inbound.id, { status: 'needs_review' });
      await db.leads.update(lead.id, { replied_at: mail.date });
      await logEvent({ ...base, action: 'reply_needs_review', detail: result.note });
  }
  return { lead: lead.id, type: result.type };
}

async function cancelScheduled(leadId) {
  const pending = await db.messages.find({ lead_id: leadId, status: 'scheduled' });
  for (const m of pending) await db.messages.update(m.id, { status: 'cancelled', error: 'Lead replied.' });
}

// Drafts an answer to a question. The owner checks it before it is sent.
async function draftAnswer(leadId, inbound, question) {
  const lead = await db.leads.get(leadId);
  const campaign = await db.campaigns.get(lead.campaign_id);
  const text = await writeReplyBody({
    system: `You answer a prospect's question about our offer in a short, honest email in the sender's voice. Plain text, no emojis, 40 to 90 words, no hype words, no dashes as punctuation. If the facts needed are not in the offer description, say you will confirm and do not invent them. End with one simple question that moves toward a short call. Return JSON {"body": string} starting with "Hi ${lead.first_name},".`,
    user: `Sender: ${JSON.stringify(campaign.sender || {})}\nOffer: ${campaign.offer}\nTheir question: ${question || inbound.body}\nTheir full reply:\n${inbound.body}`,
    temperature: 0.4,
  });
  const subject = /^re:/i.test(inbound.subject || '') ? inbound.subject : `Re: ${inbound.subject || ''}`;
  await db.messages.insert({
    campaign_id: lead.campaign_id,
    lead_id: lead.id,
    direction: 'out',
    kind: 'answer',
    status: 'needs_review',
    subject,
    body: ensureSignOff(removeHyphens(text), campaign.sender?.name),
    classification_note: `Answer to: ${question || 'their question'}`,
  });
}

/** Checks the inbox and handles every new reply. */
export async function processInbox() {
  const mails = await fetchNewMail();
  const results = [];
  for (const mail of mails) {
    try {
      results.push(await handleIncoming(mail));
    } catch (err) {
      results.push({ error: err.message });
      await logEvent({ agent: 'replies', action: 'error', detail: err.message });
    }
  }
  return { checked: mails.length, handled: results.filter((r) => r.type || r.lead).length };
}
