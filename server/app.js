import express from 'express';
import crypto from 'node:crypto';
import db, { getState } from './lib/db.js';
import config, { connectionStatus } from './lib/config.js';
import { logEvent } from './lib/log.js';
import { researchLeads, importLeads, availableSources } from './agents/research.js';
import { enrichBatch } from './agents/enrichment.js';
import { createSample, approveSample, draftBatch } from './agents/outreach.js';
import { launchCampaign, deliver, DEFAULT_SETTINGS } from './agents/sender.js';
import { buildReport, loadReportRows, reportFromRows } from './agents/report.js';
import { bookAndConfirm } from './agents/scheduling.js';
import { DEFAULT_QUESTIONS } from './agents/qualification.js';
import { tick } from './worker.js';
import { verifySending } from './lib/mailer.js';
import { verifyReading } from './lib/mailbox.js';

const app = express();
app.use(express.json({ limit: '2mb' }));

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// The dashboard is protected by one owner password when ADMIN_PASSWORD is set.
function requireOwner(req, res, next) {
  if (!config.adminPassword) return next();
  const given = req.get('x-owner-key') || '';
  if (given && safeEqual(given, config.adminPassword)) return next();
  return res.status(401).json({ error: 'Sign in required' });
}

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => {
    console.error(err);
    res.status(err.status && err.status < 500 ? err.status : 500).json({ error: err.message });
  });

function notFound(what = 'Item') {
  const err = new Error(`${what} not found`);
  err.status = 404;
  return err;
}

async function getCampaign(id) {
  const c = await db.campaigns.get(id);
  if (!c) throw notFound('Campaign');
  return c;
}

// API answers change all the time, so browsers and the CDN must not keep copies.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Public
app.get('/api/health', wrap(async (req, res) => {
  res.json({ ok: true, database: db.mode, authRequired: Boolean(config.adminPassword) });
}));

// Background jobs: called by Supabase Cron with the CRON_SECRET, or by the owner.
app.post('/api/worker/tick', wrap(async (req, res) => {
  const auth = req.get('authorization') || '';
  const cronOk = config.cronSecret && safeEqual(auth, `Bearer ${config.cronSecret}`);
  const ownerOk = !config.adminPassword || safeEqual(req.get('x-owner-key') || '', config.adminPassword);
  if (!cronOk && !ownerOk) return res.status(401).json({ error: 'Not allowed' });
  res.json(await tick());
}));

app.use('/api', requireOwner);

app.get('/api/session', wrap(async (req, res) => {
  res.json({
    connections: connectionStatus(),
    sources: availableSources(),
    database: db.mode,
    senderEmail: config.mail.user,
    lastTick: await getState('last_tick'),
    defaults: { settings: DEFAULT_SETTINGS, questions: DEFAULT_QUESTIONS, timeZone: config.calendar.timeZone },
  });
}));

app.get('/api/overview', wrap(async (req, res) => {
  const [campaigns, report, events, approvals, meetings] = await Promise.all([
    db.campaigns.find({}, { order: 'created_at', ascending: false }),
    buildReport(null),
    db.events.find({}, { order: 'created_at', ascending: false, limit: 12 }),
    db.messages.count({ status: 'needs_review' }),
    db.meetings.find({}, { order: 'start_time', ascending: true }),
  ]);
  const upcoming = meetings.filter((m) => new Date(m.start_time) > new Date()).slice(0, 5);
  const leadIds = [...new Set(upcoming.map((m) => m.lead_id).filter(Boolean))];
  const leads = leadIds.length ? await db.leads.find({ id: leadIds }, { order: null, columns: 'id,first_name,last_name,company,title' }) : [];
  const leadMap = Object.fromEntries(leads.map((l) => [l.id, l]));
  res.json({
    campaigns,
    report,
    events,
    approvals,
    upcoming: upcoming.map((m) => ({ ...m, lead: leadMap[m.lead_id] || null })),
  });
}));

// Campaigns
app.get('/api/campaigns', wrap(async (req, res) => {
  // One query per table for all campaigns, then split by campaign in memory.
  const [campaigns, rows] = await Promise.all([db.campaigns.find({}, { order: 'created_at', ascending: false }), loadReportRows(null)]);
  const pick = (list, id) => list.filter((r) => r.campaign_id === id);
  res.json(
    campaigns.map((c) => ({
      ...c,
      report: reportFromRows({ leads: pick(rows.leads, c.id), messages: pick(rows.messages, c.id), meetings: pick(rows.meetings, c.id) }),
    })),
  );
}));

function cleanList(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return String(v || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function campaignInput(body, existing = {}) {
  const t = body.target || {};
  return {
    name: String(body.name || existing.name || '').trim() || 'Untitled campaign',
    offer: String(body.offer ?? existing.offer ?? '').trim(),
    target: {
      industry: String(t.industry || '').trim(),
      keywords: cleanList(t.keywords),
      titles: cleanList(t.titles),
      companySizes: cleanList(t.companySizes),
      locations: cleanList(t.locations),
      leadCount: Math.min(100, Math.max(1, Number(t.leadCount) || 15)),
    },
    sender: {
      name: String(body.sender?.name || '').trim(),
      role: String(body.sender?.role || '').trim(),
      company: String(body.sender?.company || '').trim(),
      repEmail: String(body.sender?.repEmail || '').trim(),
    },
    qualification: {
      questions: cleanList(body.qualification?.questions || []).length ? body.qualification.questions.map((q) => String(q).trim()).filter(Boolean) : DEFAULT_QUESTIONS,
      criteria: String(body.qualification?.criteria || '').trim(),
    },
    settings: { ...DEFAULT_SETTINGS, ...(existing.settings || {}), ...(body.settings || {}) },
  };
}

app.post('/api/campaigns', wrap(async (req, res) => {
  const input = campaignInput(req.body);
  if (!input.offer) return res.status(400).json({ error: 'Describe what you are offering.' });
  if (!input.target.titles.length) return res.status(400).json({ error: 'Add at least one job title to reach.' });
  const [campaign] = await db.campaigns.insert({ ...input, status: 'draft' });
  await logEvent({ campaignId: campaign.id, agent: 'owner', action: 'campaign_created', detail: campaign.name });
  res.status(201).json(campaign);
}));

app.get('/api/campaigns/:id', wrap(async (req, res) => {
  const campaign = await getCampaign(req.params.id);
  const [report, sample] = await Promise.all([
    buildReport(campaign.id),
    campaign.sample_message_id ? db.messages.get(campaign.sample_message_id) : null,
  ]);
  const sampleLead = sample ? await db.leads.get(sample.lead_id) : null;
  const approvals = await db.messages.count({ campaign_id: campaign.id, status: 'needs_review' });
  res.json({ ...campaign, report, sample: sample ? { ...sample, lead: sampleLead } : null, approvals });
}));

app.patch('/api/campaigns/:id', wrap(async (req, res) => {
  const campaign = await getCampaign(req.params.id);
  const input = campaignInput({ ...campaign, ...req.body, target: req.body.target || campaign.target, sender: req.body.sender || campaign.sender, qualification: req.body.qualification || campaign.qualification }, campaign);
  res.json(await db.campaigns.update(campaign.id, input));
}));

app.delete('/api/campaigns/:id', wrap(async (req, res) => {
  await getCampaign(req.params.id);
  await db.campaigns.remove(req.params.id);
  res.json({ ok: true });
}));

app.post('/api/campaigns/:id/research', wrap(async (req, res) => {
  await getCampaign(req.params.id);
  res.json(await researchLeads(req.params.id));
}));

app.post('/api/campaigns/:id/import', wrap(async (req, res) => {
  await getCampaign(req.params.id);
  const rows = Array.isArray(req.body.rows) ? req.body.rows.slice(0, 500) : [];
  if (!rows.length) return res.status(400).json({ error: 'The file has no rows.' });
  res.json(await importLeads(req.params.id, rows));
}));

app.get('/api/campaigns/:id/leads', wrap(async (req, res) => {
  const filter = { campaign_id: req.params.id };
  if (req.query.status) filter.status = String(req.query.status).split(',');
  res.json(await db.leads.find(filter, { order: 'created_at' }));
}));

app.post('/api/campaigns/:id/leads/review', wrap(async (req, res) => {
  const campaign = await getCampaign(req.params.id);
  const approve = Array.isArray(req.body.approve) ? req.body.approve : [];
  const reject = Array.isArray(req.body.reject) ? req.body.reject : [];
  for (const id of approve) {
    const l = await db.leads.get(id);
    if (l?.campaign_id === campaign.id && ['found', 'rejected'].includes(l.status)) await db.leads.update(id, { status: 'approved' });
  }
  for (const id of reject) {
    const l = await db.leads.get(id);
    if (l?.campaign_id === campaign.id && ['found', 'approved'].includes(l.status)) await db.leads.update(id, { status: 'rejected' });
  }
  const approved = await db.leads.count({ campaign_id: campaign.id, status: 'approved' });
  if (req.body.finish && approved) {
    await db.campaigns.update(campaign.id, { status: 'enriching' });
    await logEvent({ campaignId: campaign.id, agent: 'owner', action: 'leads_approved', detail: `${approved} leads approved for research.` });
  }
  res.json({ approved, rejected: reject.length });
}));

app.post('/api/campaigns/:id/enrich', wrap(async (req, res) => {
  const campaign = await getCampaign(req.params.id);
  const result = await enrichBatch(campaign.id, { batch: 3 });
  if (!result.remaining) {
    const ready = await db.leads.count({ campaign_id: campaign.id, status: 'enriched' });
    if (ready && !campaign.sample_message_id) {
      await createSample(campaign.id);
      result.sampleReady = true;
    } else if (!ready && !campaign.sample_message_id) {
      await db.campaigns.update(campaign.id, { status: 'awaiting_lead_approval' });
      result.noEmails = true;
    }
  }
  res.json(result);
}));

app.post('/api/campaigns/:id/sample', wrap(async (req, res) => {
  await getCampaign(req.params.id);
  res.json(await createSample(req.params.id, { feedback: String(req.body.feedback || '').trim() || undefined }));
}));

app.post('/api/campaigns/:id/sample/approve', wrap(async (req, res) => {
  await getCampaign(req.params.id);
  await approveSample(req.params.id, { subject: req.body.subject, body: req.body.body });
  res.json({ ok: true });
}));

app.post('/api/campaigns/:id/draft', wrap(async (req, res) => {
  await getCampaign(req.params.id);
  res.json(await draftBatch(req.params.id, { batch: 3 }));
}));

app.post('/api/campaigns/:id/launch', wrap(async (req, res) => {
  await getCampaign(req.params.id);
  res.json(await launchCampaign(req.params.id));
}));

// Checks the Gmail login for sending and for reading replies, without sending anything.
app.post('/api/email/check', wrap(async (req, res) => {
  const [sending, reading] = await Promise.all([verifySending(), verifyReading()]);
  res.json({ sending, reading });
}));

// Puts emails that failed back in the queue, a few minutes apart.
app.post('/api/campaigns/:id/retry-failed', wrap(async (req, res) => {
  const campaign = await getCampaign(req.params.id);
  const failed = await db.messages.find({ campaign_id: campaign.id, status: 'failed' });
  const gapMs = 2 * 60 * 1000;
  let i = 0;
  for (const m of failed) {
    await db.messages.update(m.id, { status: 'scheduled', scheduled_at: new Date(Date.now() + i * gapMs).toISOString(), error: null });
    i += 1;
  }
  await logEvent({ campaignId: campaign.id, agent: 'owner', action: 'retry_failed', detail: `${failed.length} failed emails queued again.` });
  res.json({ queued: failed.length });
}));

app.post('/api/campaigns/:id/pause', wrap(async (req, res) => {
  const campaign = await getCampaign(req.params.id);
  const scheduled = await db.messages.find({ campaign_id: campaign.id, status: 'scheduled' });
  for (const m of scheduled) await db.messages.update(m.id, { status: 'paused' });
  await db.campaigns.update(campaign.id, { status: 'paused' });
  await logEvent({ campaignId: campaign.id, agent: 'owner', action: 'paused', detail: `${scheduled.length} scheduled emails on hold.` });
  res.json({ paused: scheduled.length });
}));

app.post('/api/campaigns/:id/resume', wrap(async (req, res) => {
  const campaign = await getCampaign(req.params.id);
  const held = await db.messages.find({ campaign_id: campaign.id, status: 'paused' });
  const now = Date.now();
  for (const m of held) {
    const when = new Date(Math.max(now + 5 * 60 * 1000, new Date(m.scheduled_at).getTime())).toISOString();
    await db.messages.update(m.id, { status: 'scheduled', scheduled_at: when });
  }
  await db.campaigns.update(campaign.id, { status: 'running' });
  await logEvent({ campaignId: campaign.id, agent: 'owner', action: 'resumed', detail: `${held.length} emails back on schedule.` });
  res.json({ resumed: held.length });
}));

app.get('/api/campaigns/:id/messages', wrap(async (req, res) => {
  const messages = await db.messages.find({ campaign_id: req.params.id }, { order: 'created_at', ascending: false });
  res.json(messages);
}));

app.get('/api/campaigns/:id/events', wrap(async (req, res) => {
  res.json(await db.events.find({ campaign_id: req.params.id }, { order: 'created_at', ascending: false, limit: 200 }));
}));

// Leads
app.get('/api/leads/:id', wrap(async (req, res) => {
  const lead = await db.leads.get(req.params.id);
  if (!lead) throw notFound('Lead');
  const [messages, events, meetings] = await Promise.all([
    db.messages.find({ lead_id: lead.id }, { order: 'created_at' }),
    db.events.find({ lead_id: lead.id }, { order: 'created_at', ascending: false }),
    db.meetings.find({ lead_id: lead.id }),
  ]);
  res.json({ ...lead, messages, events, meetings });
}));

app.post('/api/leads/:id/book', wrap(async (req, res) => {
  const lead = await db.leads.get(req.params.id);
  if (!lead) throw notFound('Lead');
  const campaign = await getCampaign(lead.campaign_id);
  if (!req.body.start) return res.status(400).json({ error: 'Pick a start time.' });
  const [lastIn] = await db.messages.find({ lead_id: lead.id, direction: 'in' }, { order: 'created_at', ascending: false, limit: 1 });
  res.json(await bookAndConfirm(lead, campaign, req.body.start, lastIn));
}));

// Inbox and approvals
async function attachLeads(messages) {
  const ids = [...new Set(messages.map((m) => m.lead_id).filter(Boolean))];
  // One query for all leads and one for campaign names, instead of one query per lead.
  const [leads, campaigns] = await Promise.all([
    ids.length ? db.leads.find({ id: ids }, { order: null }) : [],
    db.campaigns.find({}, { order: null, columns: 'id,name' }),
  ]);
  const map = Object.fromEntries(leads.map((l) => [l.id, l]));
  const cmap = Object.fromEntries(campaigns.map((c) => [c.id, c.name]));
  return messages.map((m) => ({ ...m, lead: map[m.lead_id] || null, campaign_name: cmap[m.campaign_id] || '' }));
}

app.get('/api/inbox', wrap(async (req, res) => {
  const filter = { direction: 'in' };
  if (req.query.type) filter.classification = String(req.query.type);
  const messages = await db.messages.find(filter, { order: 'created_at', ascending: false, limit: 200 });
  res.json(await attachLeads(messages));
}));

app.get('/api/approvals', wrap(async (req, res) => {
  const messages = await db.messages.find({ status: 'needs_review' }, { order: 'created_at', ascending: false });
  res.json(await attachLeads(messages));
}));

app.post('/api/messages/:id/approve', wrap(async (req, res) => {
  const msg = await db.messages.get(req.params.id);
  if (!msg) throw notFound('Message');
  if (msg.direction === 'in') {
    await db.messages.update(msg.id, { status: 'received', classification_note: `${msg.classification_note || ''} (handled by owner)`.trim() });
    return res.json({ ok: true });
  }
  const patch = { subject: req.body.subject?.trim() || msg.subject, body: req.body.body?.trim() || msg.body, classification_note: null };
  if (msg.kind === 'first') {
    await db.messages.update(msg.id, { ...patch, status: 'approved' });
    return res.json({ ok: true });
  }
  await db.messages.update(msg.id, { ...patch, status: 'approved' });
  await deliver({ ...msg, ...patch });
  await logEvent({ campaignId: msg.campaign_id, leadId: msg.lead_id, agent: 'owner', action: 'answer_sent', detail: patch.subject });
  res.json({ ok: true, sent: true });
}));

app.post('/api/messages/:id/discard', wrap(async (req, res) => {
  const msg = await db.messages.get(req.params.id);
  if (!msg) throw notFound('Message');
  if (msg.direction === 'in') await db.messages.update(msg.id, { status: 'received' });
  else await db.messages.update(msg.id, { status: 'discarded' });
  res.json({ ok: true });
}));

app.get('/api/meetings', wrap(async (req, res) => {
  const meetings = await db.meetings.find({}, { order: 'start_time', ascending: true });
  res.json(await attachLeads(meetings));
}));

app.get('/api/report', wrap(async (req, res) => {
  res.json(await buildReport(req.query.campaign || null));
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

export default app;
