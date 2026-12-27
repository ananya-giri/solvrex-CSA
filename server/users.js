import { hashPassword, generateTempPassword, passwordProblem, uuid } from './security.js';
import { ROLES } from './domain.js';
import { badRequest, conflict } from './http.js';

export const normEmail = (e) => String(e ?? '').trim().toLowerCase();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function createUser(store, { name, email, role, password, now = new Date() }) {
  const nm = String(name ?? '').replace(/\s+/g, ' ').trim();
  const em = normEmail(email);
  if (!nm || nm.length > 100) throw badRequest('Name is required (max 100 characters).');
  if (!EMAIL_RE.test(em) || em.length > 200) throw badRequest('A valid e-mail address is required.');
  if (!ROLES.includes(role)) throw badRequest('Role must be client, intern or teamlead.');
  const users = await store.list('users');
  if (users.some((u) => u.email === em)) throw conflict('An account with this e-mail already exists.');
  let temp = null;
  if (!password) temp = password = generateTempPassword();
  else {
    const p = passwordProblem(password);
    if (p) throw badRequest(p);
  }
  const user = {
    id: uuid(),
    name: nm,
    email: em,
    role,
    passwordHash: await hashPassword(password),
    mustChangePassword: true,
    active: true,
    createdAt: now.toISOString(),
  };
  await store.insert('users', user);
  return { user, tempPassword: temp };
}

export async function setPassword(store, userId, newPassword, { mustChange = false } = {}) {
  await store.update('users', userId, {
    passwordHash: await hashPassword(newPassword),
    mustChangePassword: mustChange,
    passwordChangedAt: new Date().toISOString(),
  });
}

export async function resetToTemporary(store, userId) {
  const temp = generateTempPassword();
  await setPassword(store, userId, temp, { mustChange: true });
  await store.removeWhere('sessions', (s) => s.userId === userId);
  await store.removeWhere('resets', (r) => r.userId === userId);
  return temp;
}

export const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active !== false });
