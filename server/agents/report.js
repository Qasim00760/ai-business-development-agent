// Reporting: the running numbers for one campaign or for all of them.
import db from '../lib/db.js';

const CONTACTED = ['contacted', 'followup_scheduled', 'followed_up', 'no_reply', 'interested', 'not_interested', 'question', 'qualifying', 'qualified', 'disqualified', 'scheduling', 'meeting_booked', 'unsubscribed', 'bounced'];
const REPLIED = ['interested', 'not_interested', 'question', 'qualifying', 'qualified', 'disqualified', 'scheduling', 'meeting_booked', 'unsubscribed'];
const POSITIVE = ['interested', 'qualifying', 'qualified', 'scheduling', 'meeting_booked'];
const QUALIFIED = ['qualified', 'scheduling', 'meeting_booked'];

// Only the columns the numbers need, so the report does not pull every email body.
export const REPORT_COLUMNS = {
  leads: 'id,campaign_id,status',
  messages: 'id,campaign_id,direction,status,kind,sent_at,classification',
  meetings: 'id,campaign_id',
};

export async function loadReportRows(campaignId) {
  const filter = campaignId ? { campaign_id: campaignId } : {};
  const [leads, messages, meetings] = await Promise.all([
    db.leads.find(filter, { order: null, columns: REPORT_COLUMNS.leads }),
    db.messages.find(filter, { order: null, columns: REPORT_COLUMNS.messages }),
    db.meetings.find(filter, { order: null, columns: REPORT_COLUMNS.meetings }),
  ]);
  return { leads, messages, meetings };
}

export async function buildReport(campaignId) {
  return reportFromRows(await loadReportRows(campaignId));
}

/** Builds the numbers from rows already loaded (used to report on many campaigns with one query each). */
export function reportFromRows({ leads, messages, meetings }) {
  const by = (list) => leads.filter((l) => list.includes(l.status)).length;
  const sentMessages = messages.filter((m) => m.direction === 'out' && m.status === 'sent');
  const inbound = messages.filter((m) => m.direction === 'in');
  const funnel = {
    found: leads.length,
    approved: leads.filter((l) => !['found', 'rejected'].includes(l.status)).length,
    contacted: by(CONTACTED),
    replied: by(REPLIED),
    interested: by(POSITIVE),
    qualified: by(QUALIFIED),
    meetings: meetings.length,
  };
  const statusCounts = {};
  for (const l of leads) statusCounts[l.status] = (statusCounts[l.status] || 0) + 1;
  const replyTypes = {};
  for (const m of inbound) if (m.classification) replyTypes[m.classification] = (replyTypes[m.classification] || 0) + 1;
  const perDay = {};
  for (const m of sentMessages) {
    const d = (m.sent_at || '').slice(0, 10);
    if (d) perDay[d] = (perDay[d] || 0) + 1;
  }
  const rate = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return {
    funnel,
    rates: {
      replyRate: rate(funnel.replied, funnel.contacted),
      positiveRate: rate(funnel.interested, funnel.contacted),
      meetingRate: rate(funnel.meetings, funnel.contacted),
    },
    emails: {
      sent: sentMessages.length,
      firstEmails: sentMessages.filter((m) => m.kind === 'first').length,
      followUps: sentMessages.filter((m) => m.kind === 'followup').length,
      scheduled: messages.filter((m) => m.status === 'scheduled').length,
      failed: messages.filter((m) => m.status === 'failed').length,
      received: inbound.length,
    },
    statusCounts,
    replyTypes,
    perDay: Object.entries(perDay)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, count]) => ({ day, count })),
  };
}
