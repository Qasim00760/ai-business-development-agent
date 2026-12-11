// Apollo.io lead search. Docs: https://docs.apollo.io/reference/people-api-search
import config from '../config.js';
import { fetchJson } from '../http.js';

const BASE = 'https://api.apollo.io/api/v1';

const SIZE_RANGES = {
  '1-10': '1,10',
  '11-50': '11,50',
  '51-200': '51,200',
  '201-500': '201,500',
  '501-1000': '501,1000',
  '1001-5000': '1001,5000',
  '5001+': '5001,1000000',
};

function headers() {
  return { 'x-api-key': config.leads.apolloKey, 'Cache-Control': 'no-cache' };
}

export async function searchPeople(target, { perPage = 25, page = 1 } = {}) {
  const body = {
    page,
    per_page: perPage,
    person_titles: target.titles || [],
    include_similar_titles: true,
    person_locations: target.locations || [],
    organization_num_employees_ranges: (target.companySizes || []).map((s) => SIZE_RANGES[s]).filter(Boolean),
    q_keywords: [target.industry, ...(target.keywords || [])].filter(Boolean).join(' ') || undefined,
  };
  const data = await fetchJson(`${BASE}/mixed_people/api_search`, { method: 'POST', headers: headers(), body });
  const people = data.people || data.contacts || [];
  return people.map((p) => ({
    external_id: p.id,
    first_name: p.first_name || '',
    last_name: p.last_name || p.last_name_obfuscated || '',
    title: p.title || '',
    seniority: p.seniority || '',
    company: p.organization?.name || p.organization_name || '',
    domain: cleanDomain(p.organization?.primary_domain || p.organization?.website_url || ''),
    industry: p.organization?.industry || target.industry || '',
    company_size: p.organization?.estimated_num_employees ? String(p.organization.estimated_num_employees) : '',
    location: [p.city, p.state, p.country].filter(Boolean).join(', '),
    linkedin_url: p.linkedin_url || '',
    email: p.email && !p.email.includes('email_not_unlocked') ? p.email : '',
    email_status: p.email_status || '',
    source: 'apollo',
  }));
}

// Reveals the work email of one person found by search. Uses Apollo credits.
export async function matchPerson(lead) {
  const body = lead.external_id
    ? { id: lead.external_id, reveal_personal_emails: false }
    : { first_name: lead.first_name, last_name: lead.last_name, domain: lead.domain, reveal_personal_emails: false };
  const data = await fetchJson(`${BASE}/people/match`, { method: 'POST', headers: headers(), body });
  const p = data.person || {};
  return {
    email: p.email && !String(p.email).includes('email_not_unlocked') ? p.email : '',
    email_status: p.email_status || '',
    last_name: p.last_name || lead.last_name,
    linkedin_url: p.linkedin_url || lead.linkedin_url,
    headline: p.headline || '',
    employment: (p.employment_history || []).slice(0, 3).map((e) => `${e.title || ''} at ${e.organization_name || ''}`.trim()),
    company_description: p.organization?.short_description || '',
    company_keywords: (p.organization?.keywords || []).slice(0, 10),
    company_founded: p.organization?.founded_year || null,
  };
}

export function cleanDomain(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .trim();
}
