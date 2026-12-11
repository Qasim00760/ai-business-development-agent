// Research agent: turns the target list into a list of matching people.
import db from '../lib/db.js';
import config from '../lib/config.js';
import { logEvent } from '../lib/log.js';
import * as apollo from '../lib/providers/apollo.js';
import * as hunter from '../lib/providers/hunter.js';

const STOP = new Set(['of', 'and', 'the', '&', 'at', 'for', 'in']);
const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));

// Scores how well a job title matches any of the wanted titles (0 to 1).
export function titleScore(title, wanted = []) {
  if (!wanted.length) return 1;
  const have = new Set(words(title));
  let best = 0;
  for (const w of wanted) {
    const want = words(w);
    if (!want.length) continue;
    const hit = want.filter((x) => have.has(x)).length / want.length;
    best = Math.max(best, hit);
  }
  return best;
}

function dedupe(leads) {
  const seen = new Set();
  return leads.filter((l) => {
    const key = (l.email || `${l.first_name} ${l.last_name} ${l.domain}`).toLowerCase().trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function fromApollo(target, wanted) {
  const out = [];
  for (let page = 1; page <= 3 && out.length < wanted; page++) {
    const people = await apollo.searchPeople(target, { perPage: Math.min(25, wanted * 2), page });
    if (!people.length) break;
    out.push(...people.filter((p) => p.first_name && p.company));
  }
  return out;
}

async function fromHunter(target, wanted) {
  const companies = await hunter.discoverCompanies(target, { limit: Math.min(20, Math.max(5, Math.ceil(wanted / 1.5))) });
  const out = [];
  for (const c of companies) {
    if (out.length >= wanted * 1.5) break;
    try {
      const people = await hunter.domainSearch(c.domain, { limit: 10 });
      const ranked = people
        .map((p) => ({ ...p, industry: p.industry || c.industry, _score: titleScore(p.title, target.titles) }))
        .filter((p) => p.first_name && p._score >= 0.5)
        .sort((a, b) => b._score - a._score)
        .slice(0, 2);
      out.push(...ranked.map(({ _score, ...p }) => p));
    } catch (err) {
      if (err.status === 429) break;
    }
  }
  return out;
}

export function availableSources() {
  return { apollo: Boolean(config.leads.apolloKey), hunter: Boolean(config.leads.hunterKey) };
}

/** Finds leads for a campaign and saves them with status "found". */
export async function researchLeads(campaignId) {
  const campaign = await db.campaigns.get(campaignId);
  if (!campaign) throw new Error('Campaign not found');
  const target = campaign.target || {};
  const wanted = Math.min(Math.max(Number(target.leadCount) || 15, 1), 100);

  await db.campaigns.update(campaignId, { status: 'researching' });
  await logEvent({ campaignId, agent: 'research', action: 'search_started', detail: describeTarget(target) });

  const errors = [];
  let found = [];
  if (config.leads.apolloKey) {
    try {
      found = await fromApollo(target, wanted);
    } catch (err) {
      errors.push(
        err.status === 403
          ? 'Apollo: your Apollo plan does not allow people search through the API (the free plan blocks it).'
          : `Apollo: ${err.message}`,
      );
    }
  }
  if (found.length < wanted && config.leads.hunterKey) {
    try {
      found = found.concat(await fromHunter(target, wanted - found.length));
    } catch (err) {
      errors.push(`Hunter: ${err.message}`);
    }
  }
  if (!found.length && errors.length && !config.leads.hunterKey) {
    errors.push('Add a Hunter.io key, or import a CSV of leads.');
  }
  if (!config.leads.apolloKey && !config.leads.hunterKey) {
    errors.push('No lead database key is set. Add APOLLO_API_KEY or HUNTER_API_KEY, or import a CSV.');
  }

  const existing = await db.leads.find({ campaign_id: campaignId });
  const known = new Set(existing.map((l) => (l.email || `${l.first_name} ${l.last_name} ${l.domain}`).toLowerCase()));
  const fresh = dedupe(found)
    .filter((l) => !known.has((l.email || `${l.first_name} ${l.last_name} ${l.domain}`).toLowerCase()))
    .sort((a, b) => titleScore(b.title, target.titles) - titleScore(a.title, target.titles))
    .slice(0, wanted)
    .map((l) => ({ ...l, campaign_id: campaignId, status: 'found' }));

  const saved = await db.leads.insert(fresh);
  const status = saved.length || existing.length ? 'awaiting_lead_approval' : 'draft';
  await db.campaigns.update(campaignId, { status });
  await logEvent({
    campaignId,
    agent: 'research',
    action: 'search_finished',
    detail: `Found ${saved.length} new leads.${errors.length ? ` Problems: ${errors.join(' ')}` : ''}`,
  });
  return { added: saved.length, errors };
}

/** Saves leads from an uploaded CSV (already parsed into rows). */
export async function importLeads(campaignId, rows) {
  const pick = (r, ...keys) => {
    for (const k of keys) {
      const hit = Object.keys(r).find((x) => x.toLowerCase().replace(/[^a-z]/g, '') === k);
      if (hit && String(r[hit]).trim()) return String(r[hit]).trim();
    }
    return '';
  };
  const leads = rows
    .map((r) => {
      const full = pick(r, 'name', 'fullname');
      const [fn, ...ln] = full.split(' ');
      return {
        first_name: pick(r, 'firstname', 'first') || fn || '',
        last_name: pick(r, 'lastname', 'last', 'surname') || ln.join(' '),
        title: pick(r, 'title', 'jobtitle', 'position', 'role'),
        company: pick(r, 'company', 'companyname', 'organization', 'organisation'),
        domain: apollo.cleanDomain(pick(r, 'domain', 'website', 'companywebsite', 'url')),
        email: pick(r, 'email', 'emailaddress', 'workemail').toLowerCase(),
        linkedin_url: pick(r, 'linkedin', 'linkedinurl', 'personlinkedinurl'),
        location: pick(r, 'location', 'city', 'country'),
        industry: pick(r, 'industry'),
        company_size: pick(r, 'companysize', 'employees', 'headcount'),
        source: 'csv',
      };
    })
    .filter((l) => l.first_name && (l.email || l.domain));
  const existing = await db.leads.find({ campaign_id: campaignId });
  const known = new Set(existing.map((l) => (l.email || '').toLowerCase()).filter(Boolean));
  const fresh = dedupe(leads)
    .filter((l) => !l.email || !known.has(l.email))
    .map((l) => ({ ...l, campaign_id: campaignId, status: 'found' }));
  const saved = await db.leads.insert(fresh);
  if (saved.length) await db.campaigns.update(campaignId, { status: 'awaiting_lead_approval' });
  await logEvent({ campaignId, agent: 'research', action: 'csv_import', detail: `Imported ${saved.length} leads from CSV.` });
  return { added: saved.length, skipped: rows.length - saved.length };
}

export function describeTarget(t = {}) {
  return [
    t.titles?.length ? t.titles.join(', ') : 'any role',
    t.industry ? `in ${t.industry}` : '',
    t.companySizes?.length ? `(${t.companySizes.join(', ')} employees)` : '',
    t.locations?.length ? `based in ${t.locations.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}
