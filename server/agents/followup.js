// Follow up agent: one polite follow up with a new angle when there is no reply.
import db from '../lib/db.js';
import { logEvent } from '../lib/log.js';
import { planSendTimes } from '../lib/time.js';
import { writeFollowUp } from './outreach.js';
import { campaignSettings } from './sender.js';

const DAY = 24 * 3600 * 1000;

export async function scheduleFollowUps({ now = new Date(), batch = 5 } = {}) {
  const campaigns = await db.campaigns.find({ status: 'running' });
  let written = 0;
  let closed = 0;
  for (const campaign of campaigns) {
    const settings = campaignSettings(campaign);
    const waitMs = (settings.followupDays || 3) * DAY;

    // Leads that got the first email and stayed quiet.
    const quiet = await db.leads.find({ campaign_id: campaign.id, status: 'contacted' });
    for (const lead of quiet) {
      if (written >= batch) break;
      if (!lead.last_contacted_at || now - new Date(lead.last_contacted_at) < waitMs) continue;
      const history = await db.messages.find({ lead_id: lead.id });
      if (history.some((m) => m.kind === 'followup')) continue;
      if (history.some((m) => m.direction === 'in' && !['auto_reply', 'out_of_office'].includes(m.classification))) continue;
      const first = history.find((m) => m.kind === 'first' && m.status === 'sent');
      if (!first) continue;
      try {
        const draft = await writeFollowUp(campaign, lead, first);
        const existing = (await db.messages.find({ status: 'scheduled' })).map((m) => m.scheduled_at);
        const [when] = planSendTimes(1, settings, { from: now, existing });
        await db.messages.insert({
          campaign_id: campaign.id,
          lead_id: lead.id,
          direction: 'out',
          kind: 'followup',
          status: 'scheduled',
          subject: draft.subject,
          body: draft.body,
          scheduled_at: when,
        });
        await db.leads.update(lead.id, { status: 'followup_scheduled' });
        written++;
        await logEvent({ campaignId: campaign.id, leadId: lead.id, agent: 'followup', action: 'followup_scheduled', detail: `No reply after ${settings.followupDays} days. Follow up set for ${when}.` });
      } catch (err) {
        await logEvent({ campaignId: campaign.id, leadId: lead.id, agent: 'followup', action: 'error', detail: err.message });
      }
    }

    // Leads that also ignored the follow up are closed and kept for later.
    const followed = await db.leads.find({ campaign_id: campaign.id, status: 'followed_up' });
    for (const lead of followed) {
      if (lead.last_contacted_at && now - new Date(lead.last_contacted_at) >= waitMs) {
        await db.leads.update(lead.id, { status: 'no_reply' });
        closed++;
        await logEvent({ campaignId: campaign.id, leadId: lead.id, agent: 'followup', action: 'sequence_finished', detail: 'No reply to the first email or the follow up. Lead saved for later.' });
      }
    }

    await maybeComplete(campaign.id);
  }
  return { written, closed };
}

const OPEN = ['found', 'approved', 'enriched', 'drafted', 'queued', 'contacted', 'followup_scheduled', 'followed_up', 'interested', 'question', 'qualifying', 'qualified', 'scheduling'];

export async function maybeComplete(campaignId) {
  const open = await db.leads.count({ campaign_id: campaignId, status: OPEN });
  if (!open) {
    await db.campaigns.update(campaignId, { status: 'completed' });
    await logEvent({ campaignId, agent: 'report', action: 'campaign_completed', detail: 'Every lead has reached a final stage.' });
  }
}
