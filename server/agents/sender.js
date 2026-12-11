// Sending agent: spaces emails across the working day and sends the ones that are due.
import db from '../lib/db.js';
import config from '../lib/config.js';
import { sendEmail, isAuthError } from '../lib/mailer.js';
import { logEvent } from '../lib/log.js';
import { planSendTimes } from '../lib/time.js';

export const DEFAULT_SETTINGS = {
  dailyLimit: 25,
  sendWindowStart: 9,
  sendWindowEnd: 17,
  weekdaysOnly: true,
  minGapMinutes: 6,
  maxGapMinutes: 18,
  followupDays: 3,
  timeZone: 'Asia/Karachi',
};

export function campaignSettings(campaign) {
  return { ...DEFAULT_SETTINGS, ...(campaign.settings || {}) };
}

const STOPPED = ['interested', 'not_interested', 'question', 'qualifying', 'qualified', 'disqualified', 'scheduling', 'meeting_booked', 'unsubscribed', 'bounced', 'saved'];

/** Puts approved first emails on the send schedule and starts the campaign. */
export async function launchCampaign(campaignId) {
  const campaign = await db.campaigns.get(campaignId);
  const settings = campaignSettings(campaign);
  const toSchedule = await db.messages.find({ campaign_id: campaignId, kind: 'first', status: 'approved' });
  const review = await db.messages.count({ campaign_id: campaignId, kind: 'first', status: 'needs_review' });
  if (!toSchedule.length) throw new Error(review ? 'Some drafts still need your review before sending.' : 'There are no approved emails to send.');
  const already = await db.messages.find({ status: 'scheduled' });
  const times = planSendTimes(toSchedule.length, settings, { existing: already.map((m) => m.scheduled_at) });
  for (let i = 0; i < toSchedule.length; i++) {
    await db.messages.update(toSchedule[i].id, { status: 'scheduled', scheduled_at: times[i] });
    await db.leads.update(toSchedule[i].lead_id, { status: 'queued' });
  }
  await db.campaigns.update(campaignId, { status: 'running' });
  await logEvent({
    campaignId,
    agent: 'sender',
    action: 'campaign_launched',
    detail: `${toSchedule.length} ${toSchedule.length === 1 ? 'email' : 'emails'} scheduled from ${readableTime(times[0], settings.timeZone)} to ${readableTime(times[times.length - 1], settings.timeZone)} (${settings.timeZone}).`,
  });
  return { scheduled: toSchedule.length, first: times[0], last: times[times.length - 1] };
}

async function threadInfo(leadId) {
  const history = await db.messages.find({ lead_id: leadId });
  const ids = history.map((m) => m.message_id).filter(Boolean);
  return { last: ids[ids.length - 1], references: ids };
}

/** Sends one message now (used for scheduled emails and for immediate replies). */
export async function deliver(message) {
  const lead = await db.leads.get(message.lead_id);
  const campaign = await db.campaigns.get(message.campaign_id);
  if (!lead?.email) throw new Error('Lead has no email address');
  const thread = message.kind === 'first' ? { last: null, references: [] } : await threadInfo(lead.id);
  const { messageId } = await sendEmail({
    to: lead.email,
    subject: message.subject,
    text: message.body,
    inReplyTo: thread.last || undefined,
    references: thread.references,
    fromName: campaign?.sender?.name,
  });
  const now = new Date().toISOString();
  await db.messages.update(message.id, { status: 'sent', sent_at: now, message_id: messageId, in_reply_to: thread.last || null, error: null });
  return { messageId, sentAt: now };
}

/** Sends every scheduled email that is due. */
function readableTime(iso, timeZone = 'UTC') {
  return new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

export async function sendDue({ limit = 10, now = new Date() } = {}) {
  const due = await db.messages.find({ status: 'scheduled', scheduled_at: { lte: now.toISOString() } }, { order: 'scheduled_at', limit });
  let sent = 0;
  for (const m of due) {
    const lead = await db.leads.get(m.lead_id);
    if (!lead || STOPPED.includes(lead.status)) {
      await db.messages.update(m.id, { status: 'cancelled', error: 'Lead replied or left the sequence before this was sent.' });
      continue;
    }
    try {
      await deliver(m);
      sent++;
      await db.leads.update(lead.id, {
        status: m.kind === 'followup' ? 'followed_up' : 'contacted',
        last_contacted_at: new Date().toISOString(),
      });
      await logEvent({ campaignId: m.campaign_id, leadId: lead.id, agent: 'sender', action: m.kind === 'followup' ? 'followup_sent' : 'email_sent', detail: `To ${lead.email}: ${m.subject}` });
    } catch (err) {
      if (isAuthError(err)) {
        // The account login is wrong, so every email would fail. Keep them scheduled and stop here.
        await logEvent({ campaignId: m.campaign_id, agent: 'sender', action: 'send_blocked', detail: err.message });
        throw err;
      }
      await db.messages.update(m.id, { status: 'failed', error: err.message });
      await logEvent({ campaignId: m.campaign_id, leadId: lead.id, agent: 'sender', action: 'send_failed', detail: err.message });
    }
  }
  return { sent, checked: due.length };
}

export function senderAddress() {
  return config.mail.user;
}
