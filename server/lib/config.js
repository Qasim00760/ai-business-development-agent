// Reads settings from environment variables. Nothing secret is ever sent to the browser.
const env = process.env;

// Models that the providers have shut down. If one is still set in the environment, the current default is used.
const RETIRED_MODELS = new Set([
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'qwen/qwen3-32b',
  'qwen/qwen3.6-27b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'moonshotai/kimi-k2-instruct-0905',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
]);
const pickModel = (value, fallback) => (value && !RETIRED_MODELS.has(value.trim()) ? value.trim() : fallback);

const config = {
  port: Number(env.PORT || 8787),
  appUrl: env.APP_URL || 'http://localhost:5173',
  adminPassword: env.ADMIN_PASSWORD || '',
  cronSecret: env.CRON_SECRET || '',

  supabase: {
    url: env.SUPABASE_URL || '',
    secretKey: env.SUPABASE_SECRET_KEY || '',
  },

  ai: {
    groqKey: env.GROQ_API_KEY || '',
    groqModel: pickModel(env.GROQ_MODEL, 'openai/gpt-oss-120b'),
    geminiKey: env.GEMINI_API_KEY || '',
    geminiModel: pickModel(env.GEMINI_MODEL, 'gemini-3.5-flash-lite'),
  },

  leads: {
    apolloKey: env.APOLLO_API_KEY || '',
    hunterKey: env.HUNTER_API_KEY || '',
  },

  mail: {
    user: env.GMAIL_ADDRESS || '',
    appPassword: (env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, ''),
    fromName: env.SENDER_NAME || '',
    smtpHost: env.SMTP_HOST || 'smtp.gmail.com',
    smtpPort: Number(env.SMTP_PORT || 465),
    imapHost: env.IMAP_HOST || 'imap.gmail.com',
    imapPort: Number(env.IMAP_PORT || 993),
  },

  calendar: {
    calApiKey: env.CALCOM_API_KEY || '',
    eventTypeId: env.CALCOM_EVENT_TYPE_ID ? Number(env.CALCOM_EVENT_TYPE_ID) : null,
    bookingUrl: env.CALCOM_BOOKING_URL || '',
    timeZone: env.SALES_TIMEZONE || 'Asia/Karachi',
  },

  salesRepEmail: env.SALES_REP_EMAIL || '',
};

export function connectionStatus() {
  return {
    database: Boolean(config.supabase.url && config.supabase.secretKey),
    groq: Boolean(config.ai.groqKey),
    gemini: Boolean(config.ai.geminiKey),
    apollo: Boolean(config.leads.apolloKey),
    hunter: Boolean(config.leads.hunterKey),
    email: Boolean(config.mail.user && config.mail.appPassword),
    calendar: Boolean(config.calendar.calApiKey && config.calendar.eventTypeId),
    bookingLink: Boolean(config.calendar.bookingUrl),
    salesRep: Boolean(config.salesRepEmail),
  };
}

export default config;
