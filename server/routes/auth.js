import {
  COOKIE, badRequest, unauthorized, forbidden, sendJson, HttpError,
} from '../http.js';
import { verifyPassword, dummyVerify, randomToken, sha256, uuid, passwordProblem } from '../security.js';
import { normEmail, setPassword, publicUser } from '../users.js';

export function registerAuth(add, { store, mailer, config, limiter }) {
  const cookie = (token, maxAgeSec) =>
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${config.cookieSecure ? '; Secure' : ''}`;

  async function startSession(userId) {
    const token = randomToken();
    const now = config.now();
    await store.insert('sessions', {
      id: sha256(token), // only the hash is stored
      userId,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + config.sessionHours * 3600_000).toISOString(),
    });
    return token;
  }

  async function purgeExpired() {
    const now = config.now().toISOString();
    await store.removeWhere('sessions', (s) => s.expiresAt <= now);
    await store.removeWhere('resets', (r) => r.expiresAt <= now || r.used);
  }

  add('POST', '/api/auth/login', { role: null }, async (ctx) => {
    const email = normEmail(ctx.body.email);
    const password = String(ctx.body.password ?? '');
    if (!email || !password) throw badRequest('Enter your e-mail and password.');
    const now = ctx.now().getTime();
    const key = `login:${ctx.ip}:${email}`;
    if (limiter.count(key, config.rateLimit.loginWindowMs, now) >= config.rateLimit.loginFailures) {
      throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.', 'rate_limited');
    }
    const user = (await store.list('users')).find((u) => u.email === email);
    let ok = false;
    if (user && user.active !== false) ok = await verifyPassword(password, user.passwordHash);
    else await dummyVerify(password);
    if (!ok) {
      limiter.add(key, now);
      throw unauthorized('E-mail or password is incorrect.');
    }

    // The role tab is part of the login request, not just a visual preference.
    // Never create a session when the selected dashboard does not match the account role.
    const requestedRole = String(ctx.body.role ?? '').trim().toLowerCase();
    const allowedRoles = ['client', 'intern', 'teamlead'];
    if (!allowedRoles.includes(requestedRole)) {
      throw badRequest('Select whether you are logging in as a Client, Intern or Team Lead.');
    }
    if (user.role !== requestedRole) {
      const roleName = requestedRole === 'teamlead' ? 'Team Lead' : requestedRole[0].toUpperCase() + requestedRole.slice(1);
      throw forbidden(`This account is not registered as ${roleName}. Select the correct role to log in.`);
    }

    limiter.clear(key);
    await purgeExpired();
    const token = await startSession(user.id);
    sendJson(ctx.res, 200, { user: publicUser(user), mustChangePassword: !!user.mustChangePassword }, {
      'Set-Cookie': cookie(token, config.sessionHours * 3600),
    });
  });

  add('POST', '/api/auth/logout', { role: null }, async (ctx) => {
    const { parseCookies } = await import('../http.js');
    const token = parseCookies(ctx.req.headers.cookie || '')[COOKIE];
    if (token) await store.remove('sessions', sha256(token));
    sendJson(ctx.res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
  });

  add('GET', '/api/auth/me', { role: 'any', allowMustChange: true }, async (ctx) => {
    sendJson(ctx.res, 200, { user: publicUser(ctx.user), mustChangePassword: !!ctx.user.mustChangePassword });
  });

  add('POST', '/api/auth/change-password', { role: 'any', allowMustChange: true }, async (ctx) => {
    const { currentPassword, newPassword } = ctx.body;
    if (!(await verifyPassword(String(currentPassword ?? ''), ctx.user.passwordHash))) {
      throw new HttpError(400, 'Current password is incorrect.', 'bad_current_password');
    }
    const problem = passwordProblem(newPassword);
    if (problem) throw badRequest(problem);
    if (newPassword === currentPassword) throw badRequest('Choose a password different from the current one.');
    await setPassword(store, ctx.user.id, newPassword);
    // sign out every other session of this user, keep the current one
    await store.removeWhere('sessions', (s) => s.userId === ctx.user.id && s.id !== ctx.session.id);
    sendJson(ctx.res, 200, { ok: true });
  });

  // Always answers the same way so it cannot be used to discover which e-mails have accounts.
  add('POST', '/api/auth/forgot-password', { role: null }, async (ctx) => {
    const email = normEmail(ctx.body.email);
    const generic = { ok: true, message: 'If an account exists for that e-mail, a reset link has been sent.' };
    if (!email) throw badRequest('Enter your e-mail address.');
    const now = ctx.now().getTime();
    const key = `forgot:${ctx.ip}`;
    if (limiter.count(key, 3600_000, now) >= config.rateLimit.forgotPerHour) {
      throw new HttpError(429, 'Too many requests. Please try again later.', 'rate_limited');
    }
    limiter.add(key, now);
    const user = (await store.list('users')).find((u) => u.email === email && u.active !== false);
    if (user) {
      await purgeExpired();
      await store.removeWhere('resets', (r) => r.userId === user.id);
      const token = randomToken();
      await store.insert('resets', {
        id: uuid(),
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(now + 60 * 60_000).toISOString(),
        used: false,
      });
      try {
        await mailer.send({
          to: user.email,
          subject: 'Reset your CSA Dashboard password',
          text:
            `Hello ${user.name},\n\nUse this link within 1 hour to choose a new password:\n` +
            `${config.baseUrl}/#/reset?token=${token}\n\nIf you did not ask for this, ignore this message.`,
        });
      } catch (e) {
        console.error('[mail] could not send reset e-mail:', e.message);
      }
    }
    sendJson(ctx.res, 200, generic);
  });

  add('POST', '/api/auth/reset-password', { role: null }, async (ctx) => {
    const token = String(ctx.body.token ?? '');
    const problem = passwordProblem(ctx.body.newPassword);
    if (problem) throw badRequest(problem);
    const hash = sha256(token);
    const reset = (await store.list('resets')).find((r) => r.tokenHash === hash);
    if (!reset || reset.used || new Date(reset.expiresAt) <= ctx.now()) {
      throw new HttpError(400, 'This reset link is invalid or has expired. Request a new one.', 'invalid_token');
    }
    await store.update('resets', reset.id, { used: true });
    await setPassword(store, reset.userId, ctx.body.newPassword);
    await store.removeWhere('sessions', (s) => s.userId === reset.userId);
    sendJson(ctx.res, 200, { ok: true });
  });
}
