import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SheetsStore } from '../server/db/sheetsStore.js';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/app.js';
import { createUser } from '../server/users.js';
import { client, PASSWORD } from './helpers.js';

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });

const APP_HEADERS = ['notes', 'id', 'client_id', 'intern_id', 'date', 'company', 'platform', 'job_link', 'status', 'verified', 'verified_by', 'verified_at', 'ats_score', 'ats_recorded_at', 'created_at', 'updated_at'];
const RES_HEADERS = ['id', 'client_id', 'version', 'date', 'ats_score', 'created_at', 'updated_at'];

/** In-memory imitation of the two Google endpoints the adapter uses. */
function fakeGoogle(tabs) {
  const log = [];
  const impl = async (url, init = {}) => {
    const u = new URL(url);
    const json = (b, status = 200) => ({ ok: status < 300, status, json: async () => b });
    if (u.hostname === 'oauth2.googleapis.com') {
      const assertion = new URLSearchParams(String(init.body)).get('assertion');
      assert.equal(assertion.split('.').length, 3, 'JWT assertion');
      log.push('token');
      return json({ access_token: 'fake-token', expires_in: 3600 });
    }
    assert.equal(init.headers.Authorization, 'Bearer fake-token');

    if (u.pathname.endsWith(':batchUpdate')) {
      const body = JSON.parse(init.body);
      const del = body.requests[0].deleteDimension.range;
      const tabName = Object.keys(tabs)[del.sheetId];
      tabs[tabName].splice(del.startIndex, del.endIndex - del.startIndex);
      log.push('delete ' + tabName);
      return json({});
    }
    if (!u.pathname.includes('/values/')) {
      return json({ sheets: Object.keys(tabs).map((title, i) => ({ properties: { sheetId: i, title } })) });
    }
    const rest = decodeURIComponent(u.pathname.split('/values/')[1]);
    const tab = /^'(.*?)'!/.exec(rest)[1];
    const rows = tabs[tab];
    if (!rows) return json({ error: { message: 'Unable to parse range' } }, 400);
    const trim = (r) => { const c = [...r]; while (c.length && c.at(-1) === '') c.pop(); return c; };
    if ((init.method || 'GET') === 'GET') { log.push('get ' + tab); return json({ values: rows.map(trim) }); }
    const body = JSON.parse(init.body);
    if (rest.includes(':append')) { log.push('append ' + tab); rows.push(body.values[0]); return json({ updates: { updatedRange: `'${tab}'!A${rows.length}:A${rows.length}` } }); }
    const m = /!A(\d+):/.exec(rest); log.push('put ' + tab + ' row ' + m[1]);
    rows[Number(m[1]) - 1] = body.values[0]; return json({});
  };
  impl.log = log;
  return impl;
}

const sheetCfg = (extra = {}) => ({ sheetId: 'SHEET', clientEmail: 'svc@proj.iam.gserviceaccount.com', privateKey, keyFile: '', tabApplications: 'Applications', tabResumes: 'Resumes', ...extra });

test('SheetsStore reads by header name (any column order, extra columns ignored, rows without id still read)', async () => {
  const tabs = {
    Applications: [APP_HEADERS,
      ['hand note', 'a1', 'c1', 'i1', '2025-03-01', 'Acme', 'LinkedIn', 'https://x.example', 'ON IT', 'FALSE', '', '', '', '', '', ''],
      ['no id row', '', 'c1', '', '2025-03-02', 'Ghost'],
      ['', 'a2', 'c1', 'i1', '2025-03-03', '', 'Indeed', '', "IT'S DONE", 'TRUE', 'tl', '2025-03-04T10:00:00Z', '88.5', '', '', '']],
    Resumes: [RES_HEADERS],
  };
  const s = new SheetsStore(sheetCfg(), { fetchImpl: fakeGoogle(tabs) });
  const apps = await s.list('applications');
  assert.deepEqual(apps.map((a) => a.id), ['a1', 'sheet-row-3', 'a2']);
  assert.equal(apps[1].company, 'Ghost', 'existing tracker row without id is not dropped');
  assert.equal(apps[2].verified, true); assert.equal(apps[2].atsScore, 88.5); assert.equal(apps[0].atsScore, null, 'blank score is null, never 0');
  assert.equal(apps[2].company, '', 'blank company preserved');
});

test('SheetsStore insert/update keep untouched columns and report missing columns clearly', async () => {
  const tabs = { Applications: [APP_HEADERS, ['keep me', 'a1', 'c1', 'i1', '2025-03-01', 'Acme', 'LinkedIn', '', 'ON IT', 'FALSE']], Resumes: [RES_HEADERS] };
  const g = fakeGoogle(tabs);
  const s = new SheetsStore(sheetCfg(), { fetchImpl: g });
  await s.update('applications', 'a1', { company: 'Acme Ltd', verified: true, atsScore: 70 });
  const row = tabs.Applications[1];
  assert.equal(row[0], 'keep me', 'extra column preserved');
  assert.equal(row[APP_HEADERS.indexOf('company')], 'Acme Ltd');
  assert.equal(row[APP_HEADERS.indexOf('verified')], 'TRUE');
  assert.equal(row[APP_HEADERS.indexOf('ats_score')], '70');
  await s.insert('applications', { id: 'a9', clientId: 'c2', internId: 'i1', date: '2025-04-01', company: 'New', platform: 'Indeed', jobLink: '', status: 'ON IT', verified: false, atsScore: null });
  const added = tabs.Applications.at(-1);
  assert.equal(added[APP_HEADERS.indexOf('id')], 'a9'); assert.equal(added[APP_HEADERS.indexOf('ats_score')], '');
  assert.equal(await s.update('applications', 'nope', { company: 'x' }), null);
  tabs.Resumes[0] = ['id', 'client_id'];
  const bad = new SheetsStore(sheetCfg(), { fetchImpl: fakeGoogle(tabs) });
  await assert.rejects(() => bad.list('resumes'), /missing required column\(s\): version, date/);
  await assert.rejects(() => new SheetsStore(sheetCfg({ sheetId: '' }), { fetchImpl: g }).list('applications'), /GOOGLE_SHEET_ID/);
  await assert.rejects(() => new SheetsStore(sheetCfg({ clientEmail: '', privateKey: '' }), { fetchImpl: g }).list('applications'), /GOOGLE_SERVICE_ACCOUNT/);
});

test('full app in DATA_SOURCE=sheets mode: isolation, verification and writes go to the sheet; accounts stay local', async () => {
  const tabs = { Applications: [APP_HEADERS.slice(1)], Resumes: [RES_HEADERS] };
  const g = fakeGoogle(tabs);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'csa-sheets-'));
  const config = loadConfig({ dataDir, dataSource: 'sheets', sheets: sheetCfg() });
  const app = createApp(config, { fetchImpl: g, mailer: { send: async () => {} } });
  const addr = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    const mk = async (role, name, email) => { const { user } = await createUser(app.store, { name, email, role, password: PASSWORD }); await app.store.update('users', user.id, { mustChangePassword: false }); return user; };
    await mk('teamlead', 'Lead', 'l@x.test'); const ia = await mk('intern', 'Intern', 'i@x.test');
    const ca = await mk('client', 'CA', 'ca@x.test'); const cb = await mk('client', 'CB', 'cb@x.test');
    const L = client(base), I = client(base), CA = client(base), CB = client(base);
    await L.login('l@x.test', PASSWORD, 'teamlead'); await I.login('i@x.test', PASSWORD, 'intern'); await CA.login('ca@x.test', PASSWORD, 'client'); await CB.login('cb@x.test', PASSWORD, 'client');
    await L.put('/api/lead/assignments', { clientId: ca.id, internId: ia.id });
    await L.put('/api/lead/assignments', { clientId: cb.id, internId: ia.id });
    const today = new Date().toISOString().slice(0, 10);
    const a = (await I.post('/api/intern/applications', { clientId: ca.id, date: today, company: 'SheetCo', platform: 'LinkedIn', jobLink: '', status: 'ON IT', atsScore: 90, resumePdf: { name: 'r.pdf', dataBase64: Buffer.from('%PDF-1.4 x').toString('base64') } })).json.application;
    await I.post('/api/intern/applications', { clientId: cb.id, date: today, company: 'OtherSheetCo', platform: 'Indeed', jobLink: '', status: 'ON IT', atsScore: 88, resumePdf: { name: 'r.pdf', dataBase64: Buffer.from('%PDF-1.4 x').toString('base64') } });
    assert.equal(tabs.Applications.length, 3, 'rows were appended to the sheet');
    assert.equal((await ctxStoreLocal(app)).applications, 0, 'work data is not kept in the local store');
    let list = await CA.get('/api/client/applications');
    assert.equal(list.json.total, 1); assert.equal(list.text.includes('OtherSheetCo'), false);
    assert.equal((await CB.get(`/api/client/applications/${a.id}`)).status, 404);
    await L.post(`/api/lead/applications/${a.id}/verify`, { atsScore: 91, markDone: true });
    const ov = (await CA.get('/api/client/overview')).json;
    assert.equal(ov.counts.done, 1); assert.equal(ov.ats.score, 91);
    const header = tabs.Applications[0];
    assert.equal(tabs.Applications[1][header.indexOf('verified')], 'TRUE');
    assert.equal(tabs.Applications[1][header.indexOf('status')], "IT'S DONE");
    // password hashes / sessions never reach the sheet
    assert.equal(JSON.stringify(tabs).includes('scrypt'), false);
  } finally { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); }
});

async function ctxStoreLocal(app) {
  // peek at the private local store directly
  const file = path.join(app.config.dataDir, 'store.json');
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { applications: d.applications.length, users: d.users.length };
}


test('SheetsStore accepts existing tracker headers, day-first dates and deletes rows', async () => {
  const tabs = {
    Applications: [
      ['Client Name', 'Intern', 'Application Date', 'Company Name', 'Source', 'Job Link', 'Status', 'ATS'],
      ['Client Alpha', 'Intern Alpha', '05/03/2025', 'TrackerCo', 'linkedin.com', 'https://x.example/1', 'In Progress', '81%'],
      ['Client Alpha', '', '6 Mar 2025', 'DoneCo', 'Company Portal', '', 'Done', ''],
    ],
    Resumes: [['Client', 'Resume Version', 'Date', 'ATS Score'], ['Client Alpha', 'Resume v1', '01/03/2025', '77']],
  };
  const s = new SheetsStore(sheetCfg(), { fetchImpl: fakeGoogle(tabs) });
  const apps = await s.list('applications');
  assert.equal(apps.length, 2);
  assert.deepEqual([apps[0].clientId, apps[0].date, apps[0].platform, apps[0].status, apps[0].atsScore],
    ['Client Alpha', '2025-03-05', 'LinkedIn', 'ON IT', 81]);
  assert.deepEqual([apps[1].date, apps[1].platform, apps[1].status], ['2025-03-06', 'Career portal', "IT'S DONE"]);
  assert.equal(apps[1].verified, false, 'no verified column means not verified, never done for the client');
  const resumes = await s.list('resumes');
  assert.deepEqual([resumes[0].version, resumes[0].date, resumes[0].atsScore], ['Resume v1', '2025-03-01', 77]);
  assert.equal(await s.remove('applications', apps[0].id), true);
  assert.equal(tabs.Applications.length, 2, 'row deleted from the sheet');
  assert.equal(await s.remove('applications', 'nope'), false);
});
