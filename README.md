# AI Business Development Agent

A team of AI agents that finds leads for a sales team, writes a personal email to each one, follows up once, sorts the replies, asks interested leads a few qualifying questions and books a meeting on the sales rep's calendar. The business owner approves the lead list and the message style before anything is sent.

## Live Demo

https://ai-business-development-agent.vercel.app

The dashboard asks for the owner password, because it can send real email. Ask me for the password to try the full flow.

## Tech Stack

- Frontend: React 19, Vite, Tailwind CSS 4, React Router
- Backend: Node.js 20+, Express 5, deployed as a Vercel serverless function
- Database: Supabase (PostgreSQL)
- Language models: Groq (GPT OSS 120B) with Gemini 3.5 Flash Lite as backup
- Lead data: Apollo.io and Hunter.io APIs, CSV import with Papa Parse
- Email: Gmail SMTP with Nodemailer, Gmail IMAP with ImapFlow and Mailparser
- Calendar: Cal.com API v2
- Scheduling of background work: Supabase Cron

## Getting Started

Requirements: Node.js 20 or newer and a free Supabase project.

```bash
git clone https://github.com/Qasim00760/ai-business-development-agent.git
cd ai-business-development-agent
npm install
cp .env.example .env
```

Fill in `.env` (see the next section), then create the tables: in Supabase open SQL Editor, paste the contents of `supabase/migrations/001_schema.sql` and press Run. Do the same with `supabase/migrations/002_grants.sql`, which lets the server use the tables.

```bash
npm run dev
```

The dashboard opens at http://localhost:5173 and the API runs on port 8787. Without Supabase keys the app keeps data in a local `.data` folder, which is enough to click through the screens.

Run the tests:

```bash
npm test
```

### Background agents

Sending, reply checking and follow ups run in a background step. Locally, run it once with `npm run tick` or press Run now on the Settings page.

In production, create a Supabase Cron job (Integrations, Cron, Create job) that sends a POST request every 5 minutes to `https://<your-vercel-domain>/api/worker/tick` with the header `Authorization: Bearer <CRON_SECRET>`.

### Deploy

Import the repository in Vercel, add the environment variables from `.env`, and deploy. The `vercel.json` file serves the dashboard and routes `/api` to the Express app.

## Environment Variables

| Name | Example | Purpose |
| --- | --- | --- |
| `ADMIN_PASSWORD` | `choose-a-long-password` | Password for the dashboard |
| `CRON_SECRET` | `make-a-random-string` | Lets the cron job run the background agents |
| `SUPABASE_URL` | `https://abcdefghijkl.supabase.co` | Supabase project URL |
| `SUPABASE_SECRET_KEY` | `sb_secret_xxxx` | Supabase secret key, used only on the server |
| `GROQ_API_KEY` | `gsk_xxxx` | Main language model |
| `GEMINI_API_KEY` | `AIzaSyxxxx` | Backup language model |
| `APOLLO_API_KEY` | `xxxx` | Lead search |
| `HUNTER_API_KEY` | `xxxx` | Company discovery and email finder |
| `GMAIL_ADDRESS` | `outreach.yourname@gmail.com` | Account that sends and receives |
| `GMAIL_APP_PASSWORD` | `abcd efgh ijkl mnop` | Gmail App Password |
| `SENDER_NAME` | `Ali Khan` | Default sender name |
| `CALCOM_API_KEY` | `cal_live_xxxx` | Reads open times and books meetings |
| `CALCOM_EVENT_TYPE_ID` | `1234567` | The event type used for meetings |
| `CALCOM_BOOKING_URL` | `https://cal.com/yourname/intro-call` | Link sent when no offered time works |
| `SALES_REP_EMAIL` | `rep@yourcompany.com` | Gets a note for every booked meeting |
| `SALES_TIMEZONE` | `Asia/Karachi` | Time zone of the sales rep's calendar |

## Screenshots

Overview: the running report from leads found to meetings booked, upcoming meetings and recent agent activity.

![Overview](docs/screenshots/overview.png)

New campaign: the owner sets the target list, the offer, the sender and the sending limits.

![New campaign form](docs/screenshots/new-campaign.png)

Campaign page: each step from finding leads to sending, with the next emails and their send times.

![Running campaign](docs/screenshots/campaign-running.png)

Inbox: every reply sorted by the reply agent into interested, question, not interested and the other groups.

![Inbox](docs/screenshots/inbox.png)

Meetings: calls the scheduling agent booked on the sales rep's Cal.com calendar.

![Meetings](docs/screenshots/meetings.png)

## How it works

1. The owner enters a target list: job titles, industry, company size and location.
2. The research agent searches Apollo.io and Hunter.io, or the owner imports a CSV. The owner reviews the list.
3. The enrichment agent finds each work email, reads the company website and recent news, and writes a short brief with a priority score.
4. The outreach agent writes one sample email. The owner edits it, asks for a rewrite, or approves the style.
5. Emails for every lead are written in that style and sent through Gmail across business hours, a few minutes apart, within a daily limit.
6. Leads who stay quiet get one follow up with a different angle in the same thread.
7. Replies are sorted into interested, not interested, question, out of office, automatic reply and opt out. Questions get a drafted answer that waits for the owner.
8. Interested leads are asked the owner's qualifying questions. Good fits are offered three open times from Cal.com, and the chosen time is booked. The sales rep gets an email with the research and the answers.
9. The dashboard shows a running report from leads found to meetings booked.

Which tool each agent uses and why is explained in [docs/tools.md](docs/tools.md).

## Project Structure

```
api/                 Vercel entry that loads the Express app
server/
  agents/            research, enrichment, outreach, sender, followup, replies, qualification, scheduling, report
  lib/               database, language models, email, inbox, calendar, lead providers
  tests/             pipeline test with stubbed services
  app.js             API routes
  worker.js          background step run by the cron job
src/                 React dashboard
supabase/migrations/ database schema
docs/tools.md        tools used for each agent
```

## Sending responsibly

Start a new Gmail account at 10 to 20 emails a day and raise the limit over a few weeks. Test with inboxes you own before writing to real leads. Every email includes an opt out line, and an opt out stops all further emails to that person.
