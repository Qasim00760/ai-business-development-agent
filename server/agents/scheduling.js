// Scheduling agent: offers open times from the rep's calendar, books the chosen one and tells the rep.
import db from '../lib/db.js';
import config from '../lib/config.js';
import { askJson } from '../lib/llm.js';
import { logEvent } from '../lib/log.js';
import { sendEmail } from '../lib/mailer.js';
import { bookMeeting, calendarReady, findOpenSlots, formatSlot } from '../lib/calendar.js';
import { deliver } from './sender.js';

const re = (s) => (/^re:/i.test(s || '') ? s : `Re: ${s || ''}`.trim());
const firstName = (campaign) => (campaign.sender?.name || '').split(' ')[0];

async function sendNow(lead, campaign, kind, subject, body) {
  const [msg] = await db.messages.insert({ campaign_id: campaign.id, lead_id: lead.id, direction: 'out', kind, status: 'approved', subject, body });
  await deliver(msg);
}

export async function offerMeetingTimes(leadId, inbound) {
  const lead = await db.leads.get(leadId);
  const campaign = await db.campaigns.get(lead.campaign_id);
  const base = { campaignId: campaign.id, leadId: lead.id, agent: 'scheduling' };
  const tz = campaign.settings?.timeZone || config.calendar.timeZone;
  let slots = [];
  if (calendarReady()) {
    try {
      slots = await findOpenSlots({ count: 3, timeZone: tz });
    } catch (err) {
      await logEvent({ ...base, action: 'error', detail: `Could not read calendar: ${err.message}` });
    }
  }
  const lines = slots.map((s, i) => `${i + 1}. ${formatSlot(s, tz)}`);
  const link = config.calendar.bookingUrl;
  let body = `Hi ${lead.first_name},\n\nThanks, that is helpful. `;
  if (lines.length) {
    body += `Would one of these times work for a 20 minute call?\n\n${lines.join('\n')}\n\nJust reply with the number that suits you.`;
    if (link) body += ` If none of them work, you can pick another time here: ${link}`;
  } else if (link) {
    body += `You can pick a time that suits you for a 20 minute call here: ${link}`;
  } else {
    body += 'What day and time next week would suit you for a 20 minute call?';
  }
  body += `\n\n${firstName(campaign)}`;
  try {
    await sendNow(lead, campaign, 'booking', re(inbound.subject), body.trim());
    await db.leads.update(lead.id, { status: 'scheduling', qualification: { ...(lead.qualification || {}), offeredSlots: slots, offeredAt: new Date().toISOString() } });
    await logEvent({ ...base, action: 'times_offered', detail: lines.length ? `Offered: ${lines.join(' | ')}` : 'Sent the booking link.' });
  } catch (err) {
    await logEvent({ ...base, action: 'error', detail: err.message });
  }
}

const PICK = `A prospect was offered numbered meeting times. Read their reply and return JSON:
{"choice": the number they picked (1, 2 or 3) or 0 if they did not pick one,
 "proposed": any other day or time they suggested in their own words, or "",
 "note": one short sentence}`;

export async function handleSchedulingReply(lead, inbound) {
  const campaign = await db.campaigns.get(lead.campaign_id);
  const base = { campaignId: campaign.id, leadId: lead.id, agent: 'scheduling' };
  const slots = lead.qualification?.offeredSlots || [];
  const tz = campaign.settings?.timeZone || config.calendar.timeZone;
  const { data } = await askJson({
    system: PICK,
    user: `Offered:\n${slots.map((s, i) => `${i + 1}. ${formatSlot(s, tz)}`).join('\n') || 'none'}\n\nTheir reply:\n${inbound.body}`,
    temperature: 0,
  });
  const choice = Number(data.choice) || 0;
  const start = slots[choice - 1];
  if (!start) {
    await db.messages.update(inbound.id, { status: 'needs_review', classification_note: data.proposed ? `Asked for: ${data.proposed}` : data.note });
    await logEvent({ ...base, action: 'needs_owner', detail: data.proposed ? `Lead asked for another time: ${data.proposed}` : 'Reply did not pick a time.' });
    return { lead: lead.id, type: 'scheduling' };
  }
  return bookAndConfirm(lead, campaign, start, inbound);
}

export async function bookAndConfirm(lead, campaign, start, inbound) {
  const base = { campaignId: campaign.id, leadId: lead.id, agent: 'scheduling' };
  const tz = campaign.settings?.timeZone || config.calendar.timeZone;
  let booking;
  try {
    booking = await bookMeeting({
      start,
      name: `${lead.first_name} ${lead.last_name || ''}`.trim(),
      email: lead.email,
      timeZone: tz,
      notes: `${lead.title || ''} at ${lead.company || ''}. ${lead.summary || ''}`.slice(0, 900),
    });
  } catch (err) {
    await logEvent({ ...base, action: 'booking_failed', detail: err.message });
    if (inbound) await db.messages.update(inbound.id, { status: 'needs_review', classification_note: `Booking failed: ${err.message}` });
    return { lead: lead.id, type: 'scheduling', error: err.message };
  }
  await db.meetings.insert({
    campaign_id: campaign.id,
    lead_id: lead.id,
    start_time: booking.start,
    end_time: booking.end,
    booking_uid: booking.uid,
    meeting_url: booking.meetingUrl,
  });
  await db.leads.update(lead.id, { status: 'meeting_booked' });
  await logEvent({ ...base, action: 'meeting_booked', detail: `Booked for ${formatSlot(booking.start, tz)}.` });
  try {
    await sendNow(
      lead,
      campaign,
      'confirm',
      re(inbound?.subject || 'our call'),
      `Hi ${lead.first_name},\n\nDone, you are booked for ${formatSlot(booking.start, tz)}. A calendar invite is on its way${booking.meetingUrl ? ` and the call link is ${booking.meetingUrl}` : ''}.\n\nTalk then,\n${firstName(campaign)}`,
    );
  } catch (err) {
    await logEvent({ ...base, action: 'error', detail: err.message });
  }
  await notifyRep(lead, campaign, booking);
  return { lead: lead.id, type: 'meeting_booked' };
}

async function notifyRep(lead, campaign, booking) {
  const to = campaign.sender?.repEmail || config.salesRepEmail;
  if (!to) return;
  const tz = campaign.settings?.timeZone || config.calendar.timeZone;
  const answers = Object.entries(lead.qualification?.answers || {})
    .map(([q, a]) => `- ${q}: ${a || 'not answered'}`)
    .join('\n');
  const text = [
    `New meeting booked from the "${campaign.name}" campaign.`,
    '',
    `When: ${formatSlot(booking.start, tz)}`,
    `Who: ${lead.first_name} ${lead.last_name || ''}, ${lead.title || ''} at ${lead.company || ''}`,
    `Email: ${lead.email}`,
    lead.linkedin_url ? `LinkedIn: ${lead.linkedin_url}` : '',
    '',
    'Research notes:',
    lead.summary || 'None',
    '',
    'Qualifying answers:',
    answers || 'None',
    booking.meetingUrl ? `\nCall link: ${booking.meetingUrl}` : '',
  ]
    .filter((l) => l !== null)
    .join('\n');
  try {
    await sendEmail({ to, subject: `Meeting booked: ${lead.first_name} ${lead.last_name || ''} (${lead.company || ''})`, text });
    await logEvent({ campaignId: campaign.id, leadId: lead.id, agent: 'scheduling', action: 'rep_notified', detail: `Sales rep notified at ${to}.` });
  } catch (err) {
    await logEvent({ campaignId: campaign.id, leadId: lead.id, agent: 'scheduling', action: 'error', detail: `Could not notify rep: ${err.message}` });
  }
}
