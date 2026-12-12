// Enrichment agent: learns about each approved lead and writes a short brief for the outreach agent.
import db from '../lib/db.js';
import config from '../lib/config.js';
import { askJson } from '../lib/llm.js';
import { logEvent } from '../lib/log.js';
import * as apollo from '../lib/providers/apollo.js';
import * as hunter from '../lib/providers/hunter.js';
import { readCompanySite, recentNews } from '../lib/webResearch.js';
import { MONEY_TALK } from '../lib/writing.js';

// Allows tests to skip network calls.
let research = { readCompanySite, recentNews };
export function setResearchTools(tools) {
  research = { ...research, ...tools };
}

async function findEmail(lead) {
  if (lead.email) return { email: lead.email, email_status: lead.email_status || 'provided' };
  if (lead.source === 'apollo' && config.leads.apolloKey) {
    try {
      const m = await apollo.matchPerson(lead);
      if (m.email) return { email: m.email, email_status: m.email_status, extra: m };
    } catch {
      // fall through to Hunter
    }
  }
  if (config.leads.hunterKey && lead.domain && lead.first_name && lead.last_name) {
    try {
      const h = await hunter.findEmail(lead);
      if (h.email) return h;
    } catch {
      // no email found
    }
  }
  return { email: '', email_status: 'not_found' };
}

const SYSTEM = `You are a sales researcher. You read raw notes about a person and their company and write a short, factual brief that a salesperson will use to write a personal email.
Only use facts that appear in the notes. If something is not in the notes, leave it out. Never guess revenue, funding or news.
Return JSON with these keys:
"summary": 2 to 4 plain sentences about who the person is, what the company does and anything recent.
"signals": an array of short strings, each a buying signal found in the notes (for example hiring, new product, funding, expansion, a new role). Empty array if none.
"hooks": an array of 1 to 3 specific details that could open a personal email. Hooks must be about the person, their products, customers, hiring or expansion. Never use money matters such as an IPO, funding, valuation or share listing as a hook. Hooks must relate to the person's role and to the offer; leave out news about unrelated parts of a larger group (for example a power plant or wind farm owned by a clothing brand's parent company).
"priority": an integer 1 to 5, where 5 means strong fit with the offer and a clear recent signal.
"priority_reason": one short sentence.`;

export async function enrichLead(lead, campaign) {
  const emailInfo = await findEmail(lead);
  const [site, news] = await Promise.all([
    research.readCompanySite(lead.domain).catch(() => null),
    research.recentNews(lead.company).catch(() => []),
  ]);

  const notes = {
    person: {
      name: `${lead.first_name} ${lead.last_name}`.trim(),
      title: lead.title,
      seniority: lead.seniority,
      location: lead.location,
      linkedin: lead.linkedin_url,
      headline: emailInfo.extra?.headline,
      past_roles: emailInfo.extra?.employment,
    },
    company: {
      name: lead.company,
      domain: lead.domain,
      industry: lead.industry,
      size: lead.company_size,
      description: emailInfo.extra?.company_description,
      keywords: emailInfo.extra?.company_keywords,
      website_title: site?.title,
      website_description: site?.description,
      website_text: site?.text?.slice(0, 1800),
      about_page: site?.about?.slice(0, 1000),
    },
    recent_news: news,
  };

  const { data } = await askJson({
    system: SYSTEM,
    user: `What we sell: ${campaign.offer || 'not given'}\nWho we want: ${JSON.stringify(campaign.target || {})}\n\nNotes:\n${JSON.stringify(notes, null, 1)}`,
    temperature: 0.2,
  });

  const enrichment = {
    website: site ? { url: site.url, title: site.title, description: site.description, error: site.error } : null,
    news,
    // The model sometimes keeps money news as a hook even when told not to, so drop it here.
    hooks: Array.isArray(data.hooks) ? data.hooks.filter((h) => !MONEY_TALK.test(String(h))).slice(0, 3) : [],
    priority_reason: data.priority_reason || '',
    researched_at: new Date().toISOString(),
  };
  const priority = Math.min(5, Math.max(1, Number(data.priority) || 3));
  const patch = {
    email: emailInfo.email || lead.email || null,
    email_status: emailInfo.email_status || lead.email_status,
    last_name: emailInfo.extra?.last_name || lead.last_name,
    enrichment,
    summary: String(data.summary || '').trim(),
    signals: Array.isArray(data.signals) ? data.signals.join('; ') : String(data.signals || ''),
    priority,
    status: emailInfo.email || lead.email ? 'enriched' : 'no_email',
  };
  const updated = await db.leads.update(lead.id, patch);
  await logEvent({
    campaignId: lead.campaign_id,
    leadId: lead.id,
    agent: 'enrichment',
    action: patch.status === 'enriched' ? 'lead_enriched' : 'no_email_found',
    detail: patch.status === 'enriched' ? `Priority ${priority}. ${enrichment.priority_reason}` : 'No work email found, lead saved without outreach.',
  });
  return updated;
}

/** Enriches up to `batch` approved leads. Returns how many are left. */
export async function enrichBatch(campaignId, { batch = 4 } = {}) {
  const campaign = await db.campaigns.get(campaignId);
  const pending = await db.leads.find({ campaign_id: campaignId, status: 'approved' }, { limit: batch });
  const results = await Promise.allSettled(pending.map((l) => enrichLead(l, campaign)));
  const failed = results.filter((r) => r.status === 'rejected');
  for (const f of failed) {
    await logEvent({ campaignId, agent: 'enrichment', action: 'error', detail: f.reason?.message || String(f.reason) });
  }
  const remaining = await db.leads.count({ campaign_id: campaignId, status: 'approved' });
  if (failed.length && failed.length === pending.length) throw new Error(failed[0].reason?.message || 'Enrichment failed');
  return { processed: pending.length - failed.length, remaining };
}
