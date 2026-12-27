import path from 'node:path';

const bool = (v, d = false) => (v === undefined || v === '' ? d : /^(1|true|yes)$/i.test(String(v)));

export function loadConfig(overrides = {}) {
  const env = process.env;
  const production = env.NODE_ENV === 'production';
  const selectedDataSource = String(overrides.dataSource || env.DATA_SOURCE || 'local').toLowerCase();
  const cfg = {
    production,
    // Bind all interfaces so Render can reach the process even if its
    // service-level NODE_ENV or HOST override is stale.
    port: Number(env.PORT || (production ? 10000 : 3000)),
    host: '0.0.0.0',
    baseUrl: (env.APP_BASE_URL || (production ? '' : `http://localhost:${env.PORT || 3000}`)).replace(/\/$/, ''),
    timezone: env.APP_TIMEZONE || 'Asia/Kolkata',
    cookieSecure: bool(env.COOKIE_SECURE, production),
    sessionHours: Number(env.SESSION_HOURS || 12),
    trustProxy: bool(env.TRUST_PROXY, production),
    dataDir: path.resolve(env.DATA_DIR || './data'),
    dataSource: selectedDataSource,
    // In MongoDB mode, work rows may stay in MongoDB or use the live Google
    // Tracker while accounts, sessions and assignments remain in MongoDB.
    workDataSource: (env.WORK_DATA_SOURCE || (selectedDataSource === 'mongodb' ? 'mongodb' : selectedDataSource === 'sheets' ? 'sheets' : 'local')).toLowerCase(),
    mongo: {
      uri: env.MONGODB_URI || '',
      dbName: env.MONGODB_DB || 'csa_dashboard',
      serverSelectionTimeoutMS: Number(env.MONGODB_SERVER_SELECTION_TIMEOUT_MS || 10000),
    },
    sheets: {
      sheetId: env.GOOGLE_SHEET_ID || '',
      clientEmail: env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '',
      privateKey: (env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
      keyFile: env.GOOGLE_SERVICE_ACCOUNT_FILE || '',
      tabApplications: env.SHEET_TAB_APPLICATIONS || 'Applications',
      tabResumes: env.SHEET_TAB_RESUMES || 'Resumes',
    },
    mail: {
      mode: (env.MAIL_MODE || (production ? 'resend' : 'file')).toLowerCase(),
      from: env.MAIL_FROM || 'no-reply@example.com',
      webhookUrl: env.MAIL_WEBHOOK_URL || '',
      webhookSecret: env.MAIL_WEBHOOK_SECRET || '',
      resendApiKey: env.RESEND_API_KEY || '',
    },
    rateLimit: { loginFailures: 8, loginWindowMs: 15 * 60 * 1000, forgotPerHour: 10 },
    now: () => new Date(),
    ...overrides,
  };
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: cfg.timezone });
  } catch {
    throw new Error(`APP_TIMEZONE "${cfg.timezone}" is not a valid IANA timezone`);
  }
  if (!['local', 'sheets', 'mongodb'].includes(cfg.dataSource)) throw new Error('DATA_SOURCE must be "local", "sheets", or "mongodb"');
  if (cfg.dataSource === 'mongodb' && !cfg.mongo.uri) {
    // Never crash-loop into a 502 because the deployment forgot MONGODB_URI:
    // fall back to the persistent local store and say so loudly in the logs.
    // Set MONGODB_URI (e.g. MongoDB Atlas) to actually use MongoDB.
    console.warn('[config] DATA_SOURCE=mongodb but MONGODB_URI is not set - falling back to the local store at ' + cfg.dataDir + '. Set MONGODB_URI to use MongoDB.');
    cfg.dataSource = 'local';
    cfg.dataSourceFallback = 'mongodb-uri-missing';
  }
  if (cfg.dataSource === 'mongodb' && !['mongodb', 'sheets'].includes(cfg.workDataSource)) {
    throw new Error('WORK_DATA_SOURCE must be "mongodb" or "sheets" when DATA_SOURCE=mongodb');
  }
  if (cfg.dataSource === 'mongodb') {
    if (!cfg.mongo.dbName) throw new Error('MONGODB_DB must not be empty when DATA_SOURCE=mongodb');
    if (!Number.isFinite(cfg.mongo.serverSelectionTimeoutMS) || cfg.mongo.serverSelectionTimeoutMS < 1) {
      throw new Error('MONGODB_SERVER_SELECTION_TIMEOUT_MS must be a positive number');
    }
  }
  if (!['file', 'webhook', 'resend'].includes(cfg.mail.mode)) throw new Error('MAIL_MODE must be "file", "webhook", or "resend"');
  if (!Number.isFinite(cfg.port) || cfg.port < 1) cfg.port = production ? 10000 : 3000;
  if (!Number.isFinite(cfg.sessionHours) || cfg.sessionHours <= 0) cfg.sessionHours = 12;
  cfg.configWarnings = [];
  if (production) {
    // Warn and degrade instead of crash-looping into a 502: the dashboard must
    // stay up; only password-reset e-mail is affected until these are set.
    const warn = (m) => { cfg.configWarnings.push(m); console.warn('[config] ' + m); };
    if (!/^https:\/\/[^/]+/i.test(cfg.baseUrl)) warn('APP_BASE_URL must be the public HTTPS URL in production; password-reset links will be broken until it is set.');
    if (cfg.mail.mode === 'file') warn('MAIL_MODE=file does not deliver e-mail in production; configure resend or webhook.');
    if (/@example\.com\s*>?$/i.test(cfg.mail.from)) warn('MAIL_FROM must be a verified sender address in production.');
    if (cfg.mail.mode === 'resend' && !cfg.mail.resendApiKey) warn('RESEND_API_KEY is not set; password-reset e-mail will not be delivered.');
    if (cfg.mail.mode === 'webhook' && !cfg.mail.webhookUrl) warn('MAIL_WEBHOOK_URL is not set; password-reset e-mail will not be delivered.');
  }
  return cfg;
}
