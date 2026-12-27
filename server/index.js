import fs from 'node:fs';
import path from 'node:path';

// Minimal .env loader (no dependency). Real environment variables win over the file.
const envFile = path.resolve('.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if (/^(".*"|'.*')$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const { loadConfig } = await import('./config.js');
const { createApp } = await import('./app.js');

const config = loadConfig();
const app = createApp(config);
const addr = await app.listen();
console.log(`CSA Dashboard running at http://${addr.address === '::' ? 'localhost' : addr.address}:${addr.port}`);
console.log(`Work data source: ${
  app.store.kind === 'mongodb+sheets' ? `MongoDB (${config.mongo.dbName}) + Google Sheets (work data)` :
    app.store.kind === 'sheets' ? 'Google Sheets (work data) + private local accounts' :
      app.store.kind === 'mongodb' ? `MongoDB (${config.mongo.dbName})` : 'private local store (' + config.dataDir + ')'
}`);

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => app.close().then(() => process.exit(0)));
// A database that is briefly unreachable must never crash the process into a
// 502 crash-loop: log it, keep serving, and let later requests retry.
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err?.message || err));
try {
  const users = await app.store.list('users');
  if (!users.some((u) => u.role === 'teamlead' && u.active !== false)) {
    console.log('\nNo Team Lead account exists yet. Create the first one with:\n  npm run create-teamlead -- "Your Name" you@example.com\n');
  }
} catch (err) {
  console.error('[startup] Could not reach the data store yet:', err?.message || err);
  console.error('[startup] Server stays up; check MONGODB_URI / database availability. Requests will retry the connection.');
}
