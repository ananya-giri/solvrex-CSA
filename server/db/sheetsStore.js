import crypto from 'node:crypto';
import fs from 'node:fs';

/**
 * Google Sheets adapter for the work data (applications + resumes).
 * - Authenticates with a service account (JWT bearer flow); no third-party packages.
 * - Columns are located by HEADER NAME in row 1, so column order may differ and extra
 *   columns (notes, formulas...) are preserved untouched on update. Common tracker
 *   header spellings are accepted as aliases (Client Name, Job Link, ATS, ...), and
 *   client/intern cells may hold a user id, e-mail or exact account name.
 * - Rows without an `id` are still read, addressed by their sheet row number.
 */
export const SHEET_SPECS = (tabs) => ({
  applications: {
    tab: tabs.tabApplications,
    // [property, accepted headers, type, required]
    cols: [
      ['id', ['id', 'application_id', 'row_id'], 'str'],
      ['clientId', ['client_id', 'client', 'client_name', 'client_email'], 'str', true],
      ['internId', ['intern_id', 'intern', 'intern_name', 'intern_email', 'associate'], 'str'],
      ['date', ['date', 'application_date', 'applied_date', 'applied_on'], 'date', true],
      ['company', ['company', 'company_name', 'organisation', 'organization'], 'str'],
      ['platform', ['platform', 'source', 'portal'], 'platform'],
      ['jobLink', ['job_link', 'job_url', 'link', 'url', 'posting_link'], 'str'],
      ['status', ['status', 'application_status'], 'status', true],
      ['verified', ['verified', 'verified_by_team_lead', 'team_lead_verified'], 'bool'],
      ['verifiedBy', ['verified_by'], 'str'],
      ['verifiedAt', ['verified_at', 'verification_date'], 'str'],
      ['atsScore', ['ats_score', 'ats', 'ats_percentage'], 'num'],
      ['atsRecordedAt', ['ats_recorded_at'], 'str'],
      ['resumeFileName', ['resume_file_name', 'resume_pdf'], 'str'],
      ['resumeStatus', ['resume_status'], 'str'],
      ['serial', ['serial', 'serial_no', 'serial_number'], 'num'],
      ['submittedAt', ['submitted_at', 'submitted_for_verification_at'], 'str'],
      ['createdAt', ['created_at'], 'str'],
      ['updatedAt', ['updated_at'], 'str'],
      ['updatedBy', ['updated_by', 'last_edited_by'], 'str'],
    ],
  },
  resumes: {
    tab: tabs.tabResumes,
    cols: [
      ['id', ['id', 'resume_id', 'row_id'], 'str'],
      ['clientId', ['client_id', 'client', 'client_name', 'client_email'], 'str', true],
      ['version', ['version', 'resume_version', 'resume', 'resume_name'], 'str', true],
      ['date', ['date', 'resume_date'], 'date', true],
      ['atsScore', ['ats_score', 'ats', 'ats_percentage'], 'num'],
      ['createdAt', ['created_at'], 'str'],
      ['updatedAt', ['updated_at'], 'str'],
    ],
  },
});

export const normHeader = (h) => String(h ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
const headerIndex = (headers, aliases) => {
  const norm = headers.map(normHeader);
  for (const a of aliases) { const i = norm.indexOf(a); if (i >= 0) return i; }
  return -1;
};

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** Accept ISO plus the day-first formats Indian trackers commonly use; return YYYY-MM-DD or the raw value. */
export function normalizeSheetDate(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s); // DD/MM/YYYY
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^(\d{1,2})[ -]([A-Za-z]{3,9})[ -](\d{4})$/.exec(s);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return `${m[3]}-${String(MONTHS[m[2].slice(0, 3).toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^([A-Za-z]{3,9}) (\d{1,2}),? (\d{4})$/.exec(s);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return `${m[3]}-${String(MONTHS[m[1].slice(0, 3).toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return s;
}
export function normalizeSheetStatus(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (["it's done", 'its done', 'done', 'completed', 'complete'].includes(s)) return "IT'S DONE";
  if (['need details', 'details needed', 'need detail', 'awaiting details'].includes(s)) return 'NEED DETAILS';
  if (['on it', 'in progress', 'pending', 'working'].includes(s)) return 'ON IT';
  return String(v ?? '').trim();
}
export function normalizeSheetPlatform(v) {
  const s = String(v ?? '').trim();
  const k = s.toLowerCase();
  if (k.includes('linkedin')) return 'LinkedIn';
  if (k.includes('indeed')) return 'Indeed';
  if (k.includes('jobright')) return 'Jobright';
  if (['career portal', 'company portal', 'portal', 'careers page', 'company website'].includes(k)) return 'Career portal';
  return s;
}

const b64u = (b) => Buffer.from(b).toString('base64url');

export function colLetter(n) {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function parseCell(v, type) {
  if (v === undefined || v === null || v === '') return type === 'bool' ? false : type === 'num' ? null : '';
  if (type === 'bool') return /^(true|yes|y|1|verified)$/i.test(String(v).trim());
  if (type === 'num') {
    const n = Number(String(v).trim().replace(/%$/, ''));
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  if (type === 'date') return normalizeSheetDate(v);
  if (type === 'status') return normalizeSheetStatus(v);
  if (type === 'platform') return normalizeSheetPlatform(v);
  return String(v).trim();
}
function formatCell(v, type) {
  if (v === undefined || v === null) return '';
  if (type === 'bool') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

export class SheetsStore {
  constructor(sheetsCfg, { fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
    this.cfg = sheetsCfg;
    this.fetch = fetchImpl;
    this.now = now;
    this.specs = SHEET_SPECS(sheetsCfg);
    this.cache = new Map();
    this.inFlightReads = new Map();
    this.cacheTtlMs = 30_000;
    this.token = null;
    this.creds = null;
  }

  loadCreds() {
    if (this.creds) return this.creds;
    let email = this.cfg.clientEmail;
    let key = this.cfg.privateKey;
    if (this.cfg.keyFile) {
      const j = JSON.parse(fs.readFileSync(this.cfg.keyFile, 'utf8'));
      email = j.client_email;
      key = j.private_key;
    }
    if (!this.cfg.sheetId) throw new Error('GOOGLE_SHEET_ID is not set');
    if (!email || !key) {
      throw new Error('Set GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_PRIVATE_KEY, or GOOGLE_SERVICE_ACCOUNT_FILE');
    }
    this.creds = { email, key };
    return this.creds;
  }

  async accessToken() {
    if (this.token && this.token.exp > this.now() + 60_000) return this.token.value;
    const { email, key } = this.loadCreds();
    const iat = Math.floor(this.now() / 1000);
    const header = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = b64u(
      JSON.stringify({
        iss: email,
        scope: 'https://www.googleapis.com/auth/spreadsheets',
        aud: 'https://oauth2.googleapis.com/token',
        iat,
        exp: iat + 3600,
      }),
    );
    const sig = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${claim}`), key).toString('base64url');
    const res = await this.fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claim}.${sig}`,
      }),
    });
    if (!res.ok) throw new Error(`Google auth failed (${res.status})`);
    const j = await res.json();
    this.token = { value: j.access_token, exp: this.now() + (j.expires_in || 3600) * 1000 };
    return this.token.value;
  }

  async api(method, pathAndQuery, body) {
    const token = await this.accessToken();
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(this.cfg.sheetId)}${pathAndQuery}`;
    const res = await this.fetch(url, {
      method, signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let msg = '';
      try {
        msg = (await res.json())?.error?.message || '';
      } catch {}
      throw new Error(`Google Sheets API ${res.status}: ${msg}`.trim());
    }
    return res.json();
  }

  range(tab, a1) {
    return encodeURIComponent(`'${tab.replace(/'/g, "''")}'!${a1}`);
  }

  /** Returns { headers, rows: [{ obj, raw, rowNumber }] } */
  async readTable(table, { fresh = false } = {}) {
    const hit = this.cache.get(table);
    if (!fresh && hit && hit.at > this.now() - this.cacheTtlMs) return hit.value;
    const pending = this.inFlightReads.get(table);
    if (pending) return pending;

    const read = (async () => {
      const spec = this.specs[table];
      const j = await this.api('GET', `/values/${this.range(spec.tab, 'A:ZZ')}?majorDimension=ROWS`);
      const values = j.values || [];
      const headers = (values[0] || []).map((h) => String(h).trim());
      const missing = spec.cols.filter((c) => c[3] && headerIndex(headers, c[1]) < 0).map((c) => c[1][0]);
      if (missing.length) {
        throw new Error(`Sheet tab "${spec.tab}" is missing required column(s): ${missing.join(', ')}`);
      }
      const idx = Object.fromEntries(spec.cols.map((c) => [c[0], headerIndex(headers, c[1])]));
      const rows = [];
      for (let i = 1; i < values.length; i++) {
        const raw = values[i] || [];
        const obj = {};
        for (const [prop, , type] of spec.cols) obj[prop] = parseCell(idx[prop] >= 0 ? raw[idx[prop]] : undefined, type);
        if (!raw.some((c) => String(c ?? '').trim())) continue; // fully blank row
        if (!obj.id) obj.id = `sheet-row-${i + 1}`; // existing tracker rows need no id column
        rows.push({ obj, raw, rowNumber: i + 1 });
      }
      const value = { headers, rows };
      this.cache.set(table, { at: this.now(), value });
      return value;
    })();
    this.inFlightReads.set(table, read);
    try {
      return await read;
    } finally {
      if (this.inFlightReads.get(table) === read) this.inFlightReads.delete(table);
    }
  }

  async list(table) {
    return (await this.readTable(table)).rows.map((r) => r.obj);
  }
  async get(table, id) {
    return (await this.readTable(table)).rows.find((r) => r.obj.id === id)?.obj || null;
  }

  rowFrom(table, headers, obj, base = []) {
    const spec = this.specs[table];
    const row = headers.map((_, i) => (base[i] === undefined ? '' : base[i]));
    for (const [prop, aliases, type] of spec.cols) {
      const i = headerIndex(headers, aliases);
      if (i >= 0 && prop in obj) row[i] = formatCell(obj[prop], type);
    }
    return row;
  }

  // Add any spec columns the sheet does not have yet (e.g. resume_status, serial),
  // otherwise writes to them would be silently dropped.
  async ensureHeaders(table, headers) {
    const spec = this.specs[table];
    const missing = spec.cols.filter((c) => headerIndex(headers, c[1]) < 0).map((c) => c[1][0]);
    if (!missing.length) return headers;
    const next = [...headers, ...missing];
    await this.api('PUT', `/values/${this.range(spec.tab, `A1:${colLetter(next.length)}1`)}?valueInputOption=RAW`, {
      range: `'${spec.tab}'!A1:${colLetter(next.length)}1`, majorDimension: 'ROWS', values: [next],
    });
    this.cache.delete(table);
    return next;
  }

  async insert(table, obj) {
    const spec = this.specs[table];
    const read = await this.readTable(table, { fresh: true });
    const headers = await this.ensureHeaders(table, read.headers);
    const { rows } = read;
    const row = this.rowFrom(table, headers, obj);
    const res = await this.api(
      'POST',
      `/values/${this.range(spec.tab, 'A:A')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      { values: [row] },
    );
    this.cache.delete(table);
    const idCol = spec.cols.find((c) => c[0] === 'id');
    if (headerIndex(headers, idCol[1]) < 0) {
      const range = res?.updates?.updatedRange || '';
      const m = /!(?:[A-Z]+)(\d+)/.exec(range);
      const rowNumber = m ? Number(m[1]) : Math.max(1, ...rows.map((r) => r.rowNumber)) + 1;
      return { ...obj, id: `sheet-row-${rowNumber}` };
    }
    return obj;
  }

  async update(table, id, patch) {
    const spec = this.specs[table];
    const read = await this.readTable(table, { fresh: true });
    const headers = await this.ensureHeaders(table, read.headers);
    const { rows } = read;
    const found = rows.find((r) => r.obj.id === id);
    if (!found) return null;
    const merged = { ...found.obj, ...patch };
    const row = this.rowFrom(table, headers, merged, found.raw);
    const a1 = `A${found.rowNumber}:${colLetter(headers.length)}${found.rowNumber}`;
    await this.api('PUT', `/values/${this.range(spec.tab, a1)}?valueInputOption=RAW`, {
      range: `'${spec.tab}'!${a1}`,
      majorDimension: 'ROWS',
      values: [row],
    });
    this.cache.delete(table);
    return merged;
  }

  async remove(table, id) {
    const spec = this.specs[table];
    const { rows } = await this.readTable(table, { fresh: true });
    const found = rows.find((r) => r.obj.id === id);
    if (!found) return false;
    const meta = await this.api('GET', '?fields=sheets.properties(sheetId,title)');
    const sheet = (meta.sheets || []).find((x) => x.properties?.title === spec.tab);
    if (!sheet) throw new Error(`Sheet tab "${spec.tab}" was not found.`);
    await this.api('POST', ':batchUpdate', {
      requests: [{
        deleteDimension: {
          range: {
            sheetId: sheet.properties.sheetId, dimension: 'ROWS',
            startIndex: found.rowNumber - 1, endIndex: found.rowNumber,
          },
        },
      }],
    });
    this.cache.delete(table);
    return true;
  }

  /** Used by `npm run check-sheet`. */
  async diagnose() {
    const out = [];
    for (const table of Object.keys(this.specs)) {
      const spec = this.specs[table];
      const j = await this.api('GET', `/values/${this.range(spec.tab, 'A:ZZ')}?majorDimension=ROWS`);
      const values = j.values || [];
      const headers = (values[0] || []).map((h) => String(h).trim());
      const missing = spec.cols.filter((c) => c[3] && headerIndex(headers, c[1]) < 0).map((c) => c[1][0]);
      const idCol = headerIndex(headers, spec.cols.find((c) => c[0] === 'id')[1]);
      const noId = values.slice(1).filter((r) => r && r.some((c) => String(c ?? '').trim()) && (idCol < 0 || !(r[idCol] || '').trim())).length;
      out.push({ table, tab: spec.tab, headers, missing, rows: Math.max(values.length - 1, 0), rowsWithoutId: noId });
    }
    return out;
  }
}
