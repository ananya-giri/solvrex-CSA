import { badRequest, conflict, notFound, sendCsv, sendJson } from '../http.js';
import {
  STATUS, ROLES, byNewest, countApps, dateInTz, filterRows, isValidDate, isWaiting, paginate,
  parseAppInput, parseListQuery, sortRows, toCsv, validateAts, effectiveStatus, normalizeJobLink, normalizePlatform, serialNumbers,
} from '../domain.js';
import { uuid } from '../security.js';
import { createUser, publicUser, resetToTemporary } from '../users.js';


const ALL_STATUSES = [STATUS.ON_IT, STATUS.NEED, STATUS.DONE];
const EDIT_FIELDS = ['date', 'company', 'platform', 'jobLink', 'status', 'atsScore'];

export function registerLead(add, { store, config }) {
  const R = { role: 'teamlead' };
  const tz = config.timezone;

  async function assertUniqueJobLink(jobLink, clientId, excludeId = '') {
    const key = normalizeJobLink(jobLink);
    if (!key) return;
    const duplicate = (await store.list('applications')).find(
      (a) => a.id !== excludeId && a.clientId === clientId && normalizeJobLink(a.jobLink) === key,
    );
    if (duplicate) throw conflict('This job link has already been added for this client.');
  }

  async function validClient(id) {
    const client = await store.get('users', String(id ?? ''));
    if (!client || client.role !== 'client') throw badRequest('Choose a valid client.');
    return client;
  }
  async function validIntern(id, { optional = false } = {}) {
    if (optional && !id) return null;
    const intern = await store.get('users', String(id ?? ''));
    if (!intern || intern.role !== 'intern' || intern.active === false) throw badRequest('Choose a valid intern.');
    return intern;
  }

  async function directory() {
    const users = await store.list('users');
    return { users, byId: new Map(users.map((u) => [u.id, u])) };
  }

  function leadView(a, byId, serials) {
    return {
      serial: serials?.get(a.id) ?? null,
      id: a.id,
      clientId: a.clientId,
      clientName: byId.get(a.clientId)?.name || '(removed client)',
      internId: a.internId || '',
      internName: byId.get(a.internId)?.name || '',
      date: a.date,
      company: a.company || '',
      platform: a.platform || '',
      jobLink: a.jobLink || '',
      status: effectiveStatus(a) ?? a.status,
      rawStatus: a.status,
      verified: a.verified === true,
      verifiedAt: a.verifiedAt || '',
      submittedAt: a.submittedAt || '',
      waiting: isWaiting(a),
      atsScore: Number.isFinite(a.atsScore) && a.atsScore > 0 ? a.atsScore : null,
      resumeFileName: a.resumeFileName || '',
      hasResumePdf: a.hasResumePdf ?? !!a.resumePdfBase64,
      resumeStatus: a.resumeStatus || 'Under Review',
      updatedAt: a.updatedAt || a.createdAt || '',
    };
  }

  // ---------- overview ----------
  add('GET', '/api/lead/overview', R, async (ctx) => {
    const { users, byId } = await directory();
    const [apps, assignments] = await Promise.all([store.list('applications'), store.list('assignments')]);
    const now = ctx.now();
    const internsOf = new Map();
    for (const a of assignments) {
      if (!internsOf.has(a.clientId)) internsOf.set(a.clientId, []);
      internsOf.get(a.clientId).push(a.internId);
    }
    const clients = users.filter((u) => u.role === 'client').map((c) => {
      const k = countApps(apps.filter((a) => a.clientId === c.id), { tz, now });
      return {
        ...publicUser(c),
        internIds: internsOf.get(c.id) || [],
        internNames: (internsOf.get(c.id) || []).map((id) => byId.get(id)?.name || ''),
        internId: (internsOf.get(c.id) || [])[0] || '',
        internName: byId.get((internsOf.get(c.id) || [])[0])?.name || '',
        total: k.total, done: k.done, inProgress: k.inProgress, needDetails: k.needDetails, verified: k.verified, waiting: k.waiting,
      };
    });
    const interns = users.filter((u) => u.role === 'intern').map((i) => {
      const assignedClientIds = new Set(assignments.filter((a) => a.internId === i.id).map((a) => a.clientId));
      // The intern dashboard is scoped by current client assignment, not by the
      // historical internId on each row. This includes handed-over and imported work.
      const assignedWork = apps.filter((a) => assignedClientIds.has(a.clientId));
      const k = countApps(assignedWork, { tz, now });
      return {
        ...publicUser(i),
        clients: assignments.filter((a) => a.internId === i.id).map((a) => ({ id: a.clientId, name: byId.get(a.clientId)?.name || '' })),
        total: k.total, waiting: k.waiting, verified: k.verified, done: k.done, doneThisWeek: k.doneThisWeek, inProgress: k.inProgress, needDetails: k.needDetails,
      };
    });
    sendJson(ctx.res, 200, {
      lead: { id: ctx.user.id, name: ctx.user.name },
      today: dateInTz(now, tz),
      statuses: ALL_STATUSES,
      clients,
      interns,
      teamLeads: users.filter((u) => u.role === 'teamlead').map(publicUser),
      queueSize: apps.filter((a) => isWaiting(a)).length,
    });
  });

  // ---------- system status ----------
  add('GET', '/api/lead/system', R, async (ctx) => {
    let sheetsStatus = null;
    if (store.sheets) {
      try {
        const tabs = await store.sheets.diagnose();
        sheetsStatus = { ok: tabs.every((t) => !t.missing.length), tabs };
      } catch (e) {
        sheetsStatus = { ok: false, error: e.message };
      }
    }
    const warnings = [];
    if (config.mail.mode === 'file') warnings.push('Password-reset e-mails are not being delivered: MAIL_MODE=file only writes them to a server file. Set MAIL_MODE=resend or webhook for production.');
    if (config.mail.mode === 'resend' && !config.mail.resendApiKey) warnings.push('MAIL_MODE=resend but RESEND_API_KEY is not set, so password-reset e-mails will fail.');
    if (config.mail.mode === 'webhook' && !config.mail.webhookUrl) warnings.push('MAIL_MODE=webhook but MAIL_WEBHOOK_URL is not set, so password-reset e-mails will fail.');
    if (config.production && /localhost|127\.0\.0\.1/.test(config.baseUrl)) warnings.push('APP_BASE_URL still points at localhost, so password-reset links will not work for users.');
    sendJson(ctx.res, 200, {
      dataSource: store.kind,
      mailMode: config.mail.mode,
      mailConfigured: warnings.length === 0,
      warnings,
      timezone: tz,
      sheetsConfigured: Boolean(config.sheets.sheetId && (config.sheets.keyFile || (config.sheets.clientEmail && config.sheets.privateKey))),
      sheetsStatus,
    });
  });

  // ---------- accounts ----------
  add('POST', '/api/lead/users', R, async (ctx) => {
    const { name, email, role, password } = ctx.body;
    const { user, tempPassword } = await createUser(store, { name, email, role, password, now: ctx.now() });
    // the temporary password is shown once, to the Team Lead, and is never stored in readable form
    sendJson(ctx.res, 201, { user: publicUser(user), tempPassword });
  });

  add('POST', '/api/lead/users/bulk', R, async (ctx) => {
    const entries = ctx.body.users;
    if (!Array.isArray(entries) || !entries.length) throw badRequest('Send a non-empty users array.');
    if (entries.length > 100) throw badRequest('You can create at most 100 accounts at a time.');
    const created = [];
    const errors = [];
    for (let idx = 0; idx < entries.length; idx++) {
      const item = entries[idx] || {};
      try {
        const { user, tempPassword } = await createUser(store, {
          name: item.name, email: item.email, role: item.role, password: item.password, now: ctx.now(),
        });
        created.push({ user: publicUser(user), tempPassword });
      } catch (e) {
        errors.push({ row: idx + 1, email: String(item.email || ''), error: e.message });
      }
    }
    sendJson(ctx.res, 200, { created, errors });
  });

  add('POST', '/api/lead/users/:id/reset-password', R, async (ctx) => {
    const u = await store.get('users', ctx.params.id);
    if (!u) throw notFound('User not found.');
    const tempPassword = await resetToTemporary(store, u.id);
    sendJson(ctx.res, 200, { user: publicUser(u), tempPassword });
  });

  add('PATCH', '/api/lead/users/:id', R, async (ctx) => {
    const u = await store.get('users', ctx.params.id);
    if (!u) throw notFound('User not found.');
    if (typeof ctx.body.active !== 'boolean') throw badRequest('Send { "active": true|false }.');
    if (u.id === ctx.user.id) throw badRequest('You cannot deactivate your own account.');
    await store.update('users', u.id, { active: ctx.body.active });
    if (!ctx.body.active) {
      await store.removeWhere('sessions', (s) => s.userId === u.id);
    }
    sendJson(ctx.res, 200, { user: publicUser({ ...u, active: ctx.body.active }) });
  });

  // ---------- assignments (a client may have several interns) ----------
  add('PUT', '/api/lead/assignments', R, async (ctx) => {
    const { clientId, internId } = ctx.body;
    const client = await store.get('users', String(clientId ?? ''));
    const intern = await store.get('users', String(internId ?? ''));
    if (!client || client.role !== 'client' || client.active === false) throw badRequest('Choose a valid client.');
    if (!intern || intern.role !== 'intern' || intern.active === false) throw badRequest('Choose a valid intern.');
    const current = (await store.list('assignments')).filter((a) => a.clientId === client.id);
    const existing = current.find((a) => a.internId === intern.id);
    if (existing) return sendJson(ctx.res, 200, { assignment: existing, changed: false });
    const row = { id: uuid(), clientId: client.id, internId: intern.id, createdAt: ctx.now().toISOString() };
    await store.insert('assignments', row);
    sendJson(ctx.res, 200, { assignment: row, changed: true, reassigned: false });
  });

  add('DELETE', '/api/lead/assignments/:clientId/:internId', R, async (ctx) => {
    const n = await store.removeWhere(
      'assignments',
      (a) => a.clientId === ctx.params.clientId && a.internId === ctx.params.internId,
    );
    if (!n) throw notFound('That intern is not assigned to this client.');
    sendJson(ctx.res, 200, { ok: true });
  });

  add('DELETE', '/api/lead/assignments/:clientId', R, async (ctx) => {
    const n = await store.removeWhere('assignments', (a) => a.clientId === ctx.params.clientId);
    if (!n) throw notFound('That client has no assignment.');
    sendJson(ctx.res, 200, { ok: true });
  });

  // ---------- applications / verification queue ----------
  add('GET', '/api/lead/applications/:id/resume', R, async (ctx) => {
    const app = await store.get('applications', ctx.params.id);
    if (!app || !app.resumePdfBase64) throw notFound('Resume PDF not found for this application.');
    const buf = Buffer.from(app.resumePdfBase64, 'base64');
    const safe = String(app.resumeFileName || 'resume.pdf').replace(/[^\w. -]+/g, '_');
    ctx.res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${safe}"`,
      'Content-Length': buf.length,
    });
    ctx.res.end(buf);
  });

  add('GET', '/api/lead/applications', R, async (ctx) => {
    const f = parseListQuery(ctx.query, { allowIds: true });
    const { byId } = await directory();
    const allApps = await store.list('applications'); const serials = serialNumbers(allApps);
    let rows = allApps.map((a) => leadView(a, byId, serials));
    if (f.clientId) rows = rows.filter((r) => r.clientId === f.clientId);
    if (f.internId) rows = rows.filter((r) => r.internId === f.internId);
    if (f.queue) rows = rows.filter((r) => r.waiting);
    rows = sortRows(filterRows(rows, f), f.sort);
    sendJson(ctx.res, 200, paginate(rows, ctx.query));
  });

  add('GET', '/api/lead/export', R, async (ctx) => {
    const f = parseListQuery(ctx.query, { allowIds: true });
    const { byId } = await directory();
    const allApps = await store.list('applications'); const serials = serialNumbers(allApps);
    let rows = allApps.map((a) => leadView(a, byId, serials));
    if (f.clientId) rows = rows.filter((r) => r.clientId === f.clientId);
    if (f.internId) rows = rows.filter((r) => r.internId === f.internId);
    if (f.queue) rows = rows.filter((r) => r.waiting);
    rows = sortRows(filterRows(rows, f), f.sort);
    const now = ctx.now();
    const header = ['Date', 'Client', 'Intern', 'Company', 'Platform', 'Job Link', 'Status', 'Verified', 'Verified At', 'ATS Score'];
    const lines = [
      ['Exported by', ctx.user.name],
      ['Exported at', now.toISOString()],
      ['Rows', rows.length],
      [],
      header,
      ...rows.map((r) => [
        r.date, r.clientName, r.internName, r.company, r.platform, r.jobLink || 'Link not available',
        r.status, r.verified ? 'Yes' : 'No', r.verifiedAt || '', r.atsScore ?? '',
      ]),
    ];
    sendCsv(ctx.res, `csa-applications-${dateInTz(now, tz)}.csv`, toCsv(lines));
  });

  // Work by the date it was actually done/updated (falling back to the application
  // date for imported rows with no timestamps), per intern and client.
  add('GET', '/api/lead/activity', R, async (ctx) => {
    const f = parseListQuery(ctx.query, { allowIds: true });
    const { byId } = await directory();
    let rows = (await store.list('applications')).map((a) => {
      const r = leadView(a, byId);
      const ts = a.updatedAt || a.createdAt || '';
      const workDate = ts && !Number.isNaN(new Date(ts).getTime()) ? dateInTz(new Date(ts), tz) : a.date;
      return { ...r, applicationDate: r.date, date: workDate };
    });
    if (f.clientId) rows = rows.filter((r) => r.clientId === f.clientId);
    if (f.internId) rows = rows.filter((r) => r.internId === f.internId);
    rows = filterRows(rows, f);
    const groups = new Map();
    for (const r of rows) {
      const k = `${r.date}|${r.internId}|${r.clientId}`;
      const g = groups.get(k) || {
        date: r.date, internId: r.internId, internName: r.internName, clientId: r.clientId, clientName: r.clientName,
        total: 0, done: 0, inProgress: 0, needDetails: 0, waiting: 0, verified: 0,
      };
      g.total++;
      if (r.status === STATUS.DONE && r.verified) g.done++;
      else if (r.status === STATUS.NEED) g.needDetails++;
      else if (r.status === STATUS.ON_IT) g.inProgress++;
      if (r.verified) g.verified++;
      if (r.waiting) g.waiting++;
      groups.set(k, g);
    }
    const out = [...groups.values()].sort((a, b) => b.date.localeCompare(a.date) || a.internName.localeCompare(b.internName));
    sendJson(ctx.res, 200, paginate(out, ctx.query));
  });

  add('POST', '/api/lead/applications', R, async (ctx) => {
    const { clientId, internId, atsScore, verified, ...rest } = ctx.body;
    const client = await validClient(clientId);
    const intern = await validIntern(internId, { optional: true });
    const input = parseAppInput(rest, {
      allowed: EDIT_FIELDS, statuses: ALL_STATUSES, today: dateInTz(ctx.now(), tz), partial: false,
    });
    await assertUniqueJobLink(input.jobLink, client.id);
    const nowIso = ctx.now().toISOString();
    const isVerified = verified === true || input.status === STATUS.DONE;
    const serial = Math.max(0, ...serialNumbers((await store.list('applications')).filter((a) => a.clientId === client.id)).values()) + 1;
    const row = {
      id: uuid(), serial, resumeStatus: 'Under Review', clientId: client.id, internId: intern ? intern.id : '', ...input,
      verified: isVerified, verifiedBy: isVerified ? ctx.user.id : '', verifiedAt: isVerified ? nowIso : '',
      atsScore: validateAts(atsScore), atsRecordedAt: validateAts(atsScore) === null ? '' : nowIso,
      submittedAt: '', createdAt: nowIso, updatedAt: nowIso, updatedBy: ctx.user.id,
    };
    const inserted = await store.insert('applications', row);
    const { byId } = await directory();
    sendJson(ctx.res, 201, { application: leadView(inserted || row, byId) });
  });

  add('PATCH', '/api/lead/applications/:id', R, async (ctx) => {
    const app = await store.get('applications', ctx.params.id);
    if (!app) throw notFound('Application not found.');
    const { atsScore, clientId, internId, resumeStatus, ...rest } = ctx.body;
    if ('platform' in rest && rest.platform === app.platform && !normalizePlatform(rest.platform)) delete rest.platform;
    const input = parseAppInput(rest, { allowed: EDIT_FIELDS, statuses: ALL_STATUSES, today: dateInTz(ctx.now(), tz), partial: true });
    const targetClientId = clientId !== undefined ? (await validClient(clientId)).id : app.clientId;
    const targetInternId = internId !== undefined
      ? ((await validIntern(internId, { optional: true }))?.id || '')
      : app.internId;
    await assertUniqueJobLink('jobLink' in input ? input.jobLink : app.jobLink, targetClientId, app.id);
    const nowIso = ctx.now().toISOString();
    const patch = { ...input, clientId: targetClientId, internId: targetInternId, updatedAt: nowIso, updatedBy: ctx.user.id };
    if ('atsScore' in ctx.body) {
      patch.atsScore = validateAts(atsScore);
      patch.atsRecordedAt = patch.atsScore === null ? '' : nowIso;
    }
    if ('resumeStatus' in ctx.body) {
      if (!['Under Review', 'Approved', 'Needs Changes', 'Rejected'].includes(resumeStatus)) {
        throw badRequest('Resume Status must be Under Review, Approved, Needs Changes, or Rejected.');
      }
      patch.resumeStatus = resumeStatus;
    }
    // marking IT'S DONE is itself the verification step: only verified work can be done
    if (input.status === STATUS.DONE && app.verified !== true) {
      Object.assign(patch, { verified: true, verifiedBy: ctx.user.id, verifiedAt: nowIso });
    }
    // moving a finished application back to another status keeps it verified but no longer "done"
    const updated = await store.update('applications', app.id, patch);
    const { byId } = await directory();
    sendJson(ctx.res, 200, { application: leadView(updated, byId) });
  });

  add('POST', '/api/lead/applications/:id/verify', R, async (ctx) => {
    const app = await store.get('applications', ctx.params.id);
    if (!app) throw notFound('Application not found.');
    const extra = Object.keys(ctx.body).filter((k) => !['atsScore', 'markDone'].includes(k));
    if (extra.length) throw badRequest(`Field not allowed: ${extra.join(', ')}`);
    if (!effectiveStatus(app)) throw badRequest('This application has an unknown status. Edit it before verifying.');
    const nowIso = ctx.now().toISOString();
    const patch = { verified: true, verifiedBy: ctx.user.id, verifiedAt: nowIso, resumeStatus: 'Approved', updatedAt: nowIso, updatedBy: ctx.user.id };
    if ('atsScore' in ctx.body) {
      patch.atsScore = validateAts(ctx.body.atsScore);
      patch.atsRecordedAt = patch.atsScore === null ? '' : nowIso;
    }
    if (ctx.body.markDone === true) patch.status = STATUS.DONE;
    const updated = await store.update('applications', app.id, patch);
    const { byId } = await directory();
    sendJson(ctx.res, 200, { application: leadView(updated, byId) });
  });

  add('POST', '/api/lead/applications/bulk-verify', R, async (ctx) => {
    const ids = ctx.body.ids;
    if (!Array.isArray(ids) || !ids.length) throw badRequest('Select at least one application.');
    if (ids.length > 100) throw badRequest('You can verify at most 100 applications at a time.');
    const markDone = ctx.body.markDone === true;
    const nowIso = ctx.now().toISOString();
    let verifiedCount = 0;
    let skipped = 0;
    for (const id of ids) {
      const app = await store.get('applications', String(id ?? ''));
      if (!app || !effectiveStatus(app) || !isWaiting(app)) { skipped++; continue; }
      const patch = { verified: true, verifiedBy: ctx.user.id, verifiedAt: nowIso, resumeStatus: 'Approved', updatedAt: nowIso, updatedBy: ctx.user.id };
      if (markDone) patch.status = STATUS.DONE;
      await store.update('applications', app.id, patch);
      verifiedCount++;
    }
    sendJson(ctx.res, 200, { verifiedCount, skipped });
  });

  add('POST', '/api/lead/applications/:id/unverify', R, async (ctx) => {
    const app = await store.get('applications', ctx.params.id);
    if (!app) throw notFound('Application not found.');
    const patch = {
      verified: false, verifiedBy: '', verifiedAt: '', submittedAt: '', updatedAt: ctx.now().toISOString(), updatedBy: ctx.user.id,
      ...(app.status === STATUS.DONE ? { status: STATUS.ON_IT } : {}),
    };
    const updated = await store.update('applications', app.id, patch);
    const { byId } = await directory();
    sendJson(ctx.res, 200, { application: leadView(updated, byId) });
  });

  add('DELETE', '/api/lead/applications/:id', R, async (ctx) => {
    const app = await store.get('applications', ctx.params.id);
    if (!app) throw notFound('Application not found.');
    await store.remove('applications', app.id);
    sendJson(ctx.res, 200, { ok: true });
  });

  // ---------- resume versions ----------
  add('GET', '/api/lead/resumes', R, async (ctx) => {
    const rows = (await store.list('resumes'))
      .filter((r) => !ctx.query.clientId || r.clientId === ctx.query.clientId)
      .sort((a, b) => b.date.localeCompare(a.date));
    sendJson(ctx.res, 200, { resumes: rows });
  });

  add('POST', '/api/lead/resumes', R, async (ctx) => {
    const { clientId, version, date, atsScore } = ctx.body;
    const client = await store.get('users', String(clientId ?? ''));
    if (!client || client.role !== 'client') throw badRequest('Choose a valid client.');
    const v = String(version ?? '').trim().slice(0, 80);
    if (!v) throw badRequest('Resume version name is required.');
    if (!isValidDate(date)) throw badRequest('Date must be a valid date (YYYY-MM-DD).');
    if (date > dateInTz(ctx.now(), tz)) throw badRequest('Resume date cannot be in the future.');
    if ((await store.list('resumes')).some((r) => r.clientId === client.id && r.version === v)) {
      throw conflict('That resume version already exists for this client.');
    }
    const nowIso = ctx.now().toISOString();
    const row = { id: uuid(), clientId: client.id, version: v, date, atsScore: validateAts(atsScore), createdAt: nowIso, updatedAt: nowIso };
    const inserted = await store.insert('resumes', row);
    sendJson(ctx.res, 201, { resume: inserted || row });
  });

  add('PATCH', '/api/lead/resumes/:id', R, async (ctx) => {
    const existing = await store.get('resumes', ctx.params.id);
    if (!existing) throw notFound('Resume version not found.');
    const extra = Object.keys(ctx.body).filter((k) => !['version', 'date', 'atsScore', 'clientId'].includes(k));
    if (extra.length) throw badRequest(`Field not allowed: ${extra.join(', ')}`);
    const patch = { updatedAt: ctx.now().toISOString() };
    if ('clientId' in ctx.body) patch.clientId = (await validClient(ctx.body.clientId)).id;
    if ('version' in ctx.body) {
      const v = String(ctx.body.version ?? '').trim().slice(0, 80);
      if (!v) throw badRequest('Resume version name is required.');
      patch.version = v;
    }
    if ('date' in ctx.body) {
      if (!isValidDate(ctx.body.date)) throw badRequest('Date must be a valid date (YYYY-MM-DD).');
      if (ctx.body.date > dateInTz(ctx.now(), tz)) throw badRequest('Resume date cannot be in the future.');
      patch.date = ctx.body.date;
    }
    if ('atsScore' in ctx.body) patch.atsScore = validateAts(ctx.body.atsScore);
    const clientId = patch.clientId || existing.clientId;
    const version = patch.version || existing.version;
    if ((await store.list('resumes')).some((r) => r.id !== existing.id && r.clientId === clientId && r.version === version)) {
      throw conflict('That resume version already exists for this client.');
    }
    const updated = await store.update('resumes', existing.id, patch);
    sendJson(ctx.res, 200, { resume: updated });
  });

  add('DELETE', '/api/lead/resumes/:id', R, async (ctx) => {
    const existing = await store.get('resumes', ctx.params.id);
    if (!existing) throw notFound('Resume version not found.');
    await store.remove('resumes', existing.id);
    sendJson(ctx.res, 200, { ok: true });
  });
}

export { ROLES };
