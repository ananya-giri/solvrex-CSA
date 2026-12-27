// Usage: npm run check-sheet   - verifies Google Sheets credentials, tabs and required columns (read-only).
import { loadDotEnv } from './_env.js';
loadDotEnv();
const { loadConfig } = await import('../server/config.js');
const { SheetsStore } = await import('../server/db/sheetsStore.js');
const config = loadConfig();
const s = new SheetsStore(config.sheets);
try {
  const report = await s.diagnose();
  let bad = false;
  for (const t of report) {
    console.log(`\nTab "${t.tab}" (${t.table}): ${t.rows} data row(s), ${t.rowsWithoutId} without an id (read by sheet row number)`);
    console.log('  Headers found:', t.headers.join(', ') || '(none)');
    if (t.missing.length) { bad = true; console.log('  MISSING required columns:', t.missing.join(', ')); }
    else console.log('  Required columns: OK');
  }
  process.exit(bad ? 1 : 0);
} catch (e) {
  console.error('Sheet check failed:', e.message);
  process.exit(1);
}
