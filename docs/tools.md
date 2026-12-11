# Tools used by each agent

This project uses free tiers only. Every agent reads from and writes to the same Supabase database, and every step is saved in an activity log so the report matches what actually happened.

| Agent | Job | Tool | Why this tool |
| --- | --- | --- | --- |
| Research | Finds people who match the target list | Apollo.io People Search API, Hunter.io Discover and Domain Search, CSV import | Apollo filters by title, industry, company size and location. Hunter covers companies Apollo misses and works on its free plan. CSV import keeps the project usable when free search credits run out. |
| Enrichment | Finds the work email, reads the company website and recent news, writes a short brief and a priority score | Apollo People Match, Hunter Email Finder, the company website, Google News RSS, Groq (GPT OSS 120B) | The website and news are public and free. The language model turns raw notes into a three sentence brief and picks out buying signals such as hiring or a new product. |
| Outreach | Writes the first email and the follow up | Groq, with Gemini 3.5 Flash Lite as backup | Groq is fast and free for this volume. Gemini takes over when Groq is busy or out of quota. A style checker rejects hype words, emojis and exclamation marks and asks the model to rewrite. |
| Sending | Sends each email at a natural pace | Gmail over SMTP with an App Password | Free and reliable for a few dozen emails a day. The agent spreads sends across business hours with random gaps of 6 to 18 minutes and a daily limit. Instantly and Smartlead do this too but need a paid plan. |
| Follow up | Sends one follow up with a new angle after a set number of days | Groq or Gemini, Gmail | The follow up is written from the same research brief and sent in the same email thread. |
| Replies | Reads new email and sorts it | Gmail over IMAP, Groq or Gemini | Each reply is sorted into interested, not interested, question, out of office, automatic reply or opt out. Automatic messages are caught from the email headers first, so they never count as replies. |
| Qualification | Asks interested leads a few short questions and judges the answers | Groq or Gemini, Gmail | The owner writes the questions and the fit rule. The model reads the answers and decides yes, no or unclear. Unclear leads are asked once more. |
| Scheduling | Offers open times and books the meeting, then tells the sales rep | Cal.com API (free plan), Gmail | Cal.com reads the rep's connected Google Calendar, returns open slots and creates the booking with a calendar invite. |
| Reporting | Counts leads found, contacted, replied and booked | Supabase (PostgreSQL) | One shared database for all agents. The numbers come straight from saved emails and lead stages. |

## How the agents run

The dashboard runs the steps that need the owner: finding leads, the lead review, research, the sample message and the launch. After launch, a Supabase Cron job calls the `/api/worker/tick` endpoint every 5 minutes. Each tick sends the emails that are due, reads new replies, and writes follow ups. Because the app is hosted on Vercel and woken by the cron job, there is no server that sleeps.

## Owner control

Nothing goes out until the owner approves a sample of leads and a sample email. Answers to questions and unclear replies wait on the Approvals page. Every email ends with a line that lets the reader opt out, and an opt out stops all further emails to that person.
