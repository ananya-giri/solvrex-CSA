// Usage: npm run import-users -- accounts.csv
// CSV lines: name,email,role (role = client | intern | teamlead). Header row is optional.
import fs from 'node:fs';
import path from 'node:path';
import { loadDotEnv } from './_env.js';

loadDotEnv();
const { loadConfig } = await import('../server/config.js');
const { createStore } = await import('../server/db/index.js');
const { createUser } = await import('../server/users.js');

const fileArg = process.argv[2];
if (!fileArg) {
  console.error('Usage: npm run import-users -- accounts.csv');
  process.exit(1);
}
const full = path.resolve(fileArg);
if (!fs.existsSync(full)) {
  console.error(`File not found: ${full}`);
  process.exit(1);
}

const config = loadConfig();
const store = createStore(config);
const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

let created = 0;
let failed = 0;
for (let i = 0; i < lines.length; i++) {
  const parts = lines[i].split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
  if (parts.length < 3) {
    console.error(`Row ${i + 1}: expected "name,email,role" -> skipped`);
    failed++;
    continue;
  }
  const [name, email, role] = parts;
  if (i === 0 && name.toLowerCase() === 'name' && email.toLowerCase() === 'email') continue;
  try {
    const { user, tempPassword } = await createUser(store, { name, email, role: role.toLowerCase() });
    console.log(`[OK] ${user.role.padEnd(8)} ${user.name} <${user.email}> -> temp password: ${tempPassword}`);
    created++;
  } catch (e) {
    console.error(`[ERR] Row ${i + 1} (${email}): ${e.message}`);
    failed++;
  }
}

console.log(`\nDone: ${created} created, ${failed} failed.`);
process.exit(failed > 0 && created === 0 ? 1 : 0);
