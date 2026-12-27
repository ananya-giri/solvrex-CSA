import { forbidden, notFound, sendJson, badRequest, conflict } from '../http.js';
import {
  INTERN_STATUSES, STATUS, byNewest, countApps, dateInTz, effectiveStatus, isWaiting,
  normalizePlatform, parseAppInput, normalizeJobLink, serialNumbers,
} from '../domain.js';
import { uuid } from '../security.js';

const FIELDS = ['date', 'company', 'platform', 'jobLink', 'status'];
const MAX_RESUME_BYTES = 5 * 1024 * 1024;

// Resume PDF + ATS score are mandatory when an intern adds an application.
function parseAtsScore(value) {
  if (typeof value !== 'number' && typeof value !== 'string') throw badRequest('ATS Score is mandatory and must be a number between 1 and 100.');
  const n = Number(value);
  if (value === undefined || value === null || value === '' || !Number.isFinite(n) || n < 1 || n > 100) {
    throw badRequest('ATS Score is mandatory and must be a number between 1 and 100.');
  }
  return Math.round(n * 100) / 100;
}

function parseResumePdf(value) {
  const name = String(value?.name || '').trim();
  const data = String(value?.dataBase64 || '');
  if (!name || !data) throw badRequest('Upload Resume (PDF) is mandatory.');
  if (!/\.pdf$/i.test(name)) throw badRequest('Resume must be a PDF file.');
  let buf;
  try { buf = Buffer.from(data, 'base64'); } catch { throw badRequest('Resume PDF could not be read.'); }
  if (!buf.length || buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw badRequest('Resume must be a valid PDF file.');
  if (buf.length > MAX_RESUME_BYTES) throw badRequest('Resume PDF must be 5 MB or smaller.');
  return { resumeFileName: name.slice(0, 200), resumePdfBase64: buf.toString('base64') };
}

export function registerIntern(add, { store, config }) {
  // Duplicate links are only a problem within the same client: the same job may
  // legitimately be applied to for two different clients.
  async function assertUniqueJobLink(jobLink, clientId, excludeId = '') {
    const key = normalizeJobLink(jobLink);
    if (!key) return;
    const duplicate = (await store.list('applications')).find(
      (a) => a.id !== excludeId && a.clientId === clientId && normalizeJobLink(a.jobLink) === key,
    );
    if (duplicate) throw conflict('This job link has already been added for this client.');
  }

  /** Clients currently assigned to this intern (a removed assignment immediately removes access). */
  async function assignedClients(internId) {
    const [assignments, users] = await Promise.all([store.list('assignments'), store.list('users')]);
    const ids = new Set(assignments.filter((a) => a.internId === internId).map((a) => a.clientId));
    return users.filter((u) => ids.has(u.id) && u.role === 'client' && u.active !== false);
  }

  const isMine = (a, internId) => a.internId === internId || a.updatedBy === internId;
  const isLocked = (a) => a.verified === true && effectiveStatus(a) === STATUS.DONE;

  const internView = (a, nameById, internId, serials) => ({
    serial: serials?.get(a.id) ?? null,
    id: a.id,
    clientId: a.clientId,
    clientName: nameById.get(a.clientId) || '',
    date: a.date,
    company: a.company || '',
    platform: a.platform || '',
    jobLink: a.jobLink || '',
    status: effectiveStatus(a) === STATUS.DONE ? STATUS.DONE : (INTERN_STATUSES.includes(a.status) ? a.status : STATUS.ON_IT),
    verified: a.verified === true,
    // View-only for interns: the score the Team Lead recorded (0/missing = not recorded).
    atsScore: Number.isFinite(a.atsScore) && a.atsScore > 0 ? a.atsScore : null,
    atsRecordedAt: a.atsRecordedAt || '',
    resumeFileName: a.resumeFileName || '',
    resumeStatus: a.resumeStatus || 'Under Review',
    submittedAt: a.submittedAt || '',
    waiting: isWaiting(a),
    mine: isMine(a, internId),
    locked: isLocked(a),
    updatedAt: a.updatedAt || a.createdAt || '',
  });

  add('GET', '/api/intern/overview', { role: 'intern' }, async (ctx) => {
    const clients = await assignedClients(ctx.user.id);
    const clientIds = new Set(clients.map((c) => c.id));
    const nameById = new Map(clients.map((c) => [c.id, c.name]));
    // STRICTLY this associate's own work: another associate's applications for the
    // same assigned user must never appear in this dashboard.
    const assignedApps = (await store.list('applications')).filter((a) => clientIds.has(a.clientId));
    const myApps = assignedApps.filter((a) => isMine(a, ctx.user.id));
    const now = ctx.now();
    const serials = serialNumbers(assignedApps);
    const rows = myApps.map((a) => internView(a, nameById, ctx.user.id, serials)).sort(byNewest);
    const myRows = rows;
    sendJson(ctx.res, 200, {
      intern: { name: ctx.user.name },
      statuses: INTERN_STATUSES,
      today: dateInTz(now, config.timezone),
      // counts cover the client's whole progress, not only this intern's entries
      clients: clients
        .map((c) => {
          const k = countApps(myApps.filter((a) => a.clientId === c.id), { tz: config.timezone, now });
          return {
            id: c.id, name: c.name, done: k.done, inProgress: k.inProgress,
            needDetails: k.needDetails, verified: k.verified, waiting: k.waiting, total: k.total,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
      waiting: rows.filter((r) => r.waiting),
      history: rows,
      myWork: myRows,
      applications: rows,
    });
  });

  add('POST', '/api/intern/applications', { role: 'intern' }, async (ctx) => {
    const clientId = String(ctx.body.clientId ?? '');
    const { clientId: _omit, submitForVerification, atsScore, resumePdf, ...rest } = ctx.body;
    const clients = await assignedClients(ctx.user.id);
    if (!clients.some((c) => c.id === clientId)) throw forbidden('You are not assigned to this client.');
    const input = parseAppInput(rest, {
      allowed: FIELDS, statuses: INTERN_STATUSES, today: dateInTz(ctx.now(), config.timezone), partial: false,
    });
    await assertUniqueJobLink(input.jobLink, clientId);
    const serials = serialNumbers((await store.list('applications')).filter((a) => a.clientId === clientId));
    const serial = Math.max(0, ...serials.values()) + 1;
    const nowIso = ctx.now().toISOString();
    const row = {
      id: uuid(), serial, clientId, internId: ctx.user.id, ...input,
      verified: false, verifiedBy: '', verifiedAt: '',
      atsScore: parseAtsScore(atsScore), atsRecordedAt: nowIso, resumeStatus: 'Under Review', ...parseResumePdf(resumePdf),
      submittedAt: submitForVerification === true ? nowIso : '',
      createdAt: nowIso, updatedAt: nowIso, updatedBy: ctx.user.id,
    };
    const inserted = await store.insert('applications', row);
    sendJson(ctx.res, 201, { application: internView(inserted || row, new Map(clients.map((c) => [c.id, c.name])), ctx.user.id) });
  });

  async function loadEditable(ctx) {
    const app = await store.get('applications', ctx.params.id);
    if (!app) throw notFound('Application not found.');
    const clients = await assignedClients(ctx.user.id);
    if (!clients.some((c) => c.id === app.clientId)) {
      if (isMine(app, ctx.user.id)) throw forbidden('You are no longer assigned to this client.');
      throw notFound('Application not found.');
    }
    // Another associate's work is not editable/deletable from this dashboard.
    if (!isMine(app, ctx.user.id)) throw forbidden('This application belongs to another associate.');
    return { app, clients };
  }

  add('PATCH', '/api/intern/applications/:id', { role: 'intern' }, async (ctx) => {
    const { app, clients } = await loadEditable(ctx);
    if (isLocked(app)) throw forbidden('Verified, completed work is locked. Ask your Team Lead to change it.');
    const { submitForVerification, clientId: requestedClientId, atsScore, resumePdf, ...body } = ctx.body;
    // The client dropdown may move the application, but only between clients
    // currently assigned to this intern.
    const targetClientId = requestedClientId === undefined ? app.clientId : String(requestedClientId);
    if (!clients.some((c) => c.id === targetClientId)) throw forbidden('You are not assigned to this client.');
    if ('platform' in body && body.platform === app.platform && !normalizePlatform(body.platform)) delete body.platform;
    const input = parseAppInput(body, {
      allowed: FIELDS, statuses: INTERN_STATUSES, today: dateInTz(ctx.now(), config.timezone), partial: true,
    });
    if ('jobLink' in input || targetClientId !== app.clientId) {
      await assertUniqueJobLink('jobLink' in input ? input.jobLink : app.jobLink, targetClientId, app.id);
    }
    const nowIso = ctx.now().toISOString();
    const patch = { ...input, clientId: targetClientId, updatedAt: nowIso, updatedBy: ctx.user.id };
    if (atsScore !== undefined) { patch.atsScore = parseAtsScore(atsScore); patch.atsRecordedAt = nowIso; }
    if (resumePdf !== undefined) Object.assign(patch, parseResumePdf(resumePdf));
    if (atsScore !== undefined || resumePdf !== undefined) patch.resumeStatus = 'Under Review';
    if (!app.internId) patch.internId = ctx.user.id;
    // Editing work the Lead already verified (but not marked done) sends it back
    // for a fresh check instead of locking the intern out of unfinished work.
    if (app.verified === true) Object.assign(patch, { verified: false, verifiedBy: '', verifiedAt: '' });
    if (submitForVerification === true) patch.submittedAt = nowIso;
    else if (submitForVerification === false) patch.submittedAt = '';
    else if (app.verified === true) patch.submittedAt = '';
    const updated = await store.update('applications', app.id, patch);
    sendJson(ctx.res, 200, { application: internView(updated, new Map(clients.map((c) => [c.id, c.name])), ctx.user.id) });
  });

  add('DELETE', '/api/intern/applications/:id', { role: 'intern' }, async (ctx) => {
    const { app } = await loadEditable(ctx);
    if (isLocked(app)) throw forbidden('Verified, completed work is locked. Ask your Team Lead to delete it.');
    await store.remove('applications', app.id);
    sendJson(ctx.res, 200, { ok: true });
  });

  add('POST', '/api/intern/applications/:id/submit', { role: 'intern' }, async (ctx) => {
    const { app, clients } = await loadEditable(ctx);
    if (isLocked(app)) throw forbidden('Verified, completed work is locked.');
    if (app.verified === true) throw badRequest('This application is already verified.');
    const nowIso = ctx.now().toISOString();
    const patch = { submittedAt: app.submittedAt || nowIso, updatedAt: nowIso, updatedBy: ctx.user.id };
    if (!app.internId) patch.internId = ctx.user.id;
    const updated = await store.update('applications', app.id, patch);
    sendJson(ctx.res, 200, { application: internView(updated, new Map(clients.map((c) => [c.id, c.name])), ctx.user.id) });
  });

  add('POST', '/api/intern/applications/:id/withdraw', { role: 'intern' }, async (ctx) => {
    const { app, clients } = await loadEditable(ctx);
    if (app.verified === true) throw badRequest('Verified work cannot be withdrawn.');
    const updated = await store.update('applications', app.id, {
      submittedAt: '', updatedAt: ctx.now().toISOString(), updatedBy: ctx.user.id,
    });
    sendJson(ctx.res, 200, { application: internView(updated, new Map(clients.map((c) => [c.id, c.name])), ctx.user.id) });
  });
}
