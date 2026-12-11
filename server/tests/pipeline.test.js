// End-to-end test of the agent pipeline with the outside services replaced by stubs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bda-test-'));
process.chdir(dir);
for (const k of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'GROQ_API_KEY', 'GEMINI_API_KEY', 'APOLLO_API_KEY', 'HUNTER_API_KEY', 'GMAIL_ADDRESS', 'GMAIL_APP_PASSWORD', 'CALCOM_API_KEY']) delete process.env[k];
process.env.GMAIL_ADDRESS = 'outreach@example.com';

const { default: db } = await import('../lib/db.js');
const { setTestModel } = await import('../lib/llm.js');
const { setTestTransport } = await import('../lib/mailer.js');
const { setTestCalendar } = await import('../lib/calendar.js');
const { setResearchTools, enrichBatch } = await import('../agents/enrichment.js');
const { importLeads } = await import('../agents/research.js');
const { createSample, approveSample, draftBatch } = await import('../agents/outreach.js');
const { launchCampaign, sendDue } = await import('../agents/sender.js');
const { scheduleFollowUps } = await import('../agents/followup.js');
const { handleIncoming } = await import('../agents/replies.js');
const { buildReport } = await import('../agents/report.js');
const { planSendTimes, localParts } = await import('../lib/time.js');
const { findStyleProblems } = await import('../lib/writing.js');

const sent = [];
setTestTransport(async (mail) => sent.push(mail));
setResearchTools({ readCompanySite: async (d) => ({ url: `https://${d}`, title: 'Shop', description: 'Clothing brand', text: 'We make linen shirts.' }), recentNews: async () => [] });
setTestCalendar({
  findOpenSlots: async () => ['2030-01-07T06:00:00.000Z', '2030-01-08T07:00:00.000Z', '2030-01-09T09:00:00.000Z'],
  bookMeeting: async ({ start }) => ({ uid: 'bk_1', start, end: null, meetingUrl: 'https://cal.com/video/abc' }),
});

setTestModel(async ({ system, user }) => {
  if (system.includes('sales researcher')) return { summary: 'Runs marketing at a small linen brand.', signals: ['hiring'], hooks: ['new summer line'], priority: 4, priority_reason: 'Good fit.' };
  if (system.includes('first-touch')) return { subject: 'your summer line', body: 'Hi Sara,\n\nSaw the new summer line. We help small brands get more repeat buyers from email. Open to a short call next week?\n\nAli' };
  if (system.includes('follow up')) return { body: 'Hi Sara,\n\nOne idea: a simple welcome series often lifts repeat orders for brands your size. Worth a quick chat?\n\nAli' };
  if (system.includes('You sort replies')) {
    if (/sounds good|interested/i.test(user)) return { type: 'interested', note: 'Wants to talk.', question: '' };
    if (/how much|price/i.test(user)) return { type: 'question', note: 'Asked about price.', question: 'How much does it cost?' };
    return { type: 'not_interested', note: 'Said no.', question: '' };
  }
  if (system.includes('replied with interest')) return { body: 'Hi Sara,\n\nThanks. A few quick questions:\n1. Budget?\n2. Timeline?\n3. Team size?\n\nAli' };
  if (system.includes('good fit')) return { answers: { 'Budget?': '500 a month' }, fit: 'yes', reason: 'Budget and timeline fit.', missing: [] };
  if (system.includes('numbered meeting times')) return { choice: 2, proposed: '', note: 'Picked option 2.' };
  if (system.includes('answer a prospect')) return { body: 'Hi Omar,\n\nPlans start at 300 a month. Want me to walk you through it on a call?\n\nAli' };
  throw new Error(`Unexpected prompt: ${system.slice(0, 60)}`);
});

test('time planner keeps emails inside the window and under the daily limit', () => {
  const settings = { timeZone: 'Asia/Karachi', sendWindowStart: 9, sendWindowEnd: 17, dailyLimit: 5, minGapMinutes: 6, maxGapMinutes: 18 };
  const times = planSendTimes(12, settings, { from: new Date('2030-01-07T03:00:00Z'), random: () => 0.5 });
  assert.equal(times.length, 12);
  const perDay = {};
  for (const t of times) {
    const p = localParts(new Date(t), 'Asia/Karachi');
    assert.ok(p.hour >= 9 && p.hour < 17, `hour ${p.hour} outside window`);
    assert.ok(!['Sat', 'Sun'].includes(p.weekday));
    perDay[p.day] = (perDay[p.day] || 0) + 1;
  }
  assert.ok(Object.values(perDay).every((n) => n <= 5));
  for (let i = 1; i < times.length; i++) assert.ok(new Date(times[i]) > new Date(times[i - 1]));
});

test('style checker flags machine-sounding writing', () => {
  assert.deepEqual(findStyleProblems('Hi Sam, a quick idea for your team.'), []);
  assert.ok(findStyleProblems('We leverage cutting-edge AI!').length >= 2);
});

test('full pipeline: import, enrich, sample, send, follow up, reply, qualify, book', async () => {
  const [campaign] = await db.campaigns.insert({
    name: 'Clothing brands',
    status: 'draft',
    offer: 'Email marketing for small clothing brands.',
    target: { industry: 'Apparel', titles: ['Marketing Manager'] },
    sender: { name: 'Ali Khan', company: 'Mailwise', repEmail: 'rep@example.com' },
    qualification: { questions: ['Budget?', 'Timeline?', 'Team size?'], criteria: 'Budget over 200 a month' },
    settings: { timeZone: 'Asia/Karachi', followupDays: 3, dailyLimit: 25 },
  });

  const imported = await importLeads(campaign.id, [
    { 'First Name': 'Sara', 'Last Name': 'Ahmed', Title: 'Marketing Manager', Company: 'Linen Co', Email: 'sara@linen.example', Website: 'linen.example' },
    { 'First Name': 'Omar', 'Last Name': 'Raza', Title: 'Head of Marketing', Company: 'Thread Lab', Email: 'omar@thread.example', Website: 'thread.example' },
    { 'First Name': 'Hina', 'Last Name': 'Ali', Title: 'Marketing Lead', Company: 'Loom', Email: 'hina@loom.example', Website: 'loom.example' },
    { 'First Name': 'No', 'Last Name': 'Email' },
  ]);
  assert.equal(imported.added, 3);

  const leads = await db.leads.find({ campaign_id: campaign.id });
  for (const l of leads) await db.leads.update(l.id, { status: 'approved' });
  await db.campaigns.update(campaign.id, { status: 'enriching' });
  let r = await enrichBatch(campaign.id, { batch: 10 });
  assert.equal(r.remaining, 0);
  assert.equal(await db.leads.count({ campaign_id: campaign.id, status: 'enriched' }), 3);

  const sample = await createSample(campaign.id);
  assert.match(sample.body, /no thanks/);
  await approveSample(campaign.id, {});
  r = await draftBatch(campaign.id, { batch: 10 });
  assert.equal(r.remaining, 0);

  const launched = await launchCampaign(campaign.id);
  assert.equal(launched.scheduled, 3);
  const res = await sendDue({ now: new Date(Date.now() + 30 * 24 * 3600 * 1000) });
  assert.equal(res.sent, 3);
  assert.equal(sent.length, 3);
  assert.ok(sent.every((m) => !m.inReplyTo));

  // Three days of silence from Hina: one follow up in the same thread.
  const hina = (await db.leads.find({ email: 'hina@loom.example' }))[0];
  await db.leads.update(hina.id, { last_contacted_at: new Date(Date.now() - 4 * 24 * 3600 * 1000).toISOString() });
  const fu = await scheduleFollowUps({ now: new Date() });
  assert.equal(fu.written, 1);
  await sendDue({ now: new Date(Date.now() + 30 * 24 * 3600 * 1000) });
  const followMail = sent[sent.length - 1];
  assert.equal(followMail.to, 'hina@loom.example');
  assert.ok(followMail.inReplyTo, 'follow up should be threaded');
  assert.match(followMail.subject, /^Re: /);

  // Sara replies with interest, answers questions, picks a time.
  const sara = (await db.leads.find({ email: 'sara@linen.example' }))[0];
  const saraFirst = (await db.messages.find({ lead_id: sara.id, kind: 'first' }))[0];
  await handleIncoming({ messageId: '<r1@x>', inReplyTo: saraFirst.message_id, from: 'sara@linen.example', subject: 'Re: your summer line', text: 'Sounds good, tell me more.', date: new Date().toISOString() });
  assert.equal((await db.leads.get(sara.id)).status, 'qualifying');
  await handleIncoming({ messageId: '<r2@x>', inReplyTo: '<whatever@x>', from: 'sara@linen.example', subject: 'Re: your summer line', text: 'Budget 500 a month, next month, team of 4.', date: new Date().toISOString() });
  assert.equal((await db.leads.get(sara.id)).status, 'scheduling');
  await handleIncoming({ messageId: '<r3@x>', from: 'sara@linen.example', subject: 'Re: your summer line', text: '2 works for me', date: new Date().toISOString() });
  assert.equal((await db.leads.get(sara.id)).status, 'meeting_booked');
  const meetings = await db.meetings.find({ lead_id: sara.id });
  assert.equal(meetings.length, 1);
  assert.equal(meetings[0].start_time, '2030-01-08T07:00:00.000Z');
  assert.ok(sent.some((m) => m.to === 'rep@example.com'), 'rep should be notified');

  // Omar asks a question: answer waits for the owner.
  const omar = (await db.leads.find({ email: 'omar@thread.example' }))[0];
  await handleIncoming({ messageId: '<r4@x>', from: 'omar@thread.example', subject: 'Re: hi', text: 'How much does it cost?', date: new Date().toISOString() });
  assert.equal((await db.leads.get(omar.id)).status, 'question');
  const review = await db.messages.find({ lead_id: omar.id, status: 'needs_review' });
  assert.equal(review.length, 1);
  assert.equal(review[0].kind, 'answer');

  // An out of office message does not count as a reply.
  await handleIncoming({ messageId: '<r5@x>', from: 'hina@loom.example', subject: 'Out of office', text: 'I am away until Monday.', autoSubmitted: true, date: new Date().toISOString() });
  assert.equal((await db.leads.get(hina.id)).status, 'followed_up');

  const report = await buildReport(campaign.id);
  assert.equal(report.funnel.found, 3);
  assert.equal(report.funnel.contacted, 3);
  assert.equal(report.funnel.replied, 2);
  assert.equal(report.funnel.meetings, 1);
});
