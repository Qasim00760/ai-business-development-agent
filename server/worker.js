// One "tick" runs every background job once. Supabase Cron (or any cron) calls it every 5 minutes.
import db from './lib/db.js';
import { aiReady } from './lib/llm.js';
import { emailReady } from './lib/mailer.js';
import { setState } from './lib/db.js';
import { enrichBatch } from './agents/enrichment.js';
import { draftBatch } from './agents/outreach.js';
import { sendDue } from './agents/sender.js';
import { scheduleFollowUps } from './agents/followup.js';
import { processInbox } from './agents/replies.js';

async function step(name, fn, out) {
  try {
    out[name] = await fn();
  } catch (err) {
    out[name] = { error: err.message };
  }
}

export async function tick() {
  const started = Date.now();
  const out = {};
  if (aiReady()) {
    // Continue work the owner already approved, in small batches.
    const enriching = await db.campaigns.find({ status: 'enriching' });
    for (const c of enriching) await step(`enrich:${c.id}`, () => enrichBatch(c.id), out);
    const drafting = await db.campaigns.find({ status: 'drafting' });
    for (const c of drafting) await step(`draft:${c.id}`, () => draftBatch(c.id), out);
  }
  if (emailReady()) {
    await step('send', () => sendDue(), out);
    if (aiReady()) {
      await step('replies', () => processInbox(), out);
      await step('followups', () => scheduleFollowUps(), out);
    }
  }
  out.ms = Date.now() - started;
  await setState('last_tick', { at: new Date().toISOString(), result: out }).catch(() => {});
  return out;
}
