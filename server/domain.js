import { badRequest } from './http.js';

export const STATUS = { ON_IT: 'ON IT', NEED: 'NEED DETAILS', DONE: "IT'S DONE" };
const VALID_STATUS = new Set(Object.values(STATUS));
export const INTERN_STATUSES = [STATUS.ON_IT, STATUS.NEED];
export const ROLES = ['client', 'intern', 'teamlead'];
export const PLATFORMS = ['LinkedIn', 'Indeed', 'Jobright', 'Career portal'];
export function normalizePlatform(v) {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  return PLATFORMS.find((p) => p.toLowerCase() === s.toLowerCase()) || null;
}

// ---------- dates ----------
export function dateInTz(d, tz) {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
export function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function weekStart(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return addDays(dateStr, -((d.getUTCDay() + 6) % 7)); // Monday
}

// ---------- status rules ----------
/** DONE counts only when verified; unverified "done" shows as ON IT; unknown status => null (hidden from clients). */
export function effectiveStatus(a) {
  if (!VALID_STATUS.has(a.status)) return null;
  if (a.status === STATUS.DONE && a.verified !== true) return STATUS.ON_IT;
  return a.status;
}
// Waiting means the intern has explicitly submitted it for verification; unfinished
// ON IT / NEED DETAILS work that was never submitted is not in the Lead's queue.
export const isWaiting = (a) => a.verified !== true && !!a.submittedAt && effectiveStatus(a) !== null;
export const isDone = (a) => effectiveStatus(a) === STATUS.DONE && a.verified === true;

export function countApps(apps, { tz, now }) {
  const today = dateInTz(now, tz);
  const ws = weekStart(today);
  const c = { done: 0, doneThisWeek: 0, inProgress: 0, needDetails: 0, verified: 0, waiting: 0, total: 0 };
  for (const a of apps) {
    const s = effectiveStatus(a);
    if (!s) continue;
    c.total++;
    if (s === STATUS.DONE) {
      c.done++;
      const when = a.verifiedAt ? dateInTz(new Date(a.verifiedAt), tz) : a.date;
      if (when >= ws && when <= today) c.doneThisWeek++;
    }
    if (s === STATUS.ON_IT) c.inProgress++;
    if (s === STATUS.NEED) c.needDetails++;
    if (a.verified === true) c.verified++;
    if (isWaiting(a)) c.waiting++;
  }
  return c;
}

export const byNewest = (a, b) =>
  (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '') || a.id.localeCompare(b.id);

// Stable per-client sequence numbers (#1, #2, ...) in the order applications
// were added, so same-date rows never appear to jump up/down in the list.
export function serialNumbers(apps) {
  const byClient = new Map();
  for (const a of apps) {
    if (!byClient.has(a.clientId)) byClient.set(a.clientId, []);
    byClient.get(a.clientId).push(a);
  }
  const serials = new Map();
  for (const rows of byClient.values()) {
    // Persisted serials (assigned at insert) never change; legacy rows without
    // one are numbered chronologically after the highest persisted serial.
    let next = Math.max(0, ...rows.map((a) => (Number.isFinite(a.serial) ? a.serial : 0)));
    const legacy = rows.filter((a) => !Number.isFinite(a.serial))
      .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || '').localeCompare(b.createdAt || '') || a.id.localeCompare(b.id));
    for (const a of rows) if (Number.isFinite(a.serial)) serials.set(a.id, a.serial);
    for (const a of legacy) serials.set(a.id, ++next);
  }
  return serials;
}

// ---------- client-safe projection (explicit whitelist: no intern / internal fields) ----------
export function toClientApp(a) {
  const status = effectiveStatus(a);
  if (!status) return null;
  const ats = a.verified === true && Number.isFinite(a.atsScore) && a.atsScore > 0 ? a.atsScore : null;
  return {
    id: a.id,
    date: a.date,
    company: a.company || '',
    platform: a.platform || '',
    jobLink: a.jobLink || '',
    status,
    verified: a.verified === true,
    atsScore: ats,
  };
}

export function latestAts(apps, resumes, tz) {
  const c = [];
  for (const a of apps) {
    if (a.verified === true && Number.isFinite(a.atsScore) && a.atsScore > 0) {
      const ts = a.atsRecordedAt || a.verifiedAt || '';
      c.push({ score: a.atsScore, date: ts ? dateInTz(new Date(ts), tz) : a.date, ts });
    }
  }
  for (const r of resumes) if (Number.isFinite(r.atsScore) && r.atsScore > 0) c.push({ score: r.atsScore, date: r.date, ts: r.createdAt || '' });
  if (!c.length) return null;
  c.sort((x, y) => y.date.localeCompare(x.date) || y.ts.localeCompare(x.ts));
  return { score: c[0].score, date: c[0].date };
}

export function perDaySeries(apps, range, today) {
  const dates = apps.map((a) => a.date).filter(isValidDate);
  let start;
  if (range === 'all') {
    start = dates.length ? dates.reduce((m, d) => (d < m ? d : m)) : today;
    if (addDays(start, 3650) < today) start = addDays(today, -3650);
  } else start = addDays(today, -(Number(range) - 1));
  let end = today;
  if (range === 'all') for (const d of dates) if (d > end) end = d;
  const counts = new Map();
  for (const d of dates) counts.set(d, (counts.get(d) || 0) + 1);
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push({ date: d, count: counts.get(d) || 0 });
  return out;
}

// ---------- filters / paging ----------
export function parseListQuery(q, { allowIds = false } = {}) {
  const out = {
    search: (q.search || '').trim().toLowerCase().slice(0, 100),
    platform: (q.platform || '').trim().toLowerCase().slice(0, 60),
    dateFrom: q.dateFrom || '',
    dateTo: q.dateTo || '',
    status: q.status || '',
    verified: q.verified || '',
    sort: q.sort || 'date_desc',
  };
  if (!['date_desc', 'date_asc', 'company_asc', 'company_desc'].includes(out.sort)) throw badRequest('Unknown sort option.');
  for (const k of ['dateFrom', 'dateTo']) if (out[k] && !isValidDate(out[k])) throw badRequest(`${k} must be YYYY-MM-DD.`);
  if (out.status && !VALID_STATUS.has(out.status)) throw badRequest('Unknown status filter.');
  if (out.verified && !['yes', 'no'].includes(out.verified)) throw badRequest('verified must be yes or no.');
  if (allowIds) {
    out.clientId = q.clientId || '';
    out.internId = q.internId || '';
    out.queue = q.queue === '1' || q.queue === 'true';
  }
  return out;
}

/** Works on rows that expose { date, company, platform, status (effective), verified }. */
export function filterRows(rows, f) {
  return rows.filter((r) => {
    if (f.search && !(r.company || '').toLowerCase().includes(f.search)) return false;
    if (f.platform && (r.platform || '').toLowerCase() !== f.platform) return false;
    if (f.dateFrom && r.date < f.dateFrom) return false;
    if (f.dateTo && r.date > f.dateTo) return false;
    if (f.status && r.status !== f.status) return false;
    if (f.verified === 'yes' && !r.verified) return false;
    if (f.verified === 'no' && r.verified) return false;
    return true;
  });
}

export function sortRows(rows, sort) {
  const byCompany = (a, b) => (a.company || '').localeCompare(b.company || '') || byNewest(a, b);
  if (sort === 'date_asc') return [...rows].sort((a, b) => -byNewest(a, b));
  if (sort === 'company_asc') return [...rows].sort(byCompany);
  if (sort === 'company_desc') return [...rows].sort((a, b) => -byCompany(a, b));
  return [...rows].sort(byNewest); // date_desc, the default
}

export function paginate(items, q) {
  const sizes = [10, 25, 50, 100];
  let pageSize = Number(q.pageSize) || 25;
  if (!sizes.includes(pageSize)) pageSize = 25;
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  let page = Math.floor(Number(q.page)) || 1;
  page = Math.min(Math.max(1, page), pages);
  return { items: items.slice((page - 1) * pageSize, page * pageSize), page, pages, pageSize, total };
}

// ---------- CSV ----------
export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

// ---------- input validation ----------
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function normalizeJobLink(v) {
  const value = String(v ?? '').trim();
  if (!value) return '';
  try {
    const url = new URL(value);
    url.hash = '';
    url.hostname = url.hostname.toLowerCase();
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
    return url.toString().replace(/\/$/, url.pathname === '/' ? '/' : '');
  } catch {
    return value.toLowerCase();
  }
}

export function validateJobLink(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (s.length > 2000) throw badRequest('Job link is too long.');
  let u;
  try {
    u = new URL(s);
  } catch {
    throw badRequest('Job link must be a full URL starting with http:// or https://');
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw badRequest('Job link must start with http:// or https://');
  return s;
}

export function validateAts(v) {
  if (v === null || v === '' || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  if (!Number.isFinite(n) || n < 0 || n > 100) throw badRequest('ATS score must be a number above 0 and up to 100.');
  // The requirements say never show 0: a 0 entry means "not recorded yet".
  return n === 0 ? null : Math.round(n * 10) / 10;
}

/**
 * Validate an application payload. `allowed` is the whitelist of keys (unknown keys are rejected,
 * so e.g. an intern cannot smuggle in `verified` or `atsScore`).
 */
export function parseAppInput(body, { allowed, statuses, today, partial }) {
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) throw badRequest(`Field not allowed: ${extra.join(', ')}`);
  const out = {};
  if ('date' in body || !partial) {
    if (!isValidDate(body.date)) throw badRequest('Date must be a valid date (YYYY-MM-DD).');
    if (body.date > addDays(today, 1)) throw badRequest('Date cannot be in the future.');
    out.date = body.date;
  }
  if ('company' in body) out.company = clean(body.company, 200);
  if ('platform' in body || !partial) {
    const platform = normalizePlatform(body.platform);
    if (!platform) throw badRequest(`Platform must be one of: ${PLATFORMS.join(', ')}`);
    out.platform = platform;
  }
  if ('jobLink' in body) out.jobLink = validateJobLink(body.jobLink);
  if ('status' in body || !partial) {
    if (!statuses.includes(body.status)) throw badRequest(`Status must be one of: ${statuses.join(', ')}`);
    out.status = body.status;
  }
  if (!partial) {
    out.company ??= '';
    out.jobLink ??= '';
  }
  return out;
}
