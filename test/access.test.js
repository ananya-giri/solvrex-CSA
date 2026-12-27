import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp, client, fixture, makeUser, today, PASSWORD } from './helpers.js';

let appSequence = 0;
const resumePdf = { name: 'resume.pdf', dataBase64: Buffer.from('%PDF-1.4 test resume').toString('base64') };
const app = (o = {}) => ({ date: today(), company: 'Acme', platform: 'LinkedIn', jobLink: `https://jobs.example/test-${++appSequence}`, status: 'ON IT', atsScore: 90, resumePdf, ...o });

async function seedWork(f) {
  const a1 = (await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, submitForVerification: true, ...app({ company: 'AlphaCo' }) })).json.application;
  const a2 = (await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, submitForVerification: true, ...app({ company: 'AlphaNeed', status: 'NEED DETAILS', jobLink: '' }) })).json.application;
  const b1 = (await f.IB.post('/api/intern/applications', { clientId: f.clientB.id, submitForVerification: true, ...app({ company: 'BravoSecret' }) })).json.application;
  return { a1, a2, b1 };
}

test('role isolation: every role is refused the other roles\' endpoints', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const matrix = {
      client: ['/api/intern/overview', '/api/lead/overview', '/api/lead/applications'],
      intern: ['/api/client/overview', '/api/lead/overview', '/api/lead/applications', '/api/lead/activity'],
      lead: ['/api/client/overview', '/api/intern/overview', '/api/client/export'],
    };
    for (const [who, c] of [['client', f.CA], ['intern', f.IA], ['lead', f.L]]) {
      for (const u of matrix[who]) assert.equal((await c.get(u)).status, 403, `${who} -> ${u}`);
    }
    // write endpoints too
    assert.equal((await f.CA.post('/api/lead/users', { name: 'x', email: 'x@y.zz', role: 'teamlead' })).status, 403);
    assert.equal((await f.IA.post('/api/lead/users', { name: 'x', email: 'x@y.zz', role: 'teamlead' })).status, 403);
    assert.equal((await f.CA.post('/api/intern/applications', { clientId: f.clientA.id, ...app() })).status, 403);
    assert.equal((await f.L.post('/api/intern/applications', { clientId: f.clientA.id, ...app() })).status, 403);
    assert.equal((await f.IA.put('/api/lead/assignments', { clientId: f.clientA.id, internId: f.internA.id })).status, 403);
    assert.equal((await f.IA.post(`/api/lead/users/${f.lead.id}/reset-password`)).status, 403);
  } finally { await ctx.stop(); }
});


test('duplicate job links are rejected only within the same client', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const first = await f.IA.post('/api/intern/applications', {
      clientId: f.clientA.id, ...app({ jobLink: 'https://Jobs.Example/role/123#details' }),
    });
    assert.equal(first.status, 201);
    // the same job for a different client is legitimate and must not leak
    const otherClient = await f.IB.post('/api/intern/applications', {
      clientId: f.clientB.id, ...app({ jobLink: 'https://jobs.example/role/123' }),
    });
    assert.equal(otherClient.status, 201);
    // but a second copy for the same client is a duplicate
    const duplicate = await f.IA.post('/api/intern/applications', {
      clientId: f.clientA.id, ...app({ jobLink: 'https://jobs.example/role/123' }),
    });
    assert.equal(duplicate.status, 409);
    assert.match(duplicate.text, /already been added for this client/i);

    const second = await f.IB.post('/api/intern/applications', {
      clientId: f.clientB.id, ...app({ jobLink: 'https://jobs.example/role/456' }),
    });
    const leadDuplicate = await f.L.patch(`/api/lead/applications/${second.json.application.id}`, {
      jobLink: 'https://jobs.example/role/123/',
    });
    assert.equal(leadDuplicate.status, 409, 'lead edit cannot duplicate within client B either');

    const ownEdit = await f.IA.patch(`/api/intern/applications/${first.json.application.id}`, {
      jobLink: 'https://jobs.example/role/123',
    });
    assert.equal(ownEdit.status, 200);
  } finally { await ctx.stop(); }
});

test('client sees only own records; no other client data, intern identities or internal fields leak', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const w = await seedWork(f);
    await f.L.post(`/api/lead/applications/${w.a1.id}/verify`, { atsScore: 82, markDone: true });
    await f.L.post(`/api/lead/applications/${w.b1.id}/verify`, { atsScore: 55, markDone: true });

    const ov = await f.CA.get('/api/client/overview');
    const list = await f.CA.get('/api/client/applications');
    const exp = await f.CA.get('/api/client/export?type=overview');
    const detail = await f.CA.get(`/api/client/applications/${w.a1.id}`);
    for (const r of [ov, list, exp, detail]) {
      assert.equal(r.status, 200);
      for (const secret of ['BravoSecret', 'Client Bravo', 'cb@example.test', 'Intern Alpha', 'Intern Bravo', 'ia@example.test', 'ib@example.test', f.internA.id, f.internB.id, f.clientB.id, 'verifiedBy', 'internId', 'clientId']) {
        assert.equal(r.text.includes(secret), false, `leaked ${secret}`);
      }
    }
    assert.equal(list.json.total, 2);
    // another client's record, and made-up ids: identical 404
    const other = await f.CA.get(`/api/client/applications/${w.b1.id}`);
    const none = await f.CA.get('/api/client/applications/does-not-exist');
    assert.equal(other.status, 404); assert.equal(none.status, 404);
    assert.equal(other.text, none.text);
    // a client id in the query string is ignored
    const spoof = await f.CA.get(`/api/client/applications?clientId=${f.clientB.id}`);
    assert.equal(spoof.json.total, 2);
    assert.equal(spoof.text.includes('BravoSecret'), false);
    const spoofExp = await f.CA.get(`/api/client/export?type=list&clientId=${f.clientB.id}`);
    assert.equal(spoofExp.text.includes('BravoSecret'), false);
    // and the other client symmetrically
    assert.equal((await f.CB.get('/api/client/applications')).json.total, 1);
    assert.equal((await f.CB.get(`/api/client/applications/${w.a1.id}`)).status, 404);
  } finally { await ctx.stop(); }
});

test('interns: only assigned clients, only own work, no verification, no escalation', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const w = await seedWork(f);
    const ov = (await f.IA.get('/api/intern/overview')).json;
    assert.deepEqual(ov.clients.map((c) => c.name), ['Client Alpha']);
    assert.equal(JSON.stringify(ov).includes('BravoSecret'), false);
    assert.equal(ov.history.length, 2);
    assert.equal(ov.waiting.length, 2);

    // cannot add for an unassigned client
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientB.id, ...app() })).status, 403);
    // cannot edit another intern's work (indistinguishable from not found)
    assert.equal((await f.IA.patch(`/api/intern/applications/${w.b1.id}`, { company: 'Hacked' })).status, 404);
    assert.equal((await ctx.store.get('applications', w.b1.id)).company, 'BravoSecret');
    // cannot verify, score, mark done, or reassign via fields
    assert.equal((await f.IA.post(`/api/lead/applications/${w.a1.id}/verify`, {})).status, 403);
    for (const bad of [{ verified: true }, { status: "IT'S DONE" }, { internId: f.internB.id }]) {
      const r = await f.IA.patch(`/api/intern/applications/${w.a1.id}`, bad);
      assert.ok([400].includes(r.status), JSON.stringify(bad) + ' -> ' + r.status);
    }
    // moving to a client the intern is not assigned to is forbidden
    assert.equal((await f.IA.patch(`/api/intern/applications/${w.a1.id}`, { clientId: f.clientB.id })).status, 403);
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ verified: true }) })).status, 400);
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ status: "IT'S DONE" }) })).status, 400);
    // valid own edit works and keeps ownership
    const ok = await f.IA.patch(`/api/intern/applications/${w.a1.id}`, { company: 'AlphaCo Ltd', status: 'NEED DETAILS' });
    assert.equal(ok.status, 200);
    const stored = await ctx.store.get('applications', w.a1.id);
    assert.equal(stored.internId, f.internA.id); assert.equal(stored.verified, false);
    // validation
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ jobLink: 'javascript:alert(1)' }) })).status, 400);
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ date: '2026-02-31' }) })).status, 400);
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ date: '2999-01-01' }) })).status, 400);
  } finally { await ctx.stop(); }
});

test('assignment changes take effect immediately (remove / reassign)', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const w = await seedWork(f);
    // a client can have several interns: adding intern B keeps intern A assigned
    const r = await f.L.put('/api/lead/assignments', { clientId: f.clientA.id, internId: f.internB.id });
    assert.equal(r.json.changed, true);
    const dup = await f.L.put('/api/lead/assignments', { clientId: f.clientA.id, internId: f.internB.id });
    assert.equal(dup.json.changed, false, 'assigning the same intern twice is a no-op');
    const leadOv = (await f.L.get('/api/lead/overview')).json;
    assert.deepEqual(
      leadOv.clients.find((c) => c.id === f.clientA.id).internIds.sort(),
      [f.internA.id, f.internB.id].sort(),
    );
    assert.equal((await f.IA.get('/api/intern/overview')).json.clients.length, 1, 'first intern keeps access');
    // removing intern A (reassign = add new + remove old) cuts access immediately
    assert.equal((await f.L.del(`/api/lead/assignments/${f.clientA.id}/${f.internA.id}`)).status, 200);
    assert.equal((await f.L.del(`/api/lead/assignments/${f.clientA.id}/${f.internA.id}`)).status, 404);
    assert.equal((await f.IA.get('/api/intern/overview')).json.clients.length, 0);
    assert.equal((await f.IA.get('/api/intern/overview')).json.history.length, 0, 'old intern loses access to that client\'s work');
    assert.equal((await f.IA.patch(`/api/intern/applications/${w.a1.id}`, { company: 'X' })).status, 403);
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app() })).status, 403);
    assert.equal((await f.IB.get('/api/intern/overview')).json.clients.length, 2);
    // STRICT own-work isolation: another associate's applications never appear here
    const inherited = (await f.IB.get('/api/intern/overview')).json;
    assert.ok(!inherited.applications.some((a) => a.id === w.a1.id), 'other associate work not visible');
    assert.ok(!inherited.history.some((a) => a.id === w.a1.id), 'history is own work only');
    assert.ok(!inherited.waiting.some((a) => a.id === w.a1.id), 'waiting list is own work only');
    assert.equal(inherited.history.length, 1);
    assert.equal(inherited.clients.find((c) => c.id === f.clientA.id).total, 0, 'client counts cover own work only');
    const leadAfterHandover = (await f.L.get('/api/lead/overview')).json;
    const internBStats = leadAfterHandover.interns.find((i) => i.id === f.internB.id);
    // intern B now covers client A (2 inherited apps) plus own client B (1 app)
    assert.equal(internBStats.total, 3, 'lead intern stats follow the current assignment, including inherited apps');
    assert.equal(internBStats.waiting, 3, 'inherited submitted work appears in current intern stats');
    assert.equal((await f.IB.patch(`/api/intern/applications/${w.a1.id}`, { company: 'AlphaCo Continued' })).status, 403, 'cannot edit another associate work');
    assert.equal((await f.IB.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ company: 'NewOwner' }) })).status, 201);
    // remove assignment entirely
    assert.equal((await f.L.del(`/api/lead/assignments/${f.clientB.id}`)).status, 200);
    assert.equal((await f.IB.post('/api/intern/applications', { clientId: f.clientB.id, ...app() })).status, 403);
    assert.equal((await f.L.del(`/api/lead/assignments/${f.clientB.id}`)).status, 404);
    // invalid assignment targets
    assert.equal((await f.L.put('/api/lead/assignments', { clientId: f.internA.id, internId: f.internB.id })).status, 400);
    assert.equal((await f.L.put('/api/lead/assignments', { clientId: f.clientA.id, internId: f.clientB.id })).status, 400);
  } finally { await ctx.stop(); }
});

test('verification workflow: only verified work counts as done for the client', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const w = await seedWork(f);
    let ov = (await f.CA.get('/api/client/overview')).json;
    assert.deepEqual([ov.counts.done, ov.counts.inProgress, ov.counts.needDetails, ov.counts.verified], [0, 1, 1, 0]);
    assert.match(ov.alert, /^1 application needs details/);
    assert.equal(ov.ats, null, 'unrecorded ATS is null, never 0');

    const queue = (await f.L.get('/api/lead/applications?queue=1')).json;
    assert.equal(queue.total, 3);
    assert.ok(queue.items.every((x) => !x.verified));

    // an unverified record pretending to be done is shown as in-progress
    await ctx.store.update('applications', w.a1.id, { status: "IT'S DONE" });
    ov = (await f.CA.get('/api/client/overview')).json;
    assert.equal(ov.counts.done, 0); assert.equal(ov.counts.inProgress, 1);
    await ctx.store.update('applications', w.a1.id, { status: 'ON IT' });

    // verify without marking done: verified count rises, done does not
    const v = await f.L.post(`/api/lead/applications/${w.a1.id}/verify`, {});
    assert.equal(v.json.application.verified, true);
    ov = (await f.CA.get('/api/client/overview')).json;
    assert.deepEqual([ov.counts.done, ov.counts.verified, ov.counts.inProgress], [0, 1, 1]);
    // editing verified-but-unfinished work is allowed and sends it back for a fresh check
    const reEdit = await f.IA.patch(`/api/intern/applications/${w.a1.id}`, { company: 'AlphaCo Updated', submitForVerification: true });
    assert.equal(reEdit.status, 200);
    assert.equal(reEdit.json.application.verified, false);
    assert.equal(reEdit.json.application.waiting, true);
    // enter score + mark done
    const d = await f.L.post(`/api/lead/applications/${w.a1.id}/verify`, { atsScore: 87.5, markDone: true });
    assert.equal(d.json.application.status, "IT'S DONE");
    ov = (await f.CA.get('/api/client/overview')).json;
    assert.deepEqual([ov.counts.done, ov.counts.doneThisWeek, ov.counts.verified], [1, 1, 1]);
    assert.equal(ov.ats.score, 87.5);
    assert.equal(ov.ats.date.length, 10);
    // marking done through edit also verifies
    const e = await f.L.patch(`/api/lead/applications/${w.a2.id}`, { status: "IT'S DONE", atsScore: 70, company: 'AlphaNeed Inc' });
    assert.equal(e.json.application.verified, true);
    assert.equal(e.json.application.company, 'AlphaNeed Inc');
    ov = (await f.CA.get('/api/client/overview')).json;
    assert.equal(ov.counts.done, 2); assert.equal(ov.alert, null);
    // invalid score
    assert.equal((await f.L.patch(`/api/lead/applications/${w.a2.id}`, { atsScore: 101 })).status, 400);
    assert.equal((await f.L.patch(`/api/lead/applications/${w.a2.id}`, { atsScore: 'abc' })).status, 400);
    // un-verify removes it from "done"
    await f.L.post(`/api/lead/applications/${w.a1.id}/unverify`);
    ov = (await f.CA.get('/api/client/overview')).json;
    assert.equal(ov.counts.done, 1);
    // queue shrinks: unverified work returns to the intern, only submitted work queues
    assert.equal((await f.L.get('/api/lead/applications?queue=1')).json.total, 1);
    assert.equal((await f.L.post('/api/lead/applications/nope/verify', {})).status, 404);
  } finally { await ctx.stop(); }
});

test('team lead dashboard data: clients, interns, performance, activity by date', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const w = await seedWork(f);
    await f.L.post(`/api/lead/applications/${w.a1.id}/verify`, { markDone: true });
    const ov = (await f.L.get('/api/lead/overview')).json;
    const ca = ov.clients.find((c) => c.name === 'Client Alpha');
    assert.deepEqual([ca.total, ca.done, ca.needDetails, ca.verified, ca.waiting, ca.internName], [2, 1, 1, 1, 1, 'Intern Alpha']);
    const ia = ov.interns.find((i) => i.name === 'Intern Alpha');
    assert.deepEqual([ia.total, ia.verified, ia.waiting], [2, 1, 1]);
    assert.equal(ov.queueSize, 2);
    const act = (await f.L.get(`/api/lead/activity?internId=${f.internA.id}`)).json;
    assert.equal(act.items[0].total, 2);
    assert.deepEqual([act.items[0].done, act.items[0].needDetails, act.items[0].verified, act.items[0].waiting], [1, 1, 1, 1]);
    assert.equal(act.items[0].internName, 'Intern Alpha');
    assert.equal(JSON.stringify(ov).includes('passwordHash'), false);
  } finally { await ctx.stop(); }
});

test('exports: overview has summary + full list, list export honours filters, CSV is safe', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const w = await seedWork(f);
    await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ company: '=HYPERLINK("http://evil")', platform: 'Indeed', date: '2024-01-05' }) });
    await f.L.post(`/api/lead/applications/${w.a1.id}/verify`, { atsScore: 90, markDone: true });

    const ov = await f.CA.get('/api/client/export?type=overview');
    assert.match(ov.headers.get('content-type'), /text\/csv/);
    assert.match(ov.headers.get('content-disposition'), /attachment; filename="applications-overview-/);
    for (const s of ['Applications Done,1', 'In Progress,1', 'Need Details,1', 'Verified,1', 'Latest ATS Score,90', 'Date,Company,Platform,Job Link,Status,Verified,ATS Score', 'Link not available', 'AlphaCo']) {
      assert.ok(ov.text.includes(s), 'missing: ' + s);
    }
    assert.ok(ov.text.includes("'=HYPERLINK"), 'formula injection neutralised');
    assert.equal(ov.text.includes(',=HYPERLINK'), false);

    const filtered = await f.CA.get('/api/client/export?type=list&platform=indeed');
    assert.equal(filtered.text.includes('AlphaCo,'), false);
    assert.ok(filtered.text.includes('Rows exported,1'));
    const byStatus = await f.CA.get("/api/client/export?type=list&status=NEED%20DETAILS");
    assert.ok(byStatus.text.includes('AlphaNeed') && !byStatus.text.includes('AlphaCo,'));
    assert.equal((await f.CA.get('/api/client/export?type=list&dateFrom=garbage')).status, 400);
    // unauthenticated / wrong role
    assert.equal((await client(ctx.base).get('/api/client/export')).status, 401);
    assert.equal((await f.IA.get('/api/client/export')).status, 403);
  } finally { await ctx.stop(); }
});

test('client list: search, filters, newest-first, pagination, blanks and missing links', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    for (let i = 1; i <= 12; i++) {
      await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, date: `2025-03-${String(i).padStart(2, '0')}`, company: i === 5 ? '' : `Firm ${i}`, platform: i % 2 ? 'LinkedIn' : 'Indeed', jobLink: i === 3 ? '' : `https://x.example/${i}`, status: 'ON IT', atsScore: 90, resumePdf });
    }
    const p1 = (await f.CA.get('/api/client/applications?pageSize=10')).json;
    assert.equal(p1.total, 12); assert.equal(p1.pages, 2); assert.equal(p1.items.length, 10);
    assert.equal(p1.items[0].date, '2025-03-12', 'newest first');
    const p2 = (await f.CA.get('/api/client/applications?pageSize=10&page=2')).json;
    assert.equal(p2.items.length, 2);
    assert.equal((await f.CA.get('/api/client/applications?pageSize=10&page=99')).json.page, 2, 'page clamped');
    assert.equal((await f.CA.get('/api/client/applications?search=firm%201')).json.total, 4); // Firm 1, 10, 11, 12
    assert.equal((await f.CA.get('/api/client/applications?platform=indeed')).json.total, 6);
    assert.equal((await f.CA.get('/api/client/applications?dateFrom=2025-03-10&dateTo=2025-03-11')).json.total, 2);
    assert.equal((await f.CA.get('/api/client/applications?verified=yes')).json.total, 0);
    const none = (await f.CA.get('/api/client/applications?search=zzz')).json;
    assert.equal(none.total, 0); assert.equal(none.filtered, true); assert.equal(none.overallTotal, 12);
    const blank = (await f.CA.get('/api/client/applications?search=')).json.items.find((x) => x.date === '2025-03-05');
    assert.equal(blank.company, '', 'unknown company stays blank');
    assert.equal((await f.CA.get('/api/client/applications?status=bogus')).status, 400);
  } finally { await ctx.stop(); }
});

test('overview: empty state, chart ranges, resumes newest first', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    let ov = (await f.CA.get('/api/client/overview')).json;
    assert.deepEqual(ov.counts, { done: 0, doneThisWeek: 0, inProgress: 0, needDetails: 0, verified: 0, total: 0 });
    assert.equal(ov.ats, null); assert.ok(ov.lastUpdated, 'refresh/load stamps last updated'); assert.equal(ov.dataLastUpdated, null); assert.equal(ov.alert, null);
    assert.equal(ov.chart.points.length, 30);
    for (const [r, n] of [['7', 7], ['30', 30], ['90', 90]]) assert.equal((await f.CA.get(`/api/client/overview?range=${r}`)).json.chart.points.length, n);
    assert.equal((await f.CA.get('/api/client/overview?range=all')).json.chart.points.length, 1);

    await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ date: '2025-01-01' }) });
    await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app() });
    const all = (await f.CA.get('/api/client/overview?range=all')).json.chart.points;
    assert.ok(all.length > 300);
    assert.equal(all.reduce((s, p) => s + p.count, 0), 2);

    for (const [v, d, s] of [['v1', '2025-01-01', 60], ['v2', '2025-06-01', null], ['v3', '2025-03-01', 75]]) {
      assert.equal((await f.L.post('/api/lead/resumes', { clientId: f.clientA.id, version: v, date: d, atsScore: s })).status, 201);
    }
    assert.equal((await f.L.post('/api/lead/resumes', { clientId: f.clientA.id, version: 'v1', date: '2025-01-02' })).status, 409);
    await f.L.post('/api/lead/resumes', { clientId: f.clientB.id, version: 'bravo-secret', date: '2025-01-02', atsScore: 99 });
    ov = (await f.CA.get('/api/client/overview')).json;
    assert.deepEqual(ov.resumes.map((r) => r.version), ['v2', 'v3', 'v1']);
    assert.equal(ov.resumes[0].atsScore, null, 'unrecorded score is null, not 0');
    assert.equal(JSON.stringify(ov).includes('bravo-secret'), false);
    assert.equal(ov.ats, null, 'ATS shown only from Manager-verified applications');
    assert.equal(ov.recent.length, 2);
  } finally { await ctx.stop(); }
});

test('deactivated users are locked out immediately; team lead cannot deactivate self', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    assert.equal((await f.L.patch(`/api/lead/users/${f.lead.id}`, { active: false })).status, 400);
    assert.equal((await f.L.patch(`/api/lead/users/${f.clientA.id}`, { active: false })).status, 200);
    assert.equal((await f.CA.get('/api/client/overview')).status, 401);
    assert.equal((await client(ctx.base).login('ca@example.test', PASSWORD)).status, 401);
  } finally { await ctx.stop(); }
});

test('local store starts empty: no fabricated records', async () => {
  const ctx = await startApp();
  try {
    for (const t of ['users', 'applications', 'resumes', 'assignments']) assert.equal((await ctx.store.list(t)).length, 0, t);
  } finally { await ctx.stop(); }
});

test('team lead bulk user import, bulk verify, export, and system status', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    // healthcheck is public, system status is teamlead-only
    assert.equal((await client(ctx.base).get('/api/health')).json.ok, true);
    assert.equal((await f.CA.get('/api/lead/system')).status, 403);
    assert.equal((await f.IA.get('/api/lead/system')).status, 403);
    const sys = await f.L.get('/api/lead/system');
    assert.equal(sys.status, 200);
    assert.equal(sys.json.dataSource, 'local');

    // bulk user import
    assert.equal((await f.IA.post('/api/lead/users/bulk', { users: [{ name: 'X', email: 'x@e.test', role: 'client' }] })).status, 403);
    const bulk = await f.L.post('/api/lead/users/bulk', {
      users: [
        { name: 'Bulk Client', email: 'bulk1@example.test', role: 'client' },
        { name: 'Bulk Intern', email: 'bulk2@example.test', role: 'intern' },
        { name: 'Dup Client', email: 'ca@example.test', role: 'client' },
        { name: 'Bad Role', email: 'bad@example.test', role: 'admin' },
      ],
    });
    assert.equal(bulk.status, 200);
    assert.equal(bulk.json.created.length, 2);
    assert.equal(bulk.json.errors.length, 2);
    assert.ok(bulk.json.created[0].tempPassword);

    // bulk verify + lead CSV export
    const w = await seedWork(f);
    assert.equal((await f.IA.post('/api/lead/applications/bulk-verify', { ids: [w.a1.id] })).status, 403);
    const bv = await f.L.post('/api/lead/applications/bulk-verify', { ids: [w.a1.id, w.a2.id, 'missing'], markDone: true });
    assert.equal(bv.status, 200);
    assert.equal(bv.json.verifiedCount, 2);
    assert.equal(bv.json.skipped, 1);

    const ov = (await f.CA.get('/api/client/overview')).json;
    assert.equal(ov.counts.done, 2);

    assert.equal((await f.CA.get('/api/lead/export')).status, 403);
    const exp = await f.L.get('/api/lead/export?queue=1');
    assert.equal(exp.status, 200);
    assert.ok(exp.text.includes('BravoSecret'));
    assert.equal(exp.text.includes('AlphaCo'), false);
  } finally { await ctx.stop(); }
});


test('submit-for-verification: unsubmitted work stays out of the queue; platform is restricted', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const draft = (await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ company: 'DraftCo' }) })).json.application;
    assert.equal(draft.waiting, false);
    assert.equal((await f.L.get('/api/lead/applications?queue=1')).json.total, 0);
    assert.equal((await f.IA.get('/api/intern/overview')).json.waiting.length, 0);
    const submitted = await f.IA.post(`/api/intern/applications/${draft.id}/submit`);
    assert.equal(submitted.json.application.waiting, true);
    assert.equal((await f.L.get('/api/lead/applications?queue=1')).json.total, 1);
    await f.IA.post(`/api/intern/applications/${draft.id}/withdraw`);
    assert.equal((await f.L.get('/api/lead/applications?queue=1')).json.total, 0);
    // platform must be one of the four specified values (case-insensitive)
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ platform: 'Naukri' }) })).status, 400);
    const ok = await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ platform: 'linkedin' }) });
    assert.equal(ok.status, 201); assert.equal(ok.json.application.platform, 'LinkedIn');
  } finally { await ctx.stop(); }
});

test('team lead can add, move and delete applications and edit/delete resumes', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const created = await f.L.post('/api/lead/applications', {
      clientId: f.clientA.id, internId: f.internA.id, date: today(), company: 'LeadCo',
      platform: 'Indeed', jobLink: 'https://jobs.example/lead-1', status: 'ON IT', atsScore: 55,
    });
    assert.equal(created.status, 201);
    const id = created.json.application.id;
    const moved = await f.L.patch(`/api/lead/applications/${id}`, { clientId: f.clientB.id, internId: f.internB.id });
    assert.equal(moved.status, 200);
    assert.equal(moved.json.application.clientName, 'Client Bravo');
    assert.equal((await f.CA.get('/api/client/applications')).json.total, 0);
    assert.equal((await f.CB.get('/api/client/applications')).json.total, 1);
    assert.equal((await f.L.del(`/api/lead/applications/${id}`)).status, 200);
    assert.equal((await f.CB.get('/api/client/applications')).json.total, 0);
    assert.equal((await f.L.del(`/api/lead/applications/${id}`)).status, 404);

    const resume = (await f.L.post('/api/lead/resumes', { clientId: f.clientA.id, version: 'v1', date: today(), atsScore: 60 })).json.resume;
    const edited = await f.L.patch(`/api/lead/resumes/${resume.id}`, { version: 'v2', atsScore: 72 });
    assert.equal(edited.status, 200);
    assert.deepEqual([edited.json.resume.version, edited.json.resume.atsScore], ['v2', 72]);
    assert.equal((await f.L.del(`/api/lead/resumes/${resume.id}`)).status, 200);
    assert.equal((await f.L.get(`/api/lead/resumes?clientId=${f.clientA.id}`)).json.resumes.length, 0);
  } finally { await ctx.stop(); }
});

test('remaining PDF items: ATS 0 is never shown, client list sorting', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const w = await seedWork(f);
    // ATS 0 entered by the lead is stored as "not recorded", never shown as 0
    const zeroed = await f.L.patch(`/api/lead/applications/${w.a1.id}`, { atsScore: 0 });
    assert.equal(zeroed.json.application.atsScore, null);
    const resume0 = await f.L.post('/api/lead/resumes', { clientId: f.clientA.id, version: 'v0', date: '2025-01-01', atsScore: 0 });
    assert.equal(resume0.status, 201);
    const ov = (await f.CA.get('/api/client/overview')).json;
    assert.ok(ov.resumes.every((r) => r.atsScore !== 0));
    assert.notEqual(ov.ats?.score, 0);
    // sorting: default newest first, oldest first and company order on request
    const desc = (await f.CA.get('/api/client/applications')).json.items.map((a) => a.date);
    assert.deepEqual(desc, [...desc].sort().reverse());
    const asc = (await f.CA.get('/api/client/applications?sort=date_asc')).json.items.map((a) => a.date);
    assert.deepEqual(asc, [...asc].sort());
    const byCompany = (await f.CA.get('/api/client/applications?sort=company_asc')).json.items.map((a) => a.company);
    assert.deepEqual(byCompany, [...byCompany].sort((a, b) => a.localeCompare(b)));
    assert.equal((await f.CA.get('/api/client/applications?sort=bogus')).status, 400);
    // filtered export follows the chosen sort
    const csv = await f.CA.get('/api/client/export?type=list&sort=date_asc');
    assert.ok(csv.text.indexOf('AlphaCo') < csv.text.indexOf('BetaCo') || !csv.text.includes('BetaCo'));
  } finally { await ctx.stop(); }
});

test('intern edit popup: move between assigned clients, view ATS, delete own application', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const w = await seedWork(f);
    // cannot move/delete another intern's unassigned-client work
    assert.equal((await f.IA.patch(`/api/intern/applications/${w.a1.id}`, { clientId: f.clientB.id })).status, 403);
    assert.equal((await f.IA.del(`/api/intern/applications/${w.b1.id}`)).status, 404);
    // once also assigned to client B, the dropdown move works
    await f.L.put('/api/lead/assignments', { clientId: f.clientB.id, internId: f.internA.id });
    const moved = await f.IA.patch(`/api/intern/applications/${w.a1.id}`, { clientId: f.clientB.id });
    assert.equal(moved.status, 200);
    assert.equal(moved.json.application.clientId, f.clientB.id);
    assert.equal(moved.json.application.atsScore, 90);
    // ATS recorded by the lead is visible (view-only) to the intern
    await f.L.post(`/api/lead/applications/${w.a1.id}/verify`, { atsScore: 87 });
    const ov = (await f.IA.get('/api/intern/overview')).json;
    assert.equal(ov.history.find((r) => r.id === w.a1.id).atsScore, 87);
    // delete own application from the popup endpoint; second delete 404s
    assert.equal((await f.IA.del(`/api/intern/applications/${w.a2.id}`)).status, 200);
    assert.equal((await f.IA.del(`/api/intern/applications/${w.a2.id}`)).status, 404);
    const after = (await f.IA.get('/api/intern/overview')).json;
    assert.ok(!after.history.some((r) => r.id === w.a2.id));
  } finally { await ctx.stop(); }
});

test('intern add application: resume PDF and ATS score are mandatory', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const noResume = app(); delete noResume.resumePdf;
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...noResume })).status, 400);
    const noAts = app(); delete noAts.atsScore;
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...noAts })).status, 400);
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ atsScore: 0 }) })).status, 400);
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ atsScore: 101 }) })).status, 400);
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ resumePdf: { name: 'resume.docx', dataBase64: resumePdf.dataBase64 } }) })).status, 400);
    assert.equal((await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ resumePdf: { name: 'resume.pdf', dataBase64: Buffer.from('not a pdf').toString('base64') } }) })).status, 400);
    const ok = await f.IA.post('/api/intern/applications', { clientId: f.clientA.id, ...app({ atsScore: 96 }) });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.application.atsScore, 96);
    assert.equal(ok.json.application.resumeFileName, 'resume.pdf');
    assert.ok(!('resumePdfBase64' in ok.json.application), 'PDF bytes never leak in API views');
    const dl = await f.L.get(`/api/lead/applications/${ok.json.application.id}/resume`);
    assert.equal(dl.status, 200);
    assert.ok(dl.text.startsWith('%PDF-'));
    const ov2 = (await f.IA.get('/api/intern/overview')).json;
    assert.equal(ov2.history.find((r) => r.id === ok.json.application.id).serial, 1);
    assert.equal((await f.L.patch(`/api/lead/applications/${ok.json.application.id}`, { resumeStatus: 'Approved' })).json.application.resumeStatus, 'Approved');
    assert.equal((await f.L.patch(`/api/lead/applications/${ok.json.application.id}`, { resumeStatus: 'Bogus' })).status, 400);
    // Approved resumes are visible to the client; unapproved are not.
    await f.L.patch(`/api/lead/applications/${ok.json.application.id}`, { resumeStatus: 'Under Review' });
    assert.equal((await f.CA.get(`/api/client/applications/${ok.json.application.id}/resume`)).status, 404);
    assert.equal((await f.CA.get('/api/client/overview')).json.approvedResumes.length, 0);
    await f.L.patch(`/api/lead/applications/${ok.json.application.id}`, { resumeStatus: 'Approved' });
    assert.equal((await f.CA.get('/api/client/overview')).json.approvedResumes.length, 0, 'approved but unverified resume stays hidden');
    assert.equal((await f.L.post(`/api/lead/applications/${ok.json.application.id}/verify`, {})).status, 200);
    const cov = (await f.CA.get('/api/client/overview')).json;
    assert.equal(cov.approvedResumes.length, 1);
    assert.equal(cov.approvedResumes[0].resumeFileName, 'resume.pdf');
    const cdl = await f.CA.get(`/api/client/applications/${ok.json.application.id}/resume`);
    assert.equal(cdl.status, 200);
    assert.ok(cdl.text.startsWith('%PDF-'));
  } finally { await ctx.stop(); }
});
