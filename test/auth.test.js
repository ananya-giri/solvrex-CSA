import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp, client, fixture, makeUser, PASSWORD } from './helpers.js';


test('login only succeeds when the selected dashboard role matches the account role', async () => {
  const ctx = await startApp();
  try {
    await makeUser(ctx, 'teamlead', 'Lead', 'lead@example.test');
    await makeUser(ctx, 'intern', 'Intern', 'intern@example.test');
    await makeUser(ctx, 'client', 'Client', 'client@example.test');

    const leadAsClient = await client(ctx.base).post('/api/auth/login', {
      email: 'lead@example.test', password: PASSWORD, role: 'client',
    });
    assert.equal(leadAsClient.status, 403);
    assert.equal(leadAsClient.headers.get('set-cookie'), null, 'role mismatch must not create a session');

    const leadAsIntern = await client(ctx.base).post('/api/auth/login', {
      email: 'lead@example.test', password: PASSWORD, role: 'intern',
    });
    assert.equal(leadAsIntern.status, 403);

    const internAsLead = await client(ctx.base).post('/api/auth/login', {
      email: 'intern@example.test', password: PASSWORD, role: 'teamlead',
    });
    assert.equal(internAsLead.status, 403);

    const clientAsClient = await client(ctx.base).post('/api/auth/login', {
      email: 'client@example.test', password: PASSWORD, role: 'client',
    });
    assert.equal(clientAsClient.status, 200);
    assert.equal(clientAsClient.json.user.role, 'client');

    const leadCorrect = await client(ctx.base).post('/api/auth/login', {
      email: 'lead@example.test', password: PASSWORD, role: 'teamlead',
    });
    assert.equal(leadCorrect.status, 200);
    assert.equal(leadCorrect.json.user.role, 'teamlead');
  } finally { await ctx.stop(); }
});

test('no public signup; unauthenticated API access is rejected', async () => {
  const ctx = await startApp();
  try {
    const c = client(ctx.base);
    assert.equal((await c.post('/api/auth/signup', { email: 'x@y.zz', password: PASSWORD })).status, 404);
    assert.equal((await c.post('/api/lead/users', { name: 'X', email: 'x@y.zz', role: 'client' })).status, 401);
    for (const u of ['/api/client/overview', '/api/intern/overview', '/api/lead/overview', '/api/auth/me']) {
      assert.equal((await c.get(u)).status, 401, u);
    }
  } finally { await ctx.stop(); }
});

test('login sets HttpOnly SameSite cookie; wrong password and unknown user get the same error', async () => {
  const ctx = await startApp();
  try {
    await makeUser(ctx, 'client', 'C', 'c@example.test');
    const c = client(ctx.base);
    const ok = await c.login('C@Example.test', PASSWORD); // e-mail is case-insensitive
    assert.equal(ok.status, 200);
    const sc = ok.headers.get('set-cookie');
    assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Strict/);
    assert.equal(ok.text.includes('passwordHash'), false);
    const bad = await client(ctx.base).login('c@example.test', 'wrong-password1');
    const none = await client(ctx.base).login('nobody@example.test', 'wrong-password1');
    assert.equal(bad.status, 401); assert.equal(none.status, 401);
    assert.equal(bad.json.error, none.json.error);
  } finally { await ctx.stop(); }
});

test('logout invalidates the session on the server (old cookie stops working)', async () => {
  const ctx = await startApp();
  try {
    await makeUser(ctx, 'client', 'C', 'c@example.test');
    const c = client(ctx.base);
    await c.login('c@example.test', PASSWORD);
    const stolen = c.cookie;
    assert.equal((await c.get('/api/client/overview')).status, 200);
    assert.equal((await c.post('/api/auth/logout')).status, 200);
    assert.equal((await c.get('/api/client/overview')).status, 401);
    const replay = client(ctx.base); replay.cookie = stolen;
    assert.equal((await replay.get('/api/client/overview')).status, 401);
  } finally { await ctx.stop(); }
});

test('login is rate limited after repeated failures', async () => {
  const ctx = await startApp();
  try {
    await makeUser(ctx, 'client', 'C', 'c@example.test');
    const c = client(ctx.base);
    let last;
    for (let i = 0; i < 9; i++) last = await c.login('c@example.test', 'nope-nope-1');
    assert.equal(last.status, 429);
    assert.equal((await c.login('c@example.test', PASSWORD)).status, 429);
  } finally { await ctx.stop(); }
});

test('change password: needs current password, enforces policy, keeps this session, drops others', async () => {
  const ctx = await startApp();
  try {
    await makeUser(ctx, 'intern', 'I', 'i@example.test');
    const a = client(ctx.base), b = client(ctx.base);
    await a.login('i@example.test', PASSWORD); await b.login('i@example.test', PASSWORD);
    assert.equal((await a.post('/api/auth/change-password', { currentPassword: 'bad', newPassword: 'NewPassw0rd!x' })).status, 400);
    assert.equal((await a.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'short1' })).status, 400);
    assert.equal((await a.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'onlyletterspassword' })).status, 400);
    assert.equal((await a.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'NewPassw0rd!x' })).status, 200);
    assert.equal((await a.get('/api/auth/me')).status, 200);
    assert.equal((await b.get('/api/auth/me')).status, 401);
    assert.equal((await client(ctx.base).login('i@example.test', PASSWORD)).status, 401);
    assert.equal((await client(ctx.base).login('i@example.test', 'NewPassw0rd!x')).status, 200);
  } finally { await ctx.stop(); }
});

test('password reset works for every role, is single-use, expires, and does not reveal accounts', async () => {
  const ctx = await startApp();
  try {
    for (const role of ['client', 'intern', 'teamlead']) {
      const email = `${role}@example.test`;
      await makeUser(ctx, role, role, email);
      const c = client(ctx.base);
      const r = await c.post('/api/auth/forgot-password', { email });
      assert.equal(r.status, 200);
      const mail = ctx.mails.at(-1);
      assert.equal(mail.to, email);
      const token = /token=([\w-]+)/.exec(mail.text)[1];
      assert.equal((await c.post('/api/auth/reset-password', { token: 'garbage', newPassword: 'BrandNew123x' })).status, 400);
      assert.equal((await c.post('/api/auth/reset-password', { token, newPassword: 'weak' })).status, 400);
      assert.equal((await c.post('/api/auth/reset-password', { token, newPassword: 'BrandNew123x' })).status, 200);
      assert.equal((await c.post('/api/auth/reset-password', { token, newPassword: 'Another123xyz' })).status, 400, 'single use');
      assert.equal((await client(ctx.base).login(email, PASSWORD)).status, 401);
      assert.equal((await client(ctx.base).login(email, 'BrandNew123x')).status, 200);
    }
    const before = ctx.mails.length;
    const unknown = await client(ctx.base).post('/api/auth/forgot-password', { email: 'ghost@example.test' });
    assert.equal(unknown.status, 200);
    assert.equal(ctx.mails.length, before, 'no mail for unknown account');
    // stored reset rows hold only a hash of the token, never the raw value
    await client(ctx.base).post('/api/auth/forgot-password', { email: 'client@example.test' });
    const rawToken = /token=([\w-]+)/.exec(ctx.mails.at(-1).text)[1];
    const resets = await ctx.store.list('resets');
    assert.ok(resets.length >= 1);
    assert.equal(JSON.stringify(resets).includes(rawToken), false);
  } finally { await ctx.stop(); }
});

test('reset token expires after 1 hour and reset signs out existing sessions', async () => {
  let offset = 0;
  const ctx = await startApp({ now: () => new Date(Date.now() + offset) });
  try {
    await makeUser(ctx, 'client', 'C', 'c@example.test');
    const live = client(ctx.base); await live.login('c@example.test', PASSWORD);
    const c = client(ctx.base);
    await c.post('/api/auth/forgot-password', { email: 'c@example.test' });
    const token = /token=([\w-]+)/.exec(ctx.mails.at(-1).text)[1];
    offset = 61 * 60_000;
    assert.equal((await c.post('/api/auth/reset-password', { token, newPassword: 'BrandNew123x' })).status, 400);
    offset = 0;
    await c.post('/api/auth/forgot-password', { email: 'c@example.test' });
    const t2 = /token=([\w-]+)/.exec(ctx.mails.at(-1).text)[1];
    assert.equal((await c.post('/api/auth/reset-password', { token: t2, newPassword: 'BrandNew123x' })).status, 200);
    assert.equal((await live.get('/api/auth/me')).status, 401);
  } finally { await ctx.stop(); }
});

test('sessions expire server-side', async () => {
  let offset = 0;
  const ctx = await startApp({ now: () => new Date(Date.now() + offset), sessionHours: 1 });
  try {
    await makeUser(ctx, 'client', 'C', 'c@example.test');
    const c = client(ctx.base); await c.login('c@example.test', PASSWORD);
    assert.equal((await c.get('/api/client/overview')).status, 200);
    offset = 2 * 3600_000;
    assert.equal((await c.get('/api/client/overview')).status, 401);
  } finally { await ctx.stop(); }
});

test('Team Lead provisions accounts with a one-time temporary password that must be changed', async () => {
  const ctx = await startApp();
  try {
    const f = await fixture(ctx);
    const r = await f.L.post('/api/lead/users', { name: 'New Intern', email: 'new@example.test', role: 'intern' });
    assert.equal(r.status, 201);
    assert.ok(r.json.tempPassword);
    assert.equal(r.json.user.passwordHash, undefined);
    assert.equal((await f.L.post('/api/lead/users', { name: 'Dup', email: 'NEW@example.test', role: 'intern' })).status, 409);
    assert.equal((await f.L.post('/api/lead/users', { name: 'Bad', email: 'nope', role: 'intern' })).status, 400);
    assert.equal((await f.L.post('/api/lead/users', { name: 'Bad', email: 'b@example.test', role: 'admin' })).status, 400);
    const n = client(ctx.base);
    const login = await n.login('new@example.test', r.json.tempPassword, 'intern');
    assert.equal(login.json.mustChangePassword, true);
    assert.equal((await n.get('/api/intern/overview')).status, 403);
    assert.equal((await n.get('/api/auth/me')).status, 200);
    assert.equal((await n.post('/api/auth/change-password', { currentPassword: r.json.tempPassword, newPassword: 'MyOwnPass123' })).status, 200);
    assert.equal((await n.get('/api/intern/overview')).status, 200);
    // team lead resets the password: old sessions die, old password dies, must change again
    const reset = await f.L.post(`/api/lead/users/${r.json.user.id}/reset-password`);
    assert.equal(reset.status, 200);
    assert.equal((await n.get('/api/auth/me')).status, 401);
    assert.equal((await client(ctx.base).login('new@example.test', 'MyOwnPass123', 'intern')).status, 401);
    assert.equal((await client(ctx.base).login('new@example.test', reset.json.tempPassword, 'intern')).json.mustChangePassword, true);
    // stored password is a hash
    const stored = (await ctx.store.list('users')).find((u) => u.email === 'new@example.test');
    assert.match(stored.passwordHash, /^scrypt\$/);
    assert.equal(JSON.stringify(stored).includes(reset.json.tempPassword), false);
  } finally { await ctx.stop(); }
});

test('cross-origin writes are blocked and security headers are present', async () => {
  const ctx = await startApp();
  try {
    await makeUser(ctx, 'client', 'C', 'c@example.test');
    const c = client(ctx.base);
    const r = await c.post('/api/auth/login', { email: 'c@example.test', password: PASSWORD }, { Origin: 'https://evil.example' });
    assert.equal(r.status, 403);
    const page = await fetch(ctx.base + '/');
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
  } finally { await ctx.stop(); }
});

test('mailer supports webhook and resend modes', async () => {
  const { createMailer } = await import('../server/mailer.js');
  const { loadConfig } = await import('../server/config.js');
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200 };
  };

  const webhookMailer = createMailer(loadConfig({
    mail: { mode: 'webhook', from: 'csa@example.test', webhookUrl: 'https://hooks.example.test/mail', webhookSecret: 'sec-123' },
  }), { fetchImpl: fakeFetch });
  await webhookMailer.send({ to: 'u@example.test', subject: 'Hi', text: 'Body' });
  assert.equal(calls[0].url, 'https://hooks.example.test/mail');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sec-123');

  const resendMailer = createMailer(loadConfig({
    mail: { mode: 'resend', from: 'csa@example.test', resendApiKey: 're_test_key' },
  }), { fetchImpl: fakeFetch });
  await resendMailer.send({ to: 'u@example.test', subject: 'Reset', text: 'Link' });
  assert.equal(calls[1].url, 'https://api.resend.com/emails');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer re_test_key');
  assert.deepEqual(JSON.parse(calls[1].init.body).to, ['u@example.test']);
});
