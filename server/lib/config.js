// Reads settings from environment variables. Nothing secret is ever sent to the browser.
const env = process.env;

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
    groqModel: env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    geminiKey: env.GEMINI_API_KEY || '',
    geminiModel: env.GEMINI_MODEL || 'gemini-2.5-flash',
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
