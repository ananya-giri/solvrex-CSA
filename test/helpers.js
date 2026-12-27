import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/app.js';
import { createUser } from '../server/users.js';

export async function startApp(overrides = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'csa-test-'));
  const config = loadConfig({ dataDir, ...overrides });
  const mails = [];
  const mailer = { send: async (m) => void mails.push(m) };
  const app = createApp(config, { mailer });
  const addr = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${addr.port}`;
  return {
    app, base, mails, config, store: app.store,
    async stop() { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); },
  };
}

/** Tiny cookie-keeping HTTP client. */
export function client(base) {
  let cookie = '';
  async function call(method, url, body, headers = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.startsWith('csa_session=;') || /Max-Age=0/.test(sc) ? '' : sc.split(';')[0];
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text, headers: res.headers };
  }
  return {
    get: (u, h) => call('GET', u, undefined, h),
    post: (u, b = {}, h) => call('POST', u, b, h),
    patch: (u, b = {}, h) => call('PATCH', u, b, h),
    put: (u, b = {}, h) => call('PUT', u, b, h),
    del: (u, h) => call('DELETE', u, undefined, h),
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
    async login(email, password, role = testRolesByEmail.get(String(email).toLowerCase())) {
      const r = await call('POST', '/api/auth/login', { email, password, role });
      return r;
    },
  };
}

export const PASSWORD = 'Passw0rd-test';
const testRolesByEmail = new Map();

export async function makeUser(ctx, role, name, email) {
  const { user } = await createUser(ctx.store, { name, email, role, password: PASSWORD });
  testRolesByEmail.set(String(email).toLowerCase(), role);
  await ctx.store.update('users', user.id, { mustChangePassword: false });
  return user;
}

/** Standard fixture: 1 team lead, 2 interns, 2 clients; intern A -> client A; intern B -> client B. */
export async function fixture(ctx) {
  const lead = await makeUser(ctx, 'teamlead', 'Lead One', 'lead@example.test');
  const internA = await makeUser(ctx, 'intern', 'Intern Alpha', 'ia@example.test');
  const internB = await makeUser(ctx, 'intern', 'Intern Bravo', 'ib@example.test');
  const clientA = await makeUser(ctx, 'client', 'Client Alpha', 'ca@example.test');
  const clientB = await makeUser(ctx, 'client', 'Client Bravo', 'cb@example.test');
  const L = client(ctx.base); await L.login('lead@example.test', PASSWORD);
  await L.put('/api/lead/assignments', { clientId: clientA.id, internId: internA.id });
  await L.put('/api/lead/assignments', { clientId: clientB.id, internId: internB.id });
  const IA = client(ctx.base); await IA.login('ia@example.test', PASSWORD);
  const IB = client(ctx.base); await IB.login('ib@example.test', PASSWORD);
  const CA = client(ctx.base); await CA.login('ca@example.test', PASSWORD);
  const CB = client(ctx.base); await CB.login('cb@example.test', PASSWORD);
  return { lead, internA, internB, clientA, clientB, L, IA, IB, CA, CB };
}

export const today = () => new Date().toISOString().slice(0, 10);
