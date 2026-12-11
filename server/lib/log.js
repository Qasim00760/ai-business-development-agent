import db from './db.js';

// Every agent step is written to the activity log so the report matches what happened.
export async function logEvent({ campaignId = null, leadId = null, agent, action, detail = '' }) {
  try {
    await db.events.insert({ campaign_id: campaignId, lead_id: leadId, agent, action, detail: String(detail).slice(0, 2000) });
  } catch (err) {
    console.error('Could not write event:', err.message);
  }
}
