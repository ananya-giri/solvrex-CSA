// Usage: npm run reset-password -- email@example.com   (operator recovery, e.g. a locked-out Team Lead)
import { loadDotEnv } from './_env.js';
loadDotEnv();
const { loadConfig } = await import('../server/config.js');
const { createStore } = await import('../server/db/index.js');
const { resetToTemporary, normEmail } = await import('../server/users.js');
const email = normEmail(process.argv[2]);
if (!email) { console.error('Usage: npm run reset-password -- email@example.com'); process.exit(1); }
const store = createStore(loadConfig());
const user = (await store.list('users')).find((u) => u.email === email);
if (!user) { console.error('No account with that e-mail.'); process.exit(1); }
console.log(`Temporary password for ${user.email} (shown once): ${await resetToTemporary(store, user.id)}`);
