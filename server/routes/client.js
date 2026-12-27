import { notFound, sendJson, sendCsv, badRequest } from '../http.js';
import {
  STATUS, byNewest, countApps, dateInTz, filterRows, latestAts, paginate, sortRows,
  parseListQuery, perDaySeries, toClientApp, toCsv,
} from '../domain.js';

/**
 * Every query here is scoped by the SESSION user's id. No client id is ever read from the
 * request, so a client cannot ask for anyone else's data. Responses are built from the
 * explicit whitelist in toClientApp(): no intern ids/names/e-mails and no internal fields.
 */
export function registerClient(add, { store, config }) {
  async function load(ctx) {
    const clientId = ctx.user.id;
    const [apps, resumes] = await Promise.all([store.list('applications'), store.list('resumes')]);
    const mine = apps.filter((a) => a.clientId === clientId);
    return { mine, resumes: resumes.filter((r) => r.clientId === clientId) };
  }

  const view = (mine) => mine.map((a) => ({ raw: a, view: toClientApp(a) })).filter((x) => x.view);

  function listFor(mine, query) {
    const f = parseListQuery(query);
    const rows = sortRows(filterRows(view(mine).map((x) => x.view), f), f.sort);
    return { rows, filters: f };
  }

  add('GET', '/api/client/overview', { role: 'client' }, async (ctx) => {
    const { mine, resumes } = await load(ctx);
    const now = ctx.now();
    const tz = config.timezone;
    const today = dateInTz(now, tz);
    const range = ['7', '30', '90', 'all'].includes(ctx.query.range) ? ctx.query.range : '30';
    const visible = view(mine);
    const counts = countApps(mine, { tz, now });
    const times = [...mine, ...resumes].map((x) => x.updatedAt || x.createdAt || '').filter(Boolean).sort();
    const recent = visible.map((x) => x.view).sort(byNewest).slice(0, 10);
    const resumeList = resumes
      .map((r) => ({ id: r.id, version: r.version, date: r.date, atsScore: Number.isFinite(r.atsScore) && r.atsScore > 0 ? r.atsScore : null }))
      .sort((a, b) => b.date.localeCompare(a.date) || b.version.localeCompare(a.version));
    sendJson(ctx.res, 200, {
      client: { name: ctx.user.name },
      // Refresh/load updates the displayed last-updated time, per the requirements;
      // dataLastUpdated keeps the honest record-change timestamp alongside it.
      lastUpdated: now.toISOString(),
      lastChecked: now.toISOString(),
      dataLastUpdated: times.length ? times[times.length - 1] : null,
      counts: {
        done: counts.done, doneThisWeek: counts.doneThisWeek, inProgress: counts.inProgress,
        needDetails: counts.needDetails, verified: counts.verified, total: counts.total,
      },
      alert: counts.needDetails > 0 ? (counts.needDetails === 1 ? '1 application needs details from you.' : `${counts.needDetails} applications need details from you.`) : null,
      ats: latestAts(mine.filter((a) => toClientApp(a)), [], tz), // ATS only from Manager-verified applications // null => "Not recorded yet"
      chart: { range, points: perDaySeries(mine.filter((a) => toClientApp(a)), range, today) },
      recent,
      resumes: resumeList,
      approvedResumes: mine
        .filter((a) => a.verified === true && a.resumeStatus === 'Approved' && a.hasResumePdf)
        .sort(byNewest)
        .map((a) => ({
          id: a.id, company: a.company || '', date: a.date,
          resumeFileName: a.resumeFileName || 'resume.pdf',
          atsScore: Number.isFinite(a.atsScore) && a.atsScore > 0 ? a.atsScore : null,
        })),
      platforms: [...new Set(visible.map((x) => x.view.platform).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
      timezone: tz,
    });
  });

  add('GET', '/api/client/applications', { role: 'client' }, async (ctx) => {
    const { mine } = await load(ctx);
    const { rows } = listFor(mine, ctx.query);
    const all = view(mine).length;
    const page = paginate(rows, ctx.query);
    sendJson(ctx.res, 200, { ...page, overallTotal: all, filtered: all !== rows.length });
  });

  add('GET', '/api/client/applications/:id', { role: 'client' }, async (ctx) => {
    const app = await store.get('applications', ctx.params.id);
    // 404 (not 403) so the existence of other clients' records is not revealed
    if (!app || app.clientId !== ctx.user.id) throw notFound('Application not found.');
    const v = toClientApp(app);
    if (!v) throw notFound('Application not found.');
    sendJson(ctx.res, 200, { application: v });
  });

  add('GET', '/api/client/applications/:id/resume', { role: 'client' }, async (ctx) => {
    const app = await store.get('applications', ctx.params.id);
    if (!app || app.clientId !== ctx.user.id || app.verified !== true || app.resumeStatus !== 'Approved' || !app.resumePdfBase64) {
      throw notFound('Approved resume not found.');
    }
    const buf = Buffer.from(app.resumePdfBase64, 'base64');
    const name = String(app.resumeFileName || 'resume.pdf').replace(/[^\w. -]+/g, '_');
    ctx.res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Content-Length': buf.length,
    });
    ctx.res.end(buf);
  });

  add('GET', '/api/client/export', { role: 'client' }, async (ctx) => {
    const { mine } = await load(ctx);
    const type = ctx.query.type === 'list' ? 'list' : 'overview';
    const now = ctx.now();
    const tz = config.timezone;
    const header = ['Date', 'Company', 'Platform', 'Job Link', 'Status', 'Verified', 'ATS Score'];
    const toRow = (a) => [
      a.date, a.company, a.platform, a.jobLink || 'Link not available', a.status,
      a.verified ? 'Yes' : 'No', a.atsScore ?? '',
    ];
    let rows;
    let name;
    if (type === 'list') {
      rows = listFor(mine, ctx.query).rows; // honours the active filters
      name = 'applications-filtered';
    } else {
      rows = view(mine).map((x) => x.view).sort(byNewest);
      name = 'applications-overview';
    }
    const lines = [];
    if (type === 'overview') {
      const c = countApps(mine, { tz, now });
      const resumes = (await load(ctx)).resumes;
      const ats = latestAts(mine.filter((a) => toClientApp(a)), resumes, tz);
      lines.push(
        ['Client', ctx.user.name],
        ['Exported', now.toISOString()],
        ['Applications Done', c.done],
        ['Done this week', c.doneThisWeek],
        ['In Progress', c.inProgress],
        ['Need Details', c.needDetails],
        ['Verified', c.verified],
        ['Latest ATS Score', ats ? `${ats.score} (${ats.date})` : 'Not recorded yet'],
        [],
      );
    } else {
      lines.push(['Client', ctx.user.name], ['Rows exported', rows.length], []);
    }
    lines.push(header, ...rows.map(toRow));
    sendCsv(ctx.res, `${name}-${dateInTz(now, tz)}.csv`, toCsv(lines));
  });
}

export { STATUS, badRequest };
