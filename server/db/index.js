import path from 'node:path';
import { LocalStore } from './localStore.js';
import { SheetsStore } from './sheetsStore.js';
import { MongooseStore } from './mongooseStore.js';

const SHEET_TABLES = new Set(['applications', 'resumes']);

/**
 * In MongoDB mode, accounts/security/assignments use MongoDB. Set WORK_DATA_SOURCE=sheets
 * to keep applications and resumes in the live Google Sheet at the same time.
 * Legacy local and Sheets-only modes remain supported.
 *
 * Existing tracker sheets often name the client/intern instead of carrying internal
 * user ids, so sheet rows are resolved against the selected account store by id, then exact
 * e-mail, then exact (unique) account name. Unresolved values are left untouched:
 * they match no client login, and the Team Lead can reassign the row in the app.
 */
export function createStore(config, { fetchImpl, mongoStore: injectedMongoStore } = {}) {
  const mongo = config.dataSource === 'mongodb' ? (injectedMongoStore || new MongooseStore(config.mongo)) : null;
  const local = config.dataSource === 'mongodb' ? null : new LocalStore(path.resolve(config.dataDir));
  const useSheets = config.dataSource === 'sheets' || (config.dataSource === 'mongodb' && config.workDataSource === 'sheets');
  const sheets = useSheets ? new SheetsStore(config.sheets, { fetchImpl }) : null;
  const accountStore = mongo || local;
  const backend = (t) => (sheets && SHEET_TABLES.has(t) ? sheets : accountStore);

  async function resolvePeople(table, rows) {
    if (!sheets || !SHEET_TABLES.has(table) || !rows.length) return rows;
    const users = await accountStore.list('users');
    const byId = new Map(users.map((u) => [u.id, u]));
    const uniqueBy = (key) => {
      const map = new Map();
      for (const u of users) {
        const k = String(u[key] || '').trim().toLowerCase();
        if (!k) continue;
        map.set(k, map.has(k) ? null : u); // ambiguous names resolve to nobody
      }
      return map;
    };
    const byEmail = uniqueBy('email');
    const byName = uniqueBy('name');
    const resolve = (value, role) => {
      const raw = String(value ?? '').trim();
      if (!raw) return raw;
      const hit = byId.get(raw) || byEmail.get(raw.toLowerCase()) || byName.get(raw.toLowerCase());
      return hit && hit.role === role ? hit.id : raw;
    };
    return rows.map((r) => ({
      ...r,
      clientId: resolve(r.clientId, 'client'),
      ...(table === 'applications' ? { internId: resolve(r.internId, 'intern') } : {}),
    }));
  }

  // When work rows live in Google Sheets, resume PDF bytes cannot go in the
  // sheet. Keep them in MongoDB (resumeFiles, keyed by application id) so the
  // mandatory intern upload is actually stored and Lead can view it.
  const pdfSideStore = sheets && mongo ? mongo : null;
  async function savePdf(id, row) {
    if (!pdfSideStore || !row?.resumePdfBase64) return;
    const existing = await pdfSideStore.get('resumeFiles', id);
    const doc = { id, resumeFileName: row.resumeFileName || '', resumePdfBase64: row.resumePdfBase64 };
    if (existing) await pdfSideStore.update('resumeFiles', id, doc);
    else await pdfSideStore.insert('resumeFiles', doc);
  }

  return {
    kind: mongo ? (sheets ? 'mongodb+sheets' : 'mongodb') : sheets ? 'sheets' : 'local',
    sheets,
    // List views never need PDF bytes (up to ~6.7 MB base64 per row); strip
    // them here so every overview/list stays light. get() keeps them for the
    // Lead resume download.
    list: async (t) => {
      const rows = await resolvePeople(t, await backend(t).list(t));
      if (t !== 'applications') return rows;
      let pdfIds = null;
      if (pdfSideStore) {
        try { pdfIds = new Set((await pdfSideStore.list('resumeFiles')).map((r) => r.id)); } catch { pdfIds = new Set(); }
      }
      return rows.map(({ resumePdfBase64, ...rest }) => ({
        ...rest,
        hasResumePdf: rest.hasResumePdf ?? (!!resumePdfBase64 || (pdfIds ? pdfIds.has(rest.id) : false)),
      }));
    },
    get: async (t, id) => {
      const row = await backend(t).get(t, id);
      if (!row) return null;
      const resolved = (await resolvePeople(t, [row]))[0];
      if (t === 'applications' && pdfSideStore && !resolved.resumePdfBase64) {
        const pdf = await pdfSideStore.get('resumeFiles', id).catch(() => null);
        if (pdf?.resumePdfBase64) return { ...resolved, resumePdfBase64: pdf.resumePdfBase64, hasResumePdf: true };
      }
      return resolved;
    },
    insert: async (t, row) => {
      const inserted = await backend(t).insert(t, row);
      if (t === 'applications') await savePdf(row.id, row);
      return inserted;
    },
    update: async (t, id, patch) => {
      const updated = await backend(t).update(t, id, patch);
      if (t === 'applications' && patch?.resumePdfBase64) await savePdf(id, patch);
      return updated;
    },
    remove: async (t, id) => {
      const removed = await backend(t).remove(t, id);
      if (t === 'applications' && pdfSideStore) await pdfSideStore.remove('resumeFiles', id).catch(() => {});
      return removed;
    },
    removeWhere: (t, pred) => accountStore.removeWhere(t, pred),
    close: async () => { await mongo?.close?.(); await local?.close?.(); },
  };
}
