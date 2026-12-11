import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { ErrorNote, Field, PageHeader, Spinner } from '../components/ui';
import TagInput from '../components/TagInput';

const SIZES = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1001-5000', '5001+'];
const ZONES = ['Asia/Karachi', 'Asia/Dubai', 'Asia/Riyadh', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Australia/Sydney', 'UTC'];

function Section({ number, title, text, children }) {
  return (
    <section className="card grid gap-6 p-6 md:grid-cols-[220px_1fr]">
      <div>
        <p className="text-xs font-semibold text-brand">Step {number}</p>
        <h2 className="mt-1 font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted">{text}</p>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export default function NewCampaign() {
  const navigate = useNavigate();
  const [defaults, setDefaults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({
    name: '',
    industry: '',
    keywords: [],
    titles: [],
    companySizes: ['11-50', '51-200'],
    locations: [],
    leadCount: 15,
    offer: '',
    senderName: '',
    senderRole: '',
    senderCompany: '',
    repEmail: '',
    questions: ['', '', ''],
    criteria: '',
    dailyLimit: 25,
    sendWindowStart: 9,
    sendWindowEnd: 17,
    followupDays: 3,
    minGapMinutes: 6,
    maxGapMinutes: 18,
    timeZone: 'Asia/Karachi',
  });

  useEffect(() => {
    api.get('/session').then((s) => {
      setDefaults(s);
      setForm((f) => ({ ...f, questions: s.defaults.questions, timeZone: s.defaults.timeZone || f.timeZone }));
    });
  }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e?.target ? e.target.value : e }));
  const toggleSize = (s) => setForm((f) => ({ ...f, companySizes: f.companySizes.includes(s) ? f.companySizes.filter((x) => x !== s) : [...f.companySizes, s] }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const campaign = await api.post('/campaigns', {
        name: form.name,
        offer: form.offer,
        target: {
          industry: form.industry,
          keywords: form.keywords,
          titles: form.titles,
          companySizes: form.companySizes,
          locations: form.locations,
          leadCount: Number(form.leadCount),
        },
        sender: { name: form.senderName, role: form.senderRole, company: form.senderCompany, repEmail: form.repEmail },
        qualification: { questions: form.questions.filter((q) => q.trim()), criteria: form.criteria },
        settings: {
          dailyLimit: Number(form.dailyLimit),
          sendWindowStart: Number(form.sendWindowStart),
          sendWindowEnd: Number(form.sendWindowEnd),
          followupDays: Number(form.followupDays),
          minGapMinutes: Number(form.minGapMinutes),
          maxGapMinutes: Math.max(Number(form.minGapMinutes), Number(form.maxGapMinutes)),
          timeZone: form.timeZone,
        },
      });
      navigate(`/campaigns/${campaign.id}`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  const canSubmit = form.titles.length && form.offer.trim() && form.senderName.trim();

  return (
    <form onSubmit={submit}>
      <PageHeader title="New campaign" subtitle="Tell the agents who to reach and what you offer. Nothing is sent until you approve it." />
      <div className="space-y-5">
        <Section number={1} title="Who to reach" text="The kind of company and the people inside it.">
          <Field label="Campaign name">
            <input className="input" value={form.name} onChange={set('name')} placeholder="Marketing managers at clothing brands" />
          </Field>
          <Field label="Job titles" hint="Press Enter after each title.">
            <TagInput value={form.titles} onChange={set('titles')} placeholder="Marketing Manager, Head of Growth" />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Industry">
              <input className="input" value={form.industry} onChange={set('industry')} placeholder="Apparel and fashion" />
            </Field>
            <Field label="Locations">
              <TagInput value={form.locations} onChange={set('locations')} placeholder="United Kingdom" />
            </Field>
          </div>
          <Field label="Keywords" hint="Optional. Words that describe the companies, for example ecommerce or sustainable.">
            <TagInput value={form.keywords} onChange={set('keywords')} placeholder="ecommerce" />
          </Field>
          <div>
            <span className="mb-1.5 block text-sm font-medium">Company size (employees)</span>
            <div className="flex flex-wrap gap-2">
              {SIZES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => toggleSize(s)}
                  className={`rounded-lg border px-3 py-1.5 text-sm transition ${form.companySizes.includes(s) ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line bg-white text-ink-2 hover:bg-slate-50'}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <Field label="How many leads to find" hint="Free plans have monthly limits, so start small.">
            <input type="number" min="1" max="100" className="input max-w-32" value={form.leadCount} onChange={set('leadCount')} />
          </Field>
        </Section>

        <Section number={2} title="What you offer" text="The agents use this to explain why the email matters to each reader.">
          <Field label="Your offer" hint="Who you help, what you do, and one result you have delivered.">
            <textarea className="input min-h-[110px]" value={form.offer} onChange={set('offer')} placeholder="We run email marketing for small clothing brands. Our welcome and win-back emails usually lift repeat orders within two months." />
          </Field>
        </Section>

        <Section number={3} title="Sender and sales rep" text="Emails go out in the sender's name. The rep gets a note for every booked meeting.">
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Sender name">
              <input className="input" value={form.senderName} onChange={set('senderName')} placeholder="Ali Khan" />
            </Field>
            <Field label="Sender role">
              <input className="input" value={form.senderRole} onChange={set('senderRole')} placeholder="Founder" />
            </Field>
            <Field label="Company">
              <input className="input" value={form.senderCompany} onChange={set('senderCompany')} placeholder="Mailwise" />
            </Field>
          </div>
          <Field label="Sales rep email" hint="Optional. Uses SALES_REP_EMAIL from the server settings when empty.">
            <input type="email" className="input" value={form.repEmail} onChange={set('repEmail')} placeholder="rep@yourcompany.com" />
          </Field>
        </Section>

        <Section number={4} title="Qualifying questions" text="Asked to every lead who replies with interest, before a meeting is booked.">
          {form.questions.map((q, i) => (
            <Field key={i} label={`Question ${i + 1}`}>
              <input className="input" value={q} onChange={(e) => setForm((f) => ({ ...f, questions: f.questions.map((x, j) => (j === i ? e.target.value : x)) }))} />
            </Field>
          ))}
          <Field label="Who counts as a good fit" hint="For example: budget of at least 300 dollars a month and ready within three months.">
            <textarea className="input min-h-[70px]" value={form.criteria} onChange={set('criteria')} />
          </Field>
        </Section>

        <Section number={5} title="Sending" text="New email accounts should start slow. Raise the daily limit over a few weeks.">
          <div className="grid gap-4 md:grid-cols-4">
            <Field label="Emails per day">
              <input type="number" min="1" max="200" className="input" value={form.dailyLimit} onChange={set('dailyLimit')} />
            </Field>
            <Field label="Start hour">
              <input type="number" min="0" max="23" className="input" value={form.sendWindowStart} onChange={set('sendWindowStart')} />
            </Field>
            <Field label="End hour">
              <input type="number" min="1" max="24" className="input" value={form.sendWindowEnd} onChange={set('sendWindowEnd')} />
            </Field>
            <Field label="Follow up after (days)">
              <input type="number" min="1" max="14" className="input" value={form.followupDays} onChange={set('followupDays')} />
            </Field>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Shortest gap between emails (minutes)">
              <input type="number" min="1" max="120" className="input" value={form.minGapMinutes} onChange={set('minGapMinutes')} />
            </Field>
            <Field label="Longest gap between emails (minutes)" hint="Each email waits a random time between these two.">
              <input type="number" min="1" max="240" className="input" value={form.maxGapMinutes} onChange={set('maxGapMinutes')} />
            </Field>
          </div>
          <Field label="Time zone of the leads">
            <select className="input" value={form.timeZone} onChange={set('timeZone')}>
              {ZONES.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </Field>
        </Section>
      </div>

      <div className="sticky bottom-0 z-10 mt-6 flex items-center justify-between gap-4 border-t border-line bg-canvas py-4">
        <div className="min-w-0 flex-1">
          <ErrorNote error={error} />
          {!error && !canSubmit && <p className="text-sm text-muted">Add job titles, your offer and the sender name to continue.</p>}
          {defaults && !defaults.sources.apollo && !defaults.sources.hunter && <p className="mt-1 text-sm text-amber-700">No lead database key is set, so you will import leads from a CSV file.</p>}
        </div>
        <button type="submit" className="btn-primary" disabled={!canSubmit || busy}>
          {busy && <Spinner />} Create campaign
        </button>
      </div>
    </form>
  );
}
