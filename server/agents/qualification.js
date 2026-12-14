// Qualification agent: asks interested leads a few short questions and decides if they fit.
import db from '../lib/db.js';
import { askJson } from '../lib/llm.js';
import { writeReplyBody } from '../lib/replyWriter.js';
import { logEvent } from '../lib/log.js';
import { removeHyphens, ensureSignOff } from '../lib/writing.js';
import { deliver } from './sender.js';
import { offerMeetingTimes } from './scheduling.js';

export const DEFAULT_QUESTIONS = [
  'Roughly what budget range do you have in mind for this?',
  'When would you want to have something in place?',
  'How many people on your team would use it?',
];

export function questionsFor(campaign) {
  const q = campaign.qualification?.questions;
  return Array.isArray(q) && q.filter(Boolean).length ? q.filter(Boolean) : DEFAULT_QUESTIONS;
}

const re = (s) => (/^re:/i.test(s || '') ? s : `Re: ${s || ''}`.trim());

async function sendNow({ lead, campaign, kind, subject, body }) {
  const [msg] = await db.messages.insert({
    campaign_id: campaign.id,
    lead_id: lead.id,
    direction: 'out',
    kind,
    status: 'approved',
    subject,
    body,
  });
  await deliver(msg);
  return msg;
}

export async function sendQualifyingQuestions(leadId, inbound) {
  const lead = await db.leads.get(leadId);
  const campaign = await db.campaigns.get(lead.campaign_id);
  const questions = questionsFor(campaign);
  const text = await writeReplyBody({
    system: `The prospect replied with interest to a sales email. Write a short, warm reply in the sender's voice that thanks them in a few words and asks the listed questions so the right call can be set up. Plain text, no emojis, no hype words, no dashes as punctuation, under 110 words. Number the questions 1, 2, 3 on their own lines. Return JSON {"body": string} starting with "Hi ${lead.first_name},".`,
    user: `Sender: ${JSON.stringify(campaign.sender || {})}\nOffer: ${campaign.offer}\nTheir reply:\n${inbound.body}\nQuestions to ask:\n${questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}`,
    temperature: 0.4,
  });
  try {
    await sendNow({ lead, campaign, kind: 'qualify', subject: re(inbound.subject), body: ensureSignOff(removeHyphens(text), campaign.sender?.name) });
    await db.leads.update(lead.id, { status: 'qualifying', qualification: { ...(lead.qualification || {}), asked: questions, askedAt: new Date().toISOString(), asks: 1 } });
    await logEvent({ campaignId: campaign.id, leadId: lead.id, agent: 'qualification', action: 'questions_sent', detail: `Asked ${questions.length} qualifying questions.` });
  } catch (err) {
    await logEvent({ campaignId: campaign.id, leadId: lead.id, agent: 'qualification', action: 'error', detail: err.message });
  }
}

const JUDGE = `You check whether an interested sales lead is a good fit, using their answers and the business owner's fit rules.
Return JSON:
{"answers": {"<question>": "<their answer in a few words, or empty if not answered>"},
 "fit": "yes" | "no" | "unclear",
 "reason": one short sentence,
 "missing": [questions they did not answer]}
Say "yes" when the answers meet the fit rules or are close enough to be worth a call. Say "no" only when an answer clearly rules them out. Say "unclear" when key answers are missing.`;

export async function handleQualificationReply(lead, inbound) {
  const campaign = await db.campaigns.get(lead.campaign_id);
  const questions = lead.qualification?.asked || questionsFor(campaign);
  const { data } = await askJson({
    system: JUDGE,
    user: `Fit rules: ${campaign.qualification?.criteria || 'Any company that can use the offer is a fit.'}\nQuestions:\n${questions.join('\n')}\nTheir reply:\n${inbound.body}\nEarlier answers: ${JSON.stringify(lead.qualification?.answers || {})}`,
    temperature: 0,
  });
  const answers = { ...(lead.qualification?.answers || {}), ...(data.answers || {}) };
  // Models sometimes return "Yes", true or leave fit empty. Normalise it, and when every question
  // has an answer and the owner set no fit rules, the lead is a fit.
  let fit = String(data.fit ?? '').trim().toLowerCase();
  if (data.fit === true) fit = 'yes';
  if (data.fit === false) fit = 'no';
  const filled = Object.values(answers).filter((v) => String(v || '').trim()).length;
  const answeredAll = questions.every((q) => String(answers[q] || '').trim()) || filled >= questions.length;
  const missing = (data.missing || []).filter((q) => !String(answers[q] || '').trim());
  if (fit !== 'yes' && fit !== 'no' && answeredAll && !campaign.qualification?.criteria) fit = 'yes';
  data.fit = fit;
  data.missing = missing;
  if (fit === 'yes' && !data.reason) data.reason = 'Answered every qualifying question.';
  const qualification = { ...(lead.qualification || {}), answers, fit: data.fit, reason: data.reason, judgedAt: new Date().toISOString() };
  const base = { campaignId: campaign.id, leadId: lead.id, agent: 'qualification' };

  if (data.fit === 'yes') {
    await db.leads.update(lead.id, { status: 'qualified', qualification });
    await logEvent({ ...base, action: 'qualified', detail: data.reason });
    await offerMeetingTimes(lead.id, inbound);
    return { lead: lead.id, type: 'qualified' };
  }
  if (data.fit === 'no') {
    await db.leads.update(lead.id, { status: 'disqualified', qualification });
    await logEvent({ ...base, action: 'disqualified', detail: data.reason });
    try {
      await sendNow({
        lead,
        campaign,
        kind: 'close',
        subject: re(inbound.subject),
        body: `Hi ${lead.first_name},\n\nThanks for the clear answers. From what you shared, this probably is not the right fit for you at the moment, so I will not take more of your time. If things change, just reply to this email.\n\n${(campaign.sender?.name || '').split(' ')[0]}`.trim(),
      });
    } catch (err) {
      await logEvent({ ...base, action: 'error', detail: err.message });
    }
    return { lead: lead.id, type: 'disqualified' };
  }
  // Unclear: ask once more for what is missing, then hand to the owner.
  if ((lead.qualification?.asks || 1) < 2 && (data.missing || []).length) {
    await db.leads.update(lead.id, { qualification: { ...qualification, asks: 2 } });
    try {
      await sendNow({
        lead,
        campaign,
        kind: 'qualify',
        subject: re(inbound.subject),
        body: `Hi ${lead.first_name},\n\nThank you, that helps. One more thing so I can set up the right call:\n\n${data.missing.map((q, i) => `${i + 1}. ${q}`).join('\n')}\n\n${(campaign.sender?.name || '').split(' ')[0]}`.trim(),
      });
      await logEvent({ ...base, action: 'asked_again', detail: `Missing: ${data.missing.join('; ')}` });
    } catch (err) {
      await logEvent({ ...base, action: 'error', detail: err.message });
    }
    return { lead: lead.id, type: 'qualifying' };
  }
  await db.leads.update(lead.id, { status: 'qualified', qualification: { ...qualification, fit: 'unclear' } });
  await logEvent({ ...base, action: 'qualified_unclear', detail: 'Answers were incomplete, so the lead moves on to booking for the sales rep to judge on the call.' });
  await offerMeetingTimes(lead.id, inbound);
  return { lead: lead.id, type: 'qualified' };
}
