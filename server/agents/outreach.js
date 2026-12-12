// Outreach agent: writes the first email and the follow up for each lead.
import db from '../lib/db.js';
import { askJson } from '../lib/llm.js';
import { logEvent } from '../lib/log.js';
import { STYLE_RULES, findStyleProblems, optOutLine, removeHyphens, ensureSignOff, fixSubjectCase } from '../lib/writing.js';
import config from '../lib/config.js';

function leadBrief(lead) {
  return {
    name: `${lead.first_name} ${lead.last_name || ''}`.trim(),
    first_name: lead.first_name,
    title: lead.title,
    company: lead.company,
    industry: lead.industry,
    research_summary: lead.summary,
    buying_signals: lead.signals,
    opening_hooks: lead.enrichment?.hooks || [],
  };
}

function senderBrief(campaign) {
  const s = campaign.sender || {};
  return { name: s.name, role: s.role, company: s.company };
}

async function writeWithChecks({ system, user, names = [] }) {
  let { data } = await askJson({ system, user, temperature: 0.7 });
  let problems = findStyleProblems(`${data.subject} ${data.body}`);
  for (let attempt = 0; attempt < 2 && problems.length; attempt += 1) {
    ({ data } = await askJson({
      system,
      user: `${user}\n\nYour last draft broke these rules: ${problems.join(', ')}. Write it again without them.\nLast draft:\n${JSON.stringify(data)}`,
      temperature: 0.5,
    }));
    problems = findStyleProblems(`${data.subject} ${data.body}`);
  }
  const subject = fixSubjectCase(removeHyphens(String(data.subject || '').trim().replace(/[.!?]+$/, '')), names);
  const body = removeHyphens(String(data.body || '').trim());
  return {
    subject,
    body,
    problems: findStyleProblems(`${subject} ${body}`),
  };
}

function senderName(campaign) {
  return campaign?.sender?.name || config.mail?.fromName || '';
}

function withOptOut(body, campaign) {
  return `${ensureSignOff(body, senderName(campaign))}\n\n${optOutLine()}`;
}

export async function writeFirstEmail(campaign, lead, { feedback, example } = {}) {
  const system = `You write first-touch sales emails for a small business.\n${STYLE_RULES}\nReturn JSON: {"subject": string, "body": string}. The body starts with "Hi ${lead.first_name}," on its own line.`;
  const user = [
    `Sender: ${JSON.stringify(senderBrief(campaign))}`,
    `What we offer: ${campaign.offer}`,
    `Reader: ${JSON.stringify(leadBrief(lead))}`,
    example ? `The business owner approved this example. Match its tone, length and structure, but write fresh content for this reader:\n${example}` : '',
    feedback ? `The business owner asked for these changes: ${feedback}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  const draft = await writeWithChecks({ system, user, names: [lead.company, lead.first_name, lead.last_name, campaign.sender?.company] });
  return { ...draft, body: withOptOut(draft.body, campaign) };
}

export async function writeFollowUp(campaign, lead, firstMessage) {
  const system = `You write one short follow up to a sales email that got no reply.\n${STYLE_RULES}
Extra rules for the follow up:
- 40 to 80 words. Do not repeat the first email or say "following up" or "bumping this".
- Use a different angle: a short example of a result, a useful idea for their situation, or a simpler ask.
Return JSON: {"body": string}. The body starts with "Hi ${lead.first_name}," on its own line.`;
  const user = [
    `Sender: ${JSON.stringify(senderBrief(campaign))}`,
    `What we offer: ${campaign.offer}`,
    `Reader: ${JSON.stringify(leadBrief(lead))}`,
    `First email we sent:\nSubject: ${firstMessage.subject}\n${firstMessage.body}`,
  ].join('\n\n');
  const { data } = await askJson({ system, user, temperature: 0.7 });
  let body = String(data.body || '').trim();
  if (findStyleProblems(body).length) {
    const retry = await askJson({ system, user: `${user}\n\nAvoid: ${findStyleProblems(body).join(', ')}.`, temperature: 0.5 });
    body = String(retry.data.body || body).trim();
  }
  return { subject: replySubject(firstMessage.subject), body: withOptOut(removeHyphens(body), campaign) };
}

export function replySubject(subject) {
  return /^re:/i.test(subject || '') ? subject : `Re: ${subject || ''}`.trim();
}

/** Writes one sample email for the best lead so the owner can approve the style. */
export async function createSample(campaignId, { feedback } = {}) {
  const campaign = await db.campaigns.get(campaignId);
  let lead = null;
  if (campaign.sample_message_id) {
    const old = await db.messages.get(campaign.sample_message_id);
    if (old) {
      lead = await db.leads.get(old.lead_id);
      await db.messages.remove(old.id);
    }
  }
  if (!lead) {
    const candidates = await db.leads.find({ campaign_id: campaignId, status: 'enriched' }, { order: 'priority', ascending: false, limit: 1 });
    lead = candidates[0];
  }
  if (!lead) throw new Error('No enriched lead with an email is ready yet.');
  const draft = await writeFirstEmail(campaign, lead, { feedback });
  const [msg] = await db.messages.insert({
    campaign_id: campaignId,
    lead_id: lead.id,
    direction: 'out',
    kind: 'first',
    status: 'draft',
    subject: draft.subject,
    body: draft.body,
  });
  await db.campaigns.update(campaignId, { sample_message_id: msg.id, status: 'awaiting_message_approval' });
  await logEvent({
    campaignId,
    leadId: lead.id,
    agent: 'outreach',
    action: feedback ? 'sample_rewritten' : 'sample_written',
    detail: feedback ? `Owner feedback: ${feedback}` : `Sample written for ${lead.first_name} at ${lead.company}.`,
  });
  return msg;
}

/** The owner approved the sample (optionally edited). It becomes the style example. */
export async function approveSample(campaignId, { subject, body } = {}) {
  const campaign = await db.campaigns.get(campaignId);
  const sample = await db.messages.get(campaign.sample_message_id);
  if (!sample) throw new Error('There is no sample to approve.');
  const finalSubject = subject?.trim() || sample.subject;
  const finalBody = body?.trim() || sample.body;
  await db.messages.update(sample.id, { subject: finalSubject, body: finalBody, status: 'approved' });
  await db.leads.update(sample.lead_id, { status: 'drafted' });
  const settings = { ...(campaign.settings || {}), styleExample: finalBody };
  await db.campaigns.update(campaignId, { settings, status: 'drafting' });
  await logEvent({ campaignId, leadId: sample.lead_id, agent: 'outreach', action: 'style_approved', detail: 'Owner approved the message style.' });
}

/** Writes first emails for up to `batch` enriched leads using the approved style. */
export async function draftBatch(campaignId, { batch = 4 } = {}) {
  const campaign = await db.campaigns.get(campaignId);
  const example = campaign.settings?.styleExample;
  if (!example) throw new Error('Approve the sample message first.');
  const pending = await db.leads.find({ campaign_id: campaignId, status: 'enriched' }, { order: 'priority', ascending: false, limit: batch });
  const results = await Promise.allSettled(
    pending.map(async (lead) => {
      const draft = await writeFirstEmail(campaign, lead, { example });
      await db.messages.insert({
        campaign_id: campaignId,
        lead_id: lead.id,
        direction: 'out',
        kind: 'first',
        status: draft.problems.length ? 'needs_review' : 'approved',
        subject: draft.subject,
        body: draft.body,
        classification_note: draft.problems.length ? `Check wording: ${draft.problems.join(', ')}` : null,
      });
      await db.leads.update(lead.id, { status: 'drafted' });
    }),
  );
  for (const r of results.filter((x) => x.status === 'rejected')) {
    await logEvent({ campaignId, agent: 'outreach', action: 'error', detail: r.reason?.message || String(r.reason) });
  }
  const remaining = await db.leads.count({ campaign_id: campaignId, status: 'enriched' });
  if (!remaining) {
    await db.campaigns.update(campaignId, { status: 'ready' });
    await logEvent({ campaignId, agent: 'outreach', action: 'drafts_ready', detail: 'All first emails are written and ready to send.' });
  }
  return { processed: results.filter((r) => r.status === 'fulfilled').length, remaining };
}
