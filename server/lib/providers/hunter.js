// Hunter.io: company discovery, domain search and email finder. Docs: https://hunter.io/api-documentation
import config from '../config.js';
import { fetchJson } from '../http.js';
import { cleanDomain } from './apollo.js';

const BASE = 'https://api.hunter.io/v2';
const key = () => encodeURIComponent(config.leads.hunterKey);

const SIZE_TO_HEADCOUNT = {
  '1-10': '1-10',
  '11-50': '11-50',
  '51-200': '51-200',
  '201-500': '201-500',
  '501-1000': '501-1000',
  '1001-5000': '1001-5000',
  '5001+': '5001-10000',
};

// Finds companies that match the target list. Returns domains.
export async function discoverCompanies(target, { limit = 10 } = {}) {
  const query = [
    target.industry,
    target.keywords?.length ? `companies working on ${target.keywords.join(', ')}` : '',
    target.locations?.length ? `in ${target.locations.join(' or ')}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const body = { query: query || 'small businesses', limit };
  const sizes = (target.companySizes || []).map((s) => SIZE_TO_HEADCOUNT[s]).filter(Boolean);
  if (sizes.length) body.headcount = sizes;
  const data = await fetchJson(`${BASE}/discover?api_key=${key()}`, { method: 'POST', body });
  return (data.data || []).map((c) => ({
    domain: cleanDomain(c.domain),
    company: c.organization || c.name || c.domain,
    industry: target.industry || '',
  }));
}

// Lists people at one company. Free plans see a limited number of results.
export async function domainSearch(domain, { limit = 10, seniority, department } = {}) {
  const params = new URLSearchParams({ domain, limit: String(limit), api_key: config.leads.hunterKey, type: 'personal' });
  if (seniority) params.set('seniority', seniority);
  if (department) params.set('department', department);
  const data = await fetchJson(`${BASE}/domain-search?${params}`);
  const org = data.data || {};
  return (org.emails || []).map((e) => ({
    first_name: e.first_name || '',
    last_name: e.last_name || '',
    title: e.position || '',
    seniority: e.seniority || '',
    company: org.organization || domain,
    domain,
    industry: org.industry || '',
    company_size: org.headcount || '',
    location: [org.city, org.country].filter(Boolean).join(', '),
    linkedin_url: e.linkedin || '',
    email: e.value || '',
    email_status: e.verification?.status || (e.confidence >= 90 ? 'likely' : 'unverified'),
    source: 'hunter',
  }));
}

export async function findEmail({ first_name, last_name, domain }) {
  const params = new URLSearchParams({ domain, first_name, last_name, api_key: config.leads.hunterKey });
  const data = await fetchJson(`${BASE}/email-finder?${params}`);
  const d = data.data || {};
  return { email: d.email || '', email_status: d.verification?.status || (d.score >= 90 ? 'likely' : 'unverified') };
}
