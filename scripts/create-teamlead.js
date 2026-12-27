// Usage: npm run create-teamlead -- "Full Name" email@example.com [password]
// Creates the first Team Lead (no public signup exists). A temporary password is generated if omitted.
import { loadDotEnv } from './_env.js';
loadDotEnv();
const { loadConfig } = await import('../server/config.js');
const { createStore } = await import('../server/db/index.js');
const { createUser } = await import('../server/users.js');
const [name, email, password] = process.argv.slice(2);
if (!name || !email) {
  console.error('Usage: npm run create-teamlead -- "Full Name" email@example.com [password]');
  process.exit(1);
}
const config = loadConfig();
const store = createStore(config);
try {
  const { user, tempPassword } = await createUser(store, { name, email, role: 'teamlead', password });
  console.log(`Created Team Lead ${user.name} <${user.email}>`);
  if (tempPassword) console.log(`Temporary password (shown once): ${tempPassword}`);
  console.log('You will be asked to change the password at first sign-in.');
} catch (e) {
  console.error('Error:', e.message);
  process.exit(1);
}
